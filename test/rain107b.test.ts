/**
 * Step 107b: every weather mesh says how many copies it draws. Three.js leaves an instanced shape's count at infinity;
 * WebGL shrugs, but WebGPU refuses the draw and the picture stops (rain seen from close up, steps 101 to 107).
 */
import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PuffView, SandView, SnowView } from '../src/render/airFx';
import { RainView } from '../src/render/rainFx';

it('rain, splashes, snow, sand, steam and dust devils draw a finite number of copies', () => {
  const up = new THREE.Vector3(0, 1, 0), wind = new THREE.Vector3(1, 0, 0), heights = new THREE.CubeTexture();
  const rain = new RainView(() => 0, heights), snow = new SnowView(() => 0, heights), sand = new SandView(() => 0, heights);
  const puffs = new PuffView({ ground: () => 1, jungle: () => 1, desert: () => 1 });
  rain.update(up, 22, 1, wind, 1, 1);
  snow.update(up, 22, 1, 0, wind, 1, 0.1);
  sand.update(up, 22, 1, wind, 1, 0.1);
  for (let k = 0; k < 40; k++) puffs.update(up, 22, 1, true, wind, 1, 0.1);
  const meshes = [...rain.group.children, snow.mesh, sand.mesh, ...puffs.group.children].filter((o) => o.visible) as THREE.Mesh[];
  expect(meshes.length).toBe(6);
  for (const m of meshes) expect(Number.isFinite((m.geometry as THREE.InstancedBufferGeometry).instanceCount)).toBe(true);
});
