import { FaceState, StateEvent } from './types.js';
import { stripAnsi } from './utils.js';
import { realtimePatterns, PatternEntry } from './patterns.js';

// ── Timeout constants ────────────────────────────────────────────────

const IDLE_TIMEOUT_MS = 500;
const DEBOUNCE_MS = 100;
// How often to process accumulated PTY data (ms).
// Reduces per-second regex ops and timer churn from hundreds to ~20.
const FEED_SAMPLE_INTERVAL_MS = 50;
// Minimum bytes of printable text to trigger 'typing' state
const MIN_PRINTABLE_LEN = 3;
// After seeing a thinking pattern, suppress typing transitions for this long.
// Prevents rapid thinking↔typing oscillation caused by status text interleaved
// with spinner characters during Claude's thinking phase.
const THINKING_COOLDOWN_MS = 400;

// ── Helper: match against a pattern list (first match wins) ─────────

function matchPatterns(text: string, entries: PatternEntry[]): PatternEntry | null {
  for (const entry of entries) {
    for (const re of entry.patterns) {
      if (re.test(text)) {
        return entry;
      }
    }
  }
  return null;
}

// ── State Machine ────────────────────────────────────────────────────

export class StateMachine {
  private state: FaceState = 'idle';
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private feedTimer: ReturnType<typeof setTimeout> | null = null;
  private onStateChange: (event: StateEvent) => void;
  private isHumanTyping: () => boolean = () => false;

  // Accumulated PTY data between processing ticks
  private pendingData = '';
  private hasPendingData = false;

  // Timestamp of last thinking pattern match — used to suppress
  // typing transitions during the thinking cooldown window
  private lastThinkingMatchTime = 0;

  constructor(onStateChange: (event: StateEvent) => void) {
    this.onStateChange = onStateChange;
  }

  /**
   * Set a callback that returns true when the human is actively typing.
   * When true, PTY echo data won't trigger the 'typing' state.
   */
  setHumanTypingCheck(check: () => boolean): void {
    this.isHumanTyping = check;
  }

  getState(): FaceState {
    return this.state;
  }

  /**
   * Feed raw PTY data. Instead of processing every chunk synchronously
   * (hundreds of regex ops + timer create/destroy per second during heavy
   * output), we accumulate data and process it at a fixed sample rate.
   * This adds up to 50ms of detection latency, which is imperceptible
   * given the 100ms debounce on output.
   */
  feed(data: string): void {
    if (data.length === 0) return;

    this.pendingData += data;
    this.hasPendingData = true;

    // Reset idle timer on every chunk (this is cheap — just a clear + set)
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.transition('idle');
    }, IDLE_TIMEOUT_MS);

    // Schedule processing if not already pending
    if (this.feedTimer === null) {
      this.feedTimer = setTimeout(() => this.processPendingData(), FEED_SAMPLE_INTERVAL_MS);
    }
  }

  // ── Cleanup ──────────────────────────────────────────────────────

  destroy(): void {
    if (this.idleTimer !== null) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    if (this.debounceTimer !== null) { clearTimeout(this.debounceTimer); this.debounceTimer = null; }
    if (this.feedTimer !== null) { clearTimeout(this.feedTimer); this.feedTimer = null; }
    this.pendingData = '';
    this.hasPendingData = false;
  }

  // ── Private helpers ──────────────────────────────────────────────

  /**
   * Process accumulated data: strip ANSI once for the whole batch,
   * run pattern matching once, check for typing once.
   */
  private processPendingData(): void {
    this.feedTimer = null;
    if (!this.hasPendingData) return;

    const raw = this.pendingData;
    this.pendingData = '';
    this.hasPendingData = false;

    const clean = stripAnsi(raw);

    // Realtime pattern matching (priority order)
    const match = matchPatterns(clean, realtimePatterns);
    if (match) {
      if (match.state === 'thinking') {
        this.lastThinkingMatchTime = Date.now();
      }
      this.transition(match.state);
      return;
    }

    // "typing" — any non-trivial printable text (but not human typing echo)
    // Suppress if we recently saw a thinking pattern — status text interleaved
    // with spinners shouldn't flip us to typing mid-thought.
    if (!this.isHumanTyping()) {
      const inThinkingCooldown = Date.now() - this.lastThinkingMatchTime < THINKING_COOLDOWN_MS;
      if (inThinkingCooldown) return;

      const printable = clean.replace(/[\x00-\x1f\x7f]/g, '').trim();
      if (printable.length >= MIN_PRINTABLE_LEN) {
        this.transition('typing');
      }
    }
  }

  private transition(next: FaceState): void {
    if (next === this.state) return;

    const prev = this.state;
    this.state = next;

    // Debounce the callback — only fire after state is stable for DEBOUNCE_MS.
    // Internal state updates immediately so getState() is always current.
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.onStateChange({ prev, next: this.state, timestamp: Date.now() });
    }, DEBOUNCE_MS);
  }
}
