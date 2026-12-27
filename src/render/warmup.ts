import * as THREE from 'three/webgpu';

/** Things built at a time (the clock is looked at in between). */
const AT_ONCE = 60;

/**
 * Step 14a: build the render pipelines of everything in the scene while the game loads, so the first flight out to the
 * planet (or the first look at something new) does not stall on shader compiles. Objects that are hidden or out of
 * view are briefly shown and not culled for the compile only (nothing is drawn), then put back exactly as they were.
 * `compile` builds what is showing for the passes a frame really has: a pipeline fits one kind of render target only,
 * so ones built for the canvas were built a second time in play (spells froze the game on their first cast).
 * What shows from the start is always built, then what is hidden (effects) until `timeoutMs` is over. (Three cannot stop
 * a compile half way, and one still going spoils the frames drawn meanwhile: so it is done in parts.)
 * Skipped with ?warmup=0. Returns the milliseconds it took.
 */
export async function warmPipelines(scene: THREE.Scene, compile: () => Promise<void>, timeoutMs = 30000): Promise<number> {
  const t0 = performance.now();
  const saved: [THREE.Object3D, boolean, boolean][] = [];
  const shown: THREE.Object3D[] = [], hidden: THREE.Object3D[] = [];
  const walk = (o: THREE.Object3D, vis: boolean): void => {
    vis &&= o.visible;
    saved.push([o, o.visible, o.frustumCulled]);
    if ((o as THREE.Mesh).material) (vis ? shown : hidden).push(o);
    for (const c of o.children) walk(c, vis);
  };
  walk(scene, true);
  // Those whose turn it is not are taken off every layer (hiding one would hide the lights below it, and change every shader).
  const all = [...shown, ...hidden], layers = all.map((o) => o.layers.mask);
  try {
    for (const [o] of saved) {
      o.visible = true;
      o.frustumCulled = false;
    }
    for (const o of all) o.layers.mask = 0;
    for (let i = 0; i < all.length && (i < shown.length || performance.now() - t0 < timeoutMs); i += AT_ONCE) {
      const end = Math.min(all.length, i + AT_ONCE);
      for (let k = i; k < end; k++) all[k].layers.mask = layers[k];
      await compile();
      for (let k = i; k < end; k++) all[k].layers.mask = 0;
    }
  } catch (e) {
    console.warn('warm-up compile failed (the game carries on):', e);
  } finally {
    for (const [o, v, f] of saved) {
      o.visible = v;
      o.frustumCulled = f;
    }
    all.forEach((o, k) => (o.layers.mask = layers[k]));
  }
  return performance.now() - t0;
}
