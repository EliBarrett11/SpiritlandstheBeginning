/* eslint-disable @typescript-eslint/no-explicit-any */
// The Storehouse options standing on real Food Sources of the running match.
import { bushes, fishing, frameOf } from './food';
import { clearTrees, earth, Frame, hideGrove, layer, S, type P2 } from './lib';
import { clear, ground, level, noRacks, place, swap } from './stage';
import { nothing, storeModel, type Food, type Market } from './stores';
export const by = (k: number): number[] => S.world.units.food.groves.filter((g: any) => g.kind === k).map((g: any) => g.id);
const ring = (n: number, r0: number, r1: number, seed: number, keep: (x: number, z: number) => boolean): P2[] => Array.from({ length: n }, (_, k): P2 => { const a = (k / n) * 6.283 + seed, r = r0 + (r1 - r0) * Math.abs(Math.sin(k * 7.7 + seed)); return [Math.sin(a) * r, Math.cos(a) * r]; }).filter(([x, z]) => keep(x, z));
export function berriesAt(F: Frame, way: 'a' | 'b' | 'c', tag: string): void {
  const outside = (x: number, z: number): boolean => Math.max(Math.abs(x), Math.abs(z)) > 8.6 && !(z > 0 && Math.abs(x) < 3.5) && !(x > 0 && z > -4), wild = [{ c: 'red' as const, leaf: 1.9, at: ring(17, 10, 12.5, 0.2, outside) }, { c: 'black' as const, leaf: 1.5, at: ring(13, 9.6, 13, 0.6, outside) }];
  if (way === 'a') bushes(F, `in${tag}`, [{ c: 'red', leaf: 1.75, at: [[-1.1, -0.9], [2, -0.9], [-1.0, 2.1]] }, { c: 'black', leaf: 1.6, at: [[0.4, -1.6], [1.9, 2.0], [3.4, 0.6]] }, { c: 'gold', leaf: 1.5, at: [[-2.4, 0.6], [0.5, 1.0]] }, ...wild]);
  else if (way === 'b') bushes(F, `in${tag}`, [{ c: 'red', leaf: 1.8, at: [[-1.4, 0.9], [1.5, 2.8]] }, { c: 'black', leaf: 1.7, at: [[1.2, 0.2], [-0.4, 3.4]] }, { c: 'gold', leaf: 1.6, at: [[3.4, 0.9], [-2.4, -1.0]] }, ...wild]);
  else {
    const r = 5.2, h = 5.1, dome = (t: number, n: number, o: number): P2[] => Array.from({ length: n }, (_, k): P2 => { const a = (k / n) * 6.283 + o; return [-0.4 + Math.sin(a) * r * Math.cos(t), -1.2 + Math.cos(a) * r * Math.cos(t)]; });
    const at = (t: number): number => h * Math.sin(t) - 0.75;
    bushes(F, `in${tag}`, [{ c: 'red', leaf: 1.7, lift: at(0.62), at: dome(0.62, 11, 0.28) }, { c: 'black', leaf: 1.6, lift: at(0.95), at: dome(0.95, 8, 0.1) }, { c: 'gold', leaf: 1.6, lift: at(1.28), at: dome(1.28, 4, 0.5) }, { c: 'red', leaf: 1.7, at: [[-2.2, -2.6], [1.6, -2.4], [-0.4, -4]] }, { c: 'black', leaf: 1.6, at: [[-3, 0], [2.4, 0.2], [0, -0.8]] }, ...wild]);
  }
}
/** One Storehouse on a Source of its food. */
export function store(way: 'a' | 'b' | 'c', food: Food, id: number, m?: Market): void {
  const F = frameOf(id);
  clear();
  layer('berries'); layer('hunting');
  hideGrove(id);
  let h = ground(F);
  if (food === 2) { fishing(id, 'bay'); h = 0.62; level(F, 9.5, h, -3.4); } else level(F, 9.5, h);
  clearTrees(F, 17, (x, z) => z > -5 && z < 48 && Math.abs(x) < 26);
  swap(11, storeModel(way, food, m));
  if (m) noRacks(nothing());
  place(11, F.up, F.z, h);
  if (food === 0) berriesAt(F, way, 'one'); else layer('inone');
  earth([[...F.up.toArray(), ...F.z.toArray(), 7.6, 7.6, 0.4, 0.9]], [{ d: F.up, r: 18 }]);
}
export const view = (id: number, altitude: number, heading: number, ahead = 0): any => { const F = frameOf(id), D = ahead ? new Frame(F.dir(0, ahead).toArray(), F.z.toArray()) : F; return { dir: D.up.toArray(), toward: D.toward(heading, 20), altitude }; };
export const SITE = { berry: 3, hunt: 21, fish: 15 };
