import * as pty from 'node-pty';
import { accessSync, constants, readlinkSync } from 'node:fs';
import { execSync } from 'node:child_process';

export interface PtyHandle {
  onData(cb: (data: string) => void): void;
  onExit(cb: (exit: { exitCode: number; signal?: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  pid: number;
}

export function findClaude(): string {
  // 1. Explicit override via env var
  if (process.env.CLAUDE_PATH) return process.env.CLAUDE_PATH;

  if (process.platform === 'win32') return 'cmd.exe';

  // 2. Resolve via user's login shell (picks up ~/.local/bin etc.)
  try {
    const resolved = execSync('which claude', { encoding: 'utf-8', env: process.env }).trim();
    if (resolved) return resolved;
  } catch { /* fall through */ }

  // 3. Check common install locations
  const home = process.env.HOME ?? '';
  const candidates = [
    `${home}/.local/bin/claude`,
    '/usr/local/bin/claude',
    '/opt/homebrew/bin/claude',
  ];
  for (const p of candidates) {
    try { accessSync(p, constants.X_OK); return p; } catch { /* next */ }
  }

  throw new Error(
    'Could not find "claude" CLI. Ensure Claude Code is installed and on your PATH,\n' +
    'or set CLAUDE_PATH=/path/to/claude.',
  );
}

export function resolveSymlink(p: string): string | null {
  try { return readlinkSync(p); } catch { return null; }
}

/**
 * Spawn `claude` CLI in a pseudo-terminal.
 */
export function spawnClaude(
  cols: number,
  rows: number,
  args: string[] = [],
): PtyHandle {
  const claudePath = findClaude();
  const shellArgs = process.platform === 'win32' ? ['/c', 'claude', ...args] : args;

  let proc: pty.IPty;
  try {
    proc = pty.spawn(claudePath, shellArgs, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: process.cwd(),
      env: process.env as Record<string, string>,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to spawn PTY for "${claudePath}": ${msg}\n` +
      `Tip: verify with: ls -la ${claudePath} && ${claudePath} --version`,
    );
  }

  return {
    onData(cb: (data: string) => void): void {
      proc.onData(cb);
    },

    onExit(cb: (exit: { exitCode: number; signal?: number }) => void): void {
      proc.onExit(cb);
    },

    write(data: string): void {
      proc.write(data);
    },

    resize(c: number, r: number): void {
      proc.resize(c, r);
    },

    kill(): void {
      proc.kill();
    },

    get pid(): number {
      return proc.pid;
    },
  };
}
