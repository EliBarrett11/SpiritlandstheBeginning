/* eslint-disable @typescript-eslint/no-explicit-any -- a try-out bench: the page's own parts are loose. */
import * as THREE from 'three/webgpu';
export const S: any = (window as any).__studio, G: any = (window as any).__game, R = 200;
export type P2 = [number, number];
export const hash = (x: number): number => { const s = Math.sin(x * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };
export const height = (d: THREE.Vector3): number => S.heightField.groundDir(d.x, d.y, d.z);
/** A frame on the ground: metres across (x) and ahead (z). */
export class Frame {
  readonly up: THREE.Vector3; readonly x: THREE.Vector3; readonly z: THREE.Vector3;
  constructor(dir: readonly number[], ahead?: readonly number[]) {
    this.up = new THREE.Vector3(...(dir as [number, number, number])).normalize();
    this.z = ahead ? new THREE.Vector3(...(ahead as [number, number, number])) : new THREE.Vector3(0, 1, 0);
    if (!ahead && Math.abs(this.up.y) > 0.95) this.z.set(1, 0, 0);
    this.z.addScaledVector(this.up, -this.z.dot(this.up)).normalize();
    this.x = this.up.clone().cross(this.z).normalize();
  }
  dir(x: number, z: number): THREE.Vector3 { return this.up.clone().addScaledVector(this.x, x / R).addScaledVector(this.z, z / R).normalize(); }
  h(x: number, z: number): number { return height(this.dir(x, z)); }
  /** Local (y up) to world, standing at x, z. lift: over the ground, or over the sea where that is higher (sea). */
  at(x: number, z: number, yaw = 0, k = 1, lift = 0, base: 'ground' | 'sea' = 'ground'): THREE.Matrix4 {
    const d = this.dir(x, z), h = base === 'sea' ? 0 : height(d), f = this.z.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(this.x, Math.sin(yaw));
    f.addScaledVector(d, -f.dot(d)).normalize();
    return new THREE.Matrix4().makeBasis(d.clone().cross(f), d, f).scale(new THREE.Vector3(k, k, k)).setPosition(d.multiplyScalar(R + h + lift));
  }
  toward(heading: number, m = 1): number[] { return this.dir(Math.sin(heading) * m, Math.cos(heading) * m).toArray(); }
}
/** A named group in the scene, emptied each time it is asked for. */
export function layer(name: string): THREE.Group {
  const old = S.scene.getObjectByName(`look-${name}`);
  if (old) old.removeFromParent();
  const g = new THREE.Group();
  g.name = `look-${name}`;
  S.scene.add(g);
  return g;
}
export const rock = (r: number, seed: number, flat = 0.7): THREE.BufferGeometry => {
  const g = new THREE.IcosahedronGeometry(r, 3), P = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let k = 0; k < P.count; k++) {
    v.fromBufferAttribute(P, k);
    const q = v.clone().divideScalar(r), n = 1 + 0.2 * Math.sin(q.x * 3.1 + seed) * Math.sin(q.y * 2.7 + seed * 2) + 0.14 * Math.sin(q.z * 5.3 + seed * 3 + q.x * 3) + 0.05 * Math.sin(q.x * 13 + q.y * 11 + seed);
    P.setXYZ(k, v.x * n, v.y * n * flat, v.z * n);
  }
  g.computeVertexNormals();
  // (Its corners are not shared: one light for all that meet at a point.)
  const N = g.attributes.normal as THREE.BufferAttribute, sum = new Map<string, THREE.Vector3>(), key = (k: number): string => [P.getX(k), P.getY(k), P.getZ(k)].map((c) => Math.round(c * 1e3)).join();
  for (let k = 0; k < P.count; k++) { const q = key(k), o = sum.get(q) ?? new THREE.Vector3(); sum.set(q, o.add(v.fromBufferAttribute(N, k))); }
  for (let k = 0; k < P.count; k++) { v.copy(sum.get(key(k))!).normalize(); N.setXYZ(k, v.x, v.y, v.z); }
  return g;
};
export const mat = (o: any): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, ...o });
export function put(g: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, at: THREE.Matrix4, shadow = true): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.matrixAutoUpdate = false; o.matrix.copy(at); o.castShadow = o.receiveShadow = shadow; o.frustumCulled = false;
  g.add(o);
  return o;
}
/** Trampled earth: [dir, ahead, half width, half length, seed, strength] rows; `rows` of trail pieces too (groundRules.ts). */
export function earth(rows: number[][], spots: { d: THREE.Vector3; r: number }[]): void {
  const hold = (S.trails.__with ??= S.trails.withSites.bind(S.trails));
  S.trails.__rows = rows;
  S.trails.withSites = (s: Float32Array) => { const a = hold(s), b = (S.trails.__rows as number[][]).flat(), o = new Float32Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
  // (The game looks at its trails every few seconds: once more now.)
  const upd = (S.trails.__upd ??= S.trails.update.bind(S.trails));
  let told = false;
  S.trails.update = (...a: any[]) => { const r = upd(...a), n = !told; told = true; return r || n; };
  for (const s of spots) { const k = R + height(s.d); S.trails.spots.push({ x: s.d.x * k, y: s.d.y * k, z: s.d.z * k, r: s.r }); }
}
/** Moves the land: f(x, z, height in m) in the frame, for every grid point within r; the game redraws it by itself. */
export function shape(F: Frame, r: number, f: (x: number, z: number, h: number) => number): void {
  // (Once each: a place asked for again has its shape already.)
  const key = `${F.up.x.toFixed(4)},${F.up.y.toFixed(4)},${r}`, done: Set<string> = (S.__shaped ??= new Set());
  if (done.has(key)) return;
  done.add(key);
  const g = S.world.units.graph, N1 = Math.round(Math.sqrt(g.count / 6)), box = new Map<number, number[]>(), pts: number[] = [];
  const n1 = S.world.terrain.heights[0].length ? Math.round(Math.sqrt(S.world.terrain.heights[0].length)) : N1;
  for (let p = 0; p < g.count; p++) {
    const v = new THREE.Vector3(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).normalize();
    if (v.dot(F.up) < 0.9) continue;
    const x = v.dot(F.x) * R, z = v.dot(F.z) * R;
    if (Math.hypot(x, z) > r) continue;
    const h = height(v), t = f(x, z, h);
    if (Math.abs(t - h) < 0.005) continue;
    S.world.units.putHeight(p, Math.round(t * 100));
    pts.push(p);
    const face = g.face[p], i = g.idx[p] % n1, j = Math.trunc(g.idx[p] / n1), b = box.get(face);
    if (b) { b[0] = Math.min(b[0], i); b[1] = Math.min(b[1], j); b[2] = Math.max(b[2], i); b[3] = Math.max(b[3], j); } else box.set(face, [i, j, i, j]);
  }
  for (const [face, [i0, j0, i1, j1]] of box) S.shown.buildings.edits.push({ face, i0, j0, i1, j1 });
  console.log('[look] moved', pts.length, 'points', n1);
}
export const source = (id: number): any => S.world.units.food.grove(id);
export const hideGrove = (id: number): void => { S.groveView.group.visible = false; for (const d of S.groveView.drawn) if (d.g.id === id) d.group.removeFromParent(); };
/** Leaves out the trees within r m of a place (and `more(x, z)` true): the picture's own clearing. */
export function clearTrees(F: Frame, r: number, more: (x: number, z: number) => boolean = () => false): number {
  const T = S.world.trees, v = new THREE.Vector3();
  let n = 0;
  for (let k = 0; k < T.count; k++) {
    v.set(T.pos[k * 3], T.pos[k * 3 + 1], T.pos[k * 3 + 2]).normalize();
    if (v.dot(F.up) < 0.95) continue;
    const x = v.dot(F.x) * R, z = v.dot(F.z) * R;
    if (Math.hypot(x, z) < r || more(x, z)) { S.trees.setUnknown(k, true); n++; }
  }
  return n;
}
