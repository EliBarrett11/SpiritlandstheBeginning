/**
 * Step 109 (weather step 3): which weather each terrain gets from a front: rain (Greenwood, Greenwild, the sea), snow
 * (Frostmoor, and the high peaks of the lands that get rain), blowing sand (Sunscar). Goldgrass gets the wind and the
 * racing cloud shadows only. (Mirefen, Ashlands, Emberleaf and Stonecrown get theirs in weather step 4.)
 *
 * The same sums twice: plain numbers for the camera's spot, and nodes for the shaders. They blend as the ground does.
 */
import * as TSL from 'three/tsl';
import { terrainKinds, type TerrainKindMap } from './terrainKinds';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { clamp, float, max, mix, smoothstep } = TSL as any;

/** Between these heights above the sea (m) rain turns to snow. */
export const PEAK_M = [38, 46] as const;

export interface Share {
  rain: number;
  snow: number;
  sand: number;
  /** The terrains whose fronts have more to them than what falls: jungle (steam after), savanna (gusts). */
  jungle: number;
  savanna: number;
  /** 0 sea .. 1 land. */
  land: number;
}

const ss = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Terrain weights at a place, as TerrainKindMap gives them. */
export interface Weights { desert: number; jungle: number; savanna: number; tundra: number; plain: number }
const PLAIN: Weights = { desert: 0, jungle: 0, savanna: 0, tundra: 0, plain: 1 };

/** The weather's shares at a place with these terrain weights, `h` metres above the sea. */
export function shareOf(w: Weights, h: number): Share {
  const land = Math.min(1, Math.max(0, (h + 1) / 2)), peak = ss(PEAK_M[0], PEAK_M[1], h);
  const green = Math.min(1, w.plain + w.jungle);
  return {
    rain: (1 - w.tundra) * (1 - land) + green * (1 - peak) * land,
    snow: w.tundra + green * peak * land,
    sand: w.desert * land,
    jungle: w.jungle * land,
    savanna: w.savanna * land,
    land,
  };
}

export function weightsAt(kinds: TerrainKindMap | null, face: number, s: number, t: number): Weights {
  if (!kinds) return PLAIN;
  return { desert: kinds.desertAt(face, s, t), jungle: kinds.jungleAt(face, s, t), savanna: kinds.savannaAt(face, s, t), tundra: kinds.tundraAt(face, s, t), plain: kinds.plainAt(face, s, t) };
}

/**
 * The same as nodes. `kindAt`: the terrain map's sample there (null on a planet that is all Greenwood); `h`: the
 * ground's height above the sea (m).
 */
export function shareNode(kindAt: N | null, h: N): { rain: N; snow: N; sand: N } {
  const land = clamp(h.add(1).mul(0.5), 0, 1), peak = smoothstep(PEAK_M[0], PEAK_M[1], h);
  if (!kindAt) return { rain: float(1).sub(peak), snow: peak, sand: float(0) };
  const own = kindAt.desert.add(kindAt.savanna).add(kindAt.tundra).add(kindAt.mire).add(kindAt.ash).add(kindAt.ember).add(kindAt.stone);
  const green = max(float(1).sub(own), 0);
  return {
    rain: mix(float(1).sub(kindAt.tundra), green.mul(float(1).sub(peak)), land),
    snow: kindAt.tundra.add(green.mul(peak).mul(land)),
    sand: kindAt.desert.mul(land),
  };
}

/** The shares at a unit direction whose ground lies h metres above the sea (reads the terrain map: once per shader). */
export const shareAt = (up: N, h: N): { rain: N; snow: N; sand: N } => shareNode(terrainKinds()?.sample(up) ?? null, h);
