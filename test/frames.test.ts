import { describe, it, expect, beforeAll } from 'vitest';
import { initGenerator, buildFace } from '../src/loader.js';
import { FaceDefinition } from '../src/types.js';

const REQUIRED_EXPRESSIONS = ['idle', 'typing', 'thinking', 'listening'];

let face: FaceDefinition;

beforeAll(async () => {
  await initGenerator();
  face = buildFace(100);
});

describe('buildFace', () => {
  it('has all required expressions', () => {
    for (const key of REQUIRED_EXPRESSIONS) {
      expect(face.expressions).toHaveProperty(key);
    }
  });

  it('all art rows match declared height', () => {
    for (const [name, expression] of Object.entries(face.expressions)) {
      for (let fi = 0; fi < expression.frames.length; fi++) {
        const frame = expression.frames[fi];
        expect(
          frame.art.length,
          `${name} frame ${fi}: art has ${frame.art.length} rows, expected ${face.height}`,
        ).toBe(face.height);
      }
    }
  });

  it('all art rows match declared width', () => {
    for (const [name, expression] of Object.entries(face.expressions)) {
      for (let fi = 0; fi < expression.frames.length; fi++) {
        const frame = expression.frames[fi];
        for (let ri = 0; ri < frame.art.length; ri++) {
          expect(
            frame.art[ri].length,
            `${name} frame ${fi} row ${ri}: length is ${frame.art[ri].length}, expected ${face.width}`,
          ).toBe(face.width);
        }
      }
    }
  });

  it('color spans are within bounds', () => {
    for (const [name, expression] of Object.entries(face.expressions)) {
      for (let fi = 0; fi < expression.frames.length; fi++) {
        const frame = expression.frames[fi];
        const spans = frame.colors ?? [];
        for (let si = 0; si < spans.length; si++) {
          const span = spans[si];
          expect(
            span.row,
            `${name} frame ${fi} span ${si}: row ${span.row} >= height ${face.height}`,
          ).toBeLessThan(face.height);
          expect(
            span.col,
            `${name} frame ${fi} span ${si}: col ${span.col} is negative`,
          ).toBeGreaterThanOrEqual(0);
          expect(
            span.col + span.len,
            `${name} frame ${fi} span ${si}: col(${span.col}) + len(${span.len}) = ${span.col + span.len} > width ${face.width}`,
          ).toBeLessThanOrEqual(face.width);
        }
      }
    }
  });

  it('idle has at least 1 frame', () => {
    expect(face.expressions.idle.frames.length).toBeGreaterThanOrEqual(1);
  });

  it('dimensions are positive', () => {
    expect(face.name).toBe('default');
    expect(face.width).toBeGreaterThan(0);
    expect(face.height).toBeGreaterThan(0);
  });

  it('every expression has at least 1 frame', () => {
    for (const [name, expression] of Object.entries(face.expressions)) {
      expect(
        expression.frames.length,
        `${name} has no frames`,
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it('every expression has a valid config', () => {
    for (const [name, expression] of Object.entries(face.expressions)) {
      expect(expression.config, `${name} missing config`).toBeDefined();
      expect(expression.config.loopDuration, `${name} loopDuration`).toBeGreaterThan(0);
      expect(expression.config.gap, `${name} gap`).toBeGreaterThanOrEqual(0);
      expect(typeof expression.config.reverse, `${name} reverse`).toBe('boolean');
    }
  });
});
