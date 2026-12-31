import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { showCasters, warmPipelines } from '../src/render/warmup';

const mesh = (cast = false, visible = true): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicNodeMaterial());
  m.castShadow = cast; m.visible = visible;
  return m;
};

describe('step 265: nothing is left to build in a match', () => {
  it('builds every hidden effect, however many there are, and puts them back', async () => {
    const scene = new THREE.Scene(), all: THREE.Mesh[] = [];
    for (let g = 0; g < 40; g++) {
      const G = new THREE.Group();
      G.visible = false;
      for (let k = 0; k < 10; k++) { const m = mesh(false, false); G.add(m); all.push(m); }
      scene.add(G);
    }
    let seen = 0;
    await warmPipelines(scene, async () => {
      scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh && !o.frustumCulled) seen++; });
    });
    expect(seen).toBe(all.length);
    expect(all.every((m) => !m.visible && m.frustumCulled)).toBe(true);
    expect(scene.children.every((g) => !g.visible)).toBe(true);
  });

  it('puts everything back when a build fails', async () => {
    const scene = new THREE.Scene(), m = mesh(false, false);
    scene.add(m);
    await warmPipelines(scene, () => Promise.reject(new Error('no')));
    expect(m.visible).toBe(false);
  });

  it('shows what throws a shadow for a frame, but no hidden light', () => {
    const scene = new THREE.Scene(), hidden = new THREE.Group(), rock = mesh(true, false), glow = mesh(false, false), plain = mesh(true), withLight = new THREE.Group(), lamp = new THREE.PointLight(), post = mesh(true);
    hidden.visible = withLight.visible = false;
    hidden.add(rock, glow); withLight.add(lamp, post);
    scene.add(hidden, plain, withLight);
    const back = showCasters(scene);
    const seen: THREE.Object3D[] = [];
    scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.Light).isLight) seen.push(o); });
    expect(seen).toEqual([rock, plain]);
    back();
    expect([hidden.visible, rock.visible, glow.visible, plain.visible, withLight.visible]).toEqual([false, false, false, true, false]);
    expect(rock.frustumCulled && plain.frustumCulled).toBe(true);
  });
});
