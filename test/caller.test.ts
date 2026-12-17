/**
 * Step 7d: the Spiritcaller's bake (public/units/caller.bin, from `npm run units:caller`). Each of the four masks
 * covers her face from every angle (a ring of cameras round the head, also from above and below: every ray to a
 * point of the face hits the mask, the hood or another part first); her looping clips close cleanly; and the rules
 * place one by her village.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { World, DEFAULT_SEED } from '../src/sim';
import { CALLER, KIN, UNIT_RULES } from '../src/sim/units';

interface Manifest {
  floatsPerVertex: number; kinds: Record<string, number>; masks: string[]; maskEyes: number[][]; bones: { name: string }[]; framesPerBody: number;
  clips: { name: string; loop: boolean; frames: number; rows: number; start: number }[];
  head: number[][]; eyes: number[]; lods: { vOff: number; vCount: number; iOff: number; iCount: number }[];
  layout: Record<string, { offset: number; bytes: number }>;
}
const m = JSON.parse(readFileSync('public/units/caller.json', 'utf8')) as Manifest;
const bin = readFileSync('public/units/caller.bin');
const view = <T>(C: new (b: ArrayBuffer) => T, k: string): T => new C(bin.buffer.slice(bin.byteOffset + m.layout[k].offset, bin.byteOffset + m.layout[k].offset + m.layout[k].bytes));
const V = view(Float32Array, 'vertices');
const I = view(Uint32Array, 'indices');
const A = view(Uint16Array, 'anim');
const F = m.floatsPerVertex;
const h2f = (h: number): number => {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  return e === 0 ? s * f * 2 ** -24 : s * (1 + f / 1024) * 2 ** (e - 15);
};

describe('Spiritcaller masks', () => {
  const lod = m.lods[0];
  const eyes = m.eyes;
  const centre = [0, eyes[1] - 0.03, eyes[2] - 0.1];
  // The triangles near the head, per mask (style 0 is always drawn; style k + 1 only with mask k). Hands excluded.
  const tris = (mask: number): Float32Array => {
    const out: number[] = [];
    for (let t = lod.iOff; t < lod.iOff + lod.iCount; t += 3) {
      const vs = [I[t], I[t + 1], I[t + 2]].map((v) => (lod.vOff + v) * F);
      if (vs.some((o) => V[o + 8] === m.kinds.skin)) continue;
      const st = V[vs[0] + 13];
      if (st !== 0 && st !== mask + 1) continue;
      // The eye holes are cut in the shader: leave out mask triangles whose middle is in an eye.
      if (V[vs[0] + 8] === m.kinds.mask) {
        const [ea, ey, ra, ry] = m.maskEyes[mask];
        const ua = vs.reduce((s, o) => s + V[o + 6], 0) / 3 / 0.12, uy = vs.reduce((s, o) => s + V[o + 7], 0) / 3;
        if ([ea, -ea].some((e) => ((ua - e) / ra) ** 2 + ((uy - ey) / ry) ** 2 < 1)) continue;
      }
      if (vs.every((o) => Math.hypot(V[o] - centre[0], V[o + 1] - centre[1], V[o + 2] - centre[2]) > 0.4)) continue;
      for (const o of vs) out.push(V[o], V[o + 1], V[o + 2]);
    }
    return new Float32Array(out);
  };
  const hit = (T: Float32Array, o: number[], d: number[], maxT: number): boolean => {
    for (let k = 0; k < T.length; k += 9) {
      const e1 = [T[k + 3] - T[k], T[k + 4] - T[k + 1], T[k + 5] - T[k + 2]];
      const e2 = [T[k + 6] - T[k], T[k + 7] - T[k + 1], T[k + 8] - T[k + 2]];
      const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
      const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const s = [o[0] - T[k], o[1] - T[k + 1], o[2] - T[k + 2]];
      const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv;
      if (u < -1e-5 || u > 1 + 1e-5) continue;
      const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
      const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
      if (v < -1e-5 || u + v > 1 + 1e-5) continue;
      const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
      if (t > 1e-4 && t < maxT) return true;
    }
    return false;
  };
  // Points on her face (where a face would be under the mask): brow to chin, cheek to cheek.
  const face: number[][] = [];
  for (const x of [-0.05, 0.003, 0.05]) for (const y of [0.03, -0.03, -0.08, -0.12]) face.push([x, eyes[1] + y, eyes[2] - 0.012 - Math.abs(x) * 0.5 + (y < -0.06 ? -0.02 : 0)]);
  for (const name of m.masks) {
    it(`the ${name} mask hides her face from every angle`, () => {
      const T = tris(m.masks.indexOf(name));
      const seen: string[] = [];
      for (let el = -30; el <= 90; el += 20) for (let az = 0; az < 360; az += 15) {
        const e = (el * Math.PI) / 180, a = (az * Math.PI) / 180;
        const cam = [centre[0] + Math.sin(a) * Math.cos(e) * 1.5, centre[1] + Math.sin(e) * 1.5, centre[2] + Math.cos(a) * Math.cos(e) * 1.5];
        for (const f of face) {
          const d = [f[0] - cam[0], f[1] - cam[1], f[2] - cam[2]];
          const len = Math.hypot(d[0], d[1], d[2]);
          if (!hit(T, cam, d.map((x) => x / len), len - 0.002)) seen.push(`el ${el} az ${az} point ${f.map((x) => x.toFixed(2))}`);
        }
      }
      const byEl: Record<string, number> = {};
      for (const s of seen) { const k = s.split(' az')[0]; byEl[k] = (byEl[k] ?? 0) + 1; }
      if (process.env.LEAKS) console.log(name, seen.join("\n"));
      expect(byEl).toEqual({});
    });
  }
});

describe('Spiritcaller clips', () => {
  const NB = m.bones.length;
  const at = (row: number, b: number): number[] => {
    const o = (row * NB + b) * 8;
    return [0, 1, 2, 3, 4, 5, 6].map((k) => h2f(A[o + k]));
  };
  // Joint positions (pos = t + q head) of every bone at a row.
  const joints = (row: number): number[][] =>
    m.head.map((h, b) => {
      const [x, y, z, w, tx, ty, tz] = at(row, b);
      const ux = 2 * (y * h[2] - z * h[1]), uy = 2 * (z * h[0] - x * h[2]), uz = 2 * (x * h[1] - y * h[0]);
      return [tx + h[0] + w * ux + (y * uz - z * uy), ty + h[1] + w * uy + (z * ux - x * uz), tz + h[2] + w * uz + (x * uy - y * ux)];
    });
  const step = (r0: number, r1: number): number => {
    const a = joints(r0), b = joints(r1);
    // The root moves on in the gait clips (it is played in place): compare relative to the root.
    let mx = 0;
    for (let k = 0; k < a.length; k++) mx = Math.max(mx, Math.hypot(a[k][0] - a[0][0] - b[k][0] + b[0][0], a[k][1] - b[k][1], a[k][2] - a[0][2] - b[k][2] + b[0][2]));
    return mx;
  };
  for (const c of m.clips.filter((x) => x.loop)) {
    it(`${c.name} loops cleanly`, () => {
      let typical = 0;
      for (let f = 0; f < c.frames - 1; f++) typical = Math.max(typical, step(c.start + f, c.start + f + 1));
      const seam = step(c.start + c.frames - 1, c.start + c.frames);
      expect(seam).toBeLessThan(typical * 1.5 + 0.004);
      // The appended row is frame 0.
      expect(step(c.start, c.start + c.frames)).toBeLessThan(0.002);
    });
  }
  it('every clip is in the bake', () => {
    for (const n of ['idle', 'walk', 'run', 'turn-left', 'turn-right', 'cast-small', 'cast-big', 'channel', 'strike', 'flinch', 'knock-back', 'get-up-back', 'die', 'appear', 'prayer'])
      expect(m.clips.some((c) => c.name === n)).toBe(true);
  });
});

describe('Spiritcaller rules', () => {
  it('one stands by each village it is called to, and walks where sent', () => {
    const w = new World(DEFAULT_SEED);
    for (let v = 0; v < 4; v++) w.issue({ kind: 'spawnCaller', village: v });
    w.issue({ kind: 'spawnKin', village: 0, count: 5, wander: false });
    for (let i = 0; i < 3; i++) w.step();
    const callers = w.units.list.filter((u) => u.type === CALLER);
    expect(callers.length).toBe(4);
    expect(new Set(callers.map((u) => u.tribe)).size).toBe(4);
    expect(w.units.list.filter((u) => u.type === KIN).length).toBe(5);
    const c = callers[0];
    const p0 = [...c.p];
    // About 11 m away (sphere units: ~1750 a metre).
    const target: [number, number, number] = [p0[0] + 20000, p0[1], p0[2]];
    w.issue({ kind: 'moveUnits', ids: [c.id], target });
    for (let i = 0; i < 60; i++) w.step();
    expect(Math.hypot(c.p[0] - p0[0], c.p[1] - p0[1], c.p[2] - p0[2])).toBeGreaterThan(3000);
  });

  it('walks a short trip at the one unit speed, 3.3 m/s (14e, step 38)', () => {
    const w = new World(DEFAULT_SEED);
    w.issue({ kind: 'spawnCaller', village: 0 });
    for (let i = 0; i < 3; i++) w.step();
    const c = w.units.list.find((u) => u.type === CALLER)!;
    const p0 = [...c.p];
    // About 11 m away, under the 25 m that used to make her run: she still covers it at the jog.
    w.issue({ kind: 'moveUnits', ids: [c.id], target: [p0[0] + 20000, p0[1], p0[2]] });
    let top = 0;
    for (let i = 0; i < 20; i++) { w.step(); top = Math.max(top, c.speed); }
    // Ground slope trims a little; the old walk was 1.2 m/s.
    expect(top).toBeGreaterThan(Math.trunc(UNIT_RULES.callerWalk * 0.9));
    expect(top).toBeLessThanOrEqual(UNIT_RULES.callerWalk);
  });
});
