/**
 * Step 7e: the Shieldbearer, Emberthrower, Truthsinger, Shade and Wanderer.
 * - Rules: training keeps the Kin (id, body seed, tribe); the Shade's disguise (`disguisedAs`) is deterministic, only a
 *   Shade can take one, only of another tribe, and a reveal drops it.
 * - Bake: every body has each role's gear in its own three detail levels (styles 200 + 10 role), fitted to it
 *   (near the body, skinned to real bones with whole weights); no gear in the Kin's own levels.
 * - Clips: every clip the roles' actions play is in the bake (they reuse the 7c clips, which kinClips.test.ts checks
 *   for bone lengths and foot slide).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_WANDERER } from '../src/sim/units';

describe('warrior rules (step 7e)', () => {
  it('training keeps the Kin; the Shade disguise is deterministic and checked', () => {
    const run = (): World => {
      const w = new World(5);
      w.issue({ kind: 'spawnKin', village: 0, count: 30, wander: true });
      for (let t = 0; t < 400; t++) {
        if (t === 20) {
          w.issue({ kind: 'train', ids: [1, 2], role: ROLE_SHADE });
          w.issue({ kind: 'train', ids: [3], role: ROLE_SHIELD });
          w.issue({ kind: 'train', ids: [4], role: 9 });
        }
        if (t === 40) {
          w.issue({ kind: 'disguise', id: 1, tribe: 2 });
          w.issue({ kind: 'disguise', id: 2, tribe: w.units.list.find((u) => u.id === 2)!.tribe });
          w.issue({ kind: 'disguise', id: 3, tribe: 1 });
        }
        if (t === 200) w.issue({ kind: 'reveal', id: 1 });
        if (t === 250) w.issue({ kind: 'disguise', id: 1, tribe: 3 });
        w.step();
      }
      return w;
    };
    const a = run(), b = run();
    expect(a.checksum()).toBe(b.checksum());
    const u = (id: number) => a.units.list.find((x) => x.id === id)!;
    const fresh = new World(5);
    fresh.issue({ kind: 'spawnKin', village: 0, count: 30, wander: true });
    fresh.step();
    // The same people (look seed, tribe) after training.
    for (const id of [1, 2, 3, 4]) {
      expect(u(id).appearance).toBe(fresh.units.list.find((x) => x.id === id)!.appearance);
      expect(u(id).tribe).toBe(fresh.units.list.find((x) => x.id === id)!.tribe);
    }
    expect([u(1).role, u(2).role, u(3).role, u(4).role]).toEqual([ROLE_SHADE, ROLE_SHADE, ROLE_SHIELD, ROLE_KIN]);
    // Shade 1: disguised as tribe 2, revealed, then disguised as tribe 3. Shade 2: not as its own tribe. Shieldbearer: never.
    expect(u(1).disguisedAs).toBe(3);
    expect(u(2).disguisedAs).toBe(-1);
    expect(u(3).disguisedAs).toBe(-1);
    // Training again drops a disguise.
    a.issue({ kind: 'train', ids: [1], role: ROLE_WANDERER });
    a.step();
    expect(u(1).disguisedAs).toBe(-1);
    // The disguise is in the checksum (a run that differs only by it differs).
    const c = run();
    c.issue({ kind: 'reveal', id: 1 });
    const d = run();
    c.step();
    d.step();
    expect(c.checksum()).not.toBe(d.checksum());
  });
});

interface Manifest {
  floatsPerVertex: number; kinds: Record<string, number>; bones: { name: string }[];
  clips: { name: string }[];
  bodies: { name: string; height: number; lods: { vOff: number; vCount: number; iOff: number; iCount: number }[] }[];
  layout: Record<string, { offset: number; bytes: number }>;
}
const m = JSON.parse(readFileSync('public/units/kin.json', 'utf8')) as Manifest;
const bin = readFileSync('public/units/kin.bin');
const view = <T>(C: new (b: ArrayBuffer) => T, k: string): T => new C(bin.buffer.slice(bin.byteOffset + m.layout[k].offset, bin.byteOffset + m.layout[k].offset + m.layout[k].bytes));
const V = view(Float32Array, 'vertices');
const B = view(Uint8Array, 'bones');
const F = m.floatsPerVertex;

describe('warrior gear bake (step 7e)', () => {
  it('every body has every role\'s gear, fitted and skinned, in its own levels', () => {
    for (const b of m.bodies) {
      expect(b.lods.length, b.name).toBe(18);
      for (const [l, L] of b.lods.entries()) {
        const styles = new Map<number, number>();
        let far = 0;
        for (let v = L.vOff; v < L.vOff + L.vCount; v++) {
          const st = V[v * F + 13];
          styles.set(st, (styles.get(st) ?? 0) + 1);
          if (l >= 3) {
            const x = V[v * F], y = V[v * F + 1], z = V[v * F + 2];
            // Within reach of the body (the spear: 2.1 m, through the hand).
            if (Math.hypot(x, z) > 1.7 || y < -0.15 || y > b.height + 1.1) far++;
            const bi = [0, 1, 2, 3].map((k) => B[v * 8 + k]), bw = [4, 5, 6, 7].map((k) => B[v * 8 + k]);
            expect(bi.every((x) => x < m.bones.length), `${b.name} bones`).toBe(true);
            expect(bw.reduce((s, x) => s + x, 0), `${b.name} weights`).toBe(255);
          }
        }
        const gear = [1, 2, 3, 4, 5].map((r) => styles.get(200 + 10 * r) ?? 0);
        if (l < 3) expect(gear.every((n) => n === 0), `${b.name} lod ${l} has no gear`).toBe(true);
        else {
          // lods 3 + 3 (role - 1) + detail: that role's gear only.
          const role = 1 + Math.floor((l - 3) / 3);
          expect(gear[role - 1], `${b.name} lod ${l} role ${role}`).toBeGreaterThan(40);
          expect([...styles.keys()], `${b.name} lod ${l} only role ${role}`).toEqual([200 + 10 * role]);
          expect(far, `${b.name} lod ${l}: gear vertices far from the body`).toBe(0);
        }
      }
    }
  });

  it('every clip the roles play is baked', () => {
    // From KinView.roleAct (src/render/kin.ts) and the Shade's sneak.
    const used = ['club-ready', 'club-swing-a', 'club-swing-b', 'block', 'lift', 'tie', 'talk-a', 'point', 'kneel', 'rise', 'turn-left', 'turn-right', 'flinch-front', 'flinch-back', 'walk-up', 'walk', 'run', 'wade', 'die-a', 'die-b'];
    const names = new Set(m.clips.map((c) => c.name));
    for (const n of used) expect(names.has(n), n).toBe(true);
    void ROLE_EMBER;
  });
});
