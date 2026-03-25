import * as net from 'node:net';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { FaceState, IpcStateMessage } from './types.js';
import { config } from './config.js';

// ── Socket path ─────────────────────────────────────────────────────

export function getSocketPath(): string {
  const tmpdir = os.tmpdir();
  return `${tmpdir}/cc-face-${process.pid}.sock`;
}

// ── Discovery file ──────────────────────────────────────────────────
// A well-known file that the CC wrapper writes its socket path to,
// so the face terminal can find it without needing --sock.

const DISCOVERY_PATH = `${os.tmpdir()}/cc-face.active`;

export function writeDiscovery(socketPath: string): void {
  fs.writeFileSync(DISCOVERY_PATH, socketPath);
}

export function readDiscovery(): string | null {
  try {
    const socketPath = fs.readFileSync(DISCOVERY_PATH, 'utf-8').trim();
    if (!socketPath) return null;

    // Extract PID from socket path (cc-face-<pid>.sock) and check if alive
    const match = socketPath.match(/cc-face-(\d+)\.sock$/);
    if (match) {
      const pid = Number(match[1]);
      try {
        process.kill(pid, 0);
      } catch {
        // PID is dead — clean up stale files
        try { fs.unlinkSync(DISCOVERY_PATH); } catch { /* ignore */ }
        try { fs.unlinkSync(socketPath); } catch { /* ignore */ }
        return null;
      }
    }

    return socketPath;
  } catch {
    return null;
  }
}

export function clearDiscovery(socketPath: string): void {
  try {
    const current = fs.readFileSync(DISCOVERY_PATH, 'utf-8').trim();
    if (current === socketPath) {
      fs.unlinkSync(DISCOVERY_PATH);
    }
  } catch {
    // ignore — file may not exist or already cleared
  }
}

// ── Server (wrapper process — terminal 1) ───────────────────────────

export class StateServer {
  private server: net.Server;
  private clients = new Set<net.Socket>();
  private socketPath: string;

  constructor(socketPath: string) {
    this.socketPath = socketPath;

    // Remove stale socket file if it exists
    try {
      fs.unlinkSync(socketPath);
    } catch {
      // doesn't exist — fine
    }

    this.server = net.createServer((socket) => {
      this.clients.add(socket);
      socket.on('close', () => this.clients.delete(socket));
      socket.on('error', () => this.clients.delete(socket));
    });

    this.server.listen(socketPath);
  }

  broadcast(state: FaceState): void {
    const msg: IpcStateMessage = { state, ts: Date.now() };
    const line = JSON.stringify(msg) + '\n';
    for (const socket of this.clients) {
      try {
        socket.write(line);
      } catch {
        this.clients.delete(socket);
      }
    }
  }

  broadcastShutdown(): void {
    const msg: IpcStateMessage = { state: 'idle', ts: Date.now(), shutdown: true };
    const line = JSON.stringify(msg) + '\n';
    for (const socket of this.clients) {
      try {
        socket.write(line);
      } catch {
        this.clients.delete(socket);
      }
    }
  }

  close(): void {
    for (const socket of this.clients) {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    this.server.close();
    try {
      fs.unlinkSync(this.socketPath);
    } catch {
      // ignore
    }
  }
}

// ── Client (face renderer — terminal 2) ─────────────────────────────

export class StateClient {
  private socket: net.Socket | null = null;
  private resolveSocketPath: () => string | null;
  private onState: (state: FaceState) => void;
  private onDisconnect?: () => void;
  private onConnect?: () => void;
  private onShutdown?: () => void;
  private buffer = '';
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    socketPath: string | (() => string | null),
    onState: (state: FaceState) => void,
    opts?: { onDisconnect?: () => void; onConnect?: () => void; onShutdown?: () => void },
  ) {
    this.resolveSocketPath = typeof socketPath === 'string'
      ? () => socketPath
      : socketPath;
    this.onState = onState;
    this.onDisconnect = opts?.onDisconnect;
    this.onConnect = opts?.onConnect;
    this.onShutdown = opts?.onShutdown;
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;

    const resolved = this.resolveSocketPath();
    if (!resolved) {
      this.scheduleRetry();
      return;
    }

    this.socket = net.createConnection(resolved);

    this.socket.on('connect', () => {
      this.buffer = '';
      this.onConnect?.();
    });

    this.socket.on('data', (data) => {
      this.buffer += data.toString();
      const lines = this.buffer.split('\n');
      // Keep the incomplete last chunk in the buffer
      this.buffer = lines.pop()!;
      for (const line of lines) {
        if (!line) continue;
        try {
          const msg = JSON.parse(line) as IpcStateMessage;
          if (msg.shutdown) {
            this.onShutdown?.();
            return;
          }
          this.onState(msg.state);
        } catch {
          // malformed JSON — skip
        }
      }
    });

    this.socket.on('close', () => {
      if (this.closed) return;
      this.onDisconnect?.();
      this.scheduleRetry();
    });

    this.socket.on('error', () => {
      if (this.closed) return;
      // Will trigger 'close' which handles reconnection
    });
  }

  private scheduleRetry(): void {
    if (this.closed) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, config.ipcRetryMs);
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }
}
