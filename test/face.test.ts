import { describe, it, expect } from 'vitest';
import { renderRow } from '../src/face.js';
import { getTheme } from '../src/theme.js';
import type { ColorSpan, ThemeColors } from '../src/types.js';

const theme: ThemeColors = getTheme('dark');

describe('renderRow', () => {
  it('returns plain string with no spans', () => {
    const art = 'Hello World';
    const result = renderRow(art, [], 0, theme);
    expect(result).toBe(art);
  });

  it('applies color to a single span', () => {
    const art = 'Hello World';
    const spans: ColorSpan[] = [
      { row: 0, col: 0, len: 5, role: 'eye' },
    ];

    const result = renderRow(art, spans, 0, theme);

    // Should contain the eye color code before "Hello"
    expect(result).toContain(theme.eye);
    // Should contain a reset after the span
    expect(result).toContain(theme.reset);
    // The visible text should still be "Hello World" (ignoring ANSI codes)
    const stripped = result.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
    expect(stripped).toBe('Hello World');
  });

  it('applies color to multiple non-overlapping spans', () => {
    const art = 'Hello World';
    const spans: ColorSpan[] = [
      { row: 0, col: 0, len: 5, role: 'eye' },
      { row: 0, col: 6, len: 5, role: 'mouth' },
    ];

    const result = renderRow(art, spans, 0, theme);

    expect(result).toContain(theme.eye);
    expect(result).toContain(theme.mouth);

    // Both resets should appear
    const resetCount = result.split(theme.reset).length - 1;
    expect(resetCount).toBe(2);

    const stripped = result.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
    expect(stripped).toBe('Hello World');
  });

  it('handles span at end of string', () => {
    const art = 'ABCDE';
    const spans: ColorSpan[] = [
      { row: 0, col: 3, len: 2, role: 'highlight' },
    ];

    const result = renderRow(art, spans, 0, theme);

    expect(result).toContain(theme.highlight);
    expect(result).toContain(theme.reset);

    const stripped = result.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
    expect(stripped).toBe('ABCDE');
  });

  it('only applies spans matching the given row index', () => {
    const art = 'Hello World';
    const spans: ColorSpan[] = [
      { row: 0, col: 0, len: 5, role: 'eye' },
      { row: 1, col: 0, len: 5, role: 'mouth' },
      { row: 2, col: 6, len: 5, role: 'outline' },
    ];

    // Render row 0 — only the eye span should apply
    const result = renderRow(art, spans, 0, theme);

    expect(result).toContain(theme.eye);
    expect(result).not.toContain(theme.mouth);
    expect(result).not.toContain(theme.outline);

    // Render row 1 — only the mouth span should apply
    const result1 = renderRow(art, spans, 1, theme);
    expect(result1).toContain(theme.mouth);
    expect(result1).not.toContain(theme.eye);

    // Render row 3 — no spans, should be plain
    const result3 = renderRow(art, spans, 3, theme);
    expect(result3).toBe(art);
  });
});
