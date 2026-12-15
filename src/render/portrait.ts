import * as THREE from 'three/webgpu';
import type { KinView } from './kin';

/** Pixels square of the portrait's render target (the panel shows it at about 90 px; drawn sharper). */
const SIZE = 128;
/** Renders a second at most (the person moves; a few times a second reads as live). */
const PER_SECOND = 4;

/**
 * Step 9b: the selection panel's portrait: the first selected Kin's head and shoulders, rendered in code a few times a
 * second to a small target from the person's own instance (KinView.portraitScene: one draw, the crowd's pose
 * texture), with its own soft lights, read back and tone mapped into the panel's 2D canvas.
 */
export class Portrait {
  private readonly rt: THREE.RenderTarget;
  private readonly cam = new THREE.PerspectiveCamera(26, 1, 0.05, 10);
  private readonly ctx: CanvasRenderingContext2D;
  private readonly img: ImageData;
  /** Half float to 8-bit (exposure, tone curve and sRGB), worked out once. */
  private readonly lut = new Uint8Array(65536);
  private readonly alut = new Uint8Array(65536);
  private wait = 0;
  private busy = false;
  private shownId = -1;
  /** GPU submit time of the last render (CPU ms of the render call), for the budget. */
  lastMs = 0;
  private readonly look = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly clearCol = new THREE.Color();

  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly kin: KinView, canvas: HTMLCanvasElement) {
    this.rt = new THREE.RenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
    this.rt.texture.name = 'portrait';
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    canvas.width = SIZE;
    canvas.height = SIZE;
    this.img = this.ctx.createImageData(SIZE, SIZE);
    const s = kin.portraitScene;
    // A warm key from the front left, a cool rim from behind, a soft sky and ground fill.
    const key = new THREE.DirectionalLight(0xffe2c0, 2.6);
    key.position.set(-1.2, 1.6, 2.2);
    const rim = new THREE.DirectionalLight(0xb8c8ff, 1.4);
    rim.position.set(1.4, 1.0, -2.0);
    const fill = new THREE.HemisphereLight(0xcfd8e8, 0x4a3524, 0.9);
    s.add(key, key.target, rim, rim.target, fill);
    this.lights = [key, rim];
    for (let h = 0; h < 65536; h++) {
      // Half float to float.
      const sgn = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
      const v = e === 0 ? sgn * m * 2 ** -24 : e === 31 ? 0 : sgn * (1 + m / 1024) * 2 ** (e - 15);
      const x = Math.max(0, v) * 1.1;
      // A filmic shoulder, then sRGB.
      const t = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
      const c = Math.min(1, Math.max(0, t));
      const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
      this.lut[h] = Math.round(srgb * 255);
      this.alut[h] = Math.round(Math.min(1, Math.max(0, v)) * 255);
    }
  }

  private readonly lights: THREE.DirectionalLight[];

  /** Compiles the portrait's shaders before the first selection (no hitch on the first click). */
  async warm(): Promise<void> {
    // Step 13a: the new people's portrait draws too (an invisible instance while compiling).
    this.kin.newView?.portraitWarm(true);
    try {
      await this.renderer.compileAsync(this.kin.portraitScene, this.cam);
    } finally {
      this.kin.newView?.portraitWarm(false);
    }
  }

  /** Per frame: who to show (-1 none, the panel hidden); renders and reads back a few times a second. */
  update(id: number, shown: boolean, dt: number): void {
    this.kin.portraitId = shown ? id : -1;
    if (!shown || id < 0) {
      this.shownId = -1;
      return;
    }
    this.wait -= dt;
    // A new person: straight away; the same one: a few times a second.
    if ((this.wait > 0 && id === this.shownId) || this.busy) return;
    const at = this.kin.portraitAt;
    if (!at.ok) return;
    this.wait = 1 / PER_SECOND;
    this.shownId = id;
    // Head and shoulders: the camera in front of the face, a little above, looking at the chin-to-crown middle.
    const hy = at.height * 0.875;
    this.look.copy(at.feet).addScaledVector(at.up, hy);
    this.cam.position.copy(this.look).addScaledVector(at.fwd, 1.15).addScaledVector(at.up, 0.08);
    this.cam.up.copy(at.up);
    this.cam.lookAt(this.look);
    this.cam.updateMatrixWorld();
    // The lights turn with the person (always lit from the front left).
    const right = this.right.crossVectors(at.up, at.fwd).normalize();
    const place = (l: THREE.DirectionalLight, x: number, y: number, z: number): void => {
      l.target.position.copy(this.look);
      l.position.copy(this.look).addScaledVector(right, x).addScaledVector(at.up, y).addScaledVector(at.fwd, z);
      l.target.updateMatrixWorld();
      l.updateMatrixWorld();
    };
    place(this.lights[0], -1.2, 1.6, 2.2);
    place(this.lights[1], 1.4, 1.0, -2.0);
    const t0 = performance.now();
    const prevRt = this.renderer.getRenderTarget();
    const prevClear = this.renderer.getClearAlpha();
    const col = this.renderer.getClearColor(this.clearCol);
    this.renderer.setRenderTarget(this.rt);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.kin.portraitScene, this.cam);
    this.renderer.setRenderTarget(prevRt);
    this.renderer.setClearColor(col, prevClear);
    this.lastMs = performance.now() - t0;
    this.busy = true;
    void this.renderer.readRenderTargetPixelsAsync(this.rt, 0, 0, SIZE, SIZE).then((px) => {
      this.busy = false;
      const src = px as unknown as Uint16Array;
      const d = this.img.data;
      // The target's rows run top-down in WebGPU (no flip).
      for (let i = 0, n = SIZE * SIZE; i < n; i++) {
        d[i * 4] = this.lut[src[i * 4]];
        d[i * 4 + 1] = this.lut[src[i * 4 + 1]];
        d[i * 4 + 2] = this.lut[src[i * 4 + 2]];
        d[i * 4 + 3] = this.alut[src[i * 4 + 3]];
      }
      this.ctx.putImageData(this.img, 0, 0);
    }).catch(() => {
      this.busy = false;
    });
  }
}
