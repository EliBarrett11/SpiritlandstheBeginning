// The Wanderers: people of no tribe with their own clothes, walks and rests, a staff they hold or lay down, and camps
// that are laid out where a band rests and gone when it moves on.
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { NomadCamps, STAFF_HOLD, STAFF_LONG, bedGeometry, breakGeometry, bundleGeometry, hearthGeometry, staffGeometry, type CampBand } from '../src/render/nomads';
import { NOMAD_DOWN_S, PEOPLE_CLIPS, PEOPLE_ROLES, clipSeconds, outfitOf, type ClipsFile } from '../src/render/peopleClips';
import { RESTS } from '../src/render/rest';
import { gaitOf, onFeet } from '../src/render/stride';
import { R } from '../src/render/terrainMath';
import { ROLE_KIN, ROLE_WANDERER } from '../src/sim/units';

describe('the Wanderers', () => {
  it('are drawn as the new people, in clothes of their own', () => {
    expect(PEOPLE_ROLES).toContain(ROLE_WANDERER);
    expect(outfitOf(ROLE_WANDERER)).toBe('nomad');
    expect(outfitOf(ROLE_KIN)).toBe('kin');
  });
  it('have walks, a run and rests of their own, and sit with their feet off the ground', () => {
    for (const c of ['walk', 'brisk', 'run', 'flee']) for (let id = 0; id < 20; id++) expect(gaitOf(ROLE_WANDERER, id, c)).toMatch(/^nomad-/);
    for (const [c] of RESTS[ROLE_WANDERER]) expect(c).toMatch(/^nomad-/);
    for (const c of ['nomad-down', 'nomad-sit', 'nomad-up']) expect(onFeet(c)).toBe(false);
    expect(onFeet('nomad-walk')).toBe(true);
  });
  it('the shapes are whole: the staff as long as it should be, everything a camp has standing on the ground', () => {
    const size = (g: THREE.BufferGeometry): THREE.Box3 => { g.computeBoundingBox(); for (const x of g.attributes.position.array) expect(Number.isFinite(x)).toBe(true); return g.boundingBox!; };
    const s = size(staffGeometry());
    expect(s.min.y).toBeCloseTo(-STAFF_HOLD);
    expect(s.max.y - s.min.y).toBeCloseTo(STAFF_LONG);
    for (const g of [hearthGeometry(), bedGeometry(), breakGeometry(), bundleGeometry()]) {
      const b = size(g);
      expect(b.min.y).toBeGreaterThan(-0.2);
      expect(b.min.y).toBeLessThan(0.06);
    }
  });
});

describe('their camps', () => {
  const camp = [0, 1000, 0], point = 7;
  it('lights no fire on a cliff', () => {
    const steep = new NomadCamps({
      bands: () => [{ id: 1, ids: [1, 2, 3], camp, state: 0 }], people: () => [], ground: (x) => x * 400, point: () => point, sees: () => true,
    }, { c: new THREE.Texture(), n: new THREE.Texture() });
    for (let k = 0; k < 40; k++) steep.update(new THREE.PerspectiveCamera(), 0.25, 0);
    expect(steep.fires.length).toBe(0);
  });
  const make = (bands: CampBand[], seen: { v: boolean }, people: number[][] = []): NomadCamps => new NomadCamps({
    bands: () => bands, people: () => people, ground: () => 0, point: () => point, sees: () => seen.v,
  }, { c: new THREE.Texture(), n: new THREE.Texture() });
  const cam = new THREE.PerspectiveCamera();
  const run = (c: NomadCamps, s: number): void => { for (let t = 0; t < s; t += 0.05) c.update(cam, 0.05, 0); };
  const smokes = (c: NomadCamps): number => ((c.group.getObjectByName('nomad-smoke') as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount;
  it('burn where a band rests, and are packed up when it walks on', () => {
    const band = { id: 1, ids: [1, 2, 3], camp, state: 0 }, c = make([band], { v: true });
    run(c, 6);
    expect(c.fires).toHaveLength(1);
    expect(Math.hypot(c.fires[0].x, c.fires[0].z)).toBeLessThan(0.1);
    expect(c.fires[0].y).toBeCloseTo(R, 0);
    band.state = 1;
    run(c, 3);
    expect(c.fires).toHaveLength(0);
    run(c, 10);
    expect(smokes(c)).toBe(0);
  });
  it('never put the fire under someone', () => {
    const c = make([{ id: 1, ids: [1], camp, state: 0 }], { v: true }, [[0, 1000, 0]]);
    run(c, 5);
    expect(Math.hypot(c.fires[0].x, c.fires[0].z)).toBeGreaterThan(0.8);
  });
  it('out of sight nothing shows, not even the smoke, and in sight again both do', () => {
    const band = { id: 1, ids: [1, 2], camp, state: 0 }, seen = { v: false }, hidden = make([band], seen);
    run(hidden, 6);
    expect(hidden.fires).toHaveLength(0);
    expect(smokes(hidden)).toBe(0);
    seen.v = true;
    run(hidden, 1);
    expect(hidden.fires).toHaveLength(1);
    expect(smokes(hidden)).toBe(1);
    seen.v = false;
    run(hidden, 0.6);
    expect(smokes(hidden)).toBe(0);
  });
});

const load = (who: string): ClipsFile | null => (existsSync(`public/people/${who}_clips.json`) ? JSON.parse(readFileSync(`public/people/${who}_clips.json`, 'utf8')) : null);
const files = [load('man'), load('woman')];
describe.skipIf(!files[0] || !files[1])('their clips', () => {
  it('are all there; those on their feet hold the staff, those on the ground do not', () => {
    for (const F of files) for (const n of PEOPLE_CLIPS.filter((c) => c.startsWith('nomad-'))) {
      expect(Object.keys(F!.clips)).toContain(n);
      expect(F!.clips[n].prop?.kind === 'staff', n).toBe(onFeet(n));
    }
  });
  it('sitting down ends where sitting begins, and takes as long as the game thinks', () => {
    for (const F of files) {
      const down = F!.clips['nomad-down'], sit = F!.clips['nomad-sit'];
      expect(clipSeconds(down)).toBeCloseTo(NOMAD_DOWN_S);
      down.q.forEach((q, b) => { let d = 0; for (let k = 0; k < 4; k++) d += q[4 * (down.frames - 1) + k] * sit.q[b][k]; expect(2 * Math.acos(Math.min(1, Math.abs(d))), F!.bones[b]).toBeLessThan(0.06); });
    }
  });
});
