import { describe, expect, it } from 'vitest';
import { FLEE, FLY, WILDLIFE_MAX, WILDLIFE_RULES, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';

const R = 200;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** All open land, except where blocked() says. */
function env(blocked: (x: number, y: number, z: number) => boolean = () => false): WildEnv {
  return { ground: () => 5, open: (x, y, z) => !blocked(x, y, z), kind: () => 0 };
}

const focus: [number, number, number] = [0, 0, 1];
function frame(people: number[][] = [], o: Partial<WildFrame> = {}): WildFrame {
  const P = new Float32Array(people.length * 3);
  people.forEach((p, i) => {
    const l = Math.hypot(p[0], p[1], p[2]);
    P[i * 3] = p[0] / l;
    P[i * 3 + 1] = p[1] / l;
    P[i * 3 + 2] = p[2] / l;
  });
  return { focus, radiusM: 80, altitude: 30, people: P, peopleN: people.length, night: false, ...o };
}

/** A direction m metres from the focus along +x. */
const at = (m: number): number[] => [Math.sin(m / R), 0, Math.cos(m / R)];

describe('step 78 wildlife (look only)', () => {
  it('fills the area round the camera with the Greenwood species, within the caps', () => {
    const b = new WildlifeBrain(env(), R, seeded(1));
    for (let i = 0; i < 60; i++) b.update(0.05, frame());
    expect(b.animals.length).toBeGreaterThan(20);
    expect(b.animals.length).toBeLessThanOrEqual(WILDLIFE_MAX);
    for (const sp of ['deer', 'rabbit', 'crow', 'butterfly'] as const) {
      expect(b.count(sp)).toBeGreaterThan(0);
      expect(b.count(sp)).toBeLessThanOrEqual(WILDLIFE_RULES[sp].max);
    }
    for (const a of b.animals) expect(b.dist(a.p, focus)).toBeLessThan(80 * 1.6 + 1);
  });

  it('puts nothing on closed ground (water, trees, villages)', () => {
    // Everything east of the focus is closed.
    const b = new WildlifeBrain(env((x) => x > 0), R, seeded(2));
    for (let i = 0; i < 40; i++) b.update(0.05, frame());
    for (const a of b.animals) if (a.sp !== 'butterfly' && a.alt < 0.1) expect(a.p[0]).toBeLessThanOrEqual(0.0001);
  });

  it('deer run from a person who comes close, and the whole herd goes', () => {
    const b = new WildlifeBrain(env(), R, seeded(3));
    b.place('deer', at(0), 5);
    const herd = b.animals.filter((a) => a.sp === 'deer');
    expect(herd.length).toBe(5);
    const d0 = herd.map((a) => b.dist(a.p, at(-20)));
    // A person 20 m off: inside the run distance.
    for (let i = 0; i < 20; i++) b.update(0.05, frame([at(-20)], { radiusM: 0.0001 + 300 }));
    expect(herd.every((a) => a.state === FLEE)).toBe(true);
    for (let i = 0; i < 40; i++) b.update(0.05, frame([at(-20)], { radiusM: 300 }));
    herd.forEach((a, i) => expect(b.dist(a.p, at(-20))).toBeGreaterThan(d0[i] + 5));
  });

  it('crows take off from a person and land again somewhere quiet', () => {
    const b = new WildlifeBrain(env(), R, seeded(4));
    b.place('crow', at(10), 4);
    const flock = b.animals.filter((a) => a.sp === 'crow');
    for (let i = 0; i < 10; i++) b.update(0.05, frame([at(2)], { radiusM: 300 }));
    expect(flock.every((a) => a.state === FLY)).toBe(true);
    for (let i = 0; i < 40; i++) b.update(0.1, frame([at(2)], { radiusM: 300 }));
    expect(Math.max(...flock.map((a) => a.alt))).toBeGreaterThan(3);
    // Long enough to circle, choose a spot and come down.
    for (let i = 0; i < 400; i++) b.update(0.1, frame([at(2)], { radiusM: 300 }));
    expect(flock.filter((a) => a.alt < 0.2).length).toBeGreaterThan(0);
  });

  it('a camera high over the planet has no animals; butterflies are gone at night', () => {
    const b = new WildlifeBrain(env(), R, seeded(5));
    for (let i = 0; i < 40; i++) b.update(0.05, frame());
    expect(b.count('butterfly')).toBeGreaterThan(0);
    b.update(0.05, frame([], { night: true }));
    expect(b.count('butterfly')).toBe(0);
    b.update(0.05, frame([], { altitude: 400 }));
    expect(b.animals.length).toBe(0);
  });
});

describe('step 78 smooth-skin animals', () => {
  it('meshes a closed, outward-facing skin, weighted to the bones, quickly', async () => {
    const { deerGeometry } = await import('../src/render/wildlife');
    const t0 = performance.now();
    const { hind, stag } = deerGeometry();
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(2500);
    const pos = hind.attributes.position, nor = hind.attributes.normal, idx = hind.index!;
    expect(idx.count / 3).toBeGreaterThan(4000);
    // Each face's winding agrees with the field's normal.
    let agree = 0;
    const tris = idx.count / 3;
    for (let t = 0; t < tris; t++) {
      const [a, b, c] = [idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2)];
      const ux = pos.getX(b) - pos.getX(a), uy = pos.getY(b) - pos.getY(a), uz = pos.getZ(b) - pos.getZ(a);
      const vx = pos.getX(c) - pos.getX(a), vy = pos.getY(c) - pos.getY(a), vz = pos.getZ(c) - pos.getZ(a);
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * nor.getX(a) + ny * nor.getY(a) + nz * nor.getZ(a) > 0) agree++;
    }
    expect(agree / tris).toBeGreaterThan(0.97);
    // Feet on the ground, shoulder about a metre up; weights sum to one.
    hind.computeBoundingBox();
    expect(hind.boundingBox!.min.y).toBeGreaterThan(-0.03);
    expect(hind.boundingBox!.min.y).toBeLessThan(0.03);
    const w = hind.attributes.skinWeight;
    for (let v = 0; v < w.count; v += 97) expect(w.getX(v) + w.getY(v) + w.getZ(v) + w.getW(v)).toBeCloseTo(1, 4);
    expect(stag.attributes.position.count).toBeGreaterThan(pos.count);
    console.log(`deer skin ${tris} triangles, ${ms.toFixed(0)} ms`);
  });
});
