/**
 * Step 12a: targeting ghosts while a spell is being aimed, draped on the ground: the bridge's path (turquoise, red
 * past its 30 m reach), Level Ground's disc and soft edge, Sea's Hunger's bite and beach rings, and Fire Mountain's
 * footprint and crater with a rough predicted lava fan. One mesh, rebuilt when the aim moves.
 */
import * as THREE from 'three/webgpu';
import { R } from './terrainMath';
import { LandPreview } from './landPreview';

const MAX_V = 24000;
const LIFT = 0.22;
export const GHOST_OK = new THREE.Color(0.3, 1.0, 0.86);
export const GHOST_BAD = new THREE.Color(1.0, 0.22, 0.12);
export const GHOST_LAVA = new THREE.Color(1.0, 0.45, 0.08);

export class SpellGhost {
  readonly mesh: THREE.Mesh;
  /** Step 47: the ghostly land a land spell will leave (Level Ground, Land Bridge); add `land.group` to the scene. */
  readonly land = new LandPreview();
  private readonly pos = new Float32Array(MAX_V * 3);
  private readonly col = new Float32Array(MAX_V * 4);
  private n = 0;
  private readonly e1 = new THREE.Vector3();
  private readonly e2 = new THREE.Vector3();
  private readonly t = new THREE.Vector3();

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    m.name = 'spell-ghost';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    this.mesh.name = 'spell-ghost';
  }

  begin(): void {
    this.n = 0;
  }

  end(): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.n);
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = this.n > 0;
  }

  hide(): void {
    this.mesh.visible = false;
    this.land.hide();
  }

  /** A point on the ground (lifted) from a direction. */
  private drape(d: THREE.Vector3): THREE.Vector3 {
    d.normalize();
    return d.multiplyScalar(R + Math.max(0, this.ground(d.x, d.y, d.z)) + LIFT);
  }

  private vert(p: THREE.Vector3, c: THREE.Color, a: number): void {
    if (this.n >= MAX_V) return;
    this.pos.set([p.x, p.y, p.z], this.n * 3);
    this.col.set([c.r, c.g, c.b, a], this.n * 4);
    this.n++;
  }

  private frame(centre: THREE.Vector3): void {
    const up = this.t.copy(centre).normalize();
    this.e1.set(0, 1, 0).cross(up);
    if (this.e1.lengthSq() < 1e-6) this.e1.set(1, 0, 0);
    this.e1.normalize();
    this.e2.copy(up).cross(this.e1);
  }

  /** A band from radius r0 to r1 (m) round a centre (world), alpha a0 inside to a1 outside. */
  ring(centre: THREE.Vector3, r0: number, r1: number, c: THREE.Color, a0: number, a1: number, seg = 72): void {
    this.frame(centre);
    const base = centre.clone().normalize().multiplyScalar(R);
    const P = (r: number, k: number): THREE.Vector3 => {
      const a = (k / seg) * Math.PI * 2;
      return this.drape(base.clone().addScaledVector(this.e1, Math.cos(a) * r).addScaledVector(this.e2, Math.sin(a) * r));
    };
    for (let k = 0; k < seg; k++) {
      const a = P(r0, k), b = P(r1, k), c2 = P(r0, k + 1), d = P(r1, k + 1);
      this.vert(a, c, a0); this.vert(b, c, a1); this.vert(c2, c, a0);
      this.vert(c2, c, a0); this.vert(b, c, a1); this.vert(d, c, a1);
    }
  }

  /** A strip from a to b (world), half-width w (m), coloured by distance from a (past `reach` m: bad). */
  ribbon(a: THREE.Vector3, b: THREE.Vector3, w: number, reach: number, alpha: number): void {
    const A = a.clone().normalize().multiplyScalar(R), B = b.clone().normalize().multiplyScalar(R);
    const len = A.distanceTo(B);
    if (len < 0.5) return;
    const along = B.clone().sub(A).normalize();
    const side = A.clone().normalize().cross(along).normalize();
    const steps = Math.max(2, Math.ceil(len / 1.5));
    for (let k = 0; k < steps; k++) {
      const s0 = (k / steps) * len, s1 = ((k + 1) / steps) * len;
      const c = (s0 + s1) / 2 > reach ? GHOST_BAD : GHOST_OK;
      const p = (s: number, o: number): THREE.Vector3 => this.drape(A.clone().addScaledVector(along, s).addScaledVector(side, o));
      for (const o of [-1, 1]) {
        // Edges strong, the middle faint.
        const e0 = p(s0, o * w), e1 = p(s1, o * w), m0 = p(s0, o * w * 0.7), m1 = p(s1, o * w * 0.7);
        this.vert(e0, c, alpha); this.vert(m0, c, alpha * 0.25); this.vert(e1, c, alpha);
        this.vert(e1, c, alpha); this.vert(m0, c, alpha * 0.25); this.vert(m1, c, alpha * 0.25);
      }
      const m0 = p(s0, -w * 0.7), m1 = p(s1, -w * 0.7), n0 = p(s0, w * 0.7), n1 = p(s1, w * 0.7);
      this.vert(m0, c, alpha * 0.25); this.vert(n0, c, alpha * 0.25); this.vert(m1, c, alpha * 0.25);
      this.vert(m1, c, alpha * 0.25); this.vert(n0, c, alpha * 0.25); this.vert(n1, c, alpha * 0.25);
    }
  }

  /** Step 251: a path through these directions, 2 w metres wide, with arrows along it that point the way goods go. */
  path(line: readonly (readonly number[])[], w: number, c: THREE.Color, alpha: number): void {
    const at = line.map((p) => new THREE.Vector3(p[0], p[1], p[2]).normalize().multiplyScalar(R));
    if (at.length < 2) return;
    const side = at.map((p, k) => at[Math.min(k + 1, at.length - 1)].clone().sub(at[Math.max(0, k - 1)]).cross(p).normalize());
    const P = (k: number, t: number, o: number): THREE.Vector3 => this.drape(at[k].clone().lerp(at[k + 1], t).addScaledVector(side[k].clone().lerp(side[k + 1], t), o));
    for (let k = 0; k + 1 < at.length; k++) {
      const steps = Math.max(1, Math.ceil(at[k].distanceTo(at[k + 1]) / 2));
      for (let n = 0; n < steps; n++) {
        const s0 = n / steps, s1 = (n + 1) / steps, m0 = P(k, s0, 0), m1 = P(k, s1, 0);
        for (const o of [-w, w]) {
          const e0 = P(k, s0, o), e1 = P(k, s1, o);
          this.vert(m0, c, alpha); this.vert(e0, c, alpha * 0.25); this.vert(m1, c, alpha);
          this.vert(m1, c, alpha); this.vert(e0, c, alpha * 0.25); this.vert(e1, c, alpha * 0.25);
        }
      }
      if (k % 2) {
        const tip = P(k, 0.75, 0);
        this.vert(tip, c, 0.95); this.vert(P(k, 0.4, w * 1.6), c, 0.95); this.vert(P(k, 0.52, 0), c, 0.95);
        this.vert(tip, c, 0.95); this.vert(P(k, 0.4, -w * 1.6), c, 0.95); this.vert(P(k, 0.52, 0), c, 0.95);
      }
    }
  }

  /** Small soft squares at points (world), side m. */
  dots(points: readonly THREE.Vector3[], side: number, c: THREE.Color, alpha: number): void {
    for (const q of points) {
      this.frame(q);
      const h = side / 2;
      const P = (x: number, y: number): THREE.Vector3 => this.drape(q.clone().addScaledVector(this.e1, x).addScaledVector(this.e2, y));
      const a = P(-h, -h), b = P(h, -h), c2 = P(-h, h), d = P(h, h);
      this.vert(a, c, alpha); this.vert(b, c, alpha); this.vert(c2, c, alpha);
      this.vert(c2, c, alpha); this.vert(b, c, alpha); this.vert(d, c, alpha);
    }
  }
}
