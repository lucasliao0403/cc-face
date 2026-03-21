import { FaceDefinition, FaceState, Frame, ColorSpan, Expression, AnimationConfig } from './types.js';
import { ThemeColors } from './types.js';
import { colorForRole } from './theme.js';

// ── Helper ──────────────────────────────────────────────────────────

/**
 * Render a single art row with ANSI color spans applied.
 * Accepts pre-sorted spans for this specific row only.
 */
export function renderRow(
  art: string,
  rowSpans: ColorSpan[],
  theme: ThemeColors,
): string {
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
        break;
      } else {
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

// ── Span cache ──────────────────────────────────────────────────────

const spanCacheKey = Symbol('spansByRow');

function getSpansByRow(frame: Frame): Map<number, ColorSpan[]> {
  const cached = (frame as any)[spanCacheKey];
  if (cached) return cached;

  const map = new Map<number, ColorSpan[]>();
  for (const span of frame.colors ?? []) {
    let arr = map.get(span.row);
    if (!arr) {
      arr = [];
      map.set(span.row, arr);
    }
    arr.push(span);
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => a.col - b.col);
  }
  (frame as any)[spanCacheKey] = map;
  return map;
}

const EMPTY_SPANS: ColorSpan[] = [];

// ── ANSI constants ──────────────────────────────────────────────────

const HIDE_CURSOR = '\x1b[?25l';
const CLEAR_SCREEN = '\x1b[2J';
const DIM_ON = '\x1b[2m';
const DIM_OFF = '\x1b[0m';

// ── FaceRenderer ────────────────────────────────────────────────────

// 12fps is plenty for ASCII art — human eyes can't distinguish individual
// ASCII frames above ~15fps. This keeps throughput under ~85KB/sec even
// for large (54-row) faces, vs ~210KB/sec at 30fps.
const MIN_RENDER_INTERVAL_MS = 83; // ~12fps cap

export class FaceRenderer {
  private face: FaceDefinition;
  private theme: ThemeColors;
  private currentState: FaceState = 'idle';
  private currentFrameIndex = 0;

  // Animation — self-throttling setTimeout with time-based frame selection.
  // Unlike setInterval, setTimeout naturally adapts: if a frame write blocks
  // (terminal can't keep up), the next tick is delayed, preventing the
  // unbounded callback queue buildup that caused progressive lag.
  private animationTimer: ReturnType<typeof setTimeout> | null = null;
  private animationStartTime = 0;
  private animCycleDuration = 0;
  private animForwardDuration = 0;
  private animFrameDuration = 0;
  private animFrameCount = 0;
  private animHasReverse = false;
  private animTickMs = MIN_RENDER_INTERVAL_MS;

  // Render state
  private stdoutDraining = true;
  private hasRenderedOnce = false;
  private lastRenderedState: FaceState | null = null;
  private lastRenderedFrame = -1;

  // Pre-rendered frame cache — avoids all per-frame string allocation.
  // Frames are clipped to the visible terminal area.
  private frameCache: Map<string, string[]> = new Map();
  private clearScreenFrame = '';
  private cachedCols = 0;
  private cachedRows = 0;

  constructor(face: FaceDefinition, theme: ThemeColors) {
    this.face = face;
    this.theme = theme;
    process.stdout.on('drain', () => {
      this.stdoutDraining = true;
    });
    this.rebuildFrameCache();
  }

  // ── Pre-render all frames ───────────────────────────────────────

  private rebuildFrameCache(): void {
    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    this.cachedCols = cols;
    this.cachedRows = rows;
    this.frameCache.clear();

    const hOffset = Math.max(0, Math.floor((cols - this.face.width) / 2));
    const vOffset = Math.max(0, Math.floor((rows - this.face.height - 1) / 2));
    const pad = ' '.repeat(hOffset);
    // Clip art to terminal width — don't write beyond terminal columns
    const visibleArtWidth = Math.min(this.face.width, cols - hOffset);
    const trailingPad = ' '.repeat(Math.max(0, cols - hOffset - visibleArtWidth));

    // Pre-build clear screen frame (used only on first render)
    this.clearScreenFrame = HIDE_CURSOR + CLEAR_SCREEN;

    // Determine visible row range — skip rows outside terminal
    const maxVisibleRows = Math.max(0, rows - 1); // reserve 1 row for status

    for (const [stateName, expression] of Object.entries(this.face.expressions)) {
      const expr = expression as Expression;
      const rendered: string[] = [];

      // Status line row — clamp to last terminal row
      const statusRow = Math.min(vOffset + expr.frames[0].art.length + 1, rows);
      const statusPad = Math.max(0, Math.floor((cols - stateName.length) / 2));
      const statusTrail = ' '.repeat(Math.max(0, cols - statusPad - stateName.length));
      const statusLine = `\x1b[${statusRow};1H${' '.repeat(statusPad)}${DIM_ON}${stateName}${DIM_OFF}${statusTrail}`;

      for (const frame of expr.frames) {
        const spansByRow = getSpansByRow(frame);
        let out = HIDE_CURSOR;

        for (let r = 0; r < frame.art.length; r++) {
          const screenRow = vOffset + r + 1;
          // Clip: skip rows that fall outside the terminal
          if (screenRow < 1 || screenRow > maxVisibleRows) continue;

          out += `\x1b[${screenRow};1H`;
          const rowSpans = spansByRow.get(r) ?? EMPTY_SPANS;
          // Clip art to visible width
          const artRow = visibleArtWidth < frame.art[r].length
            ? frame.art[r].slice(0, visibleArtWidth)
            : frame.art[r];
          const colored = renderRow(artRow, rowSpans, this.theme);
          out += pad + colored + trailingPad;
        }

        out += statusLine;
        rendered.push(out);
      }

      this.frameCache.set(stateName, rendered);
    }
  }

  // ── Public API ──────────────────────────────────────────────────

  setState(state: FaceState): void {
    // Skip if already animating this state
    if (state === this.currentState && this.animationTimer !== null) return;

    this.stopAnimation();
    this.currentState = state;
    this.currentFrameIndex = 0;

    const expression = this.face.expressions[state] as Expression | undefined;
    if (!expression) return;

    // Render first frame immediately
    this.renderNow();

    if (expression.frames.length > 1) {
      this.startAnimation(expression);
    }
  }

  /**
   * Force a re-render (e.g. on terminal resize).
   */
  invalidateCache(): void {
    this.rebuildFrameCache();
    this.lastRenderedState = null;
    this.lastRenderedFrame = -1;
    this.renderNow();
  }

  /**
   * Show a centered message (e.g. disconnected notice).
   */
  showMessage(msg: string): void {
    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    const hOffset = Math.max(0, Math.floor((cols - msg.length) / 2));
    const vOffset = Math.max(0, Math.floor(rows / 2));

    let out = HIDE_CURSOR + CLEAR_SCREEN;
    out += `\x1b[${vOffset};1H`;
    out += ' '.repeat(hOffset) + DIM_ON + msg + DIM_OFF;
    process.stdout.write(out);
  }

  destroy(): void {
    this.stopAnimation();
  }

  // ── Animation ───────────────────────────────────────────────────

  private startAnimation(expression: Expression): void {
    const config = expression.config;
    const frameCount = expression.frames.length;
    const frameDuration = config.loopDuration / frameCount;

    // Compute total cycle duration
    const forwardDuration = config.loopDuration;
    const reverseDuration = config.reverse ? config.loopDuration : 0;
    const cycleDuration = forwardDuration + reverseDuration + config.gap;

    // Store animation params (avoids closure captures)
    this.animFrameCount = frameCount;
    this.animFrameDuration = frameDuration;
    this.animForwardDuration = forwardDuration;
    this.animCycleDuration = cycleDuration;
    this.animHasReverse = config.reverse;
    this.animationStartTime = Date.now();
    this.animTickMs = Math.max(Math.round(frameDuration), MIN_RENDER_INTERVAL_MS);

    this.scheduleNextTick();
  }

  /**
   * Self-throttling animation loop using setTimeout.
   * Each tick schedules the NEXT tick only after completing, so if a
   * stdout.write blocks (terminal slow), ticks naturally spread out
   * instead of piling up in the callback queue.
   */
  private scheduleNextTick(): void {
    this.animationTimer = setTimeout(() => this.animationTick(), this.animTickMs);
  }

  private animationTick(): void {
    // Timer reference is consumed — mark null so stopAnimation() is idempotent
    this.animationTimer = null;

    const elapsed = Date.now() - this.animationStartTime;
    const cyclePos = elapsed % this.animCycleDuration;

    let newFrame: number;
    if (cyclePos < this.animForwardDuration) {
      // Forward phase
      newFrame = Math.min(
        Math.floor(cyclePos / this.animFrameDuration),
        this.animFrameCount - 1,
      );
    } else if (this.animHasReverse && cyclePos < this.animForwardDuration * 2) {
      // Reverse phase
      const revPos = cyclePos - this.animForwardDuration;
      newFrame = Math.max(
        this.animFrameCount - 1 - Math.floor(revPos / this.animFrameDuration),
        0,
      );
    } else {
      // Gap phase — hold first frame
      newFrame = 0;
    }

    if (newFrame !== this.currentFrameIndex) {
      this.currentFrameIndex = newFrame;
      this.renderNow();
    }

    // Schedule next tick AFTER this one completes (self-throttling)
    this.scheduleNextTick();
  }

  private stopAnimation(): void {
    if (this.animationTimer !== null) {
      clearTimeout(this.animationTimer);
      this.animationTimer = null;
    }
  }

  // ── Rendering ───────────────────────────────────────────────────

  private renderNow(): void {
    if (!this.stdoutDraining) return;

    // Rebuild cache on terminal resize
    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    if (cols !== this.cachedCols || rows !== this.cachedRows) {
      this.rebuildFrameCache();
    }

    // Skip if same frame already rendered
    if (
      this.lastRenderedState === this.currentState &&
      this.lastRenderedFrame === this.currentFrameIndex
    ) {
      return;
    }

    const frames = this.frameCache.get(this.currentState);
    if (!frames) return;
    const output = frames[this.currentFrameIndex];
    if (!output) return;

    // Clear screen only on very first render
    if (!this.hasRenderedOnce) {
      this.stdoutDraining = process.stdout.write(this.clearScreenFrame + output);
      this.hasRenderedOnce = true;
    } else {
      this.stdoutDraining = process.stdout.write(output);
    }

    this.lastRenderedState = this.currentState;
    this.lastRenderedFrame = this.currentFrameIndex;
  }
}
