/**
 * Step 106b: every weather mesh says how many copies it draws. Three.js leaves an instanced shape's count at infinity;
 * WebGL shrugs, but WebGPU refuses the draw and the picture stops (rain seen from close up, steps 101 to 106).
 */
import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { RainView } from '../src/render/rainFx';

it('the rain and its splashes draw a finite number of copies', () => {
  const v = new RainView(() => 0);
  const up = new THREE.Vector3(0, 1, 0), wind = new THREE.Vector3(1, 0, 0);
  v.update(up, 22, 1, wind, 1, 1);
  const meshes = v.group.children.filter((o) => o.visible) as THREE.Mesh[];
  expect(meshes.length).toBe(2);
  for (const m of meshes) expect(Number.isFinite((m.geometry as THREE.InstancedBufferGeometry).instanceCount)).toBe(true);
});
