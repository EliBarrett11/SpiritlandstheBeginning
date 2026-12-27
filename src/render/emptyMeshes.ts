import * as THREE from 'three/webgpu';

/**
 * Leaves out of the drawing what has nothing to show: instanced meshes with no instances (animals of other terrains,
 * dummies). Three still prepares each of them in every pass, which was some 180 of
 * 740 draws a frame. `hide()` right before drawing, `show()` right after, so whoever owns a mesh never notices.
 */
export class EmptyMeshes {
  private list: THREE.InstancedMesh[] = [];
  private readonly out: THREE.InstancedMesh[] = [];
  private readonly masks: number[] = [];
  private age = 0;

  constructor(private readonly scene: THREE.Scene) {}

  hide(): void {
    // (Looked for again every two seconds: some are made during a match.)
    if (this.age++ % 120 === 0) {
      this.list = [];
      this.scene.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) this.list.push(o as THREE.InstancedMesh); });
    }
    for (const m of this.list) {
      if (m.count > 0) continue;
      this.out.push(m);
      this.masks.push(m.layers.mask);
      m.layers.mask = 0;
    }
  }

  show(): void {
    for (let k = 0; k < this.out.length; k++) this.out[k].layers.mask = this.masks[k];
    this.out.length = this.masks.length = 0;
  }
}
