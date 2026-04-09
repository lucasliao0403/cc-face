import { CliOptions, FaceDefinition, FaceState } from './types.js';
import { spawnClaude } from './pty.js';
import { StateMachine } from './state.js';
import { FaceRenderer } from './face.js';
import { getTheme } from './theme.js';
import { initGenerator, buildFace } from './loader.js';
import { config } from './config.js';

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

    const exprConfig = expr.config;
    if (!exprConfig || typeof exprConfig !== 'object') {
      throw new Error(
        `Expression "${key}" must have a "config" object.`,
      );
    }
    if (typeof exprConfig.loopDuration !== 'number' || exprConfig.loopDuration <= 0) {
      throw new Error(
        `Expression "${key}": config.loopDuration must be a positive number.`,
      );
    }
    if (typeof exprConfig.gap !== 'number' || exprConfig.gap < 0) {
      throw new Error(
        `Expression "${key}": config.gap must be a non-negative number.`,
      );
    }
    if (typeof exprConfig.reverse !== 'boolean') {
      throw new Error(
        `Expression "${key}": config.reverse must be a boolean.`,
      );
    }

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

// ── Main entry point ────────────────────────────────────────────────

export async function run(options: CliOptions): Promise<void> {
  await initGenerator();

  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;
  const face = buildFace(cols, rows);
  validateFace(face);

  const theme = getTheme(options.theme);
  const renderer = new FaceRenderer(face, theme);

  // Spawn Claude PTY
  const pty = spawnClaude(cols, rows, []);

  // ── Face visibility with hysteresis ────────────────────────────
  //
  // The face renders on the alt screen buffer during sustained idle.
  // To prevent flickering from rapid state bouncing:
  //   - Face only SHOWS after faceShowDelayMs (2s) of sustained idle
  //   - Face HIDES instantly on any activity or user input
  //   - After hiding, faceCooldownMs (1.5s) must pass before re-showing
  //
  // PTY data arriving while the face is up gets buffered and replayed
  // after the genie-out animation completes and alt screen is off.

  let faceShowing = false;
  let faceHiding = false;  // true during genie-out animation
  let bufferedPtyData = '';
  let faceShowTimer: ReturnType<typeof setTimeout> | null = null;
  let lastHideTime = 0;

  function scheduleShowFace(): void {
    // Don't schedule if already showing, already scheduled, or mid-hide
    if (faceShowing || faceShowTimer !== null || faceHiding) return;

    // Respect cooldown after last hide
    const elapsed = Date.now() - lastHideTime;
    if (elapsed < config.faceCooldownMs) {
      // Re-check after cooldown expires
      faceShowTimer = setTimeout(() => {
        faceShowTimer = null;
        scheduleShowFace();
      }, config.faceCooldownMs - elapsed);
      return;
    }

    faceShowTimer = setTimeout(() => {
      faceShowTimer = null;
      if (faceShowing || faceHiding) return;
      faceShowing = true;
      renderer.show();
    }, config.faceShowDelayMs);
  }

  function cancelShowFace(): void {
    if (faceShowTimer !== null) {
      clearTimeout(faceShowTimer);
      faceShowTimer = null;
    }
  }

  function hideFace(): void {
    cancelShowFace();
    if (!faceShowing || faceHiding) return;
    faceHiding = true;
    lastHideTime = Date.now();
    // Keep faceShowing=true during genie-out so PTY data stays buffered
    renderer.hide(() => {
      faceShowing = false;
      faceHiding = false;
      if (bufferedPtyData) {
        process.stdout.write(bufferedPtyData);
        bufferedPtyData = '';
      }
    });
  }

  // ── State machine ──────────────────────────────────────────────

  const stateMachine = new StateMachine((event) => {
    if (event.next === 'idle') {
      renderer.setState('idle');
      scheduleShowFace();
    } else {
      hideFace();
      renderer.setState(event.next);
    }
  });

  // ── PTY data → stdout + state machine ──────────────────────────

  pty.onData((data) => {
    stateMachine.feed(data);
    if (faceShowing) {
      bufferedPtyData += data;
    } else {
      process.stdout.write(data);
    }
  });

  // ── stdin → PTY ────────────────────────────────────────────────

  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('data', (data) => {
    cancelShowFace();
    if (faceShowing) hideFace();
    stateMachine.notifyHumanInput();
    pty.write(data.toString());
  });

  // ── Terminal resize ────────────────────────────────────────────

  process.on('SIGWINCH', () => {
    const newCols = process.stdout.columns ?? 80;
    const newRows = process.stdout.rows ?? 24;
    pty.resize(newCols, newRows);
    if (faceShowing) {
      renderer.invalidateCache();
    }
  });

  // ── Cleanup ────────────────────────────────────────────────────

  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    cancelShowFace();
    stateMachine.destroy();
    renderer.destroy();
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
