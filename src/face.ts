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
const CURSOR_HOME = '\x1b[H';
const CLEAR_SCREEN = '\x1b[2J';
const DIM_ON = '\x1b[2m';
const DIM_OFF = '\x1b[0m';

// ── FaceRenderer ────────────────────────────────────────────────────

const MIN_RENDER_INTERVAL_MS = 83; // ~12fps cap

export class FaceRenderer {
  private face: FaceDefinition;
  private theme: ThemeColors;
  private currentState: FaceState = 'idle';
  private currentFrameIndex = 0;

  // Animation — self-throttling setTimeout with time-based frame selection.
  private animationTimer: ReturnType<typeof setTimeout> | null = null;
  private cycleStartTime = 0;
  private animCycleDuration = 0;
  private animForwardDuration = 0;
  private animFrameDuration = 0;
  private animFrameCount = 0;
  private animHasReverse = false;
  private animGapMin = 0;
  private animGapMax = 0;
  private animTickMs = MIN_RENDER_INTERVAL_MS;

  // Render state
  private stdoutDraining = true;
  private hasRenderedOnce = false;
  private lastRenderedState: FaceState | null = null;
  private lastRenderedFrame = -1;

  // Pre-rendered frame cache stored as Buffers — avoids per-write UTF-8 encoding.
  // Uses cursor-home + sequential rows instead of per-row cursor positioning,
  // cutting ANSI escape sequences from ~40 per frame to 3.
  private frameCache: Map<string, Buffer[]> = new Map();
  private clearScreenBuf = Buffer.alloc(0);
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
  //
  // Strategy: instead of 40 individual \x1b[row;1H cursor-position escapes
  // per frame (expensive for terminal to parse), we use:
  //   \x1b[?25l  — hide cursor (1 escape)
  //   \x1b[H     — cursor home (1 escape)
  //   row\r\n    — sequential rows with carriage-return + newline
  //   \x1b[2m    — dim for status (1 escape)
  //
  // This cuts terminal escape parsing from ~40 per frame to ~3.
  // Empty lines pad for vertical centering. Rows are clipped to terminal size.

  private rebuildFrameCache(): void {
    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    this.cachedCols = cols;
    this.cachedRows = rows;
    this.frameCache.clear();

    const hOffset = Math.max(0, Math.floor((cols - this.face.width) / 2));
    const vOffset = Math.max(0, Math.floor((rows - this.face.height - 1) / 2));
    const pad = ' '.repeat(hOffset);
    const visibleArtWidth = Math.min(this.face.width, cols - hOffset);
    const trailingPad = ' '.repeat(Math.max(0, cols - hOffset - visibleArtWidth));
    const emptyLine = ' '.repeat(cols);

    this.clearScreenBuf = Buffer.from(HIDE_CURSOR + CLEAR_SCREEN);

    // How many art rows fit on screen (reserve 1 for status)
    const maxArtRows = Math.max(0, rows - vOffset - 1);

    for (const [stateName, expression] of Object.entries(this.face.expressions)) {
      const expr = expression as Expression;
      const rendered: Buffer[] = [];

      // Status line content
      const statusPad = Math.max(0, Math.floor((cols - stateName.length) / 2));
      const statusTrail = ' '.repeat(Math.max(0, cols - statusPad - stateName.length));
      const statusContent = ' '.repeat(statusPad) + DIM_ON + stateName + DIM_OFF + statusTrail;

      for (const frame of expr.frames) {
        const spansByRow = getSpansByRow(frame);
        const lines: string[] = [];

        // Start with hide cursor + cursor home
        lines.push(HIDE_CURSOR + CURSOR_HOME);

        // Top padding (empty lines for vertical centering)
        for (let i = 0; i < vOffset; i++) {
          lines.push(emptyLine);
        }

        // Art rows (clipped to visible area)
        const artRowCount = Math.min(frame.art.length, maxArtRows);
        for (let r = 0; r < artRowCount; r++) {
          const artRow = visibleArtWidth < frame.art[r].length
            ? frame.art[r].slice(0, visibleArtWidth)
            : frame.art[r];
          const rowSpans = spansByRow.get(r) ?? EMPTY_SPANS;
          const colored = renderRow(artRow, rowSpans, this.theme);
          lines.push(pad + colored + trailingPad);
        }

        // Status line
        lines.push(statusContent);

        // Bottom padding (fill rest of screen to overwrite stale content)
        const usedRows = vOffset + artRowCount + 1;
        for (let i = usedRows; i < rows; i++) {
          lines.push(emptyLine);
        }

        // Join with \r\n and encode to Buffer once
        rendered.push(Buffer.from(lines.join('\r\n')));
      }

      this.frameCache.set(stateName, rendered);
    }
  }

  // ── Public API ──────────────────────────────────────────────────

  setState(state: FaceState): void {
    if (state === this.currentState && this.animationTimer !== null) return;

    this.stopAnimation();
    this.currentState = state;
    this.currentFrameIndex = 0;

    const expression = this.face.expressions[state] as Expression | undefined;
    if (!expression) return;

    this.renderNow();

    if (expression.frames.length > 1) {
      this.startAnimation(expression);
    }
  }

  invalidateCache(): void {
    this.rebuildFrameCache();
    this.lastRenderedState = null;
    this.lastRenderedFrame = -1;
    this.renderNow();
  }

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

    const forwardDuration = config.loopDuration;
    const reverseDuration = config.reverse ? config.loopDuration : 0;

    this.animFrameCount = frameCount;
    this.animFrameDuration = frameDuration;
    this.animForwardDuration = forwardDuration;
    this.animHasReverse = config.reverse;
    this.animGapMin = config.gapMin ?? config.gap;
    this.animGapMax = config.gapMax ?? config.gap;
    this.animTickMs = Math.max(Math.round(frameDuration), MIN_RENDER_INTERVAL_MS);

    this.startNewCycle();
    this.scheduleNextTick();
  }

  private startNewCycle(): void {
    this.cycleStartTime = Date.now();
    const gap = this.animGapMin + Math.random() * (this.animGapMax - this.animGapMin);
    const reverseDuration = this.animHasReverse ? this.animForwardDuration : 0;
    this.animCycleDuration = this.animForwardDuration + reverseDuration + gap;
  }

  private scheduleNextTick(): void {
    this.animationTimer = setTimeout(() => this.animationTick(), this.animTickMs);
  }

  private animationTick(): void {
    this.animationTimer = null;

    const elapsed = Date.now() - this.cycleStartTime;

    // If we've passed the end of this cycle, start a new one with a fresh random gap
    if (elapsed >= this.animCycleDuration) {
      this.startNewCycle();
    }

    const cyclePos = Date.now() - this.cycleStartTime;

    let newFrame: number;
    if (cyclePos < this.animForwardDuration) {
      newFrame = Math.min(
        Math.floor(cyclePos / this.animFrameDuration),
        this.animFrameCount - 1,
      );
    } else if (this.animHasReverse && cyclePos < this.animForwardDuration * 2) {
      const revPos = cyclePos - this.animForwardDuration;
      newFrame = Math.max(
        this.animFrameCount - 1 - Math.floor(revPos / this.animFrameDuration),
        0,
      );
    } else {
      newFrame = 0;
    }

    if (newFrame !== this.currentFrameIndex) {
      this.currentFrameIndex = newFrame;
      this.renderNow();
    }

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

    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    if (cols !== this.cachedCols || rows !== this.cachedRows) {
      this.rebuildFrameCache();
    }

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

    if (!this.hasRenderedOnce) {
      this.stdoutDraining = process.stdout.write(Buffer.concat([this.clearScreenBuf, output]));
      this.hasRenderedOnce = true;
    } else {
      this.stdoutDraining = process.stdout.write(output);
    }

    this.lastRenderedState = this.currentState;
    this.lastRenderedFrame = this.currentFrameIndex;
  }
}
