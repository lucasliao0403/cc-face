import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FaceDefinition, FaceState, Expression } from './types.js';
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

// ── Generator init ──────────────────────────────────────────────────

/**
 * Decode all JPEGs at startup. Call once before buildFace().
 */
export async function initGenerator(): Promise<void> {
  await decodeAllFrames(FACES_DIR, ALL_EXPRESSIONS);
}

/**
 * Terminal chars are ~2× taller than wide. Source images are square (960×960).
 * ASCII height = width * ASPECT_RATIO_FACTOR (0.55). To make the face fill
 * available height: maxWidth = availableRows / ASPECT_RATIO_FACTOR.
 */
const ASPECT_RATIO_FACTOR = 0.55;

/**
 * Build a FaceDefinition at the given terminal dimensions.
 * Generates ASCII art dynamically from decoded JPEG pixel data.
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
    const expr = generateAsciiFrames(name, effectiveWidth, availableRows);
    if (!expr) {
      throw new Error(`Failed to generate frames for expression "${name}"`);
    }
    expressions[name] = expr;
  }

  const idleFrame = expressions['idle'].frames[0];
  const height = idleFrame.art.length;
  const width = idleFrame.art[0].length;

  return { name: 'default', width, height, expressions };
}
