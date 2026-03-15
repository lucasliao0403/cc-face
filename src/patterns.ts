import { FaceState } from './types.js';

// ── Pattern Entry ────────────────────────────────────────────────────

export interface PatternEntry {
  state: FaceState;
  patterns: RegExp[];
}

// ── Realtime Patterns ────────────────────────────────────────────────
// Checked during streaming (each feed() call). Priority = array order.

export const realtimePatterns: PatternEntry[] = [
  {
    state: 'thinking',
    patterns: [
      /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/,    // braille spinners
      /[·✢✳✶✻✽]/,              // tweakcc phases
      /Thinking/,
      /Reasoning/,
    ],
  },
];
