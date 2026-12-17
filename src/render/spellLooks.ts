/**
 * Spell looks: every number and colour of how a spell looks, in one table per spell, read by the drawing code each
 * frame. Elliott reviews a spell in the Spell Workshop (?spellshop=1) and says how it should look; the change is made
 * here. Spirit Bolt is the first and the quality template: later spells get a table of the same shape (Release,
 * Flight, Impact). Graphics only: never read by the rules.
 */
import * as THREE from 'three/webgpu';
import { SPELL_BOLT } from '../sim/spells';

export type LookValues = Record<string, number | string>;

/** Spirit Bolt (Elliott 2026-12-17): three cyan bolts leave her free hand, weave round each other on a low arc with
 *  line-shaped trails, and crash down together (drawn by src/render/boltFx.ts). */
export const BOLT_LOOK: LookValues = {
  // Release, at her free hand.
  releaseMotes: 40, // motes thrown toward the target
  releaseFlash: 1.5, // flash at the hand
  // Colours.
  coreColour: '#effffd', // white-hot heads and ribbon cores
  trailColour: '#2fe8ff', // the cyan of the bolts, trails, sparks, shockwave and light
  deepColour: '#0b6cff', // the trails' tails cool to this
  // Flight.
  strands: 3, // bolts
  weaveTurns: 2.2, // turns round each other in a flight
  weaveRadius: 0.55, // m, widest apart (mid-flight)
  arc: 0.22, // arc height as a share of the distance
  arcMax: 7, // m, highest arc
  headSize: 0.45, // m
  headGlow: 4,
  haloSize: 1.1, // m
  haloGlow: 1,
  ribbonWidth: 0.45, // m, each trail's glow
  coreWidth: 0.09, // m, each trail's white-hot line
  trailLife: 0.28, // s, trail length
  trailGlow: 1.6,
  sparkRate: 60, // sparks a second per bolt
  light: 40, // light it casts while flying
  lightRange: 12, // m
  // Impact.
  flashSize: 4, // m
  flashGlow: 8,
  burst: 120, // spirit sparks
  burstSpeed: 9, // m/s
  embers: 80, // embers skidding over the ground
  dust: 10, // puffs
  dustSize: 1.1, // m
  shockRadius: 1.8, // x the blast radius
  shockTime: 0.45, // s
  shockGlow: 3.5,
  scorchTime: 2.5, // s the scorch glows
  scorchGlow: 1.2,
  impactLight: 45,
  impactTime: 0.9, // s the impact light fades over
  shake: 0.35, // m, the camera's thump (near)
};

/** Spell id -> its proposed look (Spell Workshop only). */
export const SPELL_DRAFTS: Record<number, LookValues> = {};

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
