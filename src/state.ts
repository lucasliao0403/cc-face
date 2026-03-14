import { FaceState, StateEvent } from './types.js';
import { stripAnsi } from './utils.js';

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

// ── Pattern constants ────────────────────────────────────────────────

const BRAILLE_SPINNERS = /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/;
const TWEAKCC_PHASES = /[·✢✳✶✻✽]/;
const THINKING_KEYWORDS = /Thinking|Reasoning/;

const ERROR_PATTERNS = /Error:|ERR!|FATAL|error:/;

const HAPPY_PATTERNS = /\b(Done|Complete|Success)\b/;

const IDLE_TIMEOUT_MS = 500;
const SLEEP_TIMEOUT_MS = 30_000;
const BLINK_HOLD_MS = 150;
const HAPPY_HOLD_MS = 2_000;

// ── State Machine ────────────────────────────────────────────────────

export class StateMachine {
  private state: FaceState = 'idle';
  private lastOutputTime = Date.now();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private sleepTimer: ReturnType<typeof setTimeout> | null = null;
  private blinkTimer: ReturnType<typeof setTimeout> | null = null;
  private happyTimer: ReturnType<typeof setTimeout> | null = null;
  private onStateChange: (event: StateEvent) => void;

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
   */
  feed(data: string): void {
    const clean = strip(data);

    // Update output timestamp
    this.lastOutputTime = Date.now();

    // ── Reset idle / sleep timers ──────────────────────────────────
    this.clearTimer('idleTimer');
    this.clearTimer('sleepTimer');

    this.idleTimer = setTimeout(() => {
      this.transition('idle');

      // Start the sleep timer once we go idle
      this.sleepTimer = setTimeout(() => {
        this.transition('sleeping');
      }, SLEEP_TIMEOUT_MS - IDLE_TIMEOUT_MS);
    }, IDLE_TIMEOUT_MS);

    // ── Pattern matching (priority order) ──────────────────────────
    if (ERROR_PATTERNS.test(clean)) {
      this.transition('error');
      return;
    }

    if (
      BRAILLE_SPINNERS.test(clean) ||
      TWEAKCC_PHASES.test(clean) ||
      THINKING_KEYWORDS.test(clean)
    ) {
      this.transition('thinking');
      return;
    }

    if (HAPPY_PATTERNS.test(clean)) {
      this.transition('happy');

      // After HAPPY_HOLD_MS, fall back to idle
      this.clearTimer('happyTimer');
      this.happyTimer = setTimeout(() => {
        if (this.state === 'happy') {
          this.transition('idle');
        }
      }, HAPPY_HOLD_MS);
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
    this.clearTimer('happyTimer');
  }

  // ── Private helpers ──────────────────────────────────────────────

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
    name: 'idleTimer' | 'sleepTimer' | 'blinkTimer' | 'happyTimer',
  ): void {
    if (this[name] !== null) {
      clearTimeout(this[name]!);
      this[name] = null;
    }
  }
}
