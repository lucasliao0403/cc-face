/**
 * Strip all ANSI escape sequences from a string.
 *
 * Handles:
 * - CSI sequences  `ESC [ ... letter`
 * - OSC sequences  `ESC ] ... BEL`
 */
export function stripAnsi(str: string): string {
  return str
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/\x1b\][^\x07]*\x07/g, '');
}
