import { CliOptions, FaceDefinition, FaceState } from './types.js';
import { spawnClaude } from './pty.js';
import { StateMachine } from './state.js';
import { FaceRenderer } from './face.js';
import { getTheme } from './theme.js';
import { defaultFace } from './frames.js';
import { StateServer, StateClient, getSocketPath } from './ipc.js';

// ── Required expression keys ────────────────────────────────────────

const REQUIRED_EXPRESSIONS: FaceState[] = [
  'idle',
  'blink',
  'talking',
  'thinking',
  'error',
  'happy',
  'sleeping',
];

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

    // Validate each frame
    for (let i = 0; i < expr.frames.length; i++) {
      const frame = expr.frames[i];

      if (!frame.art || !Array.isArray(frame.art)) {
        throw new Error(
          `Expression "${key}", frame ${i}: must have an "art" array of strings.`,
        );
      }

      if (frame.art.length !== face.height) {
        throw new Error(
          `Expression "${key}", frame ${i}: art has ${frame.art.length} rows ` +
            `but face.height is ${face.height}.`,
        );
      }

      for (let r = 0; r < frame.art.length; r++) {
        if (frame.art[r].length !== face.width) {
          throw new Error(
            `Expression "${key}", frame ${i}, row ${r}: length is ` +
              `${frame.art[r].length} but face.width is ${face.width}.`,
          );
        }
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
  return defaultFace;
}

// ── Main entry point ────────────────────────────────────────────────

export async function run(options: CliOptions): Promise<void> {
  // ── Face-only mode ──────────────────────────────────────────────
  if (options.faceOnly) {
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
  process.stderr.write(
    `Face server listening. In another terminal run: claude-face --face-only\n`,
  );

  // Spawn Claude PTY at full terminal size
  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;
  const pty = spawnClaude(cols, rows, []);

  // State machine — broadcast state changes over IPC
  const stateMachine = new StateMachine((event) => {
    server.broadcast(event.next);
  });
  stateMachine.startBlinkLoop();

  // Wire PTY data → stdout + state machine
  pty.onData((data) => {
    process.stdout.write(data);
    stateMachine.feed(data);
  });

  // Wire stdin → PTY
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('data', (data) => pty.write(data.toString()));

  // Handle SIGWINCH (terminal resize)
  process.on('SIGWINCH', () => {
    const newCols = process.stdout.columns ?? 80;
    const newRows = process.stdout.rows ?? 24;
    pty.resize(newCols, newRows);
  });

  // Cleanup
  const cleanup = (): void => {
    stateMachine.destroy();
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
  const socketPath = getSocketPath();

  // Local blink timer
  let blinkTimer: ReturnType<typeof setTimeout> | null = null;
  let currentState: FaceState = 'idle';

  function scheduleNextBlink(): void {
    const delay = 2_000 + Math.random() * 4_000;
    blinkTimer = setTimeout(() => {
      if (currentState === 'idle') {
        renderer.setState('blink');
        setTimeout(() => {
          if (currentState === 'idle') {
            renderer.setState('idle');
          }
        }, 150);
      }
      scheduleNextBlink();
    }, delay);
  }

  renderer.setState('idle');
  renderer.showMessage('Waiting for claude-face...');
  scheduleNextBlink();

  // Connect to wrapper's IPC server
  const client = new StateClient(socketPath, (state) => {
    currentState = state;
    renderer.setState(state);
  }, {
    onDisconnect() {
      currentState = 'idle';
      renderer.showMessage('Disconnected. Waiting for claude-face...');
    },
    onConnect() {
      renderer.setState('idle');
    },
  });

  // Handle resize
  process.on('SIGWINCH', () => {
    renderer.render();
  });

  // Cleanup
  const cleanup = (): void => {
    if (blinkTimer !== null) {
      clearTimeout(blinkTimer);
      blinkTimer = null;
    }
    renderer.destroy();
    client.close();
    // Show cursor on exit
    process.stdout.write('\x1b[?25h');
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
