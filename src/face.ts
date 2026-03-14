import { FaceDefinition, FaceState, Frame, ColorSpan, Expression } from './types.js';
import { ThemeColors } from './types.js';
import { colorForRole } from './theme.js';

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

export class FaceRenderer {
  private face: FaceDefinition;
  private theme: ThemeColors;
  private currentState: FaceState = 'idle';
  private currentFrameIndex = 0;
  private animationTimer: ReturnType<typeof setInterval> | null = null;

  constructor(face: FaceDefinition, theme: ThemeColors) {
    this.face = face;
    this.theme = theme;
  }

  /**
   * Set the current face state.
   * Starts an animation interval if the expression has multiple frames;
   * otherwise renders a single frame immediately.
   */
  setState(state: FaceState): void {
    // Clear any running animation
    if (this.animationTimer !== null) {
      clearInterval(this.animationTimer);
      this.animationTimer = null;
    }

    this.currentState = state;
    this.currentFrameIndex = 0;

    let expression = this.face.expressions[state] as Expression | undefined;
    if (!expression) {
      // Fall back to idle expression for states without custom art
      expression = this.face.expressions['idle'] as Expression | undefined;
      if (!expression) {
        return;
      }
    }

    if (expression.frames.length > 1) {
      const duration = expression.frameDuration ?? 300;
      this.render();
      this.animationTimer = setInterval(() => {
        this.currentFrameIndex =
          (this.currentFrameIndex + 1) % expression.frames.length;
        this.render();
      }, duration);
    } else {
      this.render();
    }
  }

  /**
   * Render the current frame to the terminal, centered both
   * horizontally and vertically. Owns the entire terminal.
   */
  render(): void {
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

    process.stdout.write(out);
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
      clearInterval(this.animationTimer);
      this.animationTimer = null;
    }
  }
}
