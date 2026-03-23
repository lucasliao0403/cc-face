import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FaceDefinition, FaceState, Expression, AnimationConfig } from './types.js';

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

// ── Parser ───────────────────────────────────────────────────────────

/**
 * Load an expression from a folder: faces/{name}/
 *
 * Reads config.json for animation config, then loads all .txt files
 * sorted numerically as individual frames.
 */
function loadExpression(name: string): Expression {
  const dir = join(FACES_DIR, name);

  // Read animation config
  const configPath = join(dir, 'config.json');
  const configRaw = readFileSync(configPath, 'utf-8');
  const config: AnimationConfig = JSON.parse(configRaw);

  // Scan for .txt frame files, sort numerically
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.txt'))
    .sort((a, b) => parseInt(a) - parseInt(b));

  if (files.length === 0) {
    throw new Error(`Expression "${name}" has no frame .txt files`);
  }

  const frames = files.map((file) => {
    const raw = readFileSync(join(dir, file), 'utf-8');
    const lines = raw.split('\n');
    // Trim trailing empty line (from trailing newline in file)
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    while (lines.length > 0 && lines[0].trim() === '') lines.shift();
    return lines;
  });

  if (frames[0].length === 0) {
    throw new Error(`Expression "${name}" frame 01.txt is empty`);
  }

  // Infer width from longest line across all frames
  let maxWidth = 0;
  for (const lines of frames) {
    for (const line of lines) {
      if (line.length > maxWidth) maxWidth = line.length;
    }
  }

  // Pad all lines to maxWidth and build Frame objects
  const expressionFrames = frames.map((lines) => ({
    art: lines.map((line) =>
      line.length >= maxWidth ? line.slice(0, maxWidth) : line + ' '.repeat(maxWidth - line.length),
    ),
    colors: [] as import('./types.js').ColorSpan[],
  }));

  return {
    name,
    frames: expressionFrames,
    config,
  };
}

// ── Build FaceDefinition ─────────────────────────────────────────────

const ALL_EXPRESSIONS: FaceState[] = ['idle', 'typing', 'thinking', 'listening'];

export function loadDefaultFace(): FaceDefinition {
  const expressions: Record<string, Expression> = {};

  for (const name of ALL_EXPRESSIONS) {
    expressions[name] = loadExpression(name);
  }

  // Dimensions from idle (the reference expression)
  const idleFrame = expressions['idle'].frames[0];
  const height = idleFrame.art.length;
  const width = idleFrame.art[0].length;

  return {
    name: 'default',
    width,
    height,
    expressions,
  };
}
