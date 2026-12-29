import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { TRIBE_DYES, TRIBE_LIGHT } from '../src/render/buildings';
import { buildEmberLodge, buildShadeLodge, buildShieldLodge, buildTower, buildTruthLodge } from '../src/render/lodgeKit';
import { KIND, lodOpts, LODS } from '../src/render/hutKit';
import { headband, shawl } from '../src/render/tribeCloth';
import { TribeRings } from '../src/render/tribeRings';
import { TRIBE_SIGNS } from '../src/render/tribeSigns';
import { settings } from '../src/ui/settings';

/** Step 108: telling the tribes apart at a glance. */
describe('tribe colours and signs', () => {
  it('gives each tribe its own dye, light and sign', () => {
    const c = TRIBE_DYES.map((h) => new THREE.Color(h).convertLinearToSRGB());
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
      expect(Math.hypot(c[a].r - c[b].r, c[a].g - c[b].g, c[a].b - c[b].b)).toBeGreaterThan(0.35);
    }
    expect(new Set(TRIBE_LIGHT.map(String)).size).toBe(4);
    expect(TRIBE_SIGNS).toHaveLength(4);
    expect(new Set(TRIBE_SIGNS.map((s) => JSON.stringify(s))).size).toBe(4);
  });

  it('puts the sign on every lodge and the tower, at every detail level', () => {
    for (let l = 0; l < LODS; l++) for (const make of [buildShieldLodge, buildEmberLodge, buildTruthLodge, buildShadeLodge, buildTower]) {
      const m = make(lodOpts(l), 3), kinds = new Set<number>();
      for (const g of [m.opaque, m.cutout]) for (let i = 1; i < g.a.length; i += 4) kinds.add(g.a[i]);
      expect(kinds.has(KIND.sign), make.name).toBe(true);
    }
  });

  it('cuts a shoulder cloth from a body and fits a headband round a head', () => {
    // A stand-in body: a capsule up to 1.4 m, moved by bones 3 and 5.
    const g = new THREE.CapsuleGeometry(0.16, 1.08, 12, 24).toNonIndexed();
    g.translate(0, 0.7, 0);
    const n = g.attributes.position.count;
    const I = new Float32Array(n * 4), W = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { I[i * 4] = 3; I[i * 4 + 1] = 5; W[i * 4] = 0.7; W[i * 4 + 1] = 0.3; }
    g.setAttribute('pI', new THREE.BufferAttribute(I, 4));
    g.setAttribute('pW', new THREE.BufferAttribute(W, 4));
    const s = shawl(g), h = headband([g], 9);
    s.computeBoundingBox();
    expect(s.attributes.position.count).toBeGreaterThan(30);
    expect(s.boundingBox!.min.y).toBeGreaterThan(1.1);
    for (const x of [s, h]) for (let i = 0; i < x.attributes.pW.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += x.attributes.pW.getComponent(i, k);
      expect(sum).toBeCloseTo(1, 4);
      expect(Number.isFinite(x.attributes.position.getX(i) + x.attributes.normal.getY(i))).toBe(true);
    }
    expect(h.attributes.pI.getX(0)).toBe(9);
  });

  it('keeps the ground rings off unless the player wants them', () => {
    expect(settings.tribeRings).toBe(false);
    const r = new TribeRings();
    r.begin();
    r.end();
    expect(r.enabled).toBe(false);
    expect(r.mesh.visible).toBe(false);
    r.begin();
    r.add(new THREE.Vector3(0, 200, 0), 2);
    r.end();
    expect(r.mesh.count).toBe(1);
  });

  it('shows a disguised Shade in the tribe it pretends to be', () => {
    const kin = readFileSync(new URL('../src/render/kin.ts', import.meta.url), 'utf8');
    // (A Wanderer is of no tribe: -1, a grey outline.)
    expect(kin).toContain('each(p.id, p.feet, p.drawRole === ROLE_WANDERER ? -1 : p.drawTribe)');
    expect(kin).toMatch(/standIns\.setColorAt\(nStand, col\.set\(TRIBE_DYES\[p\.drawTribe\]\)/);
  });
});
