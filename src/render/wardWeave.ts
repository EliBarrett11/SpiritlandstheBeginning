/**
 * What Spirit Ward leaves on its people: a mantle of woven light round each (its threads close enough to see the one in
 * it), three small spirit shields circling, and the threads themselves, which fly from the guardian and wind up round
 * them, and drift off into the sky when the ward ends. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { beadwork } from './wardGround';
import { WARD_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, acos, attribute, cameraPosition, clamp, cos, cross, dFdx, dFdy, dot, exp, float, floor, fract, length, max, mix, mx_noise_float, normalize, positionGeometry, select, sin, smoothstep, texture, uniform, uv, varying, vec2, vec3 } = tsl as any;

export const MANTLES = 64, SHIELDS = MANTLES * 3, THREADS = 420;
const c3 = (k: string): N => { const c = lookColour(WARD_LOOK[k]); return vec3(c.r, c.g, c.b); };

/** One buffer of numbers for each of many copies (a mesh reads 8 buffers at most). */
class Copies {
  readonly geo = new THREE.InstancedBufferGeometry();
  readonly data: Float32Array;
  readonly mesh: THREE.Mesh;
  n = 0;
  private readonly buf: THREE.InstancedInterleavedBuffer;
  constructor(shape: THREE.BufferGeometry, private readonly cap: number, private readonly size: number, fields: readonly (readonly [string, number])[], mat: () => THREE.Material, order: number, name: string) {
    this.geo.setIndex(shape.index);
    for (const k of Object.keys(shape.attributes)) this.geo.setAttribute(k, shape.attributes[k]);
    this.data = new Float32Array(cap * size);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, size, 1);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    let at = 0;
    for (const [k, n] of fields) { this.geo.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, n, at)); at += n; }
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, mat());
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = order; this.mesh.name = name;
  }
  add(...v: number[]): void { if (this.n < this.cap) this.data.set(v, this.n++ * this.size); }
  end(): void { this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * this.size); this.buf.needsUpdate = true; } }
}

/** The mantle's outline: how wide it hangs (m) at a height (0 hem .. 1 neck). */
const PROFILE: readonly (readonly [number, number, number])[] = [[0, 0.16, 0.5], [0.25, 0.5, 0.41], [0.5, 0.86, 0.355], [0.72, 1.14, 0.36], [0.86, 1.33, 0.335], [0.95, 1.43, 0.24], [1, 1.47, 0.14]];
function mantleShape(): THREE.BufferGeometry {
  const rows = 34, cols = 72, P: number[] = [], M: number[] = [], U: number[] = [], I: number[] = [], at = (v: number): [number, number] => { let i = 1; while (i < PROFILE.length - 1 && PROFILE[i][0] < v) i++; const a = PROFILE[i - 1], b = PROFILE[i], k = (v - a[0]) / (b[0] - a[0]), e = k * k * (3 - 2 * k); return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * e]; };
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const v = r / rows, a = (c / cols) * Math.PI * 2, [y, w] = at(v), [y1, w1] = at(Math.min(1, v + 0.01)), [y0, w0] = at(Math.max(0, v - 0.01)), l = Math.hypot(y1 - y0, w1 - w0);
    // (Folds that deepen toward the hem, which hangs in points.)
    const d = (1 - v) ** 1.3, fold = 1 + 0.13 * d * Math.cos(a * 9 + 0.8 * Math.sin(a * 2)) + 0.05 * d * Math.cos(a * 4 + 1);
    P.push(Math.cos(a) * w * fold, y - 0.09 * Math.max(0, 1 - v * 5) * Math.cos(a * 9 + 0.8 * Math.sin(a * 2)), Math.sin(a) * w * fold); M.push((Math.cos(a) * (y1 - y0)) / l, -(w1 - w0) / l, (Math.sin(a) * (y1 - y0)) / l); U.push(c / cols, v);
    if (r && c) { const k = r * (cols + 1) + c, b = k - cols - 1; I.push(b - 1, b, k, b - 1, k, k - 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(M, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  return g;
}

/** A small round shield of hide on a hoop, three feathers hanging from its rim (faces +z, 1 across its half). uv: its face; past 2: a feather. */
function shieldShape(): THREE.BufferGeometry {
  const face = new THREE.CircleGeometry(1, 30), p = face.attributes.position, u = face.attributes.uv;
  for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)); p.setZ(i, 0.24 * (1 - r * r)); u.setXY(i, p.getX(i), p.getY(i)); }
  const parts: THREE.BufferGeometry[] = [face.toNonIndexed()];
  for (const [a, l] of [[-0.42, 1.0], [0, 1.25], [0.42, 1.0]]) {
    const f = new THREE.PlaneGeometry(0.3, l, 2, 5), q = f.attributes.position, w = f.attributes.uv;
    for (let i = 0; i < q.count; i++) { const v = 0.5 - q.getY(i) / l, x = q.getX(i) * Math.min(1, 0.35 + v * 2) * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.7) / 0.3) ** 2)); w.setXY(i, 3 + q.getX(i) / 0.15, v); q.setXYZ(i, Math.sin(a) * 0.98 + x + Math.sin(a) * v * 0.25, -Math.cos(a) * 0.95 - v * l, 0.05 + 0.1 * Math.sin(v * 3)); }
    parts.push(f.toNonIndexed());
  }
  parts.forEach((g) => g.deleteAttribute('normal'));
  return mergeGeometries(parts)!;
}

export class WardWeave {
  readonly group = new THREE.Group();
  private readonly mantles: Copies;
  private readonly shields: Copies;
  private readonly threads: Copies;
  private readonly t: N = uniform(0);
  private readonly day: N = uniform(1);

  constructor(marks: THREE.Texture) {
    this.group.name = 'ward-weave';
    this.mantles = new Copies(mantleShape(), MANTLES, 18, [['mA', 4], ['mB', 4], ['mC', 4], ['mD', 4], ['mE', 2]], () => this.mantleMaterial(), 5, 'ward-mantles');
    this.shields = new Copies(shieldShape(), SHIELDS, 16, [['sA', 4], ['sB', 4], ['sC', 4], ['sD', 4]], () => this.shieldMaterial(marks), 6, 'ward-shields');
    const strip = new THREE.PlaneGeometry(1, 1, 40, 1);
    strip.deleteAttribute('normal');
    this.threads = new Copies(strip, THREADS, 16, [['tA', 4], ['tB', 4], ['tC', 4], ['tD', 4]], () => this.threadMaterial(), 9, 'ward-threads');
    this.group.add(this.mantles.mesh, this.shields.mesh, this.threads.mesh);
  }

  /** mA: feet, how far woven; mB: up, its light; mC: tint, s since the last hit; mD: where that came from, how frayed; mE: its own number, tribe. */
  private mantleMaterial(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const A: N = attribute('mA', 'vec4'), B: N = attribute('mB', 'vec4'), C: N = attribute('mC', 'vec4'), D: N = attribute('mD', 'vec4'), E: N = attribute('mE', 'vec2'), t = this.t;
    const up: N = B.xyz, e1: N = normalize(cross(vec3(0.31, 0.87, 0.38), up)), e2: N = cross(up, e1), p: N = positionGeometry, nr: N = attribute('normal', 'vec3'), U: N = uv();
    const turn = (q: N): N => e1.mul(q.x).add(up.mul(q.y)).add(e2.mul(q.z));
    const hd: N = normalize(D.xyz.add(vec3(1e-4, 0, 0))), nW: N = turn(nr), age: N = C.w;
    // It hangs and sways like cloth; a blow dents it and a wave runs out over it; coming undone, its strands lift away.
    const sway: N = sin(U.x.mul(18.85).add(t.mul(1.9)).add(E.x.mul(30))).mul(0.018).add(sin(U.x.mul(12.57).sub(t.mul(1.3)).add(U.y.mul(5))).mul(0.014)).mul(U.y.oneMinus());
    const ang: N = acos(clamp(dot(nW, hd), -0.999, 0.999)), wave: N = sin(ang.mul(7).sub(age.mul(26))).mul(exp(age.mul(-5))).mul(smoothstep(2.6, 0.2, ang)).mul(0.05), dent: N = smoothstep(0.9, 0, ang).mul(exp(age.mul(-9))).mul(-0.1);
    const strand: N = floor(U.x.mul(44)), own: N = fract(sin(strand.mul(91.7).add(E.x.mul(57))).mul(43758.5)), off: N = D.w.sub(own.mul(0.25)).max(0);
    const world: N = A.xyz.add(turn(p)).add(nW.mul(sway.add(wave).add(dent).add(off.mul(0.35).mul(own)))).add(up.mul(off.mul(off).mul(own.mul(0.8).add(0.5)).mul(U.y.mul(0.7).add(0.5))));
    m.positionNode = world;
    const vN: N = varying(nW), vW: N = varying(world), a: N = varying(A.w), b: N = varying(B.w), tint: N = varying(C.xyz), vAge: N = varying(age), vAng: N = varying(ang), fray: N = varying(D.w), e: N = varying(E), u: N = varying(U);
    const face: N = abs(dot(normalize(vN), normalize(cameraPosition.sub(vW)))), rim: N = face.oneMinus().pow(1.6);
    // Threads crossing each other: each as wide as it is, or a soft sheen where they are finer than the picture's points.
    const line = (x: N, wide: number): N => { const d: N = abs(fract(x).sub(0.5)), px: N = max(length(vec2(dFdx(x), dFdy(x))), 1e-4); return smoothstep(float(wide).add(px), float(wide).sub(px).max(0), d.oneMinus().sub(0.5)).mul(clamp(float(0.55).sub(px).mul(4), 0, 1)).add(float(wide * 2).mul(clamp(px.sub(0.3).mul(4), 0, 1))); };
    const v: N = u.y, w1: N = line(u.x.mul(44).add(v.mul(20)), 0.09), w2: N = line(u.x.mul(44).sub(v.mul(20)), 0.09), weft: N = line(v.mul(64), 0.08);
    const band = (v0: number, v1: number, n: number): N => { const y: N = v.sub(v0).div(v1 - v0), rows = 7, cell: N = floor(y.mul(rows)).add(0.5).div(rows), x: N = u.x.mul(n), kind: N = beadwork(floor(fract(x).mul(14)).add(0.5).div(14), cell, e.y); return select(y.greaterThan(0).and(y.lessThan(1)), kind.mul(0.5).add(0.12), float(0)); };
    const bands: N = band(0.06, 0.18, 18).add(band(0.74, 0.84, 14)).toVar(), knots: N = w1.mul(w2);
    // Woven from the feet up, winding round as it goes.
    const front: N = a.mul(1.32).sub(0.02), here: N = v.add(sin(u.x.mul(6.2832).add(v.mul(6)).add(e.x.mul(20))).mul(0.07)), there: N = smoothstep(front, front.sub(0.07), here), lead: N = smoothstep(front.sub(0.16), front.sub(0.02), here).mul(there).mul(smoothstep(1, 0.9, a));
    const kept: N = smoothstep(fray.sub(0.1), fray.add(0.02), mx_noise_float(vec3(u.x.mul(40), v.mul(3.5), e.x.mul(30))).mul(0.5).add(0.5).add(0.02)).mul(smoothstep(1.05, 0.85, fray));
    const front2: N = vAge.mul(5.5), ripple: N = smoothstep(0.5, 0, abs(vAng.sub(front2))).mul(exp(vAge.mul(-3.6))), heart: N = smoothstep(0.75, 0, vAng).mul(exp(vAge.mul(-7)));
    const glint: N = smoothstep(0.8, 1, sin(v.mul(9).add(u.x.mul(6.2832)).sub(t.mul(1.7)).add(e.x.mul(11))));
    const an: N = u.x.mul(6.2832), crest: N = tsl.cos(an.mul(9).add(sin(an.mul(2)).mul(0.8))).mul(0.5).add(0.5), cloth: N = mix(float(0.8), crest.mul(1.15).add(0.12), v.oneMinus().pow(0.6).mul(0.85));
    const fringe: N = smoothstep(0.05, 0.03, v).mul(smoothstep(0.25, 0.1, abs(fract(u.x.mul(90)).sub(0.5)))), edgeT: N = smoothstep(0.012, 0.004, abs(v.sub(0.055))).add(smoothstep(0.012, 0.004, abs(v.sub(0.985))));
    const weave: N = w1.add(w2).mul(0.2).add(weft.mul(0.16)).add(knots.mul(0.35)).mul(smoothstep(0.04, 0.06, v)).add(bands.mul(0.95)).add(fringe.mul(0.5)).add(edgeT.mul(0.7)).mul(cloth).add(crest.pow(5).mul(0.13).mul(v.oneMinus())).toVar();
    const seen: N = mix(float(lookNum(WARD_LOOK, 'facing')), float(1), rim), lit: N = weave.mul(seen.add(glint.mul(0.35))).mul(ripple.mul(3.2).add(heart.mul(3)).add(1)).add(rim.pow(1.5).mul(0.3)).add(ripple.mul(0.2)).add(heart.mul(0.5)).add(lead.mul(1.5));
    const own2: N = bands.sub(0.3).mul(3).clamp(0, 1), hue: N = mix(mix(c3('deepColour'), mix(c3('spiritColour'), tint, own2.max(0.25)), smoothstep(0.03, 0.3, lit)), c3('paleColour'), smoothstep(0.8, 1.7, lit).max(bands.sub(0.9).mul(3).clamp(0, 0.75)).max(heart));
    const alpha: N = there.mul(kept).mul(b.min(1));
    m.colorNode = hue.mul(lit.mul(mix(float(0.7), float(0.9), this.day)).add(mix(float(0.12), float(0.25), this.day))).mul(b.max(0).mul(0.5).add(0.5));
    m.opacityNode = clamp(lit.mul(0.95).add(rim.mul(0.2)).add(crest.mul(0.05)).add(0.04), 0, 0.96).mul(alpha);
    m.maskNode = alpha.greaterThan(0.01);
    m.fog = true;
    m.name = 'ward-mantle';
    return m;
  }

  /** sA: middle, half size; sB: the way it faces, its light; sC: tint, flare; sD: up, tribe. */
  private shieldMaterial(marks: THREE.Texture): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const A: N = attribute('sA', 'vec4'), B: N = attribute('sB', 'vec4'), C: N = attribute('sC', 'vec4'), D: N = attribute('sD', 'vec4'), p: N = positionGeometry, z: N = B.xyz, x: N = normalize(cross(D.xyz, z)), y: N = cross(z, x);
    const isF: N = select(uv().x.greaterThan(1.5), float(1), float(0)), swing: N = sin(this.t.mul(3.1).add(A.x.mul(9)).add(uv().y.mul(2))).mul(0.12).mul(isF).mul(uv().y);
    m.positionNode = A.xyz.add(x.mul(p.x.add(swing)).add(y.mul(p.y)).add(z.mul(p.z.add(swing))).mul(A.w));
    const u: N = varying(uv()), a: N = varying(B.w), tint: N = varying(C.xyz), flare: N = varying(C.w), cell: N = varying(D.w), f: N = varying(isF), r: N = length(u);
    const mark: N = texture(marks, vec2(clamp(u.x.mul(0.78).mul(0.5).add(0.5), 0.02, 0.98).add(cell).div(4), clamp(u.y.mul(0.78).mul(0.5).add(0.5), 0.02, 0.98))).a.mul(smoothstep(0.7, 0.6, r));
    const hoop: N = smoothstep(0.09, 0.03, abs(r.sub(0.93))), ring: N = smoothstep(0.035, 0.01, abs(r.sub(0.72))), dots: N = smoothstep(0.35, 0.2, length(vec2(fract(tsl.atan(u.y, u.x).mul(14 / 6.283185)).sub(0.5), r.sub(0.82).mul(11))));
    const disc: N = mark.mul(1.15).add(hoop.mul(0.95)).add(ring.mul(0.6)).add(dots.mul(0.7)), quill: N = smoothstep(0.2, 0.05, abs(u.x.sub(3))), barb: N = sin(u.y.mul(60).add(abs(u.x.sub(3)).mul(9))).mul(0.12).add(0.5), feather: N = quill.mul(0.6).add(barb).mul(mix(float(1), float(0.45), smoothstep(0.55, 0.75, u.y)));
    const lit: N = mix(disc, feather, f).mul(flare.mul(2).add(1)).add(flare.mul(0.6)), hue: N = mix(mix(c3('deepColour').mul(0.8), tint, smoothstep(0.05, 0.6, lit)), c3('paleColour'), smoothstep(0.65, 1.3, lit));
    m.colorNode = hue.mul(lit.mul(mix(float(0.7), float(0.9), this.day)).add(mix(float(0.12), float(0.25), this.day)));
    m.opacityNode = clamp(lit.mul(0.6).add(mix(float(0.5), float(0.3), f)), 0, 1).mul(a.clamp(0, 1));
    m.fog = true;
    m.name = 'ward-shield';
    return m;
  }

  /** tA: from, how far along (0..1); tB: to (someone's feet), its own number; tC: colour, half width; tD: up, 0 flies in and winds up round them / 1 unwinds off them into the sky. */
  private threadMaterial(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const A: N = attribute('tA', 'vec4'), B: N = attribute('tB', 'vec4'), C: N = attribute('tC', 'vec4'), D: N = attribute('tD', 'vec4'), up: N = D.xyz, e1: N = normalize(cross(vec3(0.31, 0.87, 0.38), up)), e2: N = cross(up, e1), own: N = B.w;
    // Where a thread is at q: 0..0.55 the flight (an arc), then round and up the body. Unwinding: from the body up and away.
    const spiral = (h: N, wide: N): N => { const w: N = h.mul(own.mul(5).add(8)).add(own.mul(37)); return e1.mul(cos(w)).add(e2.mul(sin(w))).mul(wide); };
    const way = (q: N): N => {
      const k: N = clamp(q.div(0.55), 0, 1), h: N = clamp(q.sub(0.55).div(0.45), 0, 1), foot: N = B.xyz.add(up.mul(0.12)).add(spiral(float(0), float(0.62)));
      const fly: N = mix(A.xyz, foot, k.mul(k).mul(float(3).sub(k.mul(2)))).add(up.mul(k.mul(k.oneMinus()).mul(own.mul(2.6).add(0.8)))).add(e1.mul(sin(k.mul(9).add(own.mul(20))).mul(k.mul(k.oneMinus())).mul(1.3))).add(e2.mul(sin(k.mul(7).add(own.mul(31))).mul(k.mul(k.oneMinus())).mul(1.3)));
      const wind: N = B.xyz.add(up.mul(h.mul(1.5).add(0.12))).add(spiral(h, float(0.62).sub(h.mul(h).mul(0.3))));
      const g: N = q.mul(q), leave: N = B.xyz.add(up.mul(own.mul(1.1).add(0.15).add(q.mul(0.8)).add(g.mul(own.mul(2).add(3))))).add(spiral(q.mul(1.05).add(own.mul(0.2)), float(0.45).add(sin(q.mul(3.1)).mul(0.12)).sub(q.mul(0.28))));
      return select(D.w.greaterThan(0.5), leave, select(q.lessThan(0.55), fly, wind));
    };
    const s: N = uv().x, len: N = mix(float(0.3), float(0.42), D.w), q: N = A.w.mul(float(1).add(len)).sub(s.oneMinus().mul(len)), qc: N = clamp(q, 0, 1), P: N = way(qc).toVar(), Q: N = way(clamp(qc.add(0.012), 0, 1.02));
    const along: N = Q.sub(P).add(up.mul(1e-4)), side: N = normalize(cross(along, cameraPosition.sub(P)).add(e1.mul(1e-5))), far: N = length(cameraPosition.sub(P)), wide: N = max(C.w, far.mul(0.0007));
    m.positionNode = P.add(side.mul(uv().y.sub(0.5).mul(2)).mul(wide).mul(s.oneMinus().mul(0.4).add(0.6)));
    const inside: N = varying(select(q.greaterThan(0).and(q.lessThan(1)), float(1), float(0))), col: N = varying(C.xyz), x: N = abs(uv().y.mul(2).sub(1)), fade: N = varying(select(D.w.greaterThan(0.5), smoothstep(1, 0.45, qc).mul(0.75), float(1)));
    const body: N = smoothstep(0, 0.5, uv().x).mul(smoothstep(1, 0.985, uv().x)), core: N = smoothstep(0.45, 0.1, x), halo: N = x.oneMinus().max(0).pow(2);
    m.colorNode = col.mul(halo.mul(0.5)).add(mix(col, c3('paleColour'), 0.6).mul(core)).mul(body.add(smoothstep(0.94, 1, uv().x).mul(1.5))).mul(inside).mul(fade).mul(mix(float(0.8), float(1.7), this.day));
    m.opacityNode = float(1);
    m.fog = true;
    m.name = 'ward-thread';
    return m;
  }

  begin(t: number, day: number): void { this.t.value = t % 3600; this.day.value = day; this.mantles.n = this.shields.n = this.threads.n = 0; }
  mantle(feet: THREE.Vector3, up: THREE.Vector3, tint: THREE.Color, tribe: number, own: number, weave: number, glow: number, fray: number, hit: THREE.Vector3, hitAge: number): void {
    this.mantles.add(feet.x, feet.y, feet.z, weave, up.x, up.y, up.z, glow, tint.r, tint.g, tint.b, hitAge, hit.x, hit.y, hit.z, fray, own, tribe);
  }
  shield(at: THREE.Vector3, size: number, out: THREE.Vector3, glow: number, tint: THREE.Color, flare: number, up: THREE.Vector3, tribe: number): void {
    this.shields.add(at.x, at.y, at.z, size, out.x, out.y, out.z, glow, tint.r, tint.g, tint.b, flare, up.x, up.y, up.z, tribe);
  }
  thread(from: THREE.Vector3, to: THREE.Vector3, up: THREE.Vector3, k: number, own: number, col: THREE.Color, wide: number, leaves: boolean): void {
    this.threads.add(from.x, from.y, from.z, k, to.x, to.y, to.z, own, col.r, col.g, col.b, wide, up.x, up.y, up.z, leaves ? 1 : 0);
  }
  end(warm = false): void { for (const c of [this.mantles, this.shields, this.threads]) { if (warm && !c.n) c.add(0); c.end(); } }
}
