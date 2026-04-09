// ── Color & Frame Types ──────────────────────────────────────────────

export type ColorRole = 'outline' | 'eye' | 'mouth' | 'highlight' | 'cheek' | 'bg';

export interface ColorSpan {
  row: number;   // 0-indexed
  col: number;   // 0-indexed start
  len: number;
  role: ColorRole;
}

export interface Frame {
  art: string[];          // plain ASCII rows
  colors?: ColorSpan[];   // optional color annotations
}

export interface AnimationConfig {
  loopDuration: number;   // ms to play all frames forward
  reverse: boolean;       // play frames backwards after forward
  gap: number;            // ms pause between cycles (fixed, or min if gapMax set)
  gapMin?: number;        // optional: random gap minimum (overrides gap)
  gapMax?: number;        // optional: random gap maximum
  loopStart?: number;     // frame index where the repeating loop begins (default: 0)
}

export interface Expression {
  name: string;
  frames: Frame[];        // multi-frame for animation
  config: AnimationConfig;
}

export interface FaceDefinition {
  name: string;
  width: number;
  height: number;
  expressions: Record<string, Expression>;
  // Required keys: idle, typing, thinking, listening
}

// ── Display Mode ─────────────────────────────────────────────────────

/** A convergence point for the genie effect (terminal coordinates). */
export interface GenieTarget {
  col: number;   // column position of convergence point
  row: number;   // row position of convergence point
}

// ── State Types ──────────────────────────────────────────────────────

export type FaceState = 'idle' | 'typing' | 'thinking' | 'listening';

export interface StateEvent {
  prev: FaceState;
  next: FaceState;
  timestamp: number;
}

// ── Theme Types ──────────────────────────────────────────────────────

export type ThemeMode = 'dark' | 'light' | 'auto';

export interface ThemeColors {
  outline: string;
  eye: string;
  mouth: string;
  highlight: string;
  cheek: string;
  bg: string;
  reset: string;
}

// ── IPC Types ────────────────────────────────────────────────────────

export interface IpcStateMessage {
  state: FaceState;
  ts: number;
  shutdown?: boolean;
}

// ── CLI Types ────────────────────────────────────────────────────────

export interface CliOptions {
  theme: ThemeMode;
  help: boolean;
  version: boolean;
}
