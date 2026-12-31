import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { World } from '../src/sim/world';
import { WildlifeView } from '../src/render/wildlife';

// (The butterflies' wings are painted on a canvas: here one that takes every stroke and shows nothing.)
const paint: unknown = new Proxy(() => paint, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : paint), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => paint }) });

describe('Step 265: animals at the edge of sight', () => {
  it('are drawn whole where the player sees now, and not at all elsewhere', () => {
    const w = new World(3), v = new WildlifeView(w.terrain, w.trees, () => 5);
    expect(v.brain.place('crow', [0, 1, 0], 6) + v.brain.place('eagle', [0, 1, 0], 2)).toBeGreaterThan(0);
    v.brain.frozen = true;
    const cam = new THREE.PerspectiveCamera(), drawn = (): number => {
      v.update(0.01, cam, new THREE.Vector3(0, 1, 0), 60, 60, new THREE.Vector3(0, 1, 0));
      return v.group.children.reduce((n, o) => n + ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : o.visible ? 1 : 0), 0);
    };
    expect(drawn()).toBeGreaterThan(0);
    v.inSight = () => false;
    expect(drawn()).toBe(0);
  });
});
