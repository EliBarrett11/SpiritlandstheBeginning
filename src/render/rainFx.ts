import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { seaTime } from './sea';
import { rainAt } from './weather';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { abs, attribute, cameraPosition, cross, float, fract, length, max, mix, normalize, positionGeometry, smoothstep, uniform, varying, vec4 } = TSL as any;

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
  private readonly uAt = uniform(new THREE.Vector3());
  private readonly uE1 = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uE2 = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uUp = uniform(new THREE.Vector3(0, 0, 1));
  /** How far the box has moved over the ground, in box widths (the drops stay where they are). */
  private readonly uSlide = uniform(new THREE.Vector2());
  private readonly uSize = uniform(60);
  private readonly uTall = uniform(40);
  private readonly uWay = uniform(new THREE.Vector3(0, 0, -1));
  private readonly uLight = uniform(new THREE.Color(0.5, 0.5, 0.5));
  private readonly uAlpha = uniform(0);
  private readonly last = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private next = 0;
  private started = false;

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'rain';
    const card = (): THREE.InstancedBufferGeometry => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
      g.setIndex([0, 1, 2, 2, 1, 3]);
      return g;
    };
    const material = (name: string): THREE.MeshBasicNodeMaterial => {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
      m.fog = false;
      m.name = name;
      return m;
    };
    const seeds = (n: number): THREE.InstancedBufferAttribute => {
      const a = new Float32Array(n * 4);
      for (let k = 0; k < a.length; k++) { const s = Math.sin(k * 78.233 + 3.1) * 43758.5453; a[k] = s - Math.floor(s); }
      return new THREE.InstancedBufferAttribute(a, 4);
    };

    const g = card();
    g.setAttribute('seed', seeds(DROPS));
    const m = material('rain');
    const s: N = attribute('seed', 'vec4');
    {
      const speed = s.w.mul(0.3).add(0.85);
      const e = fract(s.xy.sub(this.uSlide)).sub(0.5);
      const h = fract(s.z.sub(seaTime.mul(speed).mul(FALL).div(this.uTall)));
      const foot = this.uAt.add(this.uE1.mul(e.x.mul(this.uSize))).add(this.uE2.mul(e.y.mul(this.uSize)));
      // (uWay: metres moved per metre fallen, the wind's push.)
      const p0 = foot.add(this.uUp.mul(h.mul(this.uTall))).sub(this.uWay.mul(h.sub(0.5).mul(this.uTall)));
      const dir = normalize(this.uWay.sub(this.uUp));
      const dist = length(p0.sub(cameraPosition));
      // At least about a pixel wide, however far.
      const wide = max(float(0.009), dist.mul(0.0007));
      const across = normalize(cross(dir, cameraPosition.sub(p0)));
      const long = float(0.75).add(s.w.mul(0.5)).add(dist.mul(0.006));
      m.positionNode = p0.add(across.mul(positionGeometry.x.mul(wide))).sub(dir.mul(positionGeometry.y.mul(long)));
      const edge = smoothstep(0.5, 0.36, max(abs(e.x), abs(e.y)));
      const a = varying(rainAt(p0).mul(edge).mul(smoothstep(1.5, 5, dist)).mul(this.uAlpha).mul(s.w.mul(0.5).add(0.6)));
      const y: N = varying(positionGeometry.y);
      m.colorNode = vec4(this.uLight, a.mul(smoothstep(0, 0.25, y)).mul(smoothstep(1, 0.5, y)));
    }
    this.drops = new THREE.Mesh(g, m);

    const g2 = card();
    g2.instanceCount = SPLASHES; // (Infinite when left out, and WebGPU then refuses to draw at all.)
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
   * its strength (1 calm), and the light (0 darkest night .. 1 full day).
   */
  update(focus: THREE.Vector3, altitude: number, rain: number, wind: THREE.Vector3, windK: number, light: number): void {
    // Rain is something you see from low down: from high up the cloud shows instead.
    const near = 1 - Math.min(1, Math.max(0, (altitude - 90) / 60));
    const on = rain > 0.01 && near > 0 && this.amount > 0;
    this.drops.visible = on;
    this.splashes.visible = on && altitude < 45 && this.amount >= 0.5;
    if (!on) { this.started = false; return; }
    const up = this.uUp.value, e1 = this.uE1.value, e2 = this.uE2.value;
    const size = Math.min(150, Math.max(34, altitude * 1.7));
    const g = this.ground(focus.x, focus.y, focus.z);
    if (!this.started) {
      e1.set(0, 1, 0);
      if (Math.abs(focus.y) > 0.9) e1.set(1, 0, 0);
      this.last.copy(focus);
    }
    // Carry the frame along the ground, and count how far the box slid over it.
    this.tmp.copy(focus).sub(this.last).multiplyScalar(PLANET_RADIUS_M / size);
    this.uSlide.value.x = (this.uSlide.value.x + this.tmp.dot(e1)) % 1;
    this.uSlide.value.y = (this.uSlide.value.y + this.tmp.dot(e2)) % 1;
    this.last.copy(focus);
    up.copy(focus);
    e1.addScaledVector(up, -e1.dot(up)).normalize();
    e2.crossVectors(up, e1);
    this.uSize.value = size;
    this.uTall.value = Math.min(110, altitude * 1.05 + 12);
    this.uAt.value.copy(focus).multiplyScalar(PLANET_RADIUS_M + Math.max(0, g) - 3);
    this.uWay.value.copy(wind).addScaledVector(up, -wind.dot(up)).multiplyScalar(0.16 * windK);
    this.uLight.value.setRGB(0.05 + 0.62 * light, 0.065 + 0.66 * light, 0.09 + 0.7 * light);
    this.uAlpha.value = 0.3 * near;
    (this.drops.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(DROPS * this.amount);
    if (this.splashes.visible) this.place(focus, altitude, e1, e2);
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
