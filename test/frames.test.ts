import { describe, it, expect } from 'vitest';
import { defaultFace } from '../src/frames.js';

const REQUIRED_EXPRESSIONS = [
  'idle',
  'blink',
  'talking',
  'thinking',
  'error',
  'happy',
  'sleeping',
];

describe('defaultFace', () => {
  it('has all required expressions', () => {
    for (const key of REQUIRED_EXPRESSIONS) {
      expect(defaultFace.expressions).toHaveProperty(key);
    }
  });

  it('all art rows match declared height', () => {
    for (const [name, expression] of Object.entries(defaultFace.expressions)) {
      for (let fi = 0; fi < expression.frames.length; fi++) {
        const frame = expression.frames[fi];
        expect(
          frame.art.length,
          `${name} frame ${fi}: art has ${frame.art.length} rows, expected ${defaultFace.height}`,
        ).toBe(defaultFace.height);
      }
    }
  });

  it('all art rows match declared width', () => {
    for (const [name, expression] of Object.entries(defaultFace.expressions)) {
      for (let fi = 0; fi < expression.frames.length; fi++) {
        const frame = expression.frames[fi];
        for (let ri = 0; ri < frame.art.length; ri++) {
          expect(
            frame.art[ri].length,
            `${name} frame ${fi} row ${ri}: length is ${frame.art[ri].length}, expected ${defaultFace.width}`,
          ).toBe(defaultFace.width);
        }
      }
    }
  });

  it('color spans are within bounds', () => {
    for (const [name, expression] of Object.entries(defaultFace.expressions)) {
      for (let fi = 0; fi < expression.frames.length; fi++) {
        const frame = expression.frames[fi];
        const spans = frame.colors ?? [];
        for (let si = 0; si < spans.length; si++) {
          const span = spans[si];
          expect(
            span.row,
            `${name} frame ${fi} span ${si}: row ${span.row} >= height ${defaultFace.height}`,
          ).toBeLessThan(defaultFace.height);
          expect(
            span.col,
            `${name} frame ${fi} span ${si}: col ${span.col} is negative`,
          ).toBeGreaterThanOrEqual(0);
          expect(
            span.col + span.len,
            `${name} frame ${fi} span ${si}: col(${span.col}) + len(${span.len}) = ${span.col + span.len} > width ${defaultFace.width}`,
          ).toBeLessThanOrEqual(defaultFace.width);
        }
      }
    }
  });

  it('blink has 2 frames', () => {
    expect(defaultFace.expressions.blink.frames.length).toBe(2);
  });

  it('talking has 2 frames', () => {
    expect(defaultFace.expressions.talking.frames.length).toBe(2);
  });

  it('idle has 1 frame', () => {
    expect(defaultFace.expressions.idle.frames.length).toBe(1);
  });

  it('face name and dimensions are set', () => {
    expect(defaultFace.name).toBe('default');
    expect(defaultFace.width).toBe(20);
    expect(defaultFace.height).toBe(7);
  });
});
