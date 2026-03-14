import { FaceState, StateEvent } from './types.js';
import { stripAnsi } from './utils.js';
import { realtimePatterns, settledPatterns, PatternEntry } from './patterns.js';

// Local fallback in case the utils import is unavailable at runtime
function stripAnsiFallback(s: string): string {
  return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');
}

function strip(s: string): string {
  try {
    return stripAnsi(s);
  } catch {
    return stripAnsiFallback(s);
  }
}

// ── Timeout constants ────────────────────────────────────────────────

const IDLE_TIMEOUT_MS = 500;
const SLEEP_TIMEOUT_MS = 30_000;
const BLINK_HOLD_MS = 150;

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
  private lastOutputTime = Date.now();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private sleepTimer: ReturnType<typeof setTimeout> | null = null;
  private blinkTimer: ReturnType<typeof setTimeout> | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private onStateChange: (event: StateEvent) => void;

  /** Accumulates recent output; checked when idle timer fires. */
  private outputBuffer = '';

  constructor(onStateChange: (event: StateEvent) => void) {
    this.onStateChange = onStateChange;
  }

  getState(): FaceState {
    return this.state;
  }

  /**
   * Feed raw PTY data — strips ANSI before pattern matching.
   *
   * Priority order when multiple patterns match:
   *   error > thinking > happy > talking > idle
   *
   * Settled patterns (warning, testing, working, waiting) are only
   * checked when the idle timer fires, not during streaming.
   */
  feed(data: string): void {
    const clean = strip(data);

    // Update output timestamp
    this.lastOutputTime = Date.now();

    // Accumulate for settled-pattern checking
    this.outputBuffer += clean + '\n';

    // ── Reset idle / sleep timers ──────────────────────────────────
    this.clearTimer('idleTimer');
    this.clearTimer('sleepTimer');

    this.idleTimer = setTimeout(() => {
      this.onIdle();
    }, IDLE_TIMEOUT_MS);

    // ── Realtime pattern matching (priority order) ─────────────────
    const match = matchPatterns(clean, realtimePatterns);
    if (match) {
      // Clear any settled-state hold timer when new realtime match fires
      this.clearTimer('holdTimer');
      this.transition(match.state);

      if (match.holdMs) {
        this.holdTimer = setTimeout(() => {
          if (this.state === match.state) {
            this.transition('idle');
          }
        }, match.holdMs);
      }
      return;
    }

    // "talking" — any non-trivial printable text
    const printable = clean.replace(/[\x00-\x1f\x7f]/g, '').trim();
    if (printable.length > 2) {
      this.transition('talking');
      return;
    }
  }

  // ── Blink loop ───────────────────────────────────────────────────

  startBlinkLoop(): void {
    this.scheduleNextBlink();
  }

  stopBlinkLoop(): void {
    this.clearTimer('blinkTimer');
  }

  // ── Cleanup ──────────────────────────────────────────────────────

  destroy(): void {
    this.clearTimer('idleTimer');
    this.clearTimer('sleepTimer');
    this.clearTimer('blinkTimer');
    this.clearTimer('holdTimer');
  }

  // ── Private helpers ──────────────────────────────────────────────

  /**
   * Called when the idle timer fires (output has settled).
   * Checks the accumulated buffer against settled patterns before
   * falling back to idle.
   */
  private onIdle(): void {
    const buffer = this.outputBuffer;
    this.outputBuffer = '';

    // Check settled patterns against accumulated buffer
    const match = matchPatterns(buffer, settledPatterns);
    if (match) {
      this.transition(match.state);

      if (match.holdMs) {
        this.clearTimer('holdTimer');
        this.holdTimer = setTimeout(() => {
          if (this.state === match.state) {
            this.transition('idle');
          }
        }, match.holdMs);
      }
      // If no holdMs (e.g. waiting), state stays until next feed()
    } else {
      this.transition('idle');
    }

    // Start the sleep timer
    this.sleepTimer = setTimeout(() => {
      this.transition('sleeping');
    }, SLEEP_TIMEOUT_MS - IDLE_TIMEOUT_MS);
  }

  private transition(next: FaceState): void {
    if (next === this.state) return;

    const prev = this.state;
    this.state = next;

    this.onStateChange({
      prev,
      next,
      timestamp: Date.now(),
    });
  }

  private scheduleNextBlink(): void {
    // Random interval between 2–6 seconds
    const delay = 2_000 + Math.random() * 4_000;

    this.blinkTimer = setTimeout(() => {
      // Only blink when in idle state
      if (this.state === 'idle') {
        this.transition('blink');

        // Hold the blink for 150ms then return to idle
        setTimeout(() => {
          if (this.state === 'blink') {
            this.transition('idle');
          }
        }, BLINK_HOLD_MS);
      }

      // Schedule next blink regardless
      this.scheduleNextBlink();
    }, delay);
  }

  private clearTimer(
    name: 'idleTimer' | 'sleepTimer' | 'blinkTimer' | 'holdTimer',
  ): void {
    if (this[name] !== null) {
      clearTimeout(this[name]!);
      this[name] = null;
    }
  }
}
