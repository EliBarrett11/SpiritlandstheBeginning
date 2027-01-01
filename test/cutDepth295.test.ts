import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import { cutDepth } from '../src/render/cutDepth';

describe('cut-out cards in the depth picture (cutDepth.ts)', () => {
  const solid = float(1).greaterThan(0.5);
  const mesh = cutDepth(new THREE.Mesh(), solid);
  const draw = (scene: THREE.Scene, during: () => void): void => {
    const a = [null, scene, null, null, null, null] as unknown as Parameters<THREE.Mesh['onBeforeRender']>;
    mesh.onBeforeRender(...a);
    during();
    mesh.onAfterRender(...a);
  };

  it('a card takes its outline and both sides along, and leaves nothing behind for the next thing drawn', () => {
    const scene = new THREE.Scene(), plain = new THREE.MeshBasicNodeMaterial();
    scene.overrideMaterial = plain;
    draw(scene, () => {
      expect(plain.maskNode).toBe(solid);
      expect(plain.side).toBe(THREE.DoubleSide);
    });
    expect(plain.maskNode).toBeNull();
    expect(plain.side).toBe(THREE.FrontSide);
  });

  it('the shadows and the picture itself are left alone', () => {
    const scene = new THREE.Scene();
    draw(scene, () => undefined);
    const shadow = new THREE.MeshBasicNodeMaterial();
    Object.assign(shadow, { isShadowPassMaterial: true });
    scene.overrideMaterial = shadow;
    draw(scene, () => expect(shadow.maskNode).toBeNull());
  });
});
