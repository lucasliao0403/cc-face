import { PeekSprite, EyeDirection } from './types.js';
import { config } from './config.js';

// ── Peek sprite art ─────────────────────────────────────────────────
//
// She's peeking from the right edge of the screen, head turned sideways,
// one eye visible, small fingers gripping the edge.
// {E} = eye placeholder, substituted based on gaze direction.
// {M} = mouth placeholder (future use).
//
// The rightmost columns are the "screen edge" her fingers grip.
// Art is RIGHT-aligned — the rightmost column is the terminal edge.
//
// Placeholder art — user will refine this later.

const PEEK_ART = [
  '              ╱',
  '           ╭─╯ ',
  '          ╱    ',
  '        ╭╯     ',
  '       ╱  ~~~  ',
  '      │  ~~~~  ',
  '      │ ~~~~── ',
  '      │  {E}   ',
  '      │  {E}   ',
  '      │   {M}  ',
  '      │  ────  ',
  '       ╲  ~~  ╱',
  '        ╰───╯  ',
  '          │    │',
  '          │    │',
  '        ╭─┤   ││',
  '        │ │   ││',
  '        ╰─╯   ╰╯',
];

const PEEK_EYE_ROWS = [7, 8];

const EYE_CHARS: Record<EyeDirection, string> = {
  up:     '◔',
  upper:  '◕',
  center: '●',
  lower:  '◕',
  down:   '◔',
};

// When looking up/down the eye shifts vertically in its socket.
// For left/right we'd offset horizontally, but for now we only track
// vertical gaze.

export const PEEK_SPRITE: PeekSprite = {
  art: PEEK_ART,
  width: Math.max(...PEEK_ART.map(r => r.length)),
  height: PEEK_ART.length,
  eyeRows: PEEK_EYE_ROWS,
  eyeChars: EYE_CHARS,
};

// ── Eye tracking ────────────────────────────────────────────────────

/**
 * Determine which gaze direction to use based on where activity
 * is happening on screen (approximate Y position as a ratio 0-1).
 */
export function computeEyeDirection(yRatio: number): EyeDirection {
  if (yRatio < 0.15) return 'up';
  if (yRatio < 0.35) return 'upper';
  if (yRatio < 0.65) return 'center';
  if (yRatio < 0.85) return 'lower';
  return 'down';
}

/**
 * Render the peek sprite with eyes substituted for the given direction.
 * Returns the art rows ready to display.
 */
export function renderPeekSprite(direction: EyeDirection): string[] {
  const eyeChar = PEEK_SPRITE.eyeChars[direction];
  return PEEK_SPRITE.art.map((row, idx) => {
    if (PEEK_SPRITE.eyeRows.includes(idx)) {
      return row.replace(/\{E\}/g, eyeChar);
    }
    return row.replace(/\{M\}/g, '◡'); // default mouth
  });
}

/**
 * Render the peek sprite as a right-aligned column at the terminal edge.
 * Returns full-width lines with the sprite flush-right, padded with spaces.
 *
 * @param direction  - Eye gaze direction
 * @param screenCols - Terminal width
 * @param startRow   - Vertical position (row index in the screen buffer)
 * @param screenRows - Terminal height
 * @returns Array of [rowIndex, lineContent] tuples to paint into a screen buffer.
 */
export function renderPeekColumn(
  direction: EyeDirection,
  screenCols: number,
  startRow: number,
  screenRows: number,
): Array<[number, string]> {
  const art = renderPeekSprite(direction);
  const result: Array<[number, string]> = [];

  for (let i = 0; i < art.length; i++) {
    const row = startRow + i;
    if (row < 0 || row >= screenRows) continue;

    // Right-align: pad left so sprite is flush with terminal right edge
    const artLine = art[i];
    const padLen = Math.max(0, screenCols - artLine.length);
    result.push([row, ' '.repeat(padLen) + artLine]);
  }

  return result;
}
