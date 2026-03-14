import { ColorRole, ThemeMode, ThemeColors } from './types.js';

// ── ANSI color codes ────────────────────────────────────────────────

const DARK_THEME: ThemeColors = {
  outline: '\x1b[36m',    // cyan
  eye: '\x1b[97m',        // bright white
  mouth: '\x1b[33m',      // yellow
  highlight: '\x1b[95m',  // bright magenta
  cheek: '\x1b[91m',      // bright red
  bg: '',                 // default
  reset: '\x1b[0m',
};

const LIGHT_THEME: ThemeColors = {
  outline: '\x1b[34m',    // blue
  eye: '\x1b[30m',        // black
  mouth: '\x1b[33m',      // yellow
  highlight: '\x1b[35m',  // magenta
  cheek: '\x1b[31m',      // red
  bg: '',                 // default
  reset: '\x1b[0m',
};

/**
 * Detect the terminal background color from the COLORFGBG environment variable.
 * Falls back to 'dark' if not set or unrecognizable.
 */
export function detectTheme(): 'dark' | 'light' {
  const colorfgbg = process.env.COLORFGBG;
  if (!colorfgbg) {
    return 'dark';
  }
  // COLORFGBG is typically "fg;bg" where bg >= 8 means light background
  const parts = colorfgbg.split(';');
  const bg = parseInt(parts[parts.length - 1], 10);
  if (isNaN(bg)) {
    return 'dark';
  }
  return bg >= 8 ? 'light' : 'dark';
}

/**
 * Return the ThemeColors for the given mode.
 * Resolves 'auto' via detectTheme().
 */
export function getTheme(mode: ThemeMode): ThemeColors {
  const resolved = mode === 'auto' ? detectTheme() : mode;
  return resolved === 'light' ? LIGHT_THEME : DARK_THEME;
}

/**
 * Return the ANSI escape code for the given color role.
 */
export function colorForRole(theme: ThemeColors, role: ColorRole): string {
  return theme[role];
}
