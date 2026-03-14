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

/**
 * Center a string within a given width using space padding.
 *
 * If the text is longer than `width` it is returned unchanged.
 */
export function centerText(text: string, width: number): string {
  if (text.length >= width) return text;

  const totalPad = width - text.length;
  const leftPad = Math.floor(totalPad / 2);
  const rightPad = totalPad - leftPad;

  return ' '.repeat(leftPad) + text + ' '.repeat(rightPad);
}
