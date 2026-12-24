/**
 * Step 108: an optional thin ring in the tribe's colour on the ground under every person the player can see (settings,
 * off by default). One instanced draw, none while it is off. Selected people have their own bolder ring (kin.ts).
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { TRIBE_DYES } from './buildings';
import { CUTOUT_LAYER } from './trees';

/* eslint-disable @typescript-eslint/no-explicit-any */
const { uv, length, smoothstep } = tsl as any;

const CAP = 1024;
const LIFT_M = 0.035;

export class TribeRings {
  enabled = false;
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly y = new THREE.Vector3(0, 1, 0);
  private readonly cols = TRIBE_DYES.map((h) => new THREE.Color(h).multiplyScalar(1.1));

  constructor() {
    const g = new THREE.RingGeometry(0.36, 0.5, 40, 1);
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    // The radius runs 0.72 ... 1 across the ring: a thin line with soft edges.
    const r = length(uv().sub(0.5)).mul(2);
    mat.opacityNode = smoothstep(0.74, 0.82, r).mul(smoothstep(0.98, 0.9, r)).mul(0.75);
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -4;
    mat.polygonOffsetUnits = -4;
    this.mesh = new THREE.InstancedMesh(g, mat, CAP);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(CUTOUT_LAYER);
    this.mesh.name = 'tribe-rings';
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  begin(): void {
    this.n = 0;
  }

  /** feet: where they stand (world); size 1 = a Kin. tribe: the one shown (a disguised Shade's borrowed one). */
  add(feet: THREE.Vector3, tribe: number, size = 1): void {
    if (this.n >= CAP) return;
    this.up.copy(feet).normalize();
    this.q.setFromUnitVectors(this.y, this.up);
    this.m.compose(this.p.copy(feet).addScaledVector(this.up, LIFT_M), this.q, this.s.set(size, 1, size));
    this.mesh.setMatrixAt(this.n, this.m);
    this.mesh.setColorAt(this.n++, this.cols[tribe & 3]);
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
