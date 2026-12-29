/**
 * What Sky Spear leaves on the ground: a branching figure of lightning burnt into the earth, glassy at its edges, white-hot
 * and then ember-red as it cools from its ends inward; the storm's shadow; and the short rain that falls after it.
 * Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mistTint } from './mistLight';
import { SPEAR_LOOK, lookColour, lookNum } from './spellLooks';
import { Sheet, type Ground } from './swarmGround';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cos, exp, fract, length, max, mix, mx_noise_float, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } = tsl as any;

export const SCARS = 5;
/** Half the side of the scar's sheet and of the shadow's (m). */
const HALF = 5.2, SHADE = 15, SIDE = 512;

/** A figure of lightning seen from above: how near a branch (r), how far along it from the middle (g), burnt soil round it (b). */
export function figure(side = SIDE, seed = 7): Uint8Array {
  let s = seed;
  const rnd = (): number => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const line = new Float32Array(side * side), far = new Float32Array(side * side).fill(1), soot = new Float32Array(side * side);
  const dab = (x: number, y: number, r: number, k: number, d: number): void => {
    const R = r * 5 + 2;
    for (let j = Math.max(0, Math.floor(y - R)); j <= Math.min(side - 1, y + R); j++) for (let i = Math.max(0, Math.floor(x - R)); i <= Math.min(side - 1, x + R); i++) {
      const q = Math.hypot(i - x, j - y), o = j * side + i, v = k * Math.max(0, 1 - Math.max(0, q - r * 0.3) / (r + 1.1));
      if (v > line[o]) { line[o] = v; }
      if (q < R) { soot[o] = Math.max(soot[o], k * (1 - q / R)); if (v > 0.02) far[o] = Math.min(far[o], d); else if (far[o] === 1) far[o] = d; }
    }
  };
  const u = side / 512;
  const grow = (x: number, y: number, a: number, len: number, w: number, deep: number): void => {
    const step = 0.9 * u;
    let turn = 0;
    for (let l = 0; l < len; l += step) {
      const k = l / len, r = w * (1 - 0.72 * k);
      // (It runs crookedly: a new kink every few steps.)
      if (rnd() < 0.125) turn = (rnd() - 0.5) * 0.95;
      a += turn * 0.2 + (rnd() - 0.5) * 0.09; turn *= 0.8;
      x += Math.cos(a) * step; y += Math.sin(a) * step;
      const at = Math.hypot(x - side / 2, y - side / 2) / (side / 2);
      if (at > 0.96) return;
      dab(x, y, r, 1 - 0.35 * k, at);
      if (deep < 4 && rnd() < 0.036 + deep * 0.011) grow(x, y, a + (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 0.6), (len - l) * (0.35 + rnd() * 0.4), r * 0.62, deep + 1);
    }
  };
  for (let i = 0; i < 9; i++) grow(side / 2, side / 2, ((i + (rnd() - 0.5) * 0.7) / 9) * Math.PI * 2, (150 + rnd() * 90) * u, (2.3 + rnd() * 1.1) * u, 0);
  const out = new Uint8Array(side * side * 4);
  for (let o = 0; o < side * side; o++) { out[o * 4] = line[o] * 255; out[o * 4 + 1] = far[o] * 255; out[o * 4 + 2] = soot[o] * 255; out[o * 4 + 3] = 255; }
  return out;
}

const c3 = (k: string): N => { const c = lookColour(SPEAR_LOOK[k]); return vec3(c.r, c.g, c.b); };

export class SpearGround {
  readonly group = new THREE.Group();
  private readonly scars: { sheet: Sheet; t: number }[] = [];
  private readonly shades: Sheet[] = [];
  private readonly rain: { mesh: THREE.Mesh; k: N }[] = [];
  private readonly uT: N = uniform(0);
  private next = 0;

  constructor(ground: Ground, storms: number) {
    const tex = new THREE.DataTexture(figure(), SIDE, SIDE, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
    // k: seconds since, how much of it is left, light of day, its own number.
    const scar = (P: N, k: N, t: N): N => Fn(() => {
      const a: N = k.w.mul(6.283), q: N = vec2(P.x.mul(cos(a)).sub(P.y.mul(sin(a))), P.x.mul(sin(a)).add(P.y.mul(cos(a)))).toVar(), s: N = texture(tex, q.div(HALF * 2).add(0.5)).toVar();
      const d: N = length(P).toVar(), n: N = mx_noise_float(vec3(q.mul(3.1), k.w.mul(9))).toVar(), grit: N = mx_noise_float(vec3(q.mul(17), 2));
      // It runs out over the ground in a moment, from the middle.
      const run: N = smoothstep(0, 0.12, k.x.sub(s.g.mul(0.16)).add(0.02)).toVar(), line: N = s.r.mul(run).toVar();
      const pit: N = smoothstep(0.95, 0.15, d.add(n.mul(0.4))).toVar(), soot: N = max(s.b.mul(run).mul(n.mul(0.4).add(0.75)), pit).toVar();
      const char: N = smoothstep(0.12, 0.85, soot).mul(0.9).add(smoothstep(0.12, 0.4, line)).min(0.97).mul(k.y);
      // Sand and soil melted to glass along the edges of the branches: pale, catching the light here and there.
      const edge: N = smoothstep(0.1, 0.25, line).mul(smoothstep(0.5, 0.3, line)), glint: N = smoothstep(0.25, 0.6, grit.add(sin(q.x.mul(3).add(q.y.mul(5)).add(t.mul(0.4))).mul(0.12)));
      const glass: N = c3('glassColour').mul(edge.mul(glint.mul(0.9).add(0.12))).mul(mistTint(k.z));
      // Cooling: the ends first, the middle last.
      const heat: N = exp(k.x.div(s.g.oneMinus().mul(5.5).add(1.6)).negate()).mul(run).toVar(), beat: N = mx_noise_float(vec3(q.mul(1.6), t.mul(0.9))).mul(0.35).add(0.85);
      const deep: N = smoothstep(0.55, 0.98, line).mul(mx_noise_float(vec3(q.mul(5), 5)).mul(0.9).add(0.6).clamp(0, 1)), ember: N = mix(mix(c3('emberLow'), c3('emberMid'), smoothstep(0.1, 0.45, heat)), c3('emberTop'), smoothstep(0.55, 0.95, heat));
      const crack: N = smoothstep(0.13, 0.02, abs(n)).mul(pit);
      const fresh: N = exp(k.x.mul(-5)), glow: N = ember.mul(max(deep, crack.mul(0.8)).mul(heat).mul(beat).mul(lookNum(SPEAR_LOOK, 'scarEmber'))).add(mix(c3('glowColour'), c3('coreColour'), line).mul(line.mul(line).add(s.b.mul(0.12).mul(run))).mul(fresh).mul(lookNum(SPEAR_LOOK, 'scarFresh')));
      return vec4(vec3(0.012, 0.011, 0.012).mul(mistTint(k.z)).mul(char).add(glass.mul(k.y)).add(glow.mul(k.y)), char.max(edge.mul(0.5).mul(k.y)));
    })();
    for (let i = 0; i < SCARS; i++) {
      const s = new Sheet('spear-scar', HALF, 0.06, scar, ground, 34);
      s.k.value.w = (i * 0.618) % 1;
      this.scars.push({ sheet: s, t: 1e9 });
      this.group.add(s.mesh);
    }
    // k: how dark, how far it has spread, -, its own number. Slow rags of cloud in it, turning.
    const shade = (P: N, k: N, t: N): N => Fn(() => {
      const d: N = length(P).div(SHADE), n: N = mx_noise_float(vec3(P.mul(0.16).add(vec2(sin(t.mul(0.5)), cos(t.mul(0.5))).mul(0.5)), t.mul(0.35).add(k.w.mul(7))));
      const a: N = smoothstep(k.y, k.y.mul(0.25), d.add(n.mul(0.22))).mul(n.mul(0.25).add(0.8)).mul(smoothstep(0.98, 0.62, d)).mul(k.x);
      // (Its colour goes with its cover, or the whole square of it shows by night.)
      return vec4(vec3(0.004, 0.003, 0.012).mul(a), a);
    })();
    for (let i = 0; i < storms; i++) {
      const s = new Sheet('spear-shade', SHADE, 0.09, shade, ground, 30);
      s.k.value.w = i;
      s.mesh.renderOrder = 2;
      this.shades.push(s);
      this.group.add(s.mesh);
      this.group.add(this.makeRain());
    }
  }

  /** Streaks that fall by themselves within the cloud's reach, and a small crown of water where each lands. */
  private makeRain(): THREE.Mesh {
    const n = 420, g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv); g.setIndex(q.index);
    const own = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const a = i * 2.39996, r = 8.5 * Math.sqrt((i + 0.5) / n); own.set([Math.cos(a) * r - 1.5, Math.sin(a) * r, (i * 0.618) % 1, (i * 0.7549) % 1], i * 4); }
    g.setAttribute('aR', new THREE.InstancedBufferAttribute(own, 4));
    g.instanceCount = n;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), k: N = uniform(new THREE.Vector4());
    const A: N = attribute('aR', 'vec4'), p: N = (tsl as any).positionGeometry, fall: N = fract(this.uT.mul(A.w.mul(0.35).add(1.25)).add(A.z)).toVar();
    const on: N = (tsl as any).step(A.z, k.x), y: N = fall.oneMinus().mul(17);
    // (Seen from any side: the streak turns about its own length toward the camera.)
    const eye: N = (tsl as any).modelWorldMatrixInverse.mul(vec4((tsl as any).cameraPosition, 1)).xyz.sub(vec3(A.x, y, A.y)), across: N = (tsl as any).normalize(vec3(eye.z, 0, eye.x.negate()));
    m.positionNode = vec3(A.x, y, A.y).add(across.mul(p.x.mul(0.016))).add(vec3(0.05, 1, 0).mul(p.y.mul(0.85))).mul(on);
    m.colorNode = vec3(0.62, 0.7, 0.86).mul(k.z.mul(0.8).add(0.12)).add(c3('glowColour').mul(k.y));
    m.opacityNode = smoothstep(0, 0.4, uv().y).mul(smoothstep(1, 0.6, uv().y)).mul(0.42).mul(k.w).mul(smoothstep(0, 0.12, fall));
    m.name = 'spear-rain';
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 9; mesh.name = 'spear-rain';
    this.rain.push({ mesh, k });
    return mesh;
  }

  begin(dt: number, t: number, day: number): void {
    this.uT.value = t % 3600;
    const life = lookNum(SPEAR_LOOK, 'scarTime');
    for (const s of this.shades) s.mesh.visible = false;
    for (const r of this.rain) r.mesh.visible = false;
    for (const s of this.scars) {
      s.t += dt;
      s.sheet.mesh.visible = s.t < life;
      s.sheet.t.value = t % 3600;
      s.sheet.k.value.x = s.t; s.sheet.k.value.y = 1 - Math.max(0, (s.t - life * 0.7) / (life * 0.3)); s.sheet.k.value.z = day;
    }
  }
  get burning(): number { return this.scars.filter((s) => s.sheet.mesh.visible).length; }
  scar(at: THREE.Vector3): void {
    const s = this.scars[(this.next = (this.next + 1) % SCARS)];
    s.t = 0;
    s.sheet.k.value.w = Math.random();
    s.sheet.lay(at);
  }
  /** The storm's shadow: how dark (0..1), how far spread (0..1). */
  shade(i: number, at: THREE.Vector3, dark: number, spread: number, t: number): void {
    const s = this.shades[i];
    if (!s || dark <= 0.01) return;
    s.k.value.x = dark; s.k.value.y = spread; s.t.value = t % 3600;
    s.lay(at);
  }
  /** Rain over a spot: how much (0..1), how much violet light is in it, light of day. */
  pour(i: number, at: THREE.Vector3, side: THREE.Vector3, k: number, flash: number, day: number): void {
    const r = this.rain[i];
    if (!r || k <= 0.01) return;
    r.mesh.visible = true;
    const up = at.clone().normalize();
    r.mesh.position.copy(at);
    r.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, new THREE.Vector3().crossVectors(side, up)));
    r.k.value.set(k, flash, day, Math.min(1, k * 1.5));
  }
}
