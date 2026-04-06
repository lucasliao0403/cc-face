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

/** Whether the face is shown fullscreen or as a sidebar peek. */
export type DisplayMode = 'fullscreen' | 'peek';

/** A convergence point for the genie effect (terminal coordinates). */
export interface GenieTarget {
  col: number;   // column position of convergence point
  row: number;   // row position of convergence point
}

/** Peek sprite definition — small art peeking from the screen edge. */
export interface PeekSprite {
  /** Art rows with {E} placeholders for eye positions. */
  art: string[];
  width: number;
  height: number;
  /** Row indices within the art where {E} placeholders appear. */
  eyeRows: number[];
  /** Eye characters for each vertical gaze direction. */
  eyeChars: Record<EyeDirection, string>;
}

/** Vertical gaze directions for peek eye tracking. */
export type EyeDirection = 'up' | 'upper' | 'center' | 'lower' | 'down';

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
  facePath?: string;
  socketPath?: string;
  theme: ThemeMode;
  noFace: boolean;
  displayOnly: boolean;
  debug: boolean;
  help: boolean;
  version: boolean;
}
