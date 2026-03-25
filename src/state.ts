import { FaceState, StateEvent } from './types.js';
import { stripAnsi } from './utils.js';
import { realtimePatterns, PatternEntry } from './patterns.js';
import { config } from './config.js';

// ── Timeout constants ────────────────────────────────────────────────

const {
  idleTimeoutMs: IDLE_TIMEOUT_MS,
  debounceMs: DEBOUNCE_MS,
  feedSampleIntervalMs: FEED_SAMPLE_INTERVAL_MS,
  minPrintableLen: MIN_PRINTABLE_LEN,
  thinkingCooldownMs: THINKING_COOLDOWN_MS,
  listeningTimeoutMs: LISTENING_TIMEOUT_MS,
} = config;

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
  private listeningTimer: ReturnType<typeof setTimeout> | null = null;
  private onStateChange: (event: StateEvent) => void;

  // Accumulated PTY data between processing ticks
  private pendingData = '';
  private hasPendingData = false;

  // Timestamp of last thinking pattern match — used to suppress
  // typing transitions during the thinking cooldown window
  private lastThinkingMatchTime = 0;

  // Suppress typing transitions until the user has pressed a key.
  // Prevents Claude's startup banner from triggering the typing state.
  private hasReceivedHumanInput = false;

  constructor(onStateChange: (event: StateEvent) => void) {
    this.onStateChange = onStateChange;
  }

  getState(): FaceState {
    return this.state;
  }

  /**
   * Called when the human presses a key. Transitions to 'listening'
   * and resets the listening timeout. When the user stops typing for
   * LISTENING_TIMEOUT_MS, transitions back to idle.
   */
  notifyHumanInput(): void {
    this.hasReceivedHumanInput = true;

    // Don't override thinking/typing — Claude is actively doing something
    if (this.state === 'thinking' || this.state === 'typing') return;

    this.transition('listening');

    // Reset listening timeout
    if (this.listeningTimer !== null) clearTimeout(this.listeningTimer);
    this.listeningTimer = setTimeout(() => {
      this.listeningTimer = null;
      if (this.state === 'listening') {
        this.transition('idle');
      }
    }, LISTENING_TIMEOUT_MS);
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
    if (this.listeningTimer !== null) { clearTimeout(this.listeningTimer); this.listeningTimer = null; }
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
      // Cancel listening state — Claude is responding
      if (this.listeningTimer !== null) {
        clearTimeout(this.listeningTimer);
        this.listeningTimer = null;
      }
      this.transition(match.state);
      return;
    }

    // "typing" — non-trivial printable text from Claude (not human echo).
    // If we're in listening state, PTY echo from human keystrokes will appear
    // but it's short (1-2 chars per keystroke). MIN_PRINTABLE_LEN filters that.
    // Suppress if we recently saw a thinking pattern.
    if (this.state !== 'listening') {
      if (!this.hasReceivedHumanInput) return;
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
