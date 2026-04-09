import { FaceDefinition, FaceState, Frame, ColorSpan, Expression, AnimationConfig, ColorRole, ThemeColors, GenieTarget } from './types.js';
import { colorForRole } from './theme.js';
import { config } from './config.js';
import { hasDecodedFrames, buildFace } from './loader.js';
import { computeGenieFrame, computeReverseGenieFrame } from './genie.js';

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
const SHOW_CURSOR = '\x1b[?25h';
const CURSOR_HOME = '\x1b[H';
const CLEAR_SCREEN = '\x1b[2J';
const DIM_ON = '\x1b[2m';
const DIM_OFF = '\x1b[0m';
const ALT_SCREEN_ON = '\x1b[?1049h';
const ALT_SCREEN_OFF = '\x1b[?1049l';

// ── FaceRenderer ────────────────────────────────────────────────────

const {
  minRenderIntervalMs: MIN_RENDER_INTERVAL_MS,
  transitionDurationMs: TRANSITION_DURATION_MS,
  transitionTickMs: TRANSITION_TICK_MS,
  sigmoidSteepness: SIGMOID_STEEPNESS,
} = config;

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
  private animLoopStart = 0;
  private animInIntro = false;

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

  // Transition state — per-character flip with sigmoid-distributed timing.
  private transitioning = false;
  private transitionTimer: ReturnType<typeof setTimeout> | null = null;
  private transitionStartTime = 0;
  private transitionFlipTimes: Float32Array | null = null;
  private transitionOldArt: string[] = [];
  private transitionNewArt: string[] = [];
  private transitionOldRoles: (ColorRole | null)[][] = [];
  private transitionNewRoles: (ColorRole | null)[][] = [];
  private transitionNewState: FaceState = 'idle';

  // Whether the face is currently visible (alt screen active).
  private visible = false;

  // Genie animation state.
  private genieTimer: ReturnType<typeof setTimeout> | null = null;
  private genieInProgress = false;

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

    // Regenerate ASCII art at current terminal size if dynamic generation is available
    if (hasDecodedFrames()) {
      this.face = buildFace(cols, rows);
    }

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
        // -1 because the escape-sequence element at lines[0] also produces a \r\n
        const usedRows = vOffset + artRowCount + 1;
        for (let i = usedRows; i < rows - 1; i++) {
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
    // When not visible, just track the state silently — no rendering, no animations.
    if (!this.visible) {
      this.currentState = state;
      this.currentFrameIndex = 0;
      return;
    }

    if (state === this.currentState && !this.transitioning && this.animationTimer !== null) return;

    // Capture where we're transitioning *from* before clearing state.
    const fromState = this.transitioning ? this.transitionNewState : this.currentState;
    const fromFrameIdx = this.transitioning ? 0 : this.currentFrameIndex;

    this.stopAnimation();
    this.stopTransition();

    this.currentState = state;

    const expression = this.face.expressions[state] as Expression | undefined;
    if (!expression) return;

    // Determine start frame: skip intro when entering thinking from non-idle/listening
    const loopStart = expression.config.loopStart ?? 0;
    const playIntro = (fromState === 'idle' || fromState === 'listening');
    const startFrame = (loopStart > 0 && !playIntro) ? loopStart : 0;
    this.currentFrameIndex = startFrame;

    // If we've already rendered and the state actually changed, transition.
    if (this.hasRenderedOnce && fromState !== state) {
      const fromExpr = this.face.expressions[fromState] as Expression | undefined;
      if (fromExpr) {
        const oldFrame = fromExpr.frames[fromFrameIdx] ?? fromExpr.frames[0];
        const newFrame = expression.frames[startFrame];
        this.beginTransition(oldFrame, newFrame, state);
        return;
      }
    }

    // First render or missing old expression — hard cut.
    this.renderNow();
    if (expression.frames.length > 1) {
      this.startAnimation(expression);
    }
  }

  invalidateCache(): void {
    this.stopTransition();
    this.stopGenie();
    this.rebuildFrameCache();
    this.lastRenderedState = null;
    this.lastRenderedFrame = -1;
    if (this.visible && !this.genieInProgress) {
      this.renderNow();
    }
  }

  /** Enter alt screen and render the face with genie-in animation. */
  show(): void {
    if (this.visible) return;
    this.visible = true;
    process.stdout.write(ALT_SCREEN_ON + HIDE_CURSOR + CLEAR_SCREEN);
    this.rebuildFrameCache();
    this.lastRenderedState = null;
    this.lastRenderedFrame = -1;
    this.hasRenderedOnce = false;

    this.playGenie('in', () => {
      this.renderNow();
      this.hasRenderedOnce = true;
      const expr = this.face.expressions[this.currentState] as Expression | undefined;
      if (expr && expr.frames.length > 1) {
        this.startAnimation(expr);
      }
    });
  }

  /**
   * Play genie-out animation, then leave alt screen.
   * PTY data should stay buffered until onComplete fires.
   */
  hide(onComplete?: () => void): void {
    if (!this.visible) {
      onComplete?.();
      return;
    }
    this.stopGenie();
    this.stopAnimation();
    this.stopTransition();

    this.playGenie('out', () => {
      this.visible = false;
      process.stdout.write(ALT_SCREEN_OFF + SHOW_CURSOR);
      onComplete?.();
    });
  }

  /** Whether the face is currently visible on alt screen. */
  isVisible(): boolean {
    return this.visible;
  }

  destroy(): void {
    this.stopAnimation();
    this.stopTransition();
    this.stopGenie();
    if (this.visible) {
      this.visible = false;
      process.stdout.write(ALT_SCREEN_OFF + SHOW_CURSOR);
    }
  }

  // ── Genie animation ────────────────────────────────────────────

  private playGenie(direction: 'in' | 'out', onComplete: () => void): void {
    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;

    // Get face art for the genie source
    const expr = this.face.expressions[this.currentState] as Expression | undefined;
    const frame = expr?.frames[this.currentFrameIndex] ?? expr?.frames[0];
    if (!frame) {
      onComplete();
      return;
    }

    const sourceArt = frame.art;
    const artOffsetX = Math.max(0, Math.floor((cols - this.face.width) / 2));
    const artOffsetY = Math.max(0, Math.floor((rows - this.face.height - 1) / 2));
    const target: GenieTarget = { col: cols - 1, row: rows - 1 };

    const { genieDurationMs, genieTickMs } = config;
    const startTime = Date.now();
    this.genieInProgress = true;

    const tick = (): void => {
      const elapsed = Date.now() - startTime;
      const t = Math.min(elapsed / genieDurationMs, 1);

      const computeFn = direction === 'out' ? computeGenieFrame : computeReverseGenieFrame;
      const { buffer } = computeFn(sourceArt, t, target, artOffsetX, artOffsetY, cols, rows);

      const lines = [HIDE_CURSOR + CURSOR_HOME, ...buffer];
      process.stdout.write(Buffer.from(lines.join('\r\n')));

      if (t >= 1) {
        this.genieTimer = null;
        this.genieInProgress = false;
        onComplete();
        return;
      }

      this.genieTimer = setTimeout(tick, genieTickMs);
    };

    tick();
  }

  private stopGenie(): void {
    if (this.genieTimer !== null) {
      clearTimeout(this.genieTimer);
      this.genieTimer = null;
    }
    this.genieInProgress = false;
  }

  // ── Transition ─────────────────────────────────────────────────

  private buildRoleGrid(frame: Frame, artRows: number, artCols: number): (ColorRole | null)[][] {
    const spansByRow = getSpansByRow(frame);
    const grid: (ColorRole | null)[][] = [];
    for (let r = 0; r < artRows; r++) {
      const row: (ColorRole | null)[] = new Array(artCols).fill(null);
      const spans = spansByRow.get(r) ?? EMPTY_SPANS;
      for (const span of spans) {
        const end = Math.min(span.col + span.len, artCols);
        for (let c = span.col; c < end; c++) {
          row[c] = span.role;
        }
      }
      grid.push(row);
    }
    return grid;
  }

  private generateFlipTimes(totalPositions: number, duration: number): Float32Array {
    const times = new Float32Array(totalPositions);
    const scale = duration / SIGMOID_STEEPNESS;
    const half = duration / 2;
    for (let i = 0; i < totalPositions; i++) {
      // Uniform random in (0,1), clamped away from extremes to avoid ±Infinity
      const u = 0.001 + Math.random() * 0.998;
      // Logistic quantile — maps uniform distribution to sigmoid-shaped timing
      times[i] = Math.max(0, Math.min(duration, half + scale * Math.log(u / (1 - u))));
    }
    return times;
  }

  private beginTransition(oldFrame: Frame, newFrame: Frame, toState: FaceState): void {
    const artRows = Math.max(oldFrame.art.length, newFrame.art.length);
    const artCols = this.face.width;

    this.transitionOldArt = oldFrame.art;
    this.transitionNewArt = newFrame.art;
    this.transitionOldRoles = this.buildRoleGrid(oldFrame, artRows, artCols);
    this.transitionNewRoles = this.buildRoleGrid(newFrame, artRows, artCols);
    this.transitionNewState = toState;
    this.transitionFlipTimes = this.generateFlipTimes(artRows * artCols, TRANSITION_DURATION_MS);
    this.transitionStartTime = Date.now();
    this.transitioning = true;

    // Invalidate so renderNow works after transition finishes
    this.lastRenderedState = null;
    this.lastRenderedFrame = -1;

    this.renderTransitionFrame();
    this.scheduleTransitionTick();
  }

  private scheduleTransitionTick(): void {
    this.transitionTimer = setTimeout(() => this.transitionTick(), TRANSITION_TICK_MS);
  }

  private transitionTick(): void {
    this.transitionTimer = null;
    if (!this.transitioning) return;

    if (Date.now() - this.transitionStartTime >= TRANSITION_DURATION_MS) {
      this.finishTransition();
      return;
    }

    this.renderTransitionFrame();
    this.scheduleTransitionTick();
  }

  private finishTransition(): void {
    this.transitioning = false;
    this.transitionFlipTimes = null;
    this.lastRenderedState = null;
    this.lastRenderedFrame = -1;
    this.renderNow();

    const expression = this.face.expressions[this.currentState] as Expression | undefined;
    if (expression && expression.frames.length > 1) {
      this.startAnimation(expression);
    }
  }

  private stopTransition(): void {
    this.transitioning = false;
    if (this.transitionTimer !== null) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
    this.transitionFlipTimes = null;
    // Release transition art/role arrays to free memory immediately
    this.transitionOldArt = [];
    this.transitionNewArt = [];
    this.transitionOldRoles = [];
    this.transitionNewRoles = [];
  }

  private renderTransitionFrame(): void {
    if (!this.visible || !this.stdoutDraining) return;

    const cols = process.stdout.columns ?? 80;
    const rows = process.stdout.rows ?? 24;
    if (cols !== this.cachedCols || rows !== this.cachedRows) {
      // Terminal resized mid-transition — snap to new state.
      this.finishTransition();
      return;
    }

    const elapsed = Date.now() - this.transitionStartTime;
    const flipTimes = this.transitionFlipTimes!;
    const faceWidth = this.face.width;

    const hOffset = Math.max(0, Math.floor((cols - faceWidth) / 2));
    const vOffset = Math.max(0, Math.floor((rows - this.face.height - 1) / 2));
    const pad = ' '.repeat(hOffset);
    const visibleArtWidth = Math.min(faceWidth, cols - hOffset);
    const trailingPad = ' '.repeat(Math.max(0, cols - hOffset - visibleArtWidth));
    const emptyLine = ' '.repeat(cols);
    const maxArtRows = Math.max(0, rows - vOffset - 1);

    const artRowCount = Math.min(
      this.transitionOldArt.length,
      this.transitionNewArt.length,
      maxArtRows,
    );

    const lines: string[] = [];
    lines.push(HIDE_CURSOR + CURSOR_HOME);

    for (let i = 0; i < vOffset; i++) {
      lines.push(emptyLine);
    }

    const artBuf = new Array<string>(visibleArtWidth);
    for (let r = 0; r < artRowCount; r++) {
      // Build composite art string and color spans for this row.
      const compositeSpans: ColorSpan[] = [];
      let currentRole: ColorRole | null = null;
      let spanStart = 0;

      for (let c = 0; c < visibleArtWidth; c++) {
        const flipped = elapsed >= flipTimes[r * faceWidth + c];
        artBuf[c] = flipped
          ? (this.transitionNewArt[r]?.[c] ?? ' ')
          : (this.transitionOldArt[r]?.[c] ?? ' ');
        const role = flipped
          ? (this.transitionNewRoles[r]?.[c] ?? null)
          : (this.transitionOldRoles[r]?.[c] ?? null);

        if (role !== currentRole) {
          if (currentRole !== null) {
            compositeSpans.push({ row: r, col: spanStart, len: c - spanStart, role: currentRole });
          }
          currentRole = role;
          spanStart = c;
        }
      }
      if (currentRole !== null) {
        compositeSpans.push({ row: r, col: spanStart, len: visibleArtWidth - spanStart, role: currentRole });
      }

      const compositeArt = artBuf.join('');
      const colored = renderRow(compositeArt, compositeSpans, this.theme);
      lines.push(pad + colored + trailingPad);
    }

    // Status line — show the incoming state name
    const stateName = this.transitionNewState;
    const statusPad = Math.max(0, Math.floor((cols - stateName.length) / 2));
    const statusTrail = ' '.repeat(Math.max(0, cols - statusPad - stateName.length));
    lines.push(' '.repeat(statusPad) + DIM_ON + stateName + DIM_OFF + statusTrail);

    const usedRows = vOffset + artRowCount + 1;
    for (let i = usedRows; i < rows - 1; i++) {
      lines.push(emptyLine);
    }

    this.stdoutDraining = process.stdout.write(Buffer.from(lines.join('\r\n')));
  }

  // ── Animation ───────────────────────────────────────────────────

  private startAnimation(expression: Expression): void {
    const config = expression.config;
    const frameCount = expression.frames.length;
    const loopStart = config.loopStart ?? 0;
    const loopFrameCount = frameCount - loopStart;
    const frameDuration = config.loopDuration / loopFrameCount;

    this.animFrameCount = frameCount;
    this.animFrameDuration = frameDuration;
    this.animLoopStart = loopStart;
    this.animHasReverse = config.reverse;
    this.animGapMin = config.gapMin ?? config.gap;
    this.animGapMax = config.gapMax ?? config.gap;
    this.animTickMs = Math.max(Math.round(frameDuration), MIN_RENDER_INTERVAL_MS);

    // If starting before loopStart, play intro (extended first forward phase)
    this.animInIntro = (this.currentFrameIndex < loopStart);
    this.animForwardDuration = this.animInIntro
      ? frameDuration * frameCount
      : config.loopDuration;

    this.startNewCycle();
    this.scheduleNextTick();
  }

  private startNewCycle(): void {
    // After intro finishes, switch to loop-only forward duration
    if (this.animInIntro) {
      this.animInIntro = false;
      this.animForwardDuration = this.animFrameDuration * (this.animFrameCount - this.animLoopStart);
    }
    this.cycleStartTime = Date.now();
    const gap = this.animGapMin + Math.random() * (this.animGapMax - this.animGapMin);
    // Reverse always covers loopStart↔end, independent of intro
    const loopFrameCount = this.animFrameCount - this.animLoopStart;
    const reverseDuration = this.animHasReverse ? (this.animFrameDuration * loopFrameCount) : 0;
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

    const loopFrameCount = this.animFrameCount - this.animLoopStart;
    const reverseDuration = this.animHasReverse ? (this.animFrameDuration * loopFrameCount) : 0;

    let newFrame: number;
    if (cyclePos < this.animForwardDuration) {
      // Forward phase
      if (this.animInIntro) {
        // Intro: play from frame 0 through all frames
        newFrame = Math.min(
          Math.floor(cyclePos / this.animFrameDuration),
          this.animFrameCount - 1,
        );
      } else {
        // Loop: play from loopStart to end
        newFrame = Math.min(
          this.animLoopStart + Math.floor(cyclePos / this.animFrameDuration),
          this.animFrameCount - 1,
        );
      }
    } else if (this.animHasReverse && cyclePos < this.animForwardDuration + reverseDuration) {
      // Reverse phase: always goes back to loopStart
      const revPos = cyclePos - this.animForwardDuration;
      newFrame = Math.max(
        this.animFrameCount - 1 - Math.floor(revPos / this.animFrameDuration),
        this.animLoopStart,
      );
    } else {
      newFrame = this.animLoopStart;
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
    if (!this.visible || !this.stdoutDraining) return;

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
