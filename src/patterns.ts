import { FaceState } from './types.js';

// ── Pattern Entry ────────────────────────────────────────────────────

export interface PatternEntry {
  state: FaceState;
  patterns: RegExp[];
  holdMs?: number;
}

// ── Realtime Patterns ────────────────────────────────────────────────
// Checked during streaming (each feed() call). Priority = array order.

export const realtimePatterns: PatternEntry[] = [
  {
    state: 'error',
    patterns: [/Error:/, /ERR!/, /FATAL/, /error:/],
  },
  {
    state: 'thinking',
    patterns: [
      /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/,    // braille spinners
      /[·✢✳✶✻✽]/,              // tweakcc phases
      /Thinking/,
      /Reasoning/,
    ],
  },
  {
    state: 'happy',
    patterns: [/\b(Done|Complete|Success)\b/],
    holdMs: 2_000,
  },
];

// ── Settled Patterns ─────────────────────────────────────────────────
// Checked when output settles (idle timeout fires). Priority = array order.

export const settledPatterns: PatternEntry[] = [
  {
    state: 'warning',
    patterns: [/Warning:/, /WARN/, /deprecated/, /Deprecation/],
    holdMs: 3_000,
  },
  {
    state: 'testing',
    patterns: [
      /PASS/,
      /FAIL/,
      /vitest/,
      /jest/,
      /pytest/,
      /Tests:/,
      /test suites/,
    ],
    holdMs: 3_000,
  },
  {
    state: 'working',
    patterns: [
      /Compiling/,
      /Building/,
      /Installing/,
      /Downloading/,
      /Writing/,
      /npm install/,
      /pip install/,
      /cargo build/,
    ],
    holdMs: 3_000,
  },
  {
    state: 'waiting',
    patterns: [
      /\(y\/n\)/,
      /\(Y\/n\)/,
      /\[y\/N\]/,
      /Press/,
      /Continue\?/,
      /Proceed\?/,
      /confirm/,
    ],
    // no holdMs — stays until next output
  },
];
