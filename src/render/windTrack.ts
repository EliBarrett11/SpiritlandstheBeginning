/**
 * Where a Whirlwind has gone: a winding scar of grass swirled flat and earth laid bare, that slowly heals; a trail of
 * foam where it crossed water. Laid on the ground as it goes. The grass itself reads the same places (blast.ts:
 * setWhirls). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mistTint } from './mistLight';
import { WIND_LOOK, lookNum } from './spellLooks';
import type { Ground } from './swarmGround';
import { R } from './terrainMath';
import { smooth, type Land } from './windRun';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, float, max, mix, mx_noise_float, smoothstep, uniform, varying, vec2, vec3, vec4 } = tsl as any;

const LONG = 72, OVER = 8, HALF = 2.9, STEP_M = 0.8;
/** Seconds the scar stays, and until it has healed; the foam's. */
export const STAYS_S = 9, HEALED_S = 34, FOAM_S = 5;
/** How much of it is left, a seconds after the storm went over. */
export const scarAt = (a: number, water: number): number => smooth(0, 0.7, a) * (water > 0.5 ? 1 - smooth(0.6, FOAM_S, a) : 1 - smooth(STAYS_S, HEALED_S, a));

const EARTH = [0.12, 0.092, 0.07];

interface Cut { at: THREE.Vector3; age: number; water: number; size: number; soft: number }

export class WindTrack {
  readonly mesh: THREE.Mesh;
  readonly cuts: Cut[] = [];
  /** The storm that lays it (0: none). */
  key = 0;
  private readonly pos: THREE.BufferAttribute;
  private readonly a: THREE.BufferAttribute;
  private readonly c: THREE.BufferAttribute;
  private readonly light: N = uniform(1);
  private readonly q = new THREE.Vector3();
  private readonly side = new THREE.Vector3();

  constructor(private readonly ground: Ground) {
    const w = OVER + 1, V = (LONG + 1) * w, index: number[] = [], g = new THREE.BufferGeometry();
    for (let i = 1; i <= LONG; i++) for (let j = 1; j <= OVER; j++) { const a = i * w + j; index.push(a - w - 1, a - w, a, a - w - 1, a, a - 1); }
    const buf = (n: number): THREE.BufferAttribute => new THREE.BufferAttribute(new Float32Array(V * n), n).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.pos = buf(3); this.a = buf(4); this.c = buf(3);
    g.setAttribute('position', this.pos); g.setAttribute('aS', this.a); g.setAttribute('aC', this.c); g.setIndex(index);
    const S: N = varying(attribute('aS', 'vec4')), C: N = varying(attribute('aC', 'vec3'));
    // S: along it (m), across (m), how much of it is left, water.
    const paint: N = Fn(() => {
      const x: N = S.y, rag: N = mx_noise_float(vec3(S.x.mul(0.55), x.mul(0.7), 3)).toVar(), q: N = vec2(S.x.add(x.mul(x).mul(0.42)).add(rag.mul(1.1)), x);
      // Curved combings, as the storm's foot laid the grass over; crumbs of earth between.
      const comb: N = mx_noise_float(vec3(q.x.mul(2.1), q.y.mul(0.9), 9)).toVar(), crumb: N = mx_noise_float(vec3(S.x.mul(7), x.mul(7), 1)).toVar();
      const wide: N = smoothstep(2.6, 1.2, abs(x).add(rag.mul(0.9))).toVar(), bare: N = smoothstep(-0.75, 0.45, comb.add(wide.mul(0.35)).add(crumb.mul(0.35)).sub(0.12)).mul(wide).toVar();
      // It heals in patches, from its edges in.
      const left: N = smoothstep(0, 0.35, S.z.sub(rag.mul(0.25).add(0.3).mul(S.z.oneMinus()))).toVar();
      const soil: N = C.mul(crumb.mul(0.5).add(comb.mul(0.7)).add(0.9)), land: N = bare.mul(left).mul(lookNum(WIND_LOOK, 'track'));
      const swirl: N = mx_noise_float(vec3(q.x.mul(1.3), q.y.mul(1.9), S.z.mul(2))), foam: N = smoothstep(0.02, 0.4, swirl.add(crumb.mul(0.3)).add(S.z.mul(0.3))).mul(smoothstep(2.9, 1.4, abs(x).add(rag))).mul(S.z).mul(0.8);
      const a: N = mix(land, foam, S.w), col: N = mix(soil, vec3(0.8, 0.88, 0.9), S.w);
      return vec4(col.mul(mistTint(max(this.light, float(0.2)))).mul(a), a);
    })();
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.colorNode = paint.xyz; m.opacityNode = paint.w; m.fog = false; m.name = 'wind-track';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 3; this.mesh.name = 'wind-track';
  }

  clear(key: number): void { this.key = key; this.cuts.length = 0; }

  /** The storm stands here now (unit). */
  lay(up: THREE.Vector3, size: number, land: Land): void {
    const last = this.cuts[this.cuts.length - 1];
    if (last && last.at.distanceTo(up) * R < STEP_M) return;
    if (this.cuts.length > LONG) return;
    const i = this.cuts.push({ at: up.clone(), age: 0, water: land.water, size, soft: 1 - 0.75 * land.rock }) - 1, w = OVER + 1;
    if (i) for (const k of i === 1 ? [0, 1] : [i]) this.net(k, w, land);
  }

  private net(i: number, w: number, land: Land): void {
    const a = this.cuts[Math.max(0, i - 1)].at, b = this.cuts[Math.max(1, i)].at, c = this.cuts[i];
    this.side.copy(b).sub(a).cross(c.at).normalize();
    for (let j = 0; j < w; j++) {
      const x = ((j / OVER) * 2 - 1) * HALF * c.size, q = this.q.copy(c.at).addScaledVector(this.side, x / R).normalize(), h = this.ground(q.x, q.y, q.z);
      q.setLength(R + (h > 0 ? h + 0.05 : 0.22));
      this.pos.setXYZ(i * w + j, q.x, q.y, q.z);
      this.a.setXYZW(i * w + j, i * STEP_M, x / c.size, 0, h > 0 ? 0 : 1);
      // (Under snow lies dark earth.)
      const e = (k: number): number => (land.deep[k] * 0.5 + land.dust[k] * 0.38) * (1 - land.snow) + EARTH[k] * land.snow;
      this.c.setXYZ(i * w + j, e(0), e(1), e(2));
    }
    this.pos.needsUpdate = this.c.needsUpdate = true;
  }

  update(dt: number, light: number): void {
    this.light.value = light;
    let any = false;
    for (const [i, c] of this.cuts.entries()) {
      c.age += dt;
      const end = Math.min(1, i / 2, (this.cuts.length - 1 - i) / 2 + 0.2), k = scarAt(c.age, c.water) * end * c.soft;
      if (k > 0.002) any = true;
      for (let j = 0; j <= OVER; j++) this.a.setZ(i * (OVER + 1) + j, k);
    }
    if (!any && this.cuts.length && this.cuts[this.cuts.length - 1].age > 2) this.clear(0);
    this.a.needsUpdate = any;
    this.mesh.visible = any && this.cuts.length > 1;
    this.mesh.geometry.setDrawRange(0, Math.max(0, this.cuts.length - 1) * OVER * 6);
  }
}
