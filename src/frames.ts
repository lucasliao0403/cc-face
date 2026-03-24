import { initGenerator, buildFace } from './loader.js';

// Initialize generator (decode JPEGs) and build face at default width.
// The face will be rebuilt at actual terminal width by FaceRenderer on first render.
await initGenerator();
export const defaultFace = buildFace(process.stdout.columns ?? 100);
