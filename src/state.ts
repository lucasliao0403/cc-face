import { FaceState, StateEvent } from './types.js';
import { stripAnsi } from './utils.js';
import { realtimePatterns, PatternEntry } from './patterns.js';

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
const DEBOUNCE_MS = 100;
// Minimum bytes of printable text to trigger 'typing' state
const MIN_PRINTABLE_LEN = 3;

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
  private onStateChange: (event: StateEvent) => void;
  private isHumanTyping: () => boolean = () => false;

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
   * Feed raw PTY data — strips ANSI before pattern matching.
   *
   * Priority order when multiple patterns match:
   *   thinking > typing > idle
   */
  feed(data: string): void {
    // Fast path: skip empty or trivially short data
    if (data.length === 0) return;

    const clean = strip(data);

    // ── Reset idle timer ─────────────────────────────────────────
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
    }

    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.onIdle();
    }, IDLE_TIMEOUT_MS);

    // ── Realtime pattern matching (priority order) ───────────────
    const match = matchPatterns(clean, realtimePatterns);
    if (match) {
      this.transition(match.state);
      return;
    }

    // "typing" — any non-trivial printable text (but not human typing echo)
    if (!this.isHumanTyping()) {
      const printable = clean.replace(/[\x00-\x1f\x7f]/g, '').trim();
      if (printable.length >= MIN_PRINTABLE_LEN) {
        this.transition('typing');
        return;
      }
    }
  }

  // ── Cleanup ──────────────────────────────────────────────────────

  destroy(): void {
    this.clearTimer('idleTimer');
    this.clearTimer('debounceTimer');
  }

  // ── Private helpers ──────────────────────────────────────────────

  /**
   * Called when the idle timer fires (output has settled).
   */
  private onIdle(): void {
    this.transition('idle');
  }

  private transition(next: FaceState): void {
    if (next === this.state) return;

    const prev = this.state;
    this.state = next;

    // Debounce the callback — only fire after state is stable for DEBOUNCE_MS.
    // Internal state updates immediately so getState() is always current.
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.onStateChange({ prev, next: this.state, timestamp: Date.now() });
    }, DEBOUNCE_MS);
  }

  private clearTimer(name: 'idleTimer' | 'debounceTimer'): void {
    if (this[name] !== null) {
      clearTimeout(this[name]!);
      this[name] = null;
    }
  }
}
