/**
 * Rising Path's look (step 48, the coordinator's design with Elliott's changes). The path itself is the rules' ground
 * morph, rolling up from her end to the far end; this adds what breaks the surface as each point starts to move:
 * rock and soil thrown up with dust on land, water sheeting off and spray where it leaves the sea, a few earthy gold
 * motes along the wave front. The ground then dries and grass grows back over it with the land's usual rules.
 *
 * Every number and colour is in RISE_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { RISE_LOOK, lookColour, lookNum } from './spellLooks';
import type { FireFx } from './fire';

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag: number, up: number) => void;

/** A point of the path as it moves (where it is now; was it under the sea; how high it goes, m; 0..1 of its rise). */
export interface RisePoint { at: THREE.Vector3; wet: boolean; rise: number; k: number }

const SOIL0 = new THREE.Color(0.24, 0.18, 0.12);
const SOIL1 = new THREE.Color(0.34, 0.27, 0.19);
const DUST0 = new THREE.Color(0.42, 0.36, 0.28);
const DUST1 = new THREE.Color(0.55, 0.5, 0.42);
const SAND0 = new THREE.Color(0.62, 0.55, 0.42);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

export class RiseFx {
  /** For the tools: bursts this frame. */
  bursts = 0;
  constructor(
    private readonly fire: FireFx,
    private readonly spawn: Spawn,
  ) {}

  private n(k: string): number {
    return lookNum(RISE_LOOK, k);
  }

  /** A point starts to rise (or be cut): the surface breaks there. */
  start(p: RisePoint, cam: THREE.Vector3): void {
    if (cam.distanceTo(p.at) > 180) return;
    this.bursts++;
    const up = p.at.clone().normalize();
    const big = Math.min(1, Math.abs(p.rise) / 3);
    if (p.wet) {
      const water = lookColour(RISE_LOOK.waterColour), foam = lookColour(RISE_LOOK.foamColour);
      // Spray bursting up as the land breaks the surface.
      for (let k = 0; k < this.n('sprayBits') * (0.5 + big); k++)
        this.fire.cloud(p.at.clone().add(new THREE.Vector3(rnd(0.8), rnd(0.8), rnd(0.8))), new THREE.Vector3(rnd(1.5), rnd(1.5), rnd(1.5)).addScaledVector(up, 2.5 + Math.random() * 3), 0.25, 0.9, 1.1, foam, water, -6, 0.4);
    } else {
      // Rock and soil thrown off, dust rolling.
      for (let k = 0; k < this.n('rockBits') * (0.3 + big); k++)
        this.fire.cloud(p.at.clone().add(new THREE.Vector3(rnd(0.7), rnd(0.7), rnd(0.7))), new THREE.Vector3(rnd(1.4), rnd(1.4), rnd(1.4)).addScaledVector(up, 1.5 + Math.random() * 2.5), 0.08 + Math.random() * 0.07, 0, 1.2, SOIL0, SOIL1, -9.8, 0.15);
      this.fire.cloud(p.at.clone().addScaledVector(up, 0.3), new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6)).addScaledVector(up, 0.4), 0.9, 1.3, 2.6, DUST0, DUST1, 0.1, 1);
    }
    // Earthy gold motes along the wave front.
    const gold = lookColour(RISE_LOOK.goldColour);
    for (let k = 0; k < this.n('motes'); k++) this.spawn(p.at.clone().addScaledVector(up, 0.2 + Math.random() * 0.6).add(new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6))), up.clone().multiplyScalar(0.6 + Math.random() * 0.6), 0.9 + Math.random() * 0.6, 0.04, 0.02, gold.clone().multiplyScalar(this.n('moteGlow')), 0.6, 0.05);
  }

  /** While a point that was under the sea rises: water sheets off it and sand trickles. */
  rising(p: RisePoint, dt: number, cam: THREE.Vector3): void {
    if (!p.wet || cam.distanceTo(p.at) > 140 || Math.random() > dt * this.n('sheetRate')) return;
    const up = p.at.clone().normalize();
    const water = lookColour(RISE_LOOK.waterColour), foam = lookColour(RISE_LOOK.foamColour);
    this.fire.cloud(p.at.clone().addScaledVector(up, 0.15).add(new THREE.Vector3(rnd(1), rnd(1), rnd(1))), new THREE.Vector3(rnd(1.2), rnd(1.2), rnd(1.2)).addScaledVector(up, 0.3), 0.3, 0.6, 0.9, water, foam, -5, 0.6);
    if (Math.random() < 0.4) this.fire.cloud(p.at.clone().addScaledVector(up, 0.1), new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6)), 0.06, 0, 0.8, SAND0, SOIL1, -8, 0.2);
  }
}
