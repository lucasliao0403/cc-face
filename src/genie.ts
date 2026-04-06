import { GenieTarget } from './types.js';
import { config } from './config.js';

// ── ASCII density gradient (dark → light) ──────────────────────────

const ASCII_GRADIENT = '@%#*+=-:. ';
const GRADIENT_LEN = ASCII_GRADIENT.length;

/** Map a character to its index in the density gradient. */
function charDensity(ch: string): number {
  const idx = ASCII_GRADIENT.indexOf(ch);
  return idx >= 0 ? idx : GRADIENT_LEN - 1; // unknown chars treated as lightest
}

/** Fade a character toward lighter density by `steps` levels. */
function fadeChar(ch: string, steps: number): string {
  if (steps <= 0) return ch;
  const idx = charDensity(ch);
  const faded = Math.min(idx + Math.round(steps), GRADIENT_LEN - 1);
  return ASCII_GRADIENT[faded];
}

// ── Easing ──────────────────────────────────────────────────────────

function easeInQuad(t: number): number {
  return t * t;
}

function easeInCubic(t: number): number {
  return t * t * t;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// ── Row resampling ──────────────────────────────────────────────────

/**
 * Compress (or expand) a row of characters to a target width using
 * nearest-neighbour sampling.
 */
function resampleRow(row: string, targetWidth: number): string {
  if (targetWidth <= 0) return '';
  if (targetWidth === row.length) return row;
  const out = new Array<string>(targetWidth);
  const srcLen = row.length;
  for (let i = 0; i < targetWidth; i++) {
    const srcIdx = Math.floor(i * srcLen / targetWidth);
    out[i] = row[srcIdx];
  }
  return out.join('');
}

// ── Genie frame computation ─────────────────────────────────────────

export interface GenieFrameResult {
  /** 2-D character buffer (rows × cols) ready to render. */
  buffer: string[];
}

/**
 * Compute a single frame of the genie effect.
 *
 * @param sourceArt  - Original full-screen face art rows.
 * @param t          - Animation progress, 0 (fullscreen) → 1 (converged).
 * @param target     - Convergence point in terminal coordinates.
 * @param artOffsetX - Horizontal offset of the art within the terminal.
 * @param artOffsetY - Vertical offset of the art within the terminal.
 * @param screenCols - Terminal width.
 * @param screenRows - Terminal height.
 * @returns A full-screen character buffer with the warped face.
 */
export function computeGenieFrame(
  sourceArt: string[],
  t: number,
  target: GenieTarget,
  artOffsetX: number,
  artOffsetY: number,
  screenCols: number,
  screenRows: number,
): GenieFrameResult {
  const H = sourceArt.length;
  const W = sourceArt[0]?.length ?? 0;
  const { genieRowLeadFactor, genieFadeThreshold } = config;

  // Initialise output buffer with spaces
  const emptyLine = ' '.repeat(screenCols);
  const buffer: string[] = new Array(screenRows).fill(emptyLine);

  if (t >= 1) return { buffer }; // fully converged — empty screen

  // Centre of the art in terminal coords
  const artCenterX = artOffsetX + W / 2;

  for (let r = 0; r < H; r++) {
    // Bottom rows lead the animation by up to genieRowLeadFactor
    const rowBias = (r / Math.max(H - 1, 1)) * genieRowLeadFactor;
    const rowT = clamp(t * (1 + rowBias) - rowBias, 0, 1);

    if (rowT >= 1) continue; // this row has fully converged

    // Width compression: original width → 0
    const easedWidth = easeInQuad(rowT);
    const rowWidth = Math.max(1, Math.round(W * (1 - easedWidth)));

    // Horizontal slide toward convergence column
    const easedSlide = easeInQuad(rowT);
    const srcCenterX = artCenterX;
    const rowCenterX = srcCenterX + (target.col - srcCenterX) * easedSlide;
    const rowStartX = Math.round(rowCenterX - rowWidth / 2);

    // Vertical compression toward convergence row
    const srcY = artOffsetY + r;
    const easedVert = easeInCubic(rowT);
    const rowY = Math.round(srcY + (target.row - srcY) * easedVert);

    // Bounds check
    if (rowY < 0 || rowY >= screenRows) continue;

    // Resample the source row to the compressed width
    let compressed = resampleRow(sourceArt[r], rowWidth);

    // Density fade near convergence
    if (rowT > genieFadeThreshold) {
      const fadeProgress = (rowT - genieFadeThreshold) / (1 - genieFadeThreshold);
      const fadeSteps = fadeProgress * (GRADIENT_LEN - 1);
      const chars = compressed.split('');
      for (let c = 0; c < chars.length; c++) {
        chars[c] = fadeChar(chars[c], fadeSteps);
      }
      compressed = chars.join('');
    }

    // Write into the buffer row
    const lineChars = buffer[rowY].split('');
    for (let c = 0; c < compressed.length; c++) {
      const col = rowStartX + c;
      if (col >= 0 && col < screenCols) {
        lineChars[col] = compressed[c];
      }
    }
    buffer[rowY] = lineChars.join('');
  }

  return { buffer };
}

/**
 * Compute a reverse genie frame (restoring from converged to fullscreen).
 * Simply delegates to computeGenieFrame with inverted progress.
 */
export function computeReverseGenieFrame(
  sourceArt: string[],
  t: number,
  target: GenieTarget,
  artOffsetX: number,
  artOffsetY: number,
  screenCols: number,
  screenRows: number,
): GenieFrameResult {
  return computeGenieFrame(
    sourceArt,
    1 - t, // invert progress: 0→1 becomes 1→0
    target,
    artOffsetX,
    artOffsetY,
    screenCols,
    screenRows,
  );
}
