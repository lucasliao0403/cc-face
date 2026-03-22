import { loadDefaultFace } from '../src/loader.js';
import { getTheme } from '../src/theme.js';
import { FaceRenderer } from '../src/face.js';

Object.defineProperty(process.stdout, 'columns', { value: 120, configurable: true });
Object.defineProperty(process.stdout, 'rows', { value: 40, configurable: true });
(process.stdout as any).write = () => true;

const r = new FaceRenderer(loadDefaultFace(), getTheme('dark'));
const cache = (r as any).frameCache as Map<string, Buffer[]>;
const frameBuf = cache.get('typing')![0];
const frame = frameBuf.toString('utf8');

const escapes = [...frame.matchAll(/\x1b\[[^A-Za-z]*[A-Za-z]/g)];
console.error(`Frame size: ${frameBuf.length} bytes`);
console.error(`Escape sequences: ${escapes.length}`);
const types: Record<string, number> = {};
for (const m of escapes) {
  const cmd = m[0].at(-1)!;
  const label = cmd === 'H' ? 'H (cursor pos)' : cmd === 'l' ? 'l (hide cursor)' : cmd === 'm' ? 'm (SGR/color)' : cmd === 'J' ? 'J (clear)' : cmd;
  types[label] = (types[label] || 0) + 1;
}
for (const [k, v] of Object.entries(types).sort((a, b) => b[1] - a[1])) {
  console.error(`  ${k}: ${v}`);
}
console.error(`\nNon-escape content: ${frameBuf.length - escapes.reduce((s, m) => s + m[0].length, 0)} bytes`);

r.destroy();
