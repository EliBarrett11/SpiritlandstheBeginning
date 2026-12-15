/**
 * Step 7b: a person's look from the appearance seed the rules store for each unit (render only, deterministic).
 * The same seed always gives the same person: body, skin, hair, beard, necklace and tunic tint. When a Kin trains
 * later, the new unit keeps this seed, so it keeps its body, skin, face and hair.
 */

/** Hair styles (vertex style ids 1..6; tools/units.mjs HAIR_STYLES). */
export const HAIR_STYLES = ['braids', 'tied-back', 'loose', 'cord-tails', 'short', 'top-knot'] as const;
export const BEARD_STYLES = ['none', 'short', 'full'] as const;
/** Skin tones, light olive to deep brown (sRGB; the shader blends between neighbours). */
export const SKIN_TONES = ['#c9a27c', '#b48760', '#966843', '#74492c', '#4c2f1d'] as const;
/** Hair colours: black, dark brown, brown, grey (sRGB). */
export const HAIR_TONES = ['#151210', '#2a1c13', '#4a3020', '#8a857c'] as const;

export interface KinLook {
  /** 0..7: bodies 0-3 are men, 4-7 women (tools/units.mjs BODIES). */
  body: number;
  man: boolean;
  /** 0..4, continuous (between two neighbouring tones). */
  skin: number;
  /** 1..6 (HAIR_STYLES index + 1). */
  hair: number;
  /** 0..3, continuous between neighbouring colours, except grey. */
  hairTone: number;
  /** 0 none, 1 short, 2 full (men only). */
  beard: number;
  /** Bit 0: no bone teeth on the necklace; bit 1: no turquoise pendant. */
  neck: number;
  /** 0..1: tunic from pale buckskin to darker smoked hide. */
  tint: number;
  /** 0..2: which idle clip, and where in it this person starts. */
  idle: number;
  idlePhase: number;
  /** Step 7b2. Size (and so stride) 0.96..1.04 of the body's; arm swing 0.85..1.15; stoop (rad, older people). */
  stride: number;
  swing: number;
  stoop: number;
  /** Talk manner: which talk / listen clip first (0..2), and how often this person nods (0..1). */
  manner: number;
  nod: number;
  /** Step 7f: accessories (about 1 in 3 a necklace, 1 in 2 a pouch, 1 in 5 a fur shoulder piece) and the ochre face paint (1 in 2). */
  necklace: boolean;
  pouch: boolean;
  furPiece: boolean;
  paint: boolean;
}

/** Ages of the 8 bodies (older people go grey more often). */
const BODY_AGE = [26, 38, 53, 20, 24, 36, 49, 19];

/** Small integer hash (lowbias32): the k-th 0..1 number for a seed. */
export function seedU(seed: number, k: number): number {
  let h = (seed ^ Math.imul(k + 1, 0x9e3779b9)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function pick(u: number, weights: readonly number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let x = u * total;
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i];
    if (x < 0) return i;
  }
  return weights.length - 1;
}

export function kinLook(seed: number): KinLook {
  const man = seedU(seed, 0) < 0.5;
  const body = (man ? 0 : 4) + Math.floor(seedU(seed, 1) * 4);
  // Skin: any of the five, a little more often the middle ones.
  const skin = Math.min(4, Math.max(0, seedU(seed, 2) * 4.6 - 0.3));
  // Hair styles: braids, tied-back, loose, cord-tails, short, top-knot.
  const hair = 1 + pick(seedU(seed, 3), man ? [10, 20, 15, 15, 30, 10] : [25, 20, 25, 15, 5, 10]);
  const old = BODY_AGE[body] > 45;
  const grey = seedU(seed, 4) < (old ? 0.6 : 0.03);
  const hairTone = grey ? 3 : seedU(seed, 5) * 2.2;
  // Step 7b2: facial hair comes with the face photo (tools/faceTextures.mjs: bodies 0 and 2 are bearded). The beard
  // cards sat on it like a flat box, so they are off (the field stays for the unit viewer).
  const beard = 0;
  const neck = Math.floor(seedU(seed, 7) * 4) & 3;
  const tint = seedU(seed, 8);
  const idle = Math.floor(seedU(seed, 9) * 3);
  const stride = 0.96 + seedU(seed, 11) * 0.08;
  const swing = 0.85 + seedU(seed, 12) * 0.3;
  const stoop = old ? 0.06 + seedU(seed, 13) * 0.06 : 0;
  return { body, man, skin, hair, hairTone, beard, neck, tint, idle, idlePhase: seedU(seed, 10), stride, swing, stoop, manner: Math.floor(seedU(seed, 14) * 3), nod: seedU(seed, 15),
    necklace: seedU(seed, 16) < 1 / 3, pouch: seedU(seed, 17) < 0.5, furPiece: seedU(seed, 18) < 0.2, paint: seedU(seed, 19) < 0.5 };
}

/** What makes two people look alike from a distance: body, skin band, hair style and colour band, beard. */
export function lookKey(l: KinLook): string {
  return `${l.body}/${Math.round(l.skin)}/${l.hair}/${Math.round(l.hairTone)}/${l.beard}`;
}
