/**
 * The dark under Shadow Host's black moon: one round place in the picture where the daylight goes cold and dim (post.ts
 * asks for it at each point of the ground, so grass, people and houses in it dim together). A cast the player cannot
 * see dims nothing. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { spellSight } from './spellSight';
import { uniform } from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { distance, dot, mix, smoothstep, vec3 } = tsl as any;
/** Middle (world, m) and how far out; how deep (0..1). */
const uAt: N = uniform(new THREE.Vector4(0, 0, 0, 1)), uDeep: N = uniform(0);

/** 0 the black moon's cold, 1 Ember Rain's copper. */
const uCopper: N = uniform(0);
export interface Dusk { at: THREE.Vector3; r: number; deep: number; copper?: boolean }
/** Those of other spells (Ember Rain), beside the black moons. */
export const otherDusks: Dusk[] = [];
/** The deepest one the player sees is drawn. */
export function setDusk(all: readonly Dusk[]): void {
  let best: Dusk | null = null;
  for (const d of [...all, ...otherDusks]) if (d.deep > (best?.deep ?? 0.004) && spellSight.sees(d.at)) best = d;
  uDeep.value = best?.deep ?? 0;
  uCopper.value = best?.copper ? 1 : 0;
  if (best) uAt.value.set(best.at.x, best.at.y, best.at.z, best.r);
}
/** How deep it lies over a place now (0..1): the world falls quiet there. */
export function duskOver(at: THREE.Vector3): number {
  if (uCopper.value > 0.5) return 0; // (a storm of fire is not quiet)
  const p = uAt.value as THREE.Vector4;
  return (uDeep.value as number) * Math.min(1, Math.max(0, 2 - Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z) / p.w));
}
/** The picture's light at a point of the world, dimmed: cold, and its warm colours drained. */
export function dusked(c: N, at: N): N {
  const k: N = smoothstep(uAt.w, uAt.w.mul(0.35), distance(at, uAt.xyz)).mul(uDeep), lum: N = dot(c, vec3(0.25, 0.6, 0.15));
  // (What shines by itself keeps its light.)
  const own: N = smoothstep(1.6, 4, lum);
  const cold: N = mix(vec3(lum), c, 0.45).mul(vec3(0.1, 0.13, 0.25)), warm: N = mix(vec3(lum), c, 0.5).mul(vec3(0.62, 0.27, 0.095));
  return mix(c, mix(cold, warm, uCopper), k.mul(own.oneMinus()));
}
