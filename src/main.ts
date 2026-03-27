import { CliOptions, FaceDefinition, FaceState } from './types.js';
import { spawnClaude } from './pty.js';
import { StateMachine } from './state.js';
import { FaceRenderer } from './face.js';
import { getTheme } from './theme.js';
import { initGenerator, buildFace } from './loader.js';
import { StateServer, StateClient, getSocketPath, writeDiscovery, readDiscovery, clearDiscovery } from './ipc.js';

// ── Required expression keys ────────────────────────────────────────

const REQUIRED_EXPRESSIONS: FaceState[] = ['idle', 'typing', 'thinking', 'listening'];

// ── Face validation ─────────────────────────────────────────────────

function validateFace(face: FaceDefinition): void {
  if (!face.name || typeof face.name !== 'string') {
    throw new Error('Face definition must have a "name" string property.');
  }

  if (typeof face.width !== 'number' || face.width <= 0) {
    throw new Error('Face definition must have a positive "width" number.');
  }

  if (typeof face.height !== 'number' || face.height <= 0) {
    throw new Error('Face definition must have a positive "height" number.');
  }

  if (!face.expressions || typeof face.expressions !== 'object') {
    throw new Error('Face definition must have an "expressions" object.');
  }

  // Check all required expression keys are present
  for (const key of REQUIRED_EXPRESSIONS) {
    if (!(key in face.expressions)) {
      throw new Error(
        `Face definition is missing required expression "${key}". ` +
          `Required expressions: ${REQUIRED_EXPRESSIONS.join(', ')}.`,
      );
    }

    const expr = face.expressions[key];

    if (!expr.frames || !Array.isArray(expr.frames) || expr.frames.length === 0) {
      throw new Error(
        `Expression "${key}" must have a non-empty "frames" array.`,
      );
    }

    // Validate animation config
    const config = expr.config;
    if (!config || typeof config !== 'object') {
      throw new Error(
        `Expression "${key}" must have a "config" object.`,
      );
    }
    if (typeof config.loopDuration !== 'number' || config.loopDuration <= 0) {
      throw new Error(
        `Expression "${key}": config.loopDuration must be a positive number.`,
      );
    }
    if (typeof config.gap !== 'number' || config.gap < 0) {
      throw new Error(
        `Expression "${key}": config.gap must be a non-negative number.`,
      );
    }
    if (typeof config.reverse !== 'boolean') {
      throw new Error(
        `Expression "${key}": config.reverse must be a boolean.`,
      );
    }

    // Validate each frame
    for (let i = 0; i < expr.frames.length; i++) {
      const frame = expr.frames[i];

      if (!frame.art || !Array.isArray(frame.art)) {
        throw new Error(
          `Expression "${key}", frame ${i}: must have an "art" array of strings.`,
        );
      }
    }
  }
}

// ── Load face definition ────────────────────────────────────────────

async function loadFace(facePath?: string): Promise<FaceDefinition> {
  if (facePath) {
    try {
      const imported = await import(facePath);
      const face = imported.default ?? imported.face ?? imported;
      validateFace(face);
      return face;
    } catch (err) {
      if (err instanceof Error) {
        throw new Error(`Failed to load face from "${facePath}": ${err.message}`);
      }
      throw err;
    }
  }
  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;
  return buildFace(cols, rows);
}

// ── Main entry point ────────────────────────────────────────────────

export async function run(options: CliOptions): Promise<void> {
  await initGenerator();

  // ── Face-only mode ──────────────────────────────────────────────
  if (options.displayOnly) {
    return runFaceOnly(options);
  }

  // ── Load face ───────────────────────────────────────────────────
  const face = await loadFace(options.facePath);

  // ── --no-face mode (plain passthrough) ──────────────────────────
  if (options.noFace) {
    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    const pty = spawnClaude(cols, rows, []);

    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', (data) => pty.write(data.toString()));
    pty.onData((data) => process.stdout.write(data));

    pty.onExit(({ exitCode }) => {
      process.stdin.setRawMode(false);
      process.exit(exitCode);
    });

    return;
  }

  // ── Wrapper mode (default) ──────────────────────────────────────

  // Start IPC server
  const socketPath = getSocketPath();
  const server = new StateServer(socketPath);
  writeDiscovery(socketPath);
  process.stderr.write(
    `Face server listening. In another terminal run: cc-face -display\n`,
  );

  // Spawn Claude PTY at full terminal size
  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;
  const pty = spawnClaude(cols, rows, []);

  // State machine — broadcast state changes over IPC
  const stateMachine = new StateMachine((event) => {
    server.broadcast(event.next);
  });

  // Wire PTY data → stdout + state machine
  pty.onData((data) => {
    process.stdout.write(data);
    stateMachine.feed(data);
  });

  // Wire stdin → PTY + notify state machine of human input
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('data', (data) => {
    stateMachine.notifyHumanInput();
    pty.write(data.toString());
  });

  // Handle SIGWINCH (terminal resize)
  process.on('SIGWINCH', () => {
    const newCols = process.stdout.columns ?? 80;
    const newRows = process.stdout.rows ?? 24;
    pty.resize(newCols, newRows);
  });

  // Cleanup (guarded against double invocation from concurrent signals)
  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    stateMachine.destroy();
    server.broadcastShutdown();
    clearDiscovery(socketPath);
    server.close();
    try {
      process.stdin.setRawMode(false);
    } catch {
      // stdin may already be destroyed
    }
  };

  pty.onExit(({ exitCode }) => {
    cleanup();
    process.exit(exitCode);
  });

  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
}

// ── Face-only mode ──────────────────────────────────────────────────

async function runFaceOnly(options: CliOptions): Promise<void> {
  const face = await loadFace(options.facePath);
  const theme = getTheme(options.theme);
  const renderer = new FaceRenderer(face, theme);
  // If --sock given, use it directly. Otherwise, discover via the active file.
  const socketPathOrResolver: string | (() => string | null) = options.socketPath
    ? options.socketPath
    : () => readDiscovery();

  renderer.showMessage('Waiting for cc-face...');

  // Connect to wrapper's IPC server
  const client = new StateClient(socketPathOrResolver, (state) => {
    renderer.setState(state as FaceState);
  }, {
    onDisconnect() {
      renderer.showMessage('Disconnected. Waiting for cc-face...');
    },
    onConnect() {
      renderer.setState('idle');
    },
    onShutdown() {
      renderer.destroy();
      client.close();
      process.exit(0);
    },
  });

  // Handle resize — invalidate pre-rendered frame cache
  process.on('SIGWINCH', () => {
    renderer.invalidateCache();
  });

  // Cleanup (guarded against double invocation from concurrent signals)
  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    renderer.destroy();
    client.close();
  };

  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
}
