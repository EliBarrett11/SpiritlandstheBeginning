/**
 * The border of your land, shown while placing a building (step 50). Step 194 (Elliott 2026-12-27: "more alive, more
 * smoothly curved, and maybe slightly raised up into the air"): a bright cord of light in your tribe's colour floats a
 * little above the ground along a smooth curve, rising and sinking as if on slow breath; from a soft line on the ground
 * a thin veil of light climbs to it, with motes drifting up. It grows out of the ground and sinks back into it.
 * The curve is worked out only when the land changes (borderLine.ts); all movement is in the shader: two draws.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { LandGraph } from './borderLine';
import { landLoops, smoothLoop, smoothRing } from './borderLine';
import { TRIBE_COLOURS } from './standins';
import { R } from './terrainMath';

export const BORDER_LOOK = {
  /** Pieces this long (m); the cord's height over the ground and how far it sways (m). */
  step: 1.1,
  height: 1.7,
  sway: 0.4,
  /** How long it takes to rise and to sink (s). */
  rise: 0.8,
};

export class TerritoryBorder {
  readonly group = new THREE.Group();
  private readonly lines: THREE.Mesh;
  private readonly veil: THREE.Mesh;
  private readonly u = { t: tsl.uniform(0), rise: tsl.uniform(0), col: tsl.uniform(new THREE.Color()) };
  private key = '';
  private last = 0;
  /** Border pieces drawn last frame (for the tools). */
  shown = 0;
  private pieces = 0;

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    const { t, rise, col } = this.u, L = BORDER_LOOK;
    const base = tsl.attribute('position', 'vec3'), up = tsl.attribute('normal', 'vec3'), along = tsl.attribute('tangentDir', 'vec3');
    // x: metres along the loop, y: 0 at the ground line .. 1 at the cord, z: -1..1 across a line.
    const d = tsl.attribute('info', 'vec3');
    const s = d.x, sway = tsl.sin(s.mul(0.21).add(t.mul(0.9))).mul(0.6).add(tsl.sin(s.mul(0.083).sub(t.mul(0.53))).mul(0.4)).mul(L.sway);
    // (It rises a little earlier here than there.)
    const grown = tsl.smoothstep(tsl.float(0), tsl.float(1), rise.mul(1.35).sub(tsl.sin(s.mul(0.11)).mul(0.175).add(0.175)));
    const high = tsl.mix(tsl.float(0.18), tsl.float(L.height).add(sway), d.y).mul(grown).add(0.06);
    const p = base.add(up.mul(high));
    const mote = (scale: number, speed: number, seed: number): ReturnType<typeof tsl.float> => {
      const q = tsl.vec2(s.mul(scale), d.y.mul(L.height * scale).sub(t.mul(speed))), c = tsl.floor(q), h = tsl.fract(tsl.sin(tsl.dot(c, tsl.vec2(127.1, 311.7)).add(seed)).mul(43758.5453));
      const off = tsl.vec2(h.mul(0.6).add(0.2), tsl.fract(h.mul(17.3)).mul(0.6).add(0.2)), r = tsl.length(tsl.fract(q).sub(off));
      return tsl.smoothstep(tsl.float(0.16), tsl.float(0), r).mul(tsl.step(0.66, h)) as unknown as ReturnType<typeof tsl.float>;
    };
    const glow = (name: string): THREE.MeshBasicNodeMaterial => {
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      m.name = name;
      return m;
    };
    // The cord and the line on the ground: strips that face the camera, never thinner than can be seen.
    const line = glow('territory-border');
    const to = tsl.cameraPosition.sub(p), away = tsl.length(to);
    const wide = tsl.max(tsl.mix(tsl.float(0.34), tsl.float(0.5), d.y), away.mul(0.0052));
    line.positionNode = p.add(tsl.normalize(tsl.cross(along, to)).mul(d.z.mul(wide)));
    const across = tsl.float(1).sub(tsl.abs(d.z)), beat = tsl.sin(s.mul(0.16).sub(t.mul(1.5))).mul(0.5).add(0.5);
    const core = across.pow(7).mul(tsl.mix(tsl.float(0.5), tsl.float(2.2), d.y)), halo = across.pow(2).mul(tsl.mix(tsl.float(0.5), tsl.float(0.9), d.y));
    const warm = tsl.mix(col, tsl.vec3(1, 0.86, 0.62), 0.55);
    line.colorNode = warm.mul(core).add(col.mul(halo)).mul(beat.mul(beat).mul(0.75).add(0.55)).mul(grown);
    // The veil between them: light that climbs in soft folds, and motes.
    const veil = glow('territory-veil');
    veil.positionNode = p;
    const fold = tsl.sin(s.mul(0.55).add(t.mul(0.5)).add(d.y.mul(1.4))).mul(tsl.sin(s.mul(0.23).sub(t.mul(0.35)))).mul(0.5).add(0.5);
    const climb = tsl.float(1).sub(d.y).pow(1.6).mul(0.5).add(d.y.pow(3).mul(0.22));
    veil.colorNode = col.mul(climb.mul(fold.mul(0.75).add(0.35))).mul(0.75).add(warm.mul(mote(1.1, 0.5, 1).add(mote(1.9, 0.9, 7)).mul(1.5).mul(tsl.float(1).sub(d.y.pow(4))))).mul(grown);
    const empty = (): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      // (Something in every list, so the first look at the shader has what it reads.)
      for (const n of ['position', 'normal', 'tangentDir', 'info']) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(9), 3));
      return g;
    };
    this.lines = new THREE.Mesh(empty(), line);
    this.veil = new THREE.Mesh(empty(), veil);
    this.group.name = 'territory-border';
    this.group.visible = false;
    for (const [m, order] of [[this.veil, 4], [this.lines, 5]] as const) {
      m.frustumCulled = false;
      m.renderOrder = order;
      this.group.add(m);
    }
  }

  /** The two meshes for the land as it is now. */
  private rebuild(g: LandGraph, zone: Uint8Array, bit: number): void {
    const lines: number[][] = [[], [], [], []], veil: number[][] = [[], [], [], []], li: number[] = [], vi: number[] = [];
    this.pieces = 0;
    for (const raw of landLoops(g, (p) => (zone[p] & bit) !== 0)) {
      const c = smoothLoop(raw, R, BORDER_LOOK.step), n = c.length / 3;
      if (!n) continue;
      // The line lies on the ground's highest nearby points, evened out, so that no rise swallows it.
      const h: number[] = [];
      for (let k = 0; k < n; k++) h.push(Math.max(0, this.ground(c[k * 3], c[k * 3 + 1], c[k * 3 + 2])));
      const over = smoothRing(h.map((x, k) => Math.max(x, h[(k + 1) % n], h[(k + n - 1) % n])), 1, 3);
      const at = (lines[0].length / 3) | 0, av = (veil[0].length / 3) | 0;
      for (let k = 0; k <= n; k++) {
        const i = (k % n) * 3, a = ((k + n - 1) % n) * 3, b = ((k + 1) % n) * 3, r = R + over[k % n];
        const tx = c[b] - c[a], ty = c[b + 1] - c[a + 1], tz = c[b + 2] - c[a + 2], tl = Math.hypot(tx, ty, tz) || 1;
        const put = (to: number[][], y: number, z: number): void => {
          to[0].push(c[i] * r, c[i + 1] * r, c[i + 2] * r);
          to[1].push(c[i], c[i + 1], c[i + 2]);
          to[2].push(tx / tl, ty / tl, tz / tl);
          to[3].push(k * BORDER_LOOK.step, y, z);
        };
        for (const y of [0, 1]) for (const z of [-1, 1]) put(lines, y, z);
        put(veil, 0, 0);
        put(veil, 1, 0);
        if (k === n) continue;
        const o = at + k * 4, v = av + k * 2;
        li.push(o, o + 1, o + 4, o + 4, o + 1, o + 5, o + 2, o + 3, o + 6, o + 6, o + 3, o + 7);
        vi.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
      }
      this.pieces += n;
    }
    for (const [m, q, ix] of [[this.lines, lines, li], [this.veil, veil, vi]] as const) {
      m.geometry.dispose();
      const geo = new THREE.BufferGeometry();
      ['position', 'normal', 'tangentDir', 'info'].forEach((name, k) => geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(q[k].length ? q[k] : [0, 0, 0]), 3)));
      geo.setIndex(ix.length ? ix : [0, 1, 2]);
      m.geometry = geo;
    }
  }

  /** on: placing a building now. key: the rules' territory key (changes when the territory may have). */
  update(on: boolean, g: LandGraph, zone: Uint8Array, village: number, tribe: number, key: string, now: number): void {
    const dt = Math.min(0.1, Math.max(0, now - this.last)), u = this.u;
    this.last = now;
    u.rise.value = Math.min(1, Math.max(0, u.rise.value + (on ? dt : -dt) / BORDER_LOOK.rise));
    if (on && `${key}|${village}` !== this.key) {
      this.key = `${key}|${village}`;
      this.rebuild(g, zone, 1 << village);
    }
    this.group.visible = u.rise.value > 0 && this.pieces > 0;
    this.shown = this.group.visible ? this.pieces : 0;
    u.t.value = now % 7200;
    u.col.value.setHex(TRIBE_COLOURS[tribe & 3]);
  }
}
