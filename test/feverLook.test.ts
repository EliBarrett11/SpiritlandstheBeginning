/** Wasting Fever's look: when things happen, the face, and what is sent off to whom. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { faceAt } from '../src/render/feverFace';
import { FeverFx, type FeverSick } from '../src/render/feverFx';
import { shroomShape } from '../src/render/feverGround';
import { COUGH_EVERY, HEAL_S, PATCH_S, SPIRIT_GONE, blightAt, coughAt, coughFit, coughTick, murkAt, shroomAt, spiritAt } from '../src/render/feverRun';
import { R } from '../src/render/terrainMath';
import { LAND } from '../src/sim/spells';

const cam = new THREE.PerspectiveCamera();
cam.position.set(0, R + 20, 12);
const one = (id: number, x: number): FeverSick => ({ id, head: new THREE.Vector3(x, R + 1.55, 0), face: new THREE.Vector3(0, 0, 1), pow: 1 });

describe('Wasting Fever: when', () => {
  it('the spirit gathers on the way, breathes as it lands and blows apart', () => {
    expect(spiritAt(-1)).toBeNull();
    expect(spiritAt(-0.05)!.form).toBe(1);
    expect(spiritAt(0.4)!.jaw).toBeGreaterThan(0.9);
    expect(spiritAt(0.4)!.breath).toBe(1);
    expect(spiritAt(SPIRIT_GONE)!.apart).toBe(1);
  });
  it('the ground stays withered as long as a sickness lasts, then heals', () => {
    expect(PATCH_S).toBe(LAND.sick.ticks / 10);
    expect(blightAt(4).out).toBe(1);
    expect(blightAt(PATCH_S - 1).there).toBe(1);
    expect(blightAt(PATCH_S + HEAL_S).there).toBe(0);
  });
  it('mushrooms come up from the middle outward and have shrivelled by the end', () => {
    expect(shroomAt(0.5, 0, 0).grown).toBe(0);
    expect(shroomAt(1.6, 0, 0.5).grown).toBeGreaterThan(shroomAt(1.6, 1, 0.5).grown);
    for (const own of [0, 0.5, 0.98]) { expect(shroomAt(20, 1, own).dead).toBe(0); expect(shroomAt(PATCH_S + 5, 1, own).dead).toBe(1); }
  });
  it('the murk goes when the cloud of the rules does', () => {
    expect(murkAt(3, 2).thick).toBe(1);
    expect(murkAt(7, -2).thick).toBe(0);
  });
  it('each one coughs by their own clock, in step with the sound', () => {
    for (const id of [0, 3, 77]) for (const t of [5, 900, 12345]) {
      const at = coughTick(coughFit(t, id), id);
      expect(at).toBeLessThanOrEqual(t);
      expect(t - at).toBeLessThan(COUGH_EVERY);
      expect(coughAt(t, id)).toBeCloseTo((t - at) / 10, 5);
    }
  });
});

describe('Wasting Fever: shapes', () => {
  it('a hollow-eyed face whose mouth opens', () => {
    expect(faceAt(0, 0.2, 0, 0)).toBeLessThan(0); // solid within
    expect(faceAt(0.128, 0.03, 0.27, 0)).toBeGreaterThan(0); // the eye is a hole
    expect(faceAt(0, 0.0, 0.33, 0)).toBeLessThan(0); // the nose between them is not
    expect(faceAt(0, -0.42, 0.2, 1)).toBeGreaterThan(faceAt(0, -0.42, 0.2, 0));
    expect(faceAt(0.2, 0.1, 0.1, 0.5)).toBe(faceAt(-0.2, 0.1, 0.1, 0.5));
  });
  it('a mushroom stands on its foot and has a cap', () => {
    const g = shroomShape(); g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(1, 5);
    expect(g.boundingBox!.max.x).toBeGreaterThan(0.3);
  });
});

describe('Wasting Fever: from one to the next', () => {
  it('a thread of spores goes to whoever catches it, and it leaves the well in a breath', () => {
    const fx = new FeverFx(() => 0), sent = (sick: FeverSick[], headOf?: (id: number) => THREE.Vector3 | null): number => { fx.update(0.001, cam, [], [], sick, [], headOf); return fx.counts.puffs; };
    sent([one(1, 0)]);
    for (let i = 0; i < 20; i++) fx.update(0.05, cam, [], [], [one(1, 0)], []);
    expect(sent([one(1, 0), one(2, 1.2)])).toBeGreaterThan(80);
    expect(sent([one(1, 0), one(2, 1.2)])).toBeLessThan(20);
    expect(sent([one(2, 1.2)], () => new THREE.Vector3(0, R + 1.55, 0))).toBeGreaterThan(40);
    // (One who died of it breathes nothing out.)
    expect(sent([], () => null)).toBeLessThan(20);
  });
  it('those caught in the cloud itself get no thread', () => {
    const fx = new FeverFx(() => 0), at = new THREE.Vector3(0, R, 0), cloud = { id: 5, at, r: 5, t: 0.1, left: 4.9 };
    fx.update(0.001, cam, [], [cloud], [one(1, 0)], []);
    const before = fx.counts.puffs;
    fx.update(0.001, cam, [], [cloud], [one(1, 0), one(2, 1)], []);
    expect(fx.counts.puffs - before).toBeLessThan(80);
    expect(fx.blights.length).toBe(1);
  });
});
