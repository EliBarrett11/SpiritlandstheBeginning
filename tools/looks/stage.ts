/* eslint-disable @typescript-eslint/no-explicit-any */
// Buildings of the options, put into the running game: a building's slot (its rules type) gets another model, and more of them are drawn.
import * as THREE from 'three/webgpu';
import type { HutModel } from '../../src/render/hutKit';
import { Frame, height, S, shape } from './lib';
/** Rules type -> the red tribe's model. */
const SLOT: Record<number, number> = { 4: 36, 5: 37, 6: 38, 7: 39, 8: 40, 9: 41, 10: 42, 11: 44 };
export const swap = (type: number, row: HutModel[]): void => S.huts.swap(SLOT[type], row);
const extra = (): any[] => {
  if (!S.__extra) {
    S.__extra = [];
    const sync = S.huts.sync.bind(S.huts);
    S.huts.sync = (l: any[]) => { const hide = S.__hide as Set<number> | undefined; sync([...(hide ? l.filter((t) => !hide.has(t.key)) : l), ...S.__extra]); S.huts.snap(); };
  }
  return S.__extra;
};
/** The log racks beside a Storehouse: left out where the new market stands. */
export const noRacks = (row: HutModel[]): void => S.huts.swap(17, row);
export const clear = (): void => { extra().length = 0; };
let key = 900000;
export function place(type: number, dir: THREE.Vector3, fwd: THREE.Vector3, level: number, more: any = {}): void {
  extra().push({ key: key++, type, dir: dir.toArray(), fwd: fwd.toArray(), levelM: level, size: 0, fromSize: -1, progress: 1, finished: true, damage: 0, fire: 0, ruinS: -1, tribe: 0, use: 1, scale: [1, 1], pulse: 0, logs: 0.6, heart: 2, stalls: 0, ...more });
}
/** Level ground r m round the middle, running out into the land. deep: only as far back as this (a shore). */
export function level(F: Frame, r: number, to: number, back = -999): void {
  shape(F, r + 8, (x, z, h) => { const q = Math.max(Math.hypot(x, z) - r, (back - z) * 1.6, 0), w = Math.max(0, 1 - q / 7); return h + (to - h) * w * w * (3 - 2 * w); });
}
export const ground = (F: Frame): number => height(F.up);
