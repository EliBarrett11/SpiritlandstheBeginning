/**
 * Step 270 (Elliott's choice): the wild oxen of a hunting ground: a great shoulder hump, a shaggy dark coat, wide pale
 * horns, a low broad head. One smooth skin (sdfModel.ts) on eleven bones, so they stroll, graze and look up. Look only.
 */
import * as THREE from 'three/webgpu';
import { sdfGeometry, type Prim } from './sdfModel';

/** Where each bone turns (m; an ox faces +z, feet at y = 0), and the bone it hangs on: body, neck, head, then four legs of two. */
const JOINTS: readonly { parent: number; at: readonly [number, number, number] }[] = [
  { parent: -1, at: [0, 1.15, 0] }, { parent: 0, at: [0, 1.3, 0.62] }, { parent: 1, at: [0, 1.24, 1.06] },
  { parent: 0, at: [0.2, 0.95, 0.5] }, { parent: 3, at: [0.2, 0.5, 0.51] }, { parent: 0, at: [-0.2, 0.95, 0.5] }, { parent: 5, at: [-0.2, 0.5, 0.51] },
  { parent: 0, at: [0.21, 1.0, -0.75] }, { parent: 7, at: [0.2, 0.5, -0.86] }, { parent: 0, at: [-0.21, 1.0, -0.75] }, { parent: 9, at: [-0.2, 0.5, -0.86] },
];
const off = (k: number): THREE.Vector3 => {
  const { parent, at } = JOINTS[k], p = parent < 0 ? [0, 0, 0] : JOINTS[parent].at;
  return new THREE.Vector3(at[0] - p[0], at[1] - p[1], at[2] - p[2]);
};
const REST = JOINTS.map((_, k) => off(k));

export function oxBones(): THREE.Bone[] {
  const bones = JOINTS.map((_, k) => { const b = new THREE.Bone(); b.position.copy(REST[k]); return b; });
  JOINTS.forEach((j, k) => { if (j.parent >= 0) bones[j.parent].add(bones[k]); });
  return bones;
}

export function oxGeometry(): THREE.BufferGeometry {
  const hy = 1.18, hz = 1.24, P: Prim[] = [
    { kind: 'ell', bone: 0, c: [0, 1.12, -0.35], r: [0.36, 0.42, 0.72] }, { kind: 'ell', bone: 0, c: [0, 1.3, 0.42], r: [0.38, 0.58, 0.52] },
    { kind: 'ell', bone: 0, c: [0, 1.68, 0.36], r: [0.2, 0.26, 0.4], k: 0.2 }, { kind: 'cone', bone: 0, a: [0, 1.3, -1.02], b: [0, 0.6, -1.14], ra: 0.05, rb: 0.04, k: 0.05 },
    { kind: 'cone', bone: 1, a: [0, 1.25, 0.7], b: [0, hy + 0.1, hz - 0.15], ra: 0.34, rb: 0.24 },
    { kind: 'ell', bone: 2, c: [0, hy, hz], r: [0.21, 0.24, 0.26] }, { kind: 'cone', bone: 2, a: [0, hy - 0.05, hz + 0.1], b: [0, hy - 0.26, hz + 0.3], ra: 0.16, rb: 0.11, k: 0.08 },
    { kind: 'ell', bone: 2, c: [0, hy - 0.3, hz - 0.02], r: [0.08, 0.2, 0.1], k: 0.08 },
  ];
  for (const s of [1, -1]) {
    const fu = s > 0 ? 3 : 5, hu = s > 0 ? 7 : 9;
    P.push(
      { kind: 'cone', bone: fu, a: [0.2 * s, 0.95, 0.5], b: [0.2 * s, 0.5, 0.51], ra: 0.17, rb: 0.12, k: 0.08 }, { kind: 'cone', bone: fu + 1, a: [0.2 * s, 0.5, 0.51], b: [0.2 * s, 0.05, 0.52], ra: 0.115, rb: 0.075, k: 0.08 },
      { kind: 'cone', bone: hu, a: [0.21 * s, 1.0, -0.75], b: [0.2 * s, 0.5, -0.86], ra: 0.2, rb: 0.09, k: 0.1 }, { kind: 'cone', bone: hu + 1, a: [0.2 * s, 0.5, -0.86], b: [0.2 * s, 0.05, -0.8], ra: 0.085, rb: 0.07, k: 0.06 },
      { kind: 'cone', bone: 2, a: [0.14 * s, hy + 0.14, hz], b: [0.42 * s, hy + 0.12, hz + 0.02], ra: 0.065, rb: 0.05, k: 0.03 }, { kind: 'cone', bone: 2, a: [0.42 * s, hy + 0.12, hz + 0.02], b: [0.54 * s, hy + 0.42, hz + 0.06], ra: 0.048, rb: 0.014, k: 0.02 },
    );
  }
  const col = (h: number): THREE.Color => new THREE.Color(h), dark = col(0x2a1a10), back = col(0x6b4526), mane = col(0x3a2415), horn = col(0xd8c9a4), nose = col(0x120c09);
  return sdfGeometry(P, {
    cell: 0.045, k: 0.16, bones: JOINTS.length, blend: 0.07,
    paint: (x, y, z) => {
      if (Math.abs(x) > 0.23 && Math.abs(z - hz - 0.02) < 0.13 && y > hy + 0.03) return horn;
      if (z > hz + 0.24) return nose;
      // Shaggy: darker locks over head, hump and shoulders, running out into the brown back.
      const q = (a: number): number => Math.sin(x * 11.3 * a + 1.7 * Math.sin(y * 7.1 * a) + 2.1 * Math.sin(z * 5.3 * a));
      const n = 0.9 + 0.13 * q(1) * q(2.3) + 0.1 * q(4.1), w = Math.max(0, Math.min(1, (z + 0.12 + 0.1 * q(1.7)) * 3.2));
      return back.clone().lerp(mane.clone().lerp(back, Math.max(0, y - 1.5) * 1.2), w * w * (3 - 2 * w)).lerp(dark, Math.max(0, Math.min(1, (0.85 - y) * 2))).multiplyScalar(n);
    },
  });
}

/** head: 1 at the grass, 0 level, below 0 looking up; gait: steps walked; speed in m/s. */
export function poseOx(a: { id: number; speed: number; gait: number; head: number }, bones: THREE.Bone[], time: number): void {
  const walk = Math.min(1, a.speed / 0.8), ph = a.gait * Math.PI * 2, graze = Math.max(0, a.head), up = Math.max(0, -a.head);
  bones[0].position.set(0, REST[0].y + 0.012 * walk * Math.sin(ph * 2) + 0.006 * Math.sin(time * 1.3 + a.id), 0);
  bones[0].rotation.x = 0.04 * graze;
  bones[1].rotation.x = 0.72 * graze - 0.16 * up;
  bones[2].position.copy(REST[2]);
  bones[2].position.y -= 0.16 * graze;
  bones[2].position.z += 0.12 * graze;
  bones[2].rotation.x = -0.12 * graze - 0.05 * up + (graze > 0.8 ? 0.05 * Math.sin(time * 5 + a.id) : 0);
  bones[2].rotation.y = up > 0.3 ? 0.3 * Math.sin(time * 0.4 + a.id * 2) : 0;
  // A slow four-beat walk.
  [3, 5, 7, 9].forEach((u, i) => {
    const p = ph + [0.25, 0.75, 0, 0.5][i] * Math.PI * 2, lift = Math.max(0, Math.cos(p)) * walk;
    bones[u].rotation.x = -0.32 * walk * Math.sin(p);
    bones[u + 1].rotation.x = (i < 2 ? 0.6 : -0.45) * lift;
  });
}
