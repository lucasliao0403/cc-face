import { FaceDefinition, ColorSpan } from './types.js';

// ── Helper ─────────────────────────────────────────────────────────

/** Pad or trim a row to exactly `width` characters. */
function row(s: string, width: number): string {
  if (s.length >= width) return s.slice(0, width);
  return s + ' '.repeat(width - s.length);
}

// ── Constants ──────────────────────────────────────────────────────

const W = 20;

// ── Shared outline color spans (border characters) ─────────────────
// These cover the parentheses, slashes, dashes forming the face border
// and are reused across most expressions.

function outlineColors(): ColorSpan[] {
  return [
    // Row 0: .-""""-.
    { row: 0, col: 4, len: 1, role: 'outline' },   // .
    { row: 0, col: 5, len: 1, role: 'outline' },   // -
    { row: 0, col: 6, len: 4, role: 'outline' },   // """"
    { row: 0, col: 10, len: 1, role: 'outline' },  // -
    { row: 0, col: 11, len: 1, role: 'outline' },  // .
    // Row 1: /        backslash
    { row: 1, col: 3, len: 1, role: 'outline' },   // /
    { row: 1, col: 14, len: 1, role: 'outline' },  // \
    // Row 2: |  ...  |
    { row: 2, col: 2, len: 1, role: 'outline' },   // |
    { row: 2, col: 15, len: 1, role: 'outline' },  // |
    // Row 3: |  ...  |
    { row: 3, col: 2, len: 1, role: 'outline' },   // |
    { row: 3, col: 15, len: 1, role: 'outline' },  // |
    // Row 4: |  ...  |
    { row: 4, col: 2, len: 1, role: 'outline' },   // |
    { row: 4, col: 15, len: 1, role: 'outline' },  // |
    // Row 5: \        /
    { row: 5, col: 3, len: 1, role: 'outline' },   // \
    { row: 5, col: 14, len: 1, role: 'outline' },  // /
    // Row 6: '------'
    { row: 6, col: 4, len: 1, role: 'outline' },   // '
    { row: 6, col: 5, len: 6, role: 'outline' },   // ------
    { row: 6, col: 11, len: 1, role: 'outline' },  // '
  ];
}

function eyeColors(col1: number, col2: number, len1 = 1, len2 = 1): ColorSpan[] {
  return [
    { row: 2, col: col1, len: len1, role: 'eye' },
    { row: 2, col: col2, len: len2, role: 'eye' },
  ];
}

function mouthColors(col: number, len: number, mouthRow = 4): ColorSpan[] {
  return [{ row: mouthRow, col, len, role: 'mouth' }];
}

// ── Face art rows ──────────────────────────────────────────────────

const R = (s: string) => row(s, W);

// Shared border rows
const TOP    = R("    .-\"\"\"\"-.    ");
const OPEN_L = R("   /        \\   ");
const CLOSE_L= R("   \\        /   ");
const BOTTOM = R("    '------'    ");

// ── Expressions ────────────────────────────────────────────────────

// idle ---------------------------------------------------------------

const idleArt = [
  TOP,
  OPEN_L,
  R("  |  O    O  |  "),
  R("  |    __    |  "),
  R("  |   /  \\   |  "),
  CLOSE_L,
  BOTTOM,
];

const idleColors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(5, 10),
  ...mouthColors(5, 4, 3),  // __
  ...mouthColors(5, 4),      // /  backslash
];

// blink --------------------------------------------------------------

const blinkOpenArt = idleArt;

const blinkClosedArt = [
  TOP,
  OPEN_L,
  R("  |  \u2014    \u2014  |  "),
  R("  |    __    |  "),
  R("  |   /  \\   |  "),
  CLOSE_L,
  BOTTOM,
];

const blinkOpenColors: ColorSpan[] = [...idleColors];

const blinkClosedColors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(5, 10),  // the — chars
  ...mouthColors(5, 4, 3),
  ...mouthColors(5, 4),
];

// talking ------------------------------------------------------------

const talkingFrame0Art = [
  TOP,
  OPEN_L,
  R("  |  O    O  |  "),
  R("  |    __    |  "),
  R("  |   \\  /   |  "),
  CLOSE_L,
  BOTTOM,
];

const talkingFrame1Art = [
  TOP,
  OPEN_L,
  R("  |  O    O  |  "),
  R("  |    __    |  "),
  R("  |   ----   |  "),
  CLOSE_L,
  BOTTOM,
];

const talkingColors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(5, 10),
  ...mouthColors(5, 4, 3),
  ...mouthColors(5, 4),
];

// thinking -----------------------------------------------------------

const thinkingFrame0Art = [
  TOP,
  OPEN_L,
  R("  | O     O  |  "),
  R("  |    __    |  "),
  R("  |   /  \\   |  "),
  CLOSE_L,
  BOTTOM,
];

const thinkingFrame1Art = [
  TOP,
  OPEN_L,
  R("  |   O    O |  "),
  R("  |    __    |  "),
  R("  |   /  \\   |  "),
  CLOSE_L,
  BOTTOM,
];

const thinkingFrame0Colors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(4, 10),  // eyes shifted left
  ...mouthColors(5, 4, 3),
  ...mouthColors(5, 4),
];

const thinkingFrame1Colors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(6, 11),  // eyes shifted right
  ...mouthColors(5, 4, 3),
  ...mouthColors(5, 4),
];

// error --------------------------------------------------------------

const errorArt = [
  TOP,
  OPEN_L,
  R("  |  X    X  |  "),
  R("  |    __    |  "),
  R("  |   ~~~~   |  "),
  CLOSE_L,
  BOTTOM,
];

const errorColors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(5, 10),
  ...mouthColors(5, 4, 3),
  ...mouthColors(5, 4),
];

// happy --------------------------------------------------------------

const happyArt = [
  TOP,
  OPEN_L,
  R("  |  ^    ^  |  "),
  R("  |          |  "),
  R("  |   \\__/   |  "),
  CLOSE_L,
  BOTTOM,
];

const happyColors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(5, 10),
  ...mouthColors(5, 4),
  { row: 2, col: 4, len: 1, role: 'cheek' },   // left cheek area
  { row: 2, col: 13, len: 1, role: 'cheek' },  // right cheek area
];

// sleeping -----------------------------------------------------------

const sleepingFrame0Art = [
  TOP,
  OPEN_L,
  R("  |  \u2014    \u2014  |  "),
  R("  |    __   z|  "),
  R("  |   /  \\   |  "),
  CLOSE_L,
  BOTTOM,
];

const sleepingFrame1Art = [
  TOP,
  OPEN_L,
  R("  |  \u2014    \u2014  |  "),
  R("  |    __    |Z "),
  R("  |   /  \\   |  "),
  CLOSE_L,
  BOTTOM,
];

const sleepingFrame0Colors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(5, 10),
  ...mouthColors(5, 4, 3),
  ...mouthColors(5, 4),
  { row: 3, col: 14, len: 1, role: 'highlight' },  // z
];

const sleepingFrame1Colors: ColorSpan[] = [
  ...outlineColors(),
  ...eyeColors(5, 10),
  ...mouthColors(5, 4, 3),
  ...mouthColors(5, 4),
  { row: 3, col: 15, len: 1, role: 'highlight' },  // Z
];

// ── Default Face Definition ────────────────────────────────────────

export const defaultFace: FaceDefinition = {
  name: 'default',
  width: W,
  height: 7,
  expressions: {
    idle: {
      name: 'idle',
      frames: [
        { art: idleArt, colors: idleColors },
      ],
    },

    blink: {
      name: 'blink',
      frames: [
        { art: blinkOpenArt, colors: blinkOpenColors },
        { art: blinkClosedArt, colors: blinkClosedColors },
      ],
      frameDuration: 150,
    },

    talking: {
      name: 'talking',
      frames: [
        { art: talkingFrame0Art, colors: talkingColors },
        { art: talkingFrame1Art, colors: talkingColors },
      ],
      frameDuration: 200,
    },

    thinking: {
      name: 'thinking',
      frames: [
        { art: thinkingFrame0Art, colors: thinkingFrame0Colors },
        { art: thinkingFrame1Art, colors: thinkingFrame1Colors },
      ],
      frameDuration: 400,
    },

    error: {
      name: 'error',
      frames: [
        { art: errorArt, colors: errorColors },
      ],
    },

    happy: {
      name: 'happy',
      frames: [
        { art: happyArt, colors: happyColors },
      ],
    },

    sleeping: {
      name: 'sleeping',
      frames: [
        { art: sleepingFrame0Art, colors: sleepingFrame0Colors },
        { art: sleepingFrame1Art, colors: sleepingFrame1Colors },
      ],
      frameDuration: 800,
    },
  },
};
