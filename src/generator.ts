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

// Quantization level boundaries — precomputed for the ASCII gradient length
const NUM_LEVELS = ASCII_CHARS.length;  // 10
const LEVEL_STEP = 255 / (NUM_LEVELS - 1);  // ~28.33

// ── Internal ───────────────────────────────────────────────────────

function rasterizeFrame(df: DecodedFrame, targetWidth: number, maxRows?: number): Frame {
  const { pixels, srcWidth, srcHeight } = df;
  const aspectRatio = srcHeight / srcWidth;
  let targetHeight = Math.max(1, Math.floor(targetWidth * aspectRatio * ASPECT_RATIO_FACTOR));

  // Clamp to maxRows — avoids rasterizing rows that will be clipped by the terminal
  if (maxRows !== undefined && maxRows > 0) {
    targetHeight = Math.min(targetHeight, maxRows);
  }

  // Downsample source pixels into a float buffer at target resolution,
  // then apply Floyd-Steinberg dithering in-place before quantizing.
  const buf = new Float32Array(targetWidth * targetHeight);
  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < targetWidth; x++) {
      const srcX = Math.min(Math.floor(x * srcWidth / targetWidth), srcWidth - 1);
      const srcY = Math.min(Math.floor(y * srcHeight / targetHeight), srcHeight - 1);
      buf[y * targetWidth + x] = pixels[srcY * srcWidth + srcX];
    }
  }

  // Floyd-Steinberg dithering: distribute quantization error to neighbors
  const art: string[] = [];
  const rowBuf = new Array<string>(targetWidth);
  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < targetWidth; x++) {
      const idx = y * targetWidth + x;
      const oldVal = buf[idx];
      // Quantize to nearest ASCII level
      const charIndex = Math.max(0, Math.min(NUM_LEVELS - 1, Math.round(oldVal / LEVEL_STEP)));
      const newVal = charIndex * LEVEL_STEP;
      const error = oldVal - newVal;

      // Distribute error to unvisited neighbors
      if (x + 1 < targetWidth)
        buf[idx + 1] += error * 7 / 16;
      if (y + 1 < targetHeight) {
        if (x - 1 >= 0)
          buf[idx + targetWidth - 1] += error * 3 / 16;
        buf[idx + targetWidth] += error * 5 / 16;
        if (x + 1 < targetWidth)
          buf[idx + targetWidth + 1] += error * 1 / 16;
      }

      rowBuf[x] = ASCII_CHARS[charIndex];
    }
    art.push(rowBuf.join(''));
  }

  return { art, colors: [] };
}
