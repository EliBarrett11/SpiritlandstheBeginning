import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { seaTime } from './sea';
import { AirBox, airMaterial as material, cards } from './airFx';
import { fallAt } from './weather';
import { shareAt } from './weatherKinds';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { abs, attribute, cameraPosition, cross, cubeTexture, float, fract, length, max, mix, normalize, positionGeometry, smoothstep, uniform, varying, vec4 } = TSL as any;

const DROPS = 9000, SPLASHES = 500;
/** Splash places looked for each frame (a height lookup each). */
const PLACED_PER_FRAME = 40;
/** How fast rain falls (m/s). */
const FALL = 17;

/**
 * Step 101: the rain near the camera: thin streaks that lean with the wind, and little crowns where drops land. The
 * graphics card moves every streak; they live in a box round the point looked at that grows with the camera's height.
 */
export class RainView {
  readonly group = new THREE.Group();
  /** 1 on Ultra and High, less on weaker presets. */
  amount = 1;
  private readonly drops: THREE.Mesh;
  private readonly splashes: THREE.Mesh;
  private readonly spots: THREE.InstancedBufferAttribute;
  private readonly box = new AirBox();
  private readonly uWay = uniform(new THREE.Vector3(0, 0, -1));
  private readonly uLight = uniform(new THREE.Color(0.5, 0.5, 0.5));
  private readonly uAlpha = uniform(0);
  /** Step 110: 0 rain .. 1 drizzle: short, fine drops. */
  private readonly uFine = uniform(0);
  private readonly tmp = new THREE.Vector3();
  private next = 0;
  private started = false;

  constructor(private readonly ground: (x: number, y: number, z: number) => number, heights: THREE.CubeTexture) {
    this.group.name = 'rain';
    const g = cards(DROPS);
    /** What falls there as rain. */
    const rainAt = (p: N): N => { const up = normalize(p); return fallAt(p).mul(shareAt(up, cubeTexture(heights, up).level(0).r).rain); };
    const m = material('rain');
    const s: N = attribute('seed', 'vec4');
    {
      const speed = s.w.mul(0.3).add(0.85);
      const { e, foot } = this.box.spot(s.xy);
      const h = fract(s.z.sub(seaTime.mul(speed).mul(FALL).div(this.box.tall)));
      // (uWay: metres moved per metre fallen, the wind's push.)
      const p0 = foot.add(this.box.up.mul(h.mul(this.box.tall))).sub(this.uWay.mul(h.sub(0.5).mul(this.box.tall)));
      const dir = normalize(this.uWay.sub(this.box.up));
      const dist = length(p0.sub(cameraPosition));
      // At least about a pixel wide, however far.
      const wide = max(float(0.009), dist.mul(0.0007));
      const across = normalize(cross(dir, cameraPosition.sub(p0)));
      const long = float(0.75).add(s.w.mul(0.5)).add(dist.mul(0.006)).mul(this.uFine.mul(-0.68).add(1));
      m.positionNode = p0.add(across.mul(positionGeometry.x.mul(wide))).sub(dir.mul(positionGeometry.y.mul(long)));
      const edge = smoothstep(0.5, 0.36, max(abs(e.x), abs(e.y)));
      const a = varying(rainAt(p0).mul(edge).mul(smoothstep(1.5, 5, dist)).mul(this.uAlpha).mul(s.w.mul(0.5).add(0.6)));
      const y: N = varying(positionGeometry.y);
      m.colorNode = vec4(this.uLight, a.mul(smoothstep(0, 0.25, y)).mul(smoothstep(1, 0.5, y)));
    }
    this.drops = new THREE.Mesh(g, m);

    const g2 = cards(SPLASHES);
    this.spots = new THREE.InstancedBufferAttribute(new Float32Array(SPLASHES * 4), 4);
    this.spots.setUsage(THREE.DynamicDrawUsage);
    g2.setAttribute('spot', this.spots);
    const m2 = material('rain splashes');
    {
      const q: N = attribute('spot', 'vec4');
      const age = fract(seaTime.mul(2.6).add(q.w));
      const up = normalize(q.xyz);
      const view = normalize(cameraPosition.sub(q.xyz));
      const side = normalize(cross(up, view));
      const size = mix(float(0.05), float(0.17), age);
      const tall = age.mul(age.oneMinus()).mul(0.5).add(0.015);
      m2.positionNode = q.xyz.add(side.mul(positionGeometry.x.mul(size).mul(2))).add(up.mul(positionGeometry.y.mul(tall)));
      const x: N = varying(positionGeometry.x.mul(2)), y: N = varying(positionGeometry.y), v: N = varying(age);
      const a = varying(rainAt(q.xyz).mul(this.uAlpha).mul(smoothstep(60, 30, length(cameraPosition.sub(q.xyz)))));
      // A small open crown: two drops flying out and a low rim.
      const rim = smoothstep(0.35, 0.0, abs(y.sub(x.mul(x).mul(0.8)))).mul(smoothstep(1, 0.75, abs(x)));
      m2.colorNode = vec4(this.uLight.mul(1.15), rim.mul(v.oneMinus()).mul(a).mul(1.6));
    }
    this.splashes = new THREE.Mesh(g2, m2);
    for (const x of [this.drops, this.splashes]) { x.frustumCulled = false; x.renderOrder = 8; x.visible = false; this.group.add(x); }
    this.drops.name = 'rain';
    this.splashes.name = 'rain splashes';
  }

  /**
   * Per frame: the point looked at (unit), the camera's height over it (m), the rain there (0..1), the wind (unit) and
   * its strength (1 calm), the light (0 darkest night .. 1 full day), how heavy the rain is (1 Greenwood's),
   * and how fine (0 rain .. 1 drizzle).
   */
  update(focus: THREE.Vector3, altitude: number, rain: number, wind: THREE.Vector3, windK: number, light: number, heavy = 1, fine = 0): void {
    // Rain is something you see from low down: from high up the cloud shows instead.
    const near = 1 - Math.min(1, Math.max(0, (altitude - 90) / 60));
    const on = rain > 0.01 && near > 0 && this.amount > 0;
    this.drops.visible = on;
    this.splashes.visible = on && altitude < 45 && this.amount >= 0.5;
    if (!on) { this.started = false; this.box.stop(); return; }
    this.box.move(focus, this.ground(focus.x, focus.y, focus.z), Math.min(150, Math.max(34, altitude * 1.7)), Math.min(110, altitude * 1.05 + 12));
    const up = this.box.up.value;
    this.uWay.value.copy(wind).addScaledVector(up, -wind.dot(up)).multiplyScalar(0.16 * windK);
    this.uLight.value.setRGB(0.05 + 0.62 * light, 0.065 + 0.66 * light, 0.09 + 0.7 * light);
    // (Step 109: Greenwild's downpour is heavier.)
    this.uAlpha.value = 0.3 * near * heavy;
    this.uFine.value = fine;
    (this.drops.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(DROPS * this.amount);
    if (this.splashes.visible) this.place(focus, altitude, this.box.e1.value, this.box.e2.value);
    this.started = true;
  }

  /** Moves some of the splashes to new spots near the point looked at. */
  private place(focus: THREE.Vector3, altitude: number, e1: THREE.Vector3, e2: THREE.Vector3): void {
    const a = this.spots.array as Float32Array, r = Math.min(30, altitude * 0.8) / PLANET_RADIUS_M;
    const p = this.tmp;
    for (let k = 0, n = this.started ? PLACED_PER_FRAME : SPLASHES; k < n; k++) {
      const q = this.next;
      this.next = (this.next + 1) % SPLASHES;
      const ang = Math.random() * Math.PI * 2, d = r * Math.sqrt(Math.random());
      p.copy(focus).addScaledVector(e1, Math.cos(ang) * d).addScaledVector(e2, Math.sin(ang) * d).normalize();
      p.multiplyScalar(PLANET_RADIUS_M + Math.max(0, this.ground(p.x, p.y, p.z)) + 0.02);
      a[q * 4] = p.x; a[q * 4 + 1] = p.y; a[q * 4 + 2] = p.z; a[q * 4 + 3] = Math.random();
    }
    this.spots.needsUpdate = true;
  }
}
