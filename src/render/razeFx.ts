/**
 * Step 233: what flies off a building under attack: splinters and dust at every blow, bits of roof and frame as it gives
 * way, and the cloud and the broken poles of its fall. The building's own movement is razing.ts and buildings.ts.
 *
 * The pieces are one instanced draw (poles, splinters, tufts of thatch: long thin boxes), worked out here only while they
 * fly; once they lie still nothing is worked out until they sink away. The dust goes with the fires' smoke (fire.ts).
 */
import * as THREE from 'three/webgpu';
import type { FireFx } from './fire';
import type { BuildingView } from './buildings';
import type { World } from '../sim';
import { SPHERE_UNITS } from '../sim/cube';
import { R } from './terrainMath';
import { bend } from './razing';

/** The most pieces at once, blows shown in a frame, and how far off (m) they still show. */
const PIECES = 320;
const BLOWS = 14;
const FAR_M = 170;
const DUST0 = new THREE.Color(0.4, 0.34, 0.26), DUST1 = new THREE.Color(0.55, 0.49, 0.41);
const WOOD = new THREE.Color(0.13, 0.08, 0.045), PALE = new THREE.Color(0.32, 0.22, 0.12), STRAW = new THREE.Color(0.24, 0.18, 0.08), STONE = new THREE.Color(0.2, 0.19, 0.17), CHAR = new THREE.Color(0.06, 0.05, 0.045);

/** The lean a blow gives a building that costs it `cost` of 1000 health: a light one is seen, a heavy one shakes it. */
export const jolted = (how: 'blow' | 'fire' | 'spell' | 'inside', cost: number): number => (how === 'inside' ? 0.028 : Math.min(0.08, (how === 'fire' ? 0.034 : 0.022) + cost * 0.0006));

interface Piece { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; turn: number; size: THREE.Vector3; t: number; life: number; still: boolean }

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

export class RazeFx {
  readonly mesh: THREE.InstancedMesh;
  private readonly pieces: (Piece | null)[] = new Array<Piece | null>(PIECES).fill(null);
  private next = 1;
  private high = 1;
  private seen = -1;
  private readonly m = new THREE.Matrix4();
  private readonly dq = new THREE.Quaternion();
  private readonly up = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly out = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly pt = { x: 0, y: 0, z: 0 };
  ms = 0;

  constructor(private readonly fire: Pick<FireFx, 'cloud' | 'sparks'>, private readonly huts: BuildingView, private readonly ground: (x: number, y: number, z: number) => number, private readonly sees: (x: number, y: number, z: number) => boolean) {
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
    mat.name = 'raze-pieces';
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, PIECES);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'raze-pieces';
    // (Never no instances: the pipeline would be built as the first one flies.)
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < PIECES; i++) { this.mesh.setMatrixAt(i, this.m); this.mesh.setColorAt(i, WOOD); }
    this.mesh.count = 1;
  }

  get count(): number { return this.pieces.reduce((n, p) => n + (p ? 1 : 0), 0); }

  private piece(p: THREE.Vector3, v: THREE.Vector3, long: number, thick: number, col: THREE.Color, life: number): void {
    const i = this.next;
    this.next = this.next + 1 >= PIECES ? 1 : this.next + 1;
    this.pieces[i] = {
      p: p.clone(), v: v.clone(), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(3), rnd(3), rnd(3))), spin: new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize(),
      turn: 3 + Math.random() * 9, size: new THREE.Vector3(thick, thick * (0.5 + Math.random() * 0.5), long), t: 0, life, still: false,
    };
    this.mesh.setColorAt(i, new THREE.Color().copy(col).multiplyScalar(0.7 + Math.random() * 0.5));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.high = Math.max(this.high, i + 1);
  }

  /** Where the sea is swallowing the land (Sea's Hunger, hungerWorld.ts): all is wet there, no dust rises. */
  wet: readonly { at: THREE.Vector3; r: number }[] = [];

  private dust(p: THREE.Vector3, v: THREE.Vector3, size: number, grow: number, life: number): void {
    for (const w of this.wet) if (w.at.distanceTo(p) < w.r * 2.4) return;
    this.fire.cloud(p, v, size, grow, life, DUST0, DUST1, 0.12, 2);
  }

  update(world: World, camera: THREE.Camera, dt: number): void {
    const t0 = performance.now(), T = world.tick, cam = camera.position;
    // (Not what there was before a match was loaded, nor what went by while the page was hidden.)
    if (this.seen < 0 || T < this.seen || T - this.seen > 20) this.seen = T;
    let shown = 0;
    for (const h of world.units.struckB) {
      if (h.at <= this.seen) continue;
      const from = h.from ? this.from.set(h.from[0], h.from[1], h.from[2]).multiplyScalar(R / SPHERE_UNITS) : null;
      const at = this.huts.jolt(h.b, from, jolted(h.how, h.cost), h.how === 'fire' ? 1.7 : 0.8 + Math.random() * 0.7, this.at, this.sees);
      if (!at || shown >= BLOWS || h.how === 'spell' || at.distanceToSquared(cam) > FAR_M * FAR_M) continue;
      shown++;
      this.up.copy(at).normalize();
      if (from) this.out.copy(from).sub(at).addScaledVector(this.up, -this.out.copy(from).sub(at).dot(this.up)).normalize();
      else this.out.set(rnd(1), rnd(1), rnd(1));
      const stone = world.buildings.byId(h.b)?.type === 2, many = h.how === 'fire' ? 7 : 4;
      for (let k = 0; k < many; k++) {
        const v = new THREE.Vector3(rnd(1.6), rnd(1.6), rnd(1.6)).addScaledVector(this.out, 1 + Math.random() * 2.6).addScaledVector(this.up, 1.8 + Math.random() * 2.4);
        this.piece(at, v, 0.1 + Math.random() * 0.28, 0.025 + Math.random() * 0.035, stone ? STONE : Math.random() < 0.6 ? PALE : WOOD, 2.5 + Math.random() * 2);
      }
      for (let k = 0; k < 3; k++) this.dust(at, new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6)).addScaledVector(this.out, 0.9), 0.35, 0.9, 1.2 + Math.random() * 0.6);
      if (h.how === 'fire') this.fire.sparks(at, 8, 4, 0.9);
    }
    this.seen = T;
    for (const b of this.huts.broke) if (b.at.distanceToSquared(cam) < FAR_M * FAR_M * 1.7 && this.sees(b.at.x, b.at.y, b.at.z)) this.gives(b);
    this.huts.broke.length = 0;
    this.fly(dt);
    this.ms = performance.now() - t0;
  }

  /** A part of it gives way, or all of it. */
  private gives(b: BuildingView['broke'][number]): void {
    const crash = b.what === 'crash', stone = b.type === 2, n = crash ? 34 : b.what === 'sway' ? 10 : 8 + 5 * b.stage;
    const lean = { leanX: b.lean.x, leanZ: b.lean.z, crush: crash ? 0.8 : 0 };
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, r = b.r * (0.45 + 0.6 * Math.random());
      const q = this.pt;
      q.x = Math.sin(a) * r; q.z = Math.cos(a) * r; q.y = b.tall * (0.35 + 0.6 * Math.random());
      bend(q, lean);
      const p = this.at.copy(b.at).addScaledVector(b.x, q.x).addScaledVector(b.z, q.z).addScaledVector(b.up, q.y + 0.1);
      const away = this.out.set(0, 0, 0).addScaledVector(b.x, Math.sin(a)).addScaledVector(b.z, Math.cos(a));
      const v = new THREE.Vector3(rnd(0.7), rnd(0.7), rnd(0.7)).addScaledVector(away, crash ? 1.5 + Math.random() * 3 : 0.5 + Math.random() * 1.2).addScaledVector(b.up, crash ? 1 + Math.random() * 2.5 : Math.random() * 0.8);
      const pole = Math.random() < (crash ? 0.55 : 0.35);
      const col = b.burnt ? CHAR : stone ? STONE : pole ? WOOD : Math.random() < 0.7 ? STRAW : PALE;
      // (The poles of the wreck lie there as long as the wreck does.)
      if (stone) this.piece(p, v, 0.15 + Math.random() * 0.3, 0.12 + Math.random() * 0.2, col, crash ? 40 : 14);
      else if (pole) this.piece(p, v, 0.7 + Math.random() * 1.3, 0.06 + Math.random() * 0.06, col, crash ? 30 + Math.random() * 15 : 14 + Math.random() * 6);
      else this.piece(p, v, 0.2 + Math.random() * 0.45, 0.07 + Math.random() * 0.13, col, crash ? 14 + Math.random() * 16 : 8 + Math.random() * 6);
      if (k % 2 === 0) this.dust(p, new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4)), 0.5, 0.8, 1.6);
    }
    if (!crash) return;
    // The cloud: it rolls out low all round and hangs a while over the middle.
    for (let k = 0; k < 34; k++) {
      const a = (k / 34) * Math.PI * 2 + rnd(0.1);
      const away = this.out.set(0, 0, 0).addScaledVector(b.x, Math.sin(a)).addScaledVector(b.z, Math.cos(a));
      this.dust(this.at.copy(b.at).addScaledVector(away, b.r * 0.6).addScaledVector(b.up, 0.35), new THREE.Vector3().copy(away).multiplyScalar(2.6 + Math.random() * 2.4).addScaledVector(b.up, 0.5 + Math.random() * 0.7), 0.9, 1.1, 2.6 + Math.random() * 1.4);
    }
    for (let k = 0; k < 14; k++)
      this.dust(this.at.copy(b.at).addScaledVector(b.x, rnd(b.r * 0.7)).addScaledVector(b.z, rnd(b.r * 0.7)).addScaledVector(b.up, 0.6 + Math.random()), new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4)).addScaledVector(b.up, 0.9 + Math.random() * 0.9), 1.2, 0.9, 3.4 + Math.random() * 1.8);
  }

  private fly(dt: number): void {
    let moved = false, high = 1;
    dt = Math.min(dt, 0.1);
    for (let i = 1; i < this.high; i++) {
      const b = this.pieces[i];
      if (!b) continue;
      b.t += dt;
      const left = b.life - b.t;
      if (left <= 0) {
        this.pieces[i] = null;
        this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        moved = true;
        continue;
      }
      high = i + 1;
      if (b.still && left > 1.2) continue;
      moved = true;
      const l = b.p.length(), up = this.up.copy(b.p).divideScalar(l);
      if (!b.still) {
        b.v.addScaledVector(up, -9.8 * dt);
        b.p.addScaledVector(b.v, dt);
        b.q.premultiply(this.dq.setFromAxisAngle(b.spin, b.turn * dt));
        up.copy(b.p).normalize();
        const floor = R + this.ground(up.x, up.y, up.z) + b.size.y * 0.5, down = floor - b.p.length();
        if (down > 0) {
          b.p.addScaledVector(up, down);
          const fall = b.v.dot(up);
          if (fall > -1.6) {
            // It lies down flat, whichever way it points.
            b.still = true;
            const along = this.s.set(0, 0, 1).applyQuaternion(b.q);
            along.addScaledVector(up, -along.dot(up));
            if (along.lengthSq() < 1e-4) along.set(up.y, up.z, up.x).addScaledVector(up, -(up.y * up.x + up.z * up.y + up.x * up.z));
            along.normalize();
            const side = this.out.crossVectors(up, along);
            b.q.setFromRotationMatrix(this.m.makeBasis(side, up, along));
          } else {
            b.v.addScaledVector(up, -fall * 1.28).multiplyScalar(0.5);
            b.turn *= 0.6;
          }
        }
      }
      // (At its end it sinks into the ground.)
      const sink = left < 1.2 ? (1.2 - left) * b.size.y * 1.2 : 0;
      this.mesh.setMatrixAt(i, this.m.compose(this.s.copy(b.p).addScaledVector(up, -sink), b.q, b.size));
    }
    this.high = high;
    this.mesh.count = high;
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
