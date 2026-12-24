/**
 * Step 108: each tribe's sign, painted in bone white on its dye, so a tribe can be told by shape as well as by colour
 * (red and green look alike to some players): Bison a horned skull, Lion a clawed paw, Serpent a coiled snake, Owl a
 * pair of round eyes. Vector shapes in a 100 x 100 box (y down), one source for both users: the building kit's decal
 * atlas (tools/kitDecals.mjs) and the people's shields (a small canvas drawn at load). No three.js here.
 */
export interface SignShape {
  /** SVG path data; filled (even-odd), or stroked `w` wide with round ends. */
  d: string;
  w?: number;
}

const oval = (cx: number, cy: number, rx: number, ry = rx): string =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;

export const TRIBE_SIGNS: readonly (readonly SignShape[])[] = [
  // Bison: a skull seen from the front, great horns up.
  [{ d: 'M50 96C44 96 41 90 40 84L33 57C30 51 26 47 20 45C5 40 0 24 7 5C11 19 19 27 31 28C37 28 41 27 44 25L56 25C59 27 63 28 69 28C81 27 89 19 93 5C100 24 95 40 80 45C74 47 70 51 67 57L60 84C59 90 56 96 50 96ZM36 49L47 55L41 60ZM64 49L53 55L59 60Z' }],
  // Lion: a paw print with its claws out.
  [
    { d: 'M50 50C63 50 77 65 75 78C73 90 60 87 50 85C40 87 27 90 25 78C23 65 37 50 50 50Z' },
    { d: oval(16, 50, 9, 12) }, { d: oval(37, 33, 9.5, 13) }, { d: oval(63, 33, 9.5, 13) }, { d: oval(84, 50, 9, 12) },
    { d: 'M9 33L10 15L20 33ZM31 15L34 0L43 15ZM57 15L66 0L69 15ZM80 33L90 15L91 33Z' },
  ],
  // Serpent: a snake winding upwards, its head raised.
  [
    { d: 'M14 88C40 99 84 94 82 74C80 56 22 66 21 45C20 28 46 20 64 24', w: 13 },
    { d: 'M58 12C72 6 90 14 92 25C88 35 70 39 58 34Z' },
  ],
  // Owl: two round eyes under heavy brows, and a beak.
  [
    { d: oval(27, 54, 20), w: 8 }, { d: oval(73, 54, 20), w: 8 },
    { d: oval(27, 54, 8) }, { d: oval(73, 54, 8) },
    { d: 'M43 66L57 66L50 88Z' },
    { d: 'M5 12C16 27 38 25 50 38C62 25 84 27 95 12', w: 9 },
  ],
];

/** One sign as SVG elements in the box, white. */
export const signSvg = (tribe: number): string => TRIBE_SIGNS[tribe].map((s) => (s.w
  ? `<path d="${s.d}" fill="none" stroke="#fff" stroke-width="${s.w}" stroke-linecap="round" stroke-linejoin="round"/>`
  : `<path d="${s.d}" fill="#fff" fill-rule="evenodd"/>`)).join('');

/** Where the signs lie in public/textures/kit-decals.png (2048 x 1024 px): four cells side by side in its free bottom strip. */
export const SIGN_ATLAS = { x: 0, y: 836, cell: 184, step: 200 } as const;
