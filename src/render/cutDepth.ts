/**
 * Cut-out cards (grass, plants, reeds, leaves) in the depth picture (post.ts). It draws everything with one plain
 * material that knows nothing of their pictures, so each card stood there as a whole rectangle, and only where its front
 * was turned to the camera: whatever asks how far away a point is (the dark under a spell, the mists, the fog of war, the
 * soft shading) found a card in its clear corners, and showed them as boxes against the sky. Here a card takes its own
 * outline, and both its sides, along into that material. Graphics only.
 */
import * as THREE from 'three/webgpu';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** `solid`: where the card is really there (the same cut as in its own material). Before the shaders are built. */
export function cutDepth<M extends THREE.Mesh>(mesh: M, solid: N): M {
  // (The shadows have a plain material of their own, which reads the card's picture by itself.)
  const plain = (scene: THREE.Scene): N => {
    const m = scene.overrideMaterial as N;
    return m?.isNodeMaterial && !m.isShadowPassMaterial ? m : null;
  };
  // (three puts the material's side back to what it finds after onBeforeRender, so both are put back in onAfterRender.)
  mesh.onBeforeRender = (_r, scene) => {
    const m = plain(scene);
    if (m) { m.maskNode = solid; m.side = THREE.DoubleSide; }
  };
  mesh.onAfterRender = (_r, scene) => {
    const m = plain(scene);
    if (m) { m.maskNode = null; m.side = THREE.FrontSide; }
  };
  return mesh;
}
