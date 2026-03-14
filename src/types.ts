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

export interface Expression {
  name: string;
  frames: Frame[];        // multi-frame for animation
  frameDuration?: number; // ms between frames (default 300)
}

export interface FaceDefinition {
  name: string;
  width: number;
  height: number;
  expressions: Record<string, Expression>;
  // Required keys: idle, blink, talking, thinking, error, happy, sleeping
}

// ── State Types ──────────────────────────────────────────────────────

export type FaceState = 'idle' | 'blink' | 'talking' | 'thinking' | 'error' | 'happy' | 'sleeping' | 'warning' | 'working' | 'testing' | 'waiting';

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
}

// ── CLI Types ────────────────────────────────────────────────────────

export interface CliOptions {
  facePath?: string;
  theme: ThemeMode;
  noFace: boolean;
  faceOnly: boolean;
  debug: boolean;
  help: boolean;
  version: boolean;
}
