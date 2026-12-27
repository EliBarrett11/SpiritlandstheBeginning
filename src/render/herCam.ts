import * as THREE from 'three/webgpu';
import { mrt, output, vec4 } from 'three/tsl';

/** Pixels square of the medallion's render target (shown at about 110-150 px). */
const SIZE = 192;
/** Renders a second (a live look without a second full view every frame). */
const PER_SECOND = 8;

/**
 * Step 33: the Spirit console's medallion shows your Spiritcaller live: a second camera beside her, in profile, her
 * whole body and the land behind her, from the real scene. A few times a second it renders the scene to a small
 * target and reads it back into the medallion's 2D canvas (tone mapped there).
 * The sun's shadow maps are not redrawn for it (it reuses the main view's).
 */
export class HerCam {
  private readonly rt: THREE.RenderTarget;
  private readonly cam = new THREE.PerspectiveCamera(30, 1, 2.5, 900); // near 2.5 m: people walking past the lens are clipped (she stands ~4.8 m off)
  private readonly ctx: CanvasRenderingContext2D;
  private readonly img: ImageData;
  private readonly lut = new Uint8Array(65536);
  private wait = 0;
  private busy = false;
  /** Whether the canvas holds a picture of her. */
  live = false;
  lastMs = 0;
  private readonly look = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly sideSm = new THREE.Vector3();
  private readonly clearCol = new THREE.Color();
  private readonly mrt: ReturnType<typeof mrt>;

  constructor(
    private readonly renderer: THREE.WebGPURenderer,
    private readonly scene: THREE.Scene,
    canvas: HTMLCanvasElement,
    /** The lights whose shadow maps must not be redrawn for this camera. */
    private readonly shadowLights: () => { shadow?: THREE.LightShadow | null }[],
    /** The main camera (its layers: the people and cut-out leaves are on a layer of their own). */
    private readonly main: THREE.Camera,
  ) {
    // The scene's materials also write the hover outline's mask (an MRT output, as in the post chain's scene pass):
    // a second attachment takes it, so it never replaces the colour.
    this.rt = new THREE.RenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true, count: 2 });
    this.rt.textures[0].name = 'output'; // MRT outputs land on the attachment of the same name
    this.rt.textures[1].name = 'outline';
    this.rt.textures[1].type = THREE.UnsignedByteType;
    this.mrt = mrt({ output, outline: vec4(0, 0, 0, 0) });
    this.mrt.setBlendMode('outline', new THREE.BlendMode(THREE.MaterialBlending));
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    canvas.width = SIZE;
    canvas.height = SIZE;
    this.img = this.ctx.createImageData(SIZE, SIZE);
    for (let h = 0; h < 65536; h++) {
      const sgn = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
      const v = e === 0 ? sgn * m * 2 ** -24 : e === 31 ? 0 : sgn * (1 + m / 1024) * 2 ** (e - 15);
      const x = Math.max(0, v) * 1.05;
      const t = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
      const c = Math.min(1, Math.max(0, t));
      this.lut[h] = Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
    }
  }

  /** While the game loads: builds the pipelines of everything visible for this camera's own small target. */
  async compile(): Promise<void> {
    this.cam.layers.mask = this.main.layers.mask;
    const prevRt = this.renderer.getRenderTarget(), prevMrt = this.renderer.getMRT();
    this.renderer.setRenderTarget(this.rt);
    this.renderer.setMRT(this.mrt);
    // (Put back only when it is done: Three sets the outputs it was called with again after every part.)
    try {
      await this.renderer.compileAsync(this.scene, this.cam);
    } finally {
      this.renderer.setMRT(prevMrt);
      this.renderer.setRenderTarget(prevRt);
    }
  }

  /**
   * Per frame: where she stands (feet, up) and the way she faces, or null when she is gone (the medallion shows her
   * mask). Renders and reads back a few times a second.
   */
  update(her: { feet: THREE.Vector3; up: THREE.Vector3; heading: THREE.Vector3 } | null, dt: number): void {
    if (!her) {
      this.live = false;
      return;
    }
    this.wait -= dt;
    if (this.wait > 0 || this.busy) return;
    this.wait = 1 / PER_SECOND;
    const up = her.up;
    // Her side (profile): the camera stays on one side of her and swings round slowly as she turns.
    this.fwd.copy(her.heading).addScaledVector(up, -her.heading.dot(up));
    if (this.fwd.lengthSq() < 1e-6) this.fwd.set(1, 0, 0).addScaledVector(up, -up.x);
    this.fwd.normalize();
    this.side.crossVectors(up, this.fwd).normalize();
    if (this.sideSm.lengthSq() < 0.5) this.sideSm.copy(this.side);
    else this.sideSm.lerp(this.side, 0.35).normalize();
    // Whole body: 1.75 m tall (her headdress a little over), framed from a little in front and above.
    this.look.copy(her.feet).addScaledVector(up, 1.0);
    this.cam.position.copy(this.look).addScaledVector(this.sideSm, 4.6).addScaledVector(this.fwd, 1.1).addScaledVector(up, 0.55);
    this.cam.up.copy(up);
    this.cam.lookAt(this.look);
    this.cam.layers.mask = this.main.layers.mask;
    this.cam.updateMatrixWorld();
    const lights = this.shadowLights();
    const was = lights.map((l) => l.shadow?.autoUpdate ?? false);
    for (const l of lights) if (l.shadow) l.shadow.autoUpdate = false;
    const t0 = performance.now();
    const prevRt = this.renderer.getRenderTarget();
    const prevClear = this.renderer.getClearAlpha();
    const col = this.renderer.getClearColor(this.clearCol);
    const prevMrt = this.renderer.getMRT();
    this.renderer.setRenderTarget(this.rt);
    this.renderer.setMRT(this.mrt);
    this.renderer.setClearColor(0x0a0d12, 1);
    this.renderer.clear();
    this.renderer.render(this.scene, this.cam);
    this.renderer.setMRT(prevMrt);
    this.renderer.setRenderTarget(prevRt);
    this.renderer.setClearColor(col, prevClear);
    lights.forEach((l, k) => {
      if (l.shadow) l.shadow.autoUpdate = was[k];
    });
    this.lastMs = performance.now() - t0;
    this.busy = true;
    void this.renderer.readRenderTargetPixelsAsync(this.rt, 0, 0, SIZE, SIZE, 0).then((px) => {
      this.busy = false;
      const src = px as unknown as Uint16Array;
      const d = this.img.data;
      for (let i = 0, n = SIZE * SIZE; i < n; i++) {
        d[i * 4] = this.lut[src[i * 4]];
        d[i * 4 + 1] = this.lut[src[i * 4 + 1]];
        d[i * 4 + 2] = this.lut[src[i * 4 + 2]];
        d[i * 4 + 3] = 255;
      }
      this.ctx.putImageData(this.img, 0, 0);
      this.live = true;
    }).catch(() => {
      this.busy = false;
    });
  }
}
