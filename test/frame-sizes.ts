import { loadDefaultFace } from '../src/loader.js';
import { getTheme } from '../src/theme.js';
import { FaceRenderer } from '../src/face.js';

// Patch stdout dimensions
Object.defineProperty(process.stdout, 'columns', { value: 120, configurable: true });
Object.defineProperty(process.stdout, 'rows', { value: 40, configurable: true });

// Swallow writes
(process.stdout as any).write = (chunk: any) => true;

const face = loadDefaultFace();
const theme = getTheme('dark');
const renderer = new FaceRenderer(face, theme);

// Access internals
const cache = (renderer as any).frameCache as Map<string, string[]>;
for (const [state, frames] of cache) {
  const byteSizes = frames.map((f: string) => Buffer.byteLength(f));
  const min = Math.min(...byteSizes);
  const max = Math.max(...byteSizes);
  const avg = byteSizes.reduce((a: number, b: number) => a + b, 0) / byteSizes.length;
  console.error(`${state}: ${frames.length} frames, min=${min}B, max=${max}B, avg=${avg.toFixed(0)}B, spread=${((max / min - 1) * 100).toFixed(1)}%`);
  console.error('  Sizes:', byteSizes.join(', '));
}

renderer.destroy();
