import * as THREE from 'three/webgpu';

/**
 * Step 14a: build the render pipelines of everything in the scene while the game loads, so the first flight out to the
 * planet (or the first look at something new) does not stall on shader compiles. Objects that are hidden or out of
 * view are briefly shown and not culled for the compile only (nothing is drawn), then put back exactly as they were.
 * `compile` builds what is showing for the passes a frame really has: a pipeline fits one kind of render target only,
 * so ones built for the canvas were built a second time in play (spells froze the game on their first cast).
 * Step 267: nothing is left out, however long it takes. It stopped after 30 s before, and once the spells' effects no
 * longer fitted in that, those left over froze the game on their first cast again. All of it is asked for at once: in
 * parts, each part waited for its slowest shader while the rest of the processor stood idle.
 * Skipped with ?warmup=0. Returns the milliseconds it took. `npm run check:casts` tells whether a cast still builds anything.
 */
export async function warmPipelines(scene: THREE.Scene, compile: () => Promise<void>): Promise<number> {
  const t0 = performance.now();
  const saved: [THREE.Object3D, boolean, boolean][] = [];
  const walk = (o: THREE.Object3D): void => {
    saved.push([o, o.visible, o.frustumCulled]);
    for (const c of o.children) walk(c);
  };
  walk(scene);
  try {
    for (const [o] of saved) {
      o.visible = true;
      o.frustumCulled = false;
    }
    await compile();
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

/**
 * Step 267: the shaders of shadows are only built by a frame that is really drawn. For the frames behind the loading
 * screen everything that can throw a shadow is shown (also those nobody is of yet: warriors, a spell's rocks), so the
 * first of them does not stall the game. Right before drawing; what it returns puts everything back, right after.
 * What stands in a hidden group with a light in it is left alone: showing a light changes every lit shader.
 */
export function showCasters(scene: THREE.Scene): () => void {
  const saved: [THREE.Object3D, boolean, boolean][] = [];
  const lit = (o: THREE.Object3D): boolean => { let any = false; o.traverse((x) => { any ||= (x as THREE.Light).isLight === true; }); return any; };
  const walk = (o: THREE.Object3D): boolean => {
    if (!o.visible && lit(o)) return false;
    let any = (o as THREE.Mesh).isMesh === true && o.castShadow;
    if (any) {
      saved.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
    }
    for (const c of o.children) any = walk(c) || any;
    if (any && !o.visible) {
      saved.push([o, false, o.frustumCulled]);
      o.visible = true;
    }
    return any;
  };
  walk(scene);
  return () => {
    for (const [o, v, f] of saved) {
      o.visible = v;
      o.frustumCulled = f;
    }
  };
}
