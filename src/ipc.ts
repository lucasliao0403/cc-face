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
  private socketPath: string;
  private onState: (state: FaceState) => void;
  private onDisconnect?: () => void;
  private onConnect?: () => void;
  private onShutdown?: () => void;
  private buffer = '';
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    socketPath: string,
    onState: (state: FaceState) => void,
    opts?: { onDisconnect?: () => void; onConnect?: () => void; onShutdown?: () => void },
  ) {
    this.socketPath = socketPath;
    this.onState = onState;
    this.onDisconnect = opts?.onDisconnect;
    this.onConnect = opts?.onConnect;
    this.onShutdown = opts?.onShutdown;
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;

    this.socket = net.createConnection(this.socketPath);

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
