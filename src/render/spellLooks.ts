/**
 * Spell looks: every number and colour of how a spell looks, in one table per spell, read by the drawing code each
 * frame. Elliott reviews a spell in the Spell Workshop (?spellshop=1) and says how it should look; the change is made
 * here. Spirit Bolt is the first and the quality template: later spells get a table of the same shape (Release,
 * Flight, Impact). Graphics only: never read by the rules.
 */
import * as THREE from 'three/webgpu';
import { SPELL_BOLT } from '../sim/spells';

export type LookValues = Record<string, number | string>;

/** Spirit Bolt: a ball of spirit fire thrown from the staff on a low arc, bursting where it lands. The live look
 *  (what players see); the proposed look under review is BOLT_DRAFT. */
export const BOLT_LOOK: LookValues = {
  // Release, at her staff's crystal.
  releaseMotes: 30, // motes thrown toward the target
  releaseFlash: 1.2, // flash at the crystal (0 = none)
  // Flight.
  coreColour: '#e6fff9', // the white-hot middle
  coreSize: 0.45, // m
  coreGlow: 3, // brightness
  haloColour: '#33ffdb', // the soft glow round it
  haloSize: 1.4, // m
  haloGlow: 0.6,
  trailColour: '#33ffdb', // trail, burst, ring and light colour
  trailRate: 160, // motes a second
  trailLife: 0.5, // s (trail length)
  trailSize: 0.13, // m
  trailSpread: 0.8, // m/s of drift
  trailGlow: 1.5,
  sparkRate: 25, // falling sparks a second
  arc: 0.18, // arc height as a share of the distance
  arcMax: 6, // m, highest arc
  light: 30, // light it casts on the ground
  lightRange: 10, // m
  // Impact.
  flashSize: 3, // m
  flashGlow: 5,
  burst: 40, // motes
  burstSpeed: 5, // m/s
  ring: 90, // motes racing out along the ground
  ringSpeed: 1.4, // x the blast radius a second
  ringGlow: 2.2,
  dust: 6, // puffs
  dustSize: 0.7, // m
  impactLight: 18,
  impactTime: 1.2, // s the impact light fades over
};

/** Spirit Bolt's proposed look, shown only in the Spell Workshop until Elliott approves it (then it becomes BOLT_LOOK):
 *  a white-hot core in a soft halo, a release flash at the staff and falling sparks. */
export const BOLT_DRAFT: LookValues = { ...BOLT_LOOK, releaseFlash: 1.2, coreSize: 0.45, haloSize: 1.4, trailRate: 160, trailSize: 0.13, sparkRate: 25 };

/** Spell id -> its proposed look (Spell Workshop only). */
export const SPELL_DRAFTS: Record<number, LookValues> = { [SPELL_BOLT]: BOLT_DRAFT };

/** Spell id -> its look table (Spirit Bolt only so far; the rest join one at a time). */
export const SPELL_LOOKS: Record<number, LookValues> = { [SPELL_BOLT]: BOLT_LOOK };

const colours = new Map<string, THREE.Color>();
/** A colour value as a (cached) THREE.Color. */
export const lookColour = (v: number | string): THREE.Color => {
  const k = String(v);
  let c = colours.get(k);
  if (!c) {
    c = new THREE.Color(k);
    colours.set(k, c);
  }
  return c;
};
export const lookNum = (t: LookValues, k: string): number => Number(t[k]);
