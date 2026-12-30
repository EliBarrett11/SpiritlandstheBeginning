/**
 * A picture of the ground's own colours from straight above (no light in it), taken in an instant when a spell breaks the
 * land: what it breaks off then looks just like the land it was. Graphics only.
 */
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { swellsOff } from './swell';

export class GroundPhoto {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 120);
  private readonly mats = new Map<THREE.Material, THREE.MeshBasicNodeMaterial>();
  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly terrain: THREE.Object3D) {}

  private copy(m: THREE.Mesh): THREE.Mesh {
    const src = m.material as THREE.MeshStandardNodeMaterial;
    let mat = this.mats.get(src);
    if (!mat) {
      mat = new THREE.MeshBasicNodeMaterial({ fog: false });
      mat.name = 'ground-photo';
      mat.positionNode = src.positionNode; mat.colorNode = vec3(src.colorNode as never).max(0).sqrt(); // (as its square root: eight bits are enough for dark earth then)
      this.mats.set(src, mat);
    }
    const copy = new THREE.Mesh(m.geometry, mat);
    copy.frustumCulled = false; copy.matrixAutoUpdate = false;
    copy.matrix.copy(m.matrixWorld);
    return copy;
  }

  /**
   * Step 256: one real picture behind the loading screen, as soon as there is land: only that builds its shader (before,
   * the first spell that broke the ground stood still for 8 s). Not with compileAsync: that upsets the ground's own material.
   */
  ahead(to: THREE.RenderTarget): void {
    if (this.mats.size) return;
    const m = (this.terrain.children as THREE.Mesh[]).find((x) => x.isMesh && x.visible && x.geometry.boundingSphere);
    if (!m) return;
    const at = m.geometry.boundingSphere!.center.clone().setLength(PLANET_RADIUS_M), n = at.clone().normalize();
    this.take(to, at, new THREE.Vector3(n.y, -n.x, 0).normalize(), 30);
  }

  /** Into `to`: the square 2 r m wide round `at`, x to the right and up x x toward the top. */
  take(to: THREE.RenderTarget, at: THREE.Vector3, x: THREE.Vector3, r: number): void {
    const up = at.clone().normalize(), cam = this.camera, was = this.renderer.getRenderTarget();
    this.scene.clear();
    for (const m of this.terrain.children as THREE.Mesh[]) {
      if (!m.visible || !m.isMesh) continue;
      const ball = m.geometry.boundingSphere;
      if (ball && ball.center.distanceTo(at) > ball.radius + r * 1.5) continue;
      this.scene.add(this.copy(m));
    }
    cam.left = cam.bottom = -r; cam.right = cam.top = r;
    cam.updateProjectionMatrix();
    cam.position.copy(at).addScaledVector(up, 60);
    cam.up.crossVectors(up, x);
    cam.lookAt(at);
    cam.updateMatrixWorld();
    const colour = new THREE.Color(), alpha = this.renderer.getClearAlpha();
    this.renderer.getClearColor(colour as never);
    this.renderer.setClearColor(0x000000, 0);
    swellsOff(true);
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(was);
    this.renderer.setClearColor(colour, alpha);
    swellsOff(false);
    this.scene.clear();
  }
}
