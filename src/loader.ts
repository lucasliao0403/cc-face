import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FaceDefinition, FaceState, Expression, AnimationConfig } from './types.js';
import { decodeAllFrames, generateAsciiFrames, hasDecodedFrames } from './generator.js';
export { hasDecodedFrames };

// ── Locate faces/ directory ──────────────────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function findProjectRoot(): string {
  let dir = __dirname;
  while (dir !== dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('Could not find project root (no package.json found)');
}

const FACES_DIR = join(findProjectRoot(), 'faces');

// ── Expression names ─────────────────────────────────────────────────

const ALL_EXPRESSIONS: FaceState[] = ['idle', 'typing', 'thinking', 'listening'];

// ── Static .txt loader (fallback) ────────────────────────────────────

function loadExpressionFromTxt(name: string): Expression {
  // Look in faces/{name}/ascii/ for .txt files, fall back to faces/{name}/
  let dir = join(FACES_DIR, name, 'ascii');
  if (!existsSync(dir)) {
    dir = join(FACES_DIR, name);
  }

  const configPath = join(FACES_DIR, name, 'config.json');
  const configRaw = readFileSync(configPath, 'utf-8');
  const config: AnimationConfig = JSON.parse(configRaw);

  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.txt'))
    .sort((a, b) => parseInt(a) - parseInt(b));

  if (files.length === 0) {
    throw new Error(`Expression "${name}" has no frame .txt files in ${dir}`);
  }

  const frames = files.map((file) => {
    const raw = readFileSync(join(dir, file), 'utf-8');
    const lines = raw.split('\n');
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    while (lines.length > 0 && lines[0].trim() === '') lines.shift();
    return lines;
  });

  if (frames[0].length === 0) {
    throw new Error(`Expression "${name}" frame 01.txt is empty`);
  }

  let maxWidth = 0;
  for (const lines of frames) {
    for (const line of lines) {
      if (line.length > maxWidth) maxWidth = line.length;
    }
  }

  const expressionFrames = frames.map((lines) => ({
    art: lines.map((line) =>
      line.length >= maxWidth ? line.slice(0, maxWidth) : line + ' '.repeat(maxWidth - line.length),
    ),
    colors: [] as import('./types.js').ColorSpan[],
  }));

  return { name, frames: expressionFrames, config };
}

// ── Dynamic generator ────────────────────────────────────────────────

/**
 * Decode all JPEGs at startup. Call once before loadDefaultFace/regenerateExpressions.
 */
export async function initGenerator(): Promise<void> {
  try {
    await decodeAllFrames(FACES_DIR, ALL_EXPRESSIONS);
  } catch {
    // sharp unavailable or JPEGs missing — will fall back to .txt files
  }
}

/**
 * Terminal chars are ~2× taller than wide. Source images are square (960×960).
 * ASCII height = width * ASPECT_RATIO_FACTOR (0.55). To make the face fill
 * available height: maxWidth = availableRows / ASPECT_RATIO_FACTOR.
 */
const ASPECT_RATIO_FACTOR = 0.55;

/**
 * Build a FaceDefinition at the given terminal dimensions.
 * Uses dynamic JPEG→ASCII if available, otherwise static .txt files.
 * The face targets a square appearance: width is derived from available height
 * so the face fills vertically, then clamped to terminal width.
 */
export function buildFace(terminalWidth: number, terminalRows?: number): FaceDefinition {
  // Reserve 2 rows for status line + padding
  const availableRows = terminalRows ? Math.max(1, terminalRows - 2) : undefined;

  // Derive width from height so the face appears square, then clamp to terminal width
  let effectiveWidth: number;
  if (availableRows !== undefined) {
    const widthFromHeight = Math.floor(availableRows / ASPECT_RATIO_FACTOR);
    effectiveWidth = Math.min(terminalWidth, widthFromHeight);
  } else {
    effectiveWidth = terminalWidth;
  }

  const expressions: Record<string, Expression> = {};

  for (const name of ALL_EXPRESSIONS) {
    if (hasDecodedFrames()) {
      const expr = generateAsciiFrames(name, effectiveWidth, availableRows);
      if (expr) {
        expressions[name] = expr;
        continue;
      }
    }
    // Fallback to static .txt files
    expressions[name] = loadExpressionFromTxt(name);
  }

  const idleFrame = expressions['idle'].frames[0];
  const height = idleFrame.art.length;
  const width = idleFrame.art[0].length;

  return { name: 'default', width, height, expressions };
}

// ── Legacy API (kept for compatibility) ──────────────────────────────

export function loadDefaultFace(): FaceDefinition {
  return buildFace(100);
}
