import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { Frame, AnimationConfig, Expression } from './types.js';

// ASCII gradient matching ascii_convert.py (dark → light)
const ASCII_CHARS = '@%#*+=-:. ';
const ASPECT_RATIO_FACTOR = 0.55;

// Cached decoded grayscale buffers per expression
interface DecodedFrame {
  pixels: Buffer;  // raw grayscale pixels
  srcWidth: number;
  srcHeight: number;
}

interface DecodedExpression {
  name: string;
  frames: DecodedFrame[];
  config: AnimationConfig;
}

let decodedExpressions: Map<string, DecodedExpression> | null = null;

/**
 * Decode all JPEGs from faces/{name}/img/ into grayscale pixel buffers.
 * Called once at startup. Caches results in memory.
 */
export async function decodeAllFrames(facesDir: string, expressionNames: string[]): Promise<void> {
  decodedExpressions = new Map();

  for (const name of expressionNames) {
    const imgDir = join(facesDir, name, 'img');
    const configPath = join(facesDir, name, 'config.json');

    if (!existsSync(imgDir)) continue;

    const config: AnimationConfig = JSON.parse(readFileSync(configPath, 'utf-8'));

    // Sort JPEG files numerically
    const files = readdirSync(imgDir)
      .filter(f => /\.jpe?g$/i.test(f))
      .sort((a, b) => {
        const na = parseInt(a);
        const nb = parseInt(b);
        return na - nb;
      });

    if (files.length === 0) continue;

    const decoded: DecodedFrame[] = [];
    for (const file of files) {
      const imgPath = join(imgDir, file);
      const { data, info } = await sharp(imgPath)
        .grayscale()
        .negate()  // invert: white→black (same as PIL ImageOps.invert)
        .raw()
        .toBuffer({ resolveWithObject: true });

      decoded.push({
        pixels: data,
        srcWidth: info.width,
        srcHeight: info.height,
      });
    }

    decodedExpressions.set(name, { name, frames: decoded, config });
  }
}

/**
 * Generate ASCII frames for an expression at the given terminal width.
 * Uses cached decoded pixel data — no disk I/O.
 * @param maxRows - optional cap on art height (e.g. visible rows in terminal)
 */
export function generateAsciiFrames(expressionName: string, targetWidth: number, maxRows?: number): Expression | null {
  if (!decodedExpressions) return null;
  const decoded = decodedExpressions.get(expressionName);
  if (!decoded) return null;

  const frames: Frame[] = decoded.frames.map(df => {
    return rasterizeFrame(df, targetWidth, maxRows);
  });

  return {
    name: expressionName,
    frames,
    config: decoded.config,
  };
}

/**
 * Check if decoded frames are available (sharp loaded + JPEGs decoded).
 */
export function hasDecodedFrames(): boolean {
  return decodedExpressions !== null && decodedExpressions.size > 0;
}

/**
 * Get the list of decoded expression names.
 */
export function getDecodedExpressionNames(): string[] {
  if (!decodedExpressions) return [];
  return Array.from(decodedExpressions.keys());
}

// ── Internal ───────────────────────────────────────────────────────

function rasterizeFrame(df: DecodedFrame, targetWidth: number, maxRows?: number): Frame {
  const { pixels, srcWidth, srcHeight } = df;
  const aspectRatio = srcHeight / srcWidth;
  let targetHeight = Math.max(1, Math.floor(targetWidth * aspectRatio * ASPECT_RATIO_FACTOR));

  // Clamp to maxRows — avoids rasterizing rows that will be clipped by the terminal
  if (maxRows !== undefined && maxRows > 0) {
    targetHeight = Math.min(targetHeight, maxRows);
  }

  const art: string[] = [];
  const rowBuf = new Array<string>(targetWidth);
  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < targetWidth; x++) {
      // Map target (x,y) back to source pixel using nearest-neighbor
      const srcX = Math.min(Math.floor(x * srcWidth / targetWidth), srcWidth - 1);
      const srcY = Math.min(Math.floor(y * srcHeight / targetHeight), srcHeight - 1);
      const pixel = pixels[srcY * srcWidth + srcX];
      // Map 0-255 to ASCII character index (same formula as ascii_convert.py)
      const charIndex = Math.floor(pixel * (ASCII_CHARS.length - 1) / 255);
      rowBuf[x] = ASCII_CHARS[charIndex];
    }
    art.push(rowBuf.join(''));
  }

  return { art, colors: [] };
}
