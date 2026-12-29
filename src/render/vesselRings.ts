/**
 * Step 212 (Elliott): the rings round canoes and balloons: a steady pale one round a chosen vehicle (its people chosen, or
 * the empty vehicle itself), and a gold one that beats while people of yours are on their way to climb in. A balloon in the
 * air has its ring at the basket and a fainter one on the ground below. One instanced draw.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { PLANET_RADIUS_M as R } from '../sim/planetConstants';
import { BALLOON } from '../sim/vessels';
import { CUTOUT_LAYER } from './trees';

/* eslint-disable @typescript-eslint/no-explicit-any */
const { uv, length, smoothstep } = tsl as any;

const CAP = 96;
const CHOSEN = new THREE.Color(1.0, 0.93, 0.76), BOARDING = new THREE.Color(1.0, 0.6, 0.14);

export interface RingAt { dir: readonly number[]; fwd: readonly number[]; levelM: number; kind: number }

export class VesselRings {
  readonly mesh: THREE.InstancedMesh;
  private n = 1;
  private readonly m = new THREE.Matrix4();
  private readonly x = new THREE.Vector3();
  private readonly y = new THREE.Vector3();
  private readonly z = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    const g = new THREE.RingGeometry(0.8, 1, 56, 1);
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const r = length(uv().sub(0.5)).mul(2);
    mat.opacityNode = smoothstep(0.8, 0.88, r).mul(smoothstep(1.0, 0.94, r)).mul(0.9);
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -4;
    mat.polygonOffsetUnits = -4;
    this.mesh = new THREE.InstancedMesh(g, mat, CAP);
    // Never none at all (its pipeline would be built as the first one shows: a hitch).
    this.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.mesh.setColorAt(0, CHOSEN);
    this.mesh.count = 1;
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(CUTOUT_LAYER);
    this.mesh.name = 'vessel-rings';
  }

  begin(): void {
    this.n = 1;
  }

  /** One vessel's ring; boards: people are on their way to it (time in s, for the beat). */
  add(v: RingAt, boards: boolean, time: number): void {
    const beat = boards ? 1 + 0.12 * Math.sin(time * 5) : 1, balloon = v.kind === BALLOON;
    const land = this.ground(v.dir[0], v.dir[1], v.dir[2]), floor = balloon ? Math.max(0, land) : 0;
    const wide = (balloon ? 1.75 : 1.35) * beat, long = (balloon ? 1.75 : 3.9) * beat;
    const up = balloon && v.levelM - floor > 1.5;
    this.put(v, up ? v.levelM + 0.1 : Math.max(floor, v.levelM) + 0.07, wide, long, boards ? BOARDING : CHOSEN, 1);
    if (up) this.put(v, floor + 0.07, wide, long, boards ? BOARDING : CHOSEN, 0.45);
  }

  private put(v: RingAt, h: number, wide: number, long: number, c: THREE.Color, k: number): void {
    if (this.n >= CAP) return;
    this.y.set(v.dir[0], v.dir[1], v.dir[2]).normalize();
    this.z.set(v.fwd[0], v.fwd[1], v.fwd[2]);
    this.z.addScaledVector(this.y, -this.z.dot(this.y)).normalize();
    this.x.crossVectors(this.y, this.z);
    this.m.makeBasis(this.x.multiplyScalar(wide), this.p.copy(this.y), this.z.multiplyScalar(long)).setPosition(this.y.multiplyScalar(R + h));
    this.mesh.setMatrixAt(this.n, this.m);
    this.mesh.setColorAt(this.n++, this.c.copy(c).multiplyScalar(k));
  }

  end(): void {
    this.mesh.count = this.n;
    if (this.n < 2) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
