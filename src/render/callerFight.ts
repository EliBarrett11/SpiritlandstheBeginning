/**
 * Step 207 (Elliott: each fight as good as it can look): the Shaman's own fighting. The rules always gave her a blow with her
 * staff; here it is drawn: her guard, three blows and one for a foe on the ground, her steps into them so that the staff meets
 * the body it is meant for, and what the others' blows do to her. Looks only: the rules decide when she swings and what it does.
 */
import type * as THREE from 'three/webgpu';
import { COMBAT } from '../sim/economy';
import { BLOW_S } from './brawl';
import type { PeopleClip } from './peopleClips';

/** Someone in a fight, as last drawn (kin.ts and caller.ts each give theirs to the other). */
export interface Fighter {
  id: number; dir: THREE.Vector3; feet: THREE.Vector3; head: THREE.Vector3;
  /** Fights crouched (a Shade): her blows come down to it. */
  low?: boolean;
  /** The last blow drawn; whether it is on its feet, lies on the ground or is getting up; half as tall again (a Shaman). */
  blow: string; pose: 'up' | 'lying' | 'rising' | 'gone'; tall: boolean;
}
export interface Fighters {
  fighter(id: number): Fighter | null;
  /** Where a bone of them is, as last drawn (world). */
  boneOf(id: number, bone: string, out: THREE.Vector3): boolean;
}

/** How far in front of her feet the staff (or her foot) strikes as it lands (cm in her own measure, times her scale), the bone it goes for, the body's surface in front of that. */
const REACH: Readonly<Partial<Record<PeopleClip, { reach: number; at: string; skin: number }>>> = {
  'spirit-smash-low': { reach: 118, at: 'head', skin: 0 }, 'spirit-sweep-low': { reach: 116, at: 'head', skin: 0.08 }, 'spirit-thrust-low': { reach: 148, at: 'head', skin: 0.12 },
  'spirit-smash': { reach: 121, at: 'head', skin: 0 }, 'spirit-sweep': { reach: 116, at: 'spine_04', skin: 0.1 }, 'spirit-kick': { reach: 98, at: 'spine_04', skin: 0.12 },
  'spirit-thrust': { reach: 150, at: 'spine_04', skin: 0.14 }, 'spirit-fell': { reach: 116, at: 'spine_04', skin: 0 },
};
const BLOWS: readonly PeopleClip[] = ['spirit-smash', 'spirit-sweep', 'spirit-thrust', 'spirit-kick'];
/** How far apart she keeps their feet and hers between blows (cm in her measure); how long she stays on guard after a fight (s). */
const APART = 140, MEASURE = 0.00955, GUARD_S = 1.5;
export const LAND_S = COMBAT.meleeLand * 0.1;
const ease = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export interface CallerFight {
  foe: number; swing: number;
  /** Her blow and its time (s); what a blow did to her, and its time. */
  as: PeopleClip | null; t: number; last: PeopleClip | null; hurt: PeopleClip | null; hurtT: number;
  /** Seconds more on guard. */
  guard: number;
  stepTo: number; stepIn: number; room: number;
}
export const newCallerFight = (): CallerFight => ({ foe: 0, swing: -1, as: null, t: 0, last: null, hurt: null, hurtT: 0, guard: 0, stepTo: 0, stepIn: 0, room: 0 });

/** The rules began a swing `ago` seconds since: which blow it is (never the same twice running). */
export function swingStaff(f: CallerFight, id: number, swing: number, ago: number, shove: boolean, foe: Fighter | null): void {
  let as: PeopleClip;
  if (foe?.pose === 'lying') as = 'spirit-fell';
  else if (shove) as = 'spirit-thrust';
  else {
    const set = BLOWS.filter((b) => b !== f.last && !(foe?.pose === 'rising' && b === 'spirit-thrust') && !((foe?.low || foe?.pose === 'rising') && b === 'spirit-kick'));
    const h = Math.imul((id + 1) ^ Math.imul(swing + 7, 0x85ebca6b), 0xc2b2ae35);
    as = set[((h ^ (h >>> 15)) >>> 0) % set.length];
  }
  f.last = as;
  f.as = foe?.low && as !== 'spirit-fell' ? `${as}-low` as PeopleClip : as;
  f.t = Math.max(0, ago - 0.1);
  f.hurt = null;
}

/** What a blow does to her: she gives to it, but her own, once begun, she carries through. */
export function struckStaff(f: CallerFight, blow: string): boolean {
  if (f.as && f.t < 0.6) return false;
  f.as = null;
  f.hurt = /hook|cut|slash|sweep|slap|rap/.test(blow) ? 'spirit-hurt-side' : 'spirit-hurt-low';
  f.hurtT = 0;
  return true;
}

/** One frame of her clocks; her clip while she fights (null: whatever else she does). */
export function stepClocks(f: CallerFight, dt: number, up: boolean): void {
  if (!up) { f.as = f.hurt = null; return; }
  if (f.as && (f.t += dt) >= BLOW_S) f.as = null;
  if (f.hurt && (f.hurtT += dt) >= 0.85) f.hurt = null;
  f.guard = f.foe ? GUARD_S : Math.max(0, f.guard - dt);
}
export function fightClip(f: CallerFight, speed: number, foeM: number): PeopleClip | null {
  if (f.hurt) return f.hurt;
  if (f.as) return f.as;
  if (speed > 0.5) return f.foe && foeM < 7 ? 'spirit-advance' : null;
  return f.guard > 0 && (!f.foe || foeM < 9) ? 'spirit-guard' : null;
}

/** How far along her own facing she is drawn from where the rules have her (m): room between blows, a step into each. */
export function stepRoom(f: CallerFight, dt: number, foeAt: number, strikeAt: number | null, scale: number): number {
  const S = f.as ? REACH[f.as] : undefined;
  let k = 0;
  if (S) {
    if (f.t <= LAND_S && strikeAt !== null) f.stepTo = Math.max(-1.2, Math.min(0.7, strikeAt - S.skin - S.reach * MEASURE * scale));
    k = ease(0.06, LAND_S - 0.02, f.t) * (1 - ease(LAND_S + 0.25, 1.1, f.t));
  }
  const most = 3.5 * dt, go = (S ? f.stepTo * k : 0) - f.stepIn;
  f.stepIn += Math.max(-most, Math.min(most, go));
  const want = foeAt > 0 && foeAt < 4 ? Math.max(0, Math.min(1, APART * MEASURE * scale - foeAt)) : 0;
  f.room += (want - f.room) * (1 - Math.exp(-dt * 5));
  return f.stepIn - f.room * (1 - k);
}
export const strikeBone = (f: CallerFight): string | null => (f.as ? REACH[f.as]?.at ?? null : null);
