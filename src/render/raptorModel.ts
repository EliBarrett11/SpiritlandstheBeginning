/**
 * The Night Raptor's body (step 163): a huge bird of prey built feather by feather, facing +z, y up, about 9 m across the
 * wings. Each wing has two joints (shoulder and wrist) with its own flight feathers and three rows of coverts over them,
 * so it can beat, glide and fold; the body is laid with contour feathers, the head has a hooked beak and a swept-back
 * crest, and the talons hang on legs that swing forward to strike. The shapes only; its look and flight: raptorFx.ts.
 * Nothing here may depend on the planet's size.
 */
import * as THREE from 'three/webgpu';

/** One feather or hard part goes into a geometry as position, normal and `fI`: across (-1..1), along (0..1), tone (0..1), kind (0 feather, 1 hard, 2 eye). */
class Build {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly inf: number[] = [];
  private readonly idx: number[] = [];

  /** A feather from `root` along `dir`, its flat side facing `up`: len and wid (m), bent down by `curl` at the tip, swept `sweep` sideways. */
  feather(root: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, len: number, wid: number, curl: number, tone: number, sweep = 0): void {
    const d = dir.clone().normalize(), n = up.clone().addScaledVector(d, -up.dot(d)).normalize(), s = d.clone().cross(n);
    const K = 6, first = this.pos.length / 3;
    for (let i = 0; i <= K; i++) {
      const v = i / K;
      // Narrow at the quill, widest past the middle, rounding to a point.
      const w = wid * 0.5 * (0.32 + 0.68 * Math.sin(Math.min(1, v * 1.5) * 1.571)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.62) / 0.38) ** 2.2));
      const c = root.clone().addScaledVector(d, v * len).addScaledVector(n, -curl * v * v * len).addScaledVector(s, sweep * v * v * len);
      for (const u of [-1, 0, 1]) {
        // (A shallow roof along the shaft, so each catches the light on its own.)
        const p = c.clone().addScaledVector(s, u * w).addScaledVector(n, u ? -0.12 * w : 0.02);
        const m = n.clone().addScaledVector(s, u * 0.45).addScaledVector(d, curl * v * 1.6).normalize();
        this.pos.push(p.x, p.y, p.z);
        this.nrm.push(m.x, m.y, m.z);
        this.inf.push(u, v, tone, 0);
      }
      if (i) for (const k of [0, 1]) {
        const a = first + (i - 1) * 3 + k;
        this.idx.push(a, a + 1, a + 3, a + 3, a + 1, a + 4);
      }
    }
  }

  /** A tube through points with radii (closed by its tapering ends). */
  tube(pts: readonly THREE.Vector3[], radii: readonly number[], kind: number, tone: number, sides = 8): void {
    const first = this.pos.length / 3;
    pts.forEach((p, i) => {
      const t = pts[Math.min(pts.length - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
      const a = new THREE.Vector3(Math.abs(t.x) > 0.9 ? 0 : 1, Math.abs(t.x) > 0.9 ? 1 : 0, 0).cross(t).normalize(), b = t.clone().cross(a);
      for (let k = 0; k <= sides; k++) {
        const g = (k / sides) * Math.PI * 2, n = a.clone().multiplyScalar(Math.cos(g)).addScaledVector(b, Math.sin(g));
        this.pos.push(p.x + n.x * radii[i], p.y + n.y * radii[i], p.z + n.z * radii[i]);
        this.nrm.push(n.x, n.y, n.z);
        this.inf.push(0.45, i / (pts.length - 1), tone, kind); // (Neither a shaft nor an edge.)
        if (i && k) {
          const q = first + i * (sides + 1) + k, r = q - sides - 1;
          this.idx.push(r - 1, r, q - 1, q - 1, r, q);
        }
      }
    });
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('fI', new THREE.Float32BufferAttribute(this.inf, 4));
    g.setIndex(this.idx);
    return g;
  }
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** A steady "random" 0..1. */
const rnd = (k: number): number => { const v = Math.sin(k * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

/** Where the joints are (m): the shoulder on the body, the wrist on the inner wing (left wing: x mirrored), the hips. */
export const RAPTOR_JOINTS = { shoulder: [0.3, 0.2, 0.62], wrist: [1.75, 0.06, 0.28], hip: [0.2, -0.32, -0.25] } as const;

/** The inner wing (side 1: +x), from the shoulder: the arm, twelve secondaries, coverts above and below. */
function inner(side: number): THREE.BufferGeometry {
  const B = new Build(), W = RAPTOR_JOINTS.wrist, up = V(0, 1, 0);
  const on = (t: number): THREE.Vector3 => V(side * W[0] * t, 0.05 * Math.sin(t * 3.14) + W[1] * t, W[2] * t + 0.13 * Math.sin(t * 3.14));
  B.tube([0, 0.25, 0.5, 0.75, 1].map(on), [0.21, 0.19, 0.15, 0.12, 0.11], 0, 0.25);
  for (let i = 0; i < 12; i++) {
    const t = (i + 0.4) / 12, k = i * 3.7 + 1;
    B.feather(on(t).add(V(0, -0.03 - 0.004 * i, -0.02)), V(side * mix(-0.05, 0.13, t), 0, -1), up, mix(1.05, 1.35, t) * mix(0.96, 1.04, rnd(k)), 0.27, 0.07, 0.2 + 0.2 * rnd(k + 1));
  }
  // Coverts: three rows, each shorter and higher up the arm; and one row underneath.
  for (const [row, n, len, wid, y, z] of [[0, 14, 0.72, 0.22, 0.03, 0.02], [1, 15, 0.46, 0.18, 0.075, 0.07], [2, 16, 0.3, 0.15, 0.11, 0.12]] as const)
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, k = i * 5.1 + row * 17;
      B.feather(on(t).add(V(0, y, z)), V(side * 0.1, -0.05 - 0.05 * row, -1), up, len * mix(0.9, 1.1, rnd(k)), wid, 0.1, 0.35 + 0.18 * row + 0.12 * rnd(k + 2));
    }
  for (let i = 0; i < 13; i++) B.feather(on((i + 0.5) / 13).add(V(0, -0.08, 0.06)), V(side * 0.1, 0.03, -1), V(0, -1, 0), 0.5, 0.2, 0.05, 0.42);
  return B.done();
}

/** The outer wing, from the wrist: the hand, ten long primaries spread like fingers, coverts. */
function outer(side: number): THREE.BufferGeometry {
  const B = new Build(), up = V(0, 1, 0);
  const on = (t: number): THREE.Vector3 => V(side * 0.95 * t, 0.02 * Math.sin(t * 3.14), -0.18 * t * t + 0.04 * t);
  B.tube([0, 0.35, 0.7, 1].map(on), [0.11, 0.09, 0.07, 0.025], 0, 0.25);
  for (let i = 0; i < 10; i++) {
    const t = i / 9, a = mix(0.12, 1.33, t ** 0.85), k = i * 4.3 + 71;
    const len = mix(1.42, 2.25, Math.sin(Math.min(1, t * 1.15) * 1.571)) * (t > 0.92 ? 0.9 : 1);
    B.feather(on(t * 0.95).add(V(0, -0.02 - 0.006 * i, -0.02)), V(side * Math.sin(a), 0, -Math.cos(a)), up, len, mix(0.27, 0.23, t), -0.05 - 0.03 * t, 0.12 + 0.15 * rnd(k), side * 0.05 * t);
  }
  for (const [row, n, len, wid, y] of [[0, 10, 0.78, 0.2, 0.03], [1, 11, 0.46, 0.16, 0.06], [2, 11, 0.28, 0.13, 0.085]] as const)
    for (let i = 0; i < n; i++) {
      const t = (i + 0.3) / n, a = mix(0.12, 1.25, t), k = i * 3.3 + row * 23 + 5;
      B.feather(on(t * 0.95).add(V(0, y, 0.03)), V(side * Math.sin(a), -0.04, -Math.cos(a)), up, len * mix(0.9, 1.1, rnd(k)), wid, 0.08, 0.32 + 0.17 * row + 0.12 * rnd(k + 1));
    }
  for (let i = 0; i < 9; i++) {
    const a = mix(0.15, 1.2, i / 8);
    B.feather(on((i + 0.3) / 9.5).add(V(0, -0.06, 0.02)), V(side * Math.sin(a), 0.02, -Math.cos(a)), V(0, -1, 0), 0.5, 0.18, 0.04, 0.42);
  }
  return B.done();
}

/** Its body's outline: height of the middle and half thickness across and up at z (m). */
const SPINE: readonly (readonly [number, number, number, number])[] = [
  [-1.55, 0.02, 0.1, 0.07], [-1.1, 0, 0.25, 0.2], [-0.6, -0.04, 0.38, 0.36], [0, -0.05, 0.47, 0.46], [0.5, 0, 0.44, 0.42], [0.9, 0.1, 0.3, 0.3], [1.2, 0.2, 0.22, 0.23], [1.42, 0.27, 0.2, 0.205],
];
function spine(z: number): { y: number; rx: number; ry: number } {
  let i = 0;
  while (i < SPINE.length - 2 && z > SPINE[i + 1][0]) i++;
  const a = SPINE[i], b = SPINE[i + 1], t = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0]))), s = t * t * (3 - 2 * t);
  return { y: mix(a[1], b[1], s), rx: mix(a[2], b[2], s), ry: mix(a[3], b[3], s) };
}

/** Body, tail, head with its beak, eyes and crest. */
function body(): THREE.BufferGeometry {
  const B = new Build();
  // The hull under the feathers.
  const zs = Array.from({ length: 16 }, (_, i) => mix(-1.55, 1.42, i / 15));
  B.tube(zs.map((z) => V(0, spine(z).y, z)), zs.map((z) => Math.min(spine(z).rx, spine(z).ry) * 0.93), 0, 0.2, 12);
  // Contour feathers, laid from the tail forward so each row overlaps the one behind.
  for (let r = 0; r < 17; r++) {
    const z = mix(-1.25, 1.36, r / 16), S = spine(z), n = Math.max(9, Math.round(24 * Math.max(S.rx, S.ry) / 0.47));
    for (let i = 0; i < n; i++) {
      const a = ((i + (r % 2) * 0.5) / n) * Math.PI * 2, k = r * 31 + i, out = V(Math.sin(a) * S.ry, Math.cos(a) * S.rx, 0).normalize();
      const len = mix(0.5, 0.2, r / 16) * mix(0.85, 1.15, rnd(k));
      B.feather(V(Math.sin(a) * S.rx * 0.96, S.y + Math.cos(a) * S.ry * 0.96, z), V(out.x * 0.16, out.y * 0.16, -1), out, len, mix(0.24, 0.12, r / 16), 0.12, 0.3 + 0.35 * rnd(k + 3) + (Math.cos(a) < -0.2 ? 0.18 : 0));
    }
  }
  // The tail: twelve long feathers in a fan.
  for (let i = 0; i < 12; i++) {
    const q = (i - 5.5) / 5.5;
    B.feather(V(q * 0.13, 0.03 - 0.012 * Math.abs(i - 5.5), -1.3), V(q * 0.42, 0, -1), V(0, 1, 0), 1.5 - 0.16 * q * q, 0.29, 0.03, 0.16 + 0.18 * rnd(i + 200));
  }
  // The head: brow ridges, eyes, a heavy hooked beak, and a crest of long plumes swept back.
  const h = V(0, 0.29, 1.42);
  B.tube([-0.2, -0.08, 0.06, 0.16, 0.24].map((z, i) => V(0, h.y + [0, 0.02, 0.015, -0.01, -0.02][i], h.z + z)), [0.2, 0.215, 0.185, 0.12, 0.05], 0, 0.45, 12);
  B.tube([V(0, 0.29, 1.58), V(0, 0.285, 1.7), V(0, 0.255, 1.82), V(0, 0.19, 1.9), V(0, 0.11, 1.915)], [0.105, 0.09, 0.068, 0.04, 0.004], 1, 0.3, 8);
  B.tube([V(0, 0.225, 1.57), V(0, 0.2, 1.7), V(0, 0.18, 1.8)], [0.07, 0.045, 0.008], 1, 0.2, 7);
  for (const s of [-1, 1]) {
    B.tube([V(s * 0.125, 0.33, 1.53), V(s * 0.15, 0.332, 1.545), V(s * 0.168, 0.33, 1.555)], [0.05, 0.045, 0.004], 2, 1, 8);
    B.feather(V(s * 0.1, 0.375, 1.62), V(s * 0.28, 0.12, -1), V(s * 0.5, 1, 0), 0.34, 0.11, 0.05, 0.62);
  }
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    B.feather(V(Math.sin(a) * 0.16, h.y + 0.01 + Math.cos(a) * 0.17, h.z + 0.12), V(Math.sin(a) * 0.35, Math.cos(a) * 0.35, -1), V(Math.sin(a), Math.cos(a), 0.2), 0.26, 0.1, 0.12, 0.45 + 0.2 * rnd(i + 400));
  }
  for (let i = 0; i < 9; i++) {
    const q = (i - 4) / 4;
    B.feather(V(q * 0.12, h.y + 0.19 - 0.03 * q * q, h.z - 0.02 - 0.03 * (i % 2)), V(q * 0.32, 0.42 - 0.12 * Math.abs(q), -1), V(0, 1, 0.3), mix(0.95, 0.6, Math.abs(q)), 0.1, 0.22, 0.75);
  }
  return B.done();
}

/** One leg from the hip, hanging down -y: feathered thigh, shank, three toes forward and one back, each with its claw. */
function leg(side: number): THREE.BufferGeometry {
  const B = new Build();
  B.tube([V(0, 0.05, 0), V(0, -0.25, 0.03), V(0, -0.5, 0.0)], [0.17, 0.13, 0.05], 0, 0.3);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) {
    const a = ((i + (r % 2) * 0.5) / 9) * Math.PI * 2, R = mix(0.08, 0.16, r / 3);
    B.feather(V(Math.sin(a) * R, -0.36 + 0.13 * r, Math.cos(a) * R), V(Math.sin(a) * 0.14, -1, Math.cos(a) * 0.14), V(Math.sin(a), 0, Math.cos(a)), 0.27, 0.13, 0.05, 0.35 + 0.25 * rnd(r * 9 + i));
  }
  B.tube([V(0, -0.45, 0), V(0, -0.78, 0.02)], [0.05, 0.045], 1, 0.35);
  for (const [a, l] of [[-0.55, 0.26], [0, 0.31], [0.55, 0.26], [3.14, 0.2]]) {
    const d = V(Math.sin(a) + side * 0.02, 0, Math.cos(a)), at = (r: number, y: number): THREE.Vector3 => V(d.x * r, y, d.z * r + 0.02);
    B.tube([at(0, -0.78), at(l * 0.6, -0.8), at(l, -0.86)], [0.045, 0.04, 0.032], 1, 0.35, 6);
    B.tube([at(l * 0.95, -0.845), at(l + 0.1, -0.89), at(l + 0.13, -0.99), at(l + 0.08, -1.08)], [0.033, 0.03, 0.02, 0.002], 1, 0.05, 6);
  }
  return B.done();
}

export interface RaptorShapes { body: THREE.BufferGeometry; innerL: THREE.BufferGeometry; innerR: THREE.BufferGeometry; outerL: THREE.BufferGeometry; outerR: THREE.BufferGeometry; legL: THREE.BufferGeometry; legR: THREE.BufferGeometry; feather: THREE.BufferGeometry }
/** All its parts (R: +x), and one loose feather. */
export function raptorShapes(): RaptorShapes {
  const F = new Build();
  F.feather(V(0, 0, 0.35), V(0, 0, -1), V(0, 1, 0), 0.7, 0.17, 0.18, 0.4);
  return { body: body(), innerL: inner(-1), innerR: inner(1), outerL: outer(-1), outerR: outer(1), legL: leg(-1), legR: leg(1), feather: F.done() };
}
