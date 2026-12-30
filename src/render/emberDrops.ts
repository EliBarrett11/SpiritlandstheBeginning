/**
 * What falls from Ember Rain's sky: embers that drift down swirling in the hot air, streaks of fire that come faster and
 * thicker, and at the end ash like snow. Every one finds its own place in the shader from the time alone. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { emberColour } from './emberGround';
import { EMBER_LOOK, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, attribute, cameraPosition, cos, cross, float, floor, fract, instanceIndex, length, max, mix, normalize, positionGeometry, select, sin, smoothstep, sqrt, step, uniform, varying, vec3, vec4 } = tsl as any;

export interface FallNow { at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; high: number; r: number; t: number; drift: number; streaks: number; ash: number; light: number; seed: number }
/** How far below the middle's ground they go on (m), for land that falls away. */
const BELOW = 4;

export class EmberDrops {
  readonly group = new THREE.Group();
  private readonly all: { hot: THREE.Mesh; ash: THREE.Mesh; u: Record<string, N> }[] = [];
  constructor(slots: number) {
    const own = (k: number): N => fract(sin(float(instanceIndex).mul(12.9898 + k * 1.7).add(k * 3.17)).mul(43758.5453));
    for (let i = 0; i < slots; i++) {
      const u: Record<string, N> = { at: uniform(new THREE.Vector3()), up: uniform(new THREE.Vector3()), e1: uniform(new THREE.Vector3()), h: uniform(new THREE.Vector4()), k: uniform(new THREE.Vector4()) };
      this.all.push({ u, hot: this.mesh('ember-drops', lookNum(EMBER_LOOK, 'drops'), this.hot(u, own)), ash: this.mesh('ember-ash', lookNum(EMBER_LOOK, 'flakes'), this.flakes(u, own)) });
    }
    this.group.name = 'ember-drops';
  }
  private mesh(name: string, n: number, m: THREE.MeshBasicNodeMaterial): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('position', q.attributes.position); g.setIndex(q.index);
    g.instanceCount = n;
    m.name = name; m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.fog = false;
    m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false; o.visible = false; o.renderOrder = 9; o.name = name;
    this.group.add(o);
    return o;
  }
  /** A quad at c, its long side along d. */
  private quad(c: N, d: N, wide: N, long: N): N {
    const side: N = normalize(cross(d, cameraPosition.sub(c)).add(vec3(1e-5, 0, 0)));
    return c.add(side.mul(positionGeometry.x.mul(wide))).add(d.mul(positionGeometry.y.mul(long)));
  }
  /** h: height of the sky, radius, time, its own number; k: share that drifts, share that streaks, ash, light of day. */
  private hot(u: Record<string, N>, own: (k: number) => N): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial(), info: N = varying(vec4(0), 'vEmber');
    m.positionNode = Fn(() => {
      const h1: N = own(1).toVar(), h2: N = own(2).toVar(), h3: N = own(3).toVar(), h4: N = own(4).toVar(), h5: N = own(5).toVar(), e2: N = cross(u.up, u.e1).toVar();
      const slow: N = step(h5, lookNum(EMBER_LOOK, 'driftShare')).toVar(), H: N = u.h.x.add(BELOW), speed: N = mix(h2.mul(lookNum(EMBER_LOOK, 'streakSpeed') * 0.5).add(lookNum(EMBER_LOOK, 'streakSpeed') * 0.75), h2.mul(1.3).add(1.5), slow).toVar();
      const run: N = u.h.z.add(20).mul(speed).div(H).add(h1).toVar(), turn: N = floor(run), f: N = fract(run).toVar(), y: N = H.mul(f.oneMinus()).sub(BELOW).toVar();
      // A new place every time it starts again.
      const a: N = fract(h3.add(turn.mul(0.618))).mul(6.283).toVar(), d: N = sqrt(fract(h4.add(turn.mul(0.377)))).mul(u.h.y).toVar();
      const g: N = u.h.z, sw: N = y.mul(0.32).add(g.mul(0.9)).add(h3.mul(6.283));
      // Drifting ones circle in the hot air and are carried up a little now and then; streaks come on a slant.
      const ox: N = cos(a).mul(d).add(mix(y.mul(0.16), sin(sw).mul(1.25).add(sin(g.mul(2.3).add(h4.mul(40))).mul(0.25)), slow)), oz: N = sin(a).mul(d).add(mix(y.mul(0.05), cos(sw.mul(0.8)).mul(1.25).add(sin(g.mul(1.9).add(h2.mul(40))).mul(0.25)), slow));
      const lift: N = slow.mul(sin(g.mul(1.3).add(h2.mul(30))).mul(0.5));
      const c: N = u.at.add(u.e1.mul(ox)).add(e2.mul(oz)).add(u.up.mul(y.add(lift))).toVar();
      const dir: N = normalize(mix(u.up.negate().sub(u.e1.mul(0.16)).sub(e2.mul(0.05)), u.up.add(u.e1.mul(sin(g.mul(3).add(h1.mul(9))))), slow)).toVar();
      const there: N = select(slow.greaterThan(0.5), step(fract(h2.mul(7.3)), u.k.x), step(fract(h2.mul(7.3).add(turn.mul(0.29))), u.k.y)).toVar();
      const fat: N = step(0.86, fract(h1.mul(17.7))), wide: N = mix(fat.mul(0.13).add(0.085), h1.mul(0.05).add(0.045), slow), long: N = mix(speed.mul(fat.mul(0.03).add(0.055)), wide.mul(1.25), slow);
      // (Far away they may not get thinner than the eye can follow.)
      const far: N = length(c.sub(cameraPosition)).mul(0.0016), size: N = there.mul(smoothstep(0, 0.05, f)).toVar();
      info.assign(vec4(slow, sin(g.mul(h3.mul(9).add(5)).add(h4.mul(40))).mul(0.3).add(0.75), f, fat));
      return select(size.greaterThan(0.01), this.quad(c, dir, max(wide, far).mul(size), max(long, far.mul(1.3)).mul(size)), vec3(0));
    })();
    const made: N = Fn(() => {
      const x: N = varying(positionGeometry.x).mul(2).toVar(), y: N = varying(positionGeometry.y).mul(2).toVar();
      const dot2: N = smoothstep(1, 0.1, length(vec3(x, y, 0))), along: N = y.mul(0.5).add(0.5);
      // (Its head is where it is going: a streak thins out behind.)
      const tail: N = smoothstep(along.mul(along).mul(0.85).add(0.15), 0, x.abs()).mul(smoothstep(0, 0.55, along)).mul(smoothstep(1, 0.93, along));
      const k: N = mix(tail, dot2, info.x).toVar(), h: N = mix(along.mul(along).mul(0.95).add(0.1), dot2.mul(info.y).mul(1.05), info.x);
      return vec4(emberColour(h.mul(k.mul(0.5).add(0.5))).mul(k).mul(lookNum(EMBER_LOOK, 'dropGlow')).mul(info.y.mul(0.4).add(0.6)), k.mul(0.75));
    })();
    m.colorNode = made.rgb; m.opacityNode = made.a;
    return m;
  }
  private flakes(u: Record<string, N>, own: (k: number) => N): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial(), info: N = varying(vec4(0), 'vAsh');
    m.positionNode = Fn(() => {
      const h1: N = own(1).toVar(), h2: N = own(2).toVar(), h3: N = own(3).toVar(), h4: N = own(4).toVar(), e2: N = cross(u.up, u.e1).toVar(), H: N = u.h.x.add(BELOW), g: N = u.h.z;
      const run: N = g.add(20).mul(h2.mul(0.9).add(1)).div(H).add(h1).toVar(), turn: N = floor(run), f: N = fract(run).toVar(), y: N = H.mul(f.oneMinus()).sub(BELOW).toVar();
      const a: N = fract(h3.add(turn.mul(0.618))).mul(6.283), d: N = sqrt(fract(h4.add(turn.mul(0.377)))).mul(u.h.y).mul(1.15), sw: N = g.mul(h3.mul(0.7).add(0.7)).add(h4.mul(40)).toVar();
      const c: N = u.at.add(u.e1.mul(cos(a).mul(d).add(sin(sw).mul(0.6)))).add(e2.mul(sin(a).mul(d).add(cos(sw.mul(0.83)).mul(0.6)))).add(u.up.mul(y)).toVar();
      const far: N = length(c.sub(cameraPosition)).mul(0.0014), s: N = max(h1.mul(0.05).add(0.04), far).mul(step(fract(h2.mul(7.3)), u.k.z)).toVar();
      info.assign(vec4(h3, sin(sw.mul(3)).mul(0.5).add(0.5), h4, 0));
      return select(s.greaterThan(0.001), this.quad(c, normalize(u.up.mul(cos(sw)).add(u.e1.mul(sin(sw)))), s.mul(info.y.mul(0.7).add(0.3)), s), vec3(0));
    })();
    const made: N = Fn(() => {
      const x: N = varying(positionGeometry.x).mul(2), y: N = varying(positionGeometry.y).mul(2), k: N = smoothstep(1, 0.55, length(vec3(x, y, 0))).mul(0.85).toVar();
      return vec4(mix(vec3(0.16, 0.155, 0.15), vec3(0.5, 0.49, 0.47), info.x).mul(info.y.mul(0.3).add(0.7)).mul(u.k.w.mul(0.92).add(0.08)).mul(k), k);
    })();
    m.colorNode = made.rgb; m.opacityNode = made.a;
    return m;
  }
  begin(warm: boolean): void { for (const s of this.all) s.hot.visible = s.ash.visible = warm; }
  put(i: number, s: FallNow): void {
    const S = this.all[i];
    if (!S) return;
    S.u.at.value.copy(s.at); S.u.up.value.copy(s.up); S.u.e1.value.copy(s.e1);
    S.u.h.value.set(s.high, s.r, s.t, s.seed);
    S.u.k.value.set(s.drift, s.streaks, s.ash, s.light);
    S.hot.visible = s.drift > 0.002 || s.streaks > 0.002;
    S.ash.visible = s.ash > 0.002;
  }
}
void attribute;
