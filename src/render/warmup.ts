import * as THREE from 'three/webgpu';

/**
 * Step 14a: build the render pipelines of everything in the scene while the game loads, so the first flight out to the
 * planet (or the first look at something new) does not stall on shader compiles. Objects that are hidden or out of
 * view are briefly shown and not culled for the compile only (nothing is drawn), then put back exactly as they were.
 * Shadow and post passes still build on first use. Skipped with ?warmup=0. Returns the milliseconds it took.
 */
export async function warmPipelines(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, timeoutMs = 6000): Promise<number> {
  const t0 = performance.now();
  const saved: [THREE.Object3D, boolean, boolean][] = [];
  scene.traverse((o) => {
    saved.push([o, o.visible, o.frustumCulled]);
    o.visible = true;
    o.frustumCulled = false;
  });
  try {
    await Promise.race([renderer.compileAsync(scene, camera), new Promise((r) => setTimeout(r, timeoutMs))]);
  } catch (e) {
    console.warn('warm-up compile failed (the game carries on):', e);
  } finally {
    for (const [o, v, f] of saved) {
      o.visible = v;
      o.frustumCulled = f;
    }
  }
  return performance.now() - t0;
}
