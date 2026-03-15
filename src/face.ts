import { FaceDefinition, FaceState, Frame, ColorSpan, Expression, AnimationConfig } from './types.js';
import { ThemeColors } from './types.js';
import { colorForRole } from './theme.js';
import { appendFileSync } from 'fs';

const LOG_FILE = '/tmp/cc-face-debug.log';
const T0 = Date.now();
function log(msg: string): void {
  const now = Date.now();
  const rel = ((now - T0) / 1000).toFixed(3);
  const ts = new Date(now).toISOString();
  appendFileSync(LOG_FILE, `[${ts}] [+${rel}s] ${msg}\n`);
}

// ── Helper ──────────────────────────────────────────────────────────

/**
 * Render a single art row with ANSI color spans applied.
 *
 * Walks char-by-char through the row string. When a character falls
 * inside a ColorSpan region the appropriate ANSI code is emitted;
 * when it leaves the region, a reset code is emitted.
 */
export function renderRow(
  art: string,
  spans: ColorSpan[],
  row: number,
  theme: ThemeColors,
): string {
  // Filter to spans for this row and sort by col ascending
  const rowSpans = spans
    .filter((s) => s.row === row)
    .sort((a, b) => a.col - b.col);

  if (rowSpans.length === 0) {
    return art;
  }

  let result = '';
  let spanIdx = 0;
  let inSpan = false;

  for (let col = 0; col < art.length; col++) {
    // Check if we are leaving the current span
    if (inSpan && spanIdx < rowSpans.length) {
      const cur = rowSpans[spanIdx];
      if (col >= cur.col + cur.len) {
        result += theme.reset;
        inSpan = false;
        spanIdx++;
      }
    }

    // Check if we are entering a new span
    while (spanIdx < rowSpans.length && !inSpan) {
      const next = rowSpans[spanIdx];
      if (col >= next.col && col < next.col + next.len) {
        result += colorForRole(theme, next.role);
        inSpan = true;
        break;
      } else if (col < next.col) {
        // Haven't reached this span yet
        break;
      } else {
        // Already past this span (col >= next.col + next.len), skip it
        spanIdx++;
      }
    }

    result += art[col];
  }

  // Close any still-open span
  if (inSpan) {
    result += theme.reset;
  }

  return result;
}

// ── FaceRenderer ────────────────────────────────────────────────────

const MIN_RENDER_INTERVAL_MS = 33; // ~30fps

export class FaceRenderer {
  private face: FaceDefinition;
  private theme: ThemeColors;
  private currentState: FaceState = 'idle';
  private currentFrameIndex = 0;
  private animationTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRenderTime = 0;
  private deferredRenderTimer: ReturnType<typeof setTimeout> | null = null;
  private stdoutDraining = true;

  constructor(face: FaceDefinition, theme: ThemeColors) {
    this.face = face;
    this.theme = theme;
    process.stdout.on('drain', () => { this.stdoutDraining = true; });
  }

  /**
   * Set the current face state.
   * Starts a timeout-based animation cycle with phases:
   *   Forward → Reverse (if config.reverse) → Gap → repeat
   * Single-frame expressions render once with no timer.
   */
  setState(state: FaceState): void {
    log(`setState(${state})`);
    // Clear any running animation
    if (this.animationTimer !== null) {
      clearTimeout(this.animationTimer);
      this.animationTimer = null;
    }
    if (this.deferredRenderTimer !== null) {
      clearTimeout(this.deferredRenderTimer);
      this.deferredRenderTimer = null;
    }

    this.currentState = state;
    this.currentFrameIndex = 0;

    const expression = this.face.expressions[state] as Expression | undefined;
    if (!expression) {
      log(`setState: no expression for "${state}"`);
      return;
    }

    log(`setState: ${expression.frames.length} frames, loopDuration=${expression.config.loopDuration}, reverse=${expression.config.reverse}, gap=${expression.config.gap}`);

    if (expression.frames.length > 1) {
      this.render();
      this.startCycle(expression);
    } else {
      this.render();
    }
  }

  /**
   * Start a full animation cycle: forward → reverse → gap → repeat
   */
  private startCycle(expression: Expression): void {
    const config = expression.config;
    const frameCount = expression.frames.length;
    const frameDuration = config.loopDuration / frameCount;

    log(`startCycle: frameCount=${frameCount}, frameDuration=${frameDuration.toFixed(1)}ms, reverse=${config.reverse}, gap=${config.gap}`);

    // Play frames forward: 0 → N-1
    this.playSequence(expression, 0, frameCount - 1, 1, frameDuration, () => {
      log(`forward sequence done`);
      if (config.reverse) {
        log(`starting reverse sequence: ${frameCount - 1} → 0`);
        // Play frames in reverse: N-1 → 0
        this.playSequence(expression, frameCount - 1, 0, -1, frameDuration, () => {
          log(`reverse sequence done, gap=${config.gap}ms`);
          // Gap pause then restart cycle
          if (config.gap > 0) {
            this.animationTimer = setTimeout(() => {
              this.startCycle(expression);
            }, config.gap);
          } else {
            this.animationTimer = setTimeout(() => this.startCycle(expression), 0);
          }
        });
      } else {
        // No reverse — gap then restart
        if (config.gap > 0) {
          this.animationTimer = setTimeout(() => {
            this.startCycle(expression);
          }, config.gap);
        } else {
          this.animationTimer = setTimeout(() => this.startCycle(expression), 0);
        }
      }
    });
  }

  /**
   * Play frames from `start` to `end` (inclusive) stepping by `step`,
   * waiting `frameDuration` ms between each frame. Calls `onDone` when complete.
   */
  private playSequence(
    expression: Expression,
    start: number,
    end: number,
    step: number,
    frameDuration: number,
    onDone: () => void,
  ): void {
    let current = start + step; // First frame was already rendered
    log(`playSequence: start=${start}, end=${end}, step=${step}, frameDuration=${frameDuration.toFixed(1)}ms, first tick current=${current}`);
    const tick = (): void => {
      if ((step > 0 && current > end) || (step < 0 && current < end)) {
        log(`playSequence done (current=${current} past end=${end})`);
        onDone();
        return;
      }
      this.currentFrameIndex = current;
      log(`tick: frame=${current}, scheduling next in ${frameDuration.toFixed(1)}ms`);
      this.render();
      current += step;
      this.animationTimer = setTimeout(tick, frameDuration);
    };
    this.animationTimer = setTimeout(tick, frameDuration);
  }

  /**
   * Throttle wrapper: ensures renders happen at most ~30fps.
   * Schedules a deferred render so the latest frame is never lost.
   */
  render(): void {
    const now = Date.now();
    const elapsed = now - this.lastRenderTime;

    if (elapsed < MIN_RENDER_INTERVAL_MS) {
      log(`render: THROTTLED (elapsed=${elapsed}ms < ${MIN_RENDER_INTERVAL_MS}ms), frame=${this.currentFrameIndex}, deferred=${this.deferredRenderTimer !== null ? 'already pending' : 'scheduling'}`);
      // Too soon — schedule a deferred render if not already pending
      if (this.deferredRenderTimer === null) {
        this.deferredRenderTimer = setTimeout(() => {
          this.deferredRenderTimer = null;
          this.renderNow();
        }, MIN_RENDER_INTERVAL_MS - elapsed);
      }
      return;
    }

    // Enough time has passed — render immediately
    if (this.deferredRenderTimer !== null) {
      clearTimeout(this.deferredRenderTimer);
      this.deferredRenderTimer = null;
    }
    this.renderNow();
  }

  /**
   * Render the current frame to the terminal, centered both
   * horizontally and vertically. Owns the entire terminal.
   */
  private renderNow(): void {
    if (!this.stdoutDraining) {
      log(`renderNow: SKIPPED (stdout not draining), frame=${this.currentFrameIndex}`);
      return;
    }

    const expression = this.face.expressions[this.currentState] as
      | Expression
      | undefined;
    if (!expression) {
      return;
    }

    const frame: Frame = expression.frames[this.currentFrameIndex];
    if (!frame) {
      return;
    }

    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    const hOffset = Math.max(0, Math.floor((cols - this.face.width) / 2));
    const vOffset = Math.max(0, Math.floor((rows - this.face.height - 1) / 2));
    const pad = ' '.repeat(hOffset);

    const allSpans = frame.colors ?? [];

    let out = '';
    // Hide cursor
    out += '\x1b[?25l';
    // Clear screen
    out += '\x1b[2J';

    for (let r = 0; r < frame.art.length; r++) {
      // Move cursor to vertically centered row (1-indexed)
      out += `\x1b[${vOffset + r + 1};1H`;
      // Build colored row
      const colored = renderRow(frame.art[r], allSpans, r, this.theme);
      out += pad + colored;
    }

    // Status text below the face (dimmed)
    const statusRow = vOffset + frame.art.length + 1;
    const statusText = this.currentState;
    const statusPad = Math.max(0, Math.floor((cols - statusText.length) / 2));
    out += `\x1b[${statusRow};1H`;
    out += ' '.repeat(statusPad) + '\x1b[2m' + statusText + '\x1b[0m';

    this.stdoutDraining = process.stdout.write(out);
    this.lastRenderTime = Date.now();
    log(`renderNow: WROTE frame=${this.currentFrameIndex}, draining=${this.stdoutDraining}, outLen=${out.length}`);
  }

  /**
   * Show a centered message (e.g. disconnected notice).
   */
  showMessage(msg: string): void {
    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    const hOffset = Math.max(0, Math.floor((cols - msg.length) / 2));
    const vOffset = Math.max(0, Math.floor(rows / 2));

    let out = '\x1b[?25l\x1b[2J';
    out += `\x1b[${vOffset};1H`;
    out += ' '.repeat(hOffset) + '\x1b[2m' + msg + '\x1b[0m';
    process.stdout.write(out);
  }

  /**
   * Stop animation timer and clean up.
   */
  destroy(): void {
    if (this.animationTimer !== null) {
      clearTimeout(this.animationTimer);
      this.animationTimer = null;
    }
    if (this.deferredRenderTimer !== null) {
      clearTimeout(this.deferredRenderTimer);
      this.deferredRenderTimer = null;
    }
  }
}
