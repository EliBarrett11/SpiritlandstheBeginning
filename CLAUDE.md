# Spiritlands: The Beginning — standing rules

An original god game on a small 3D planet (radius 500 m), in a mature, hyper-realistic tribal style.
Chrome on Windows, WebGPU, Three.js 0.187.0 (`three/webgpu`, `WebGPURenderer`). 1 world unit = 1 metre; a person is ~1.75 m.

## Rules for every step
- **Style bible (the art standard):** https://claude.ai/artifact/RuSYPg1ohXqcB5w7HyB8GA
- **Original names and looks only.** Never copy any existing game: no names, characters, art, music, levels or look.
- **Do only the current step.** No extra features, no "while I'm here" work.
- **`src/sim` stays pure and deterministic.** No imports of `three`, the DOM, `window`, `navigator`, `performance`, `Date`, timers, `Math.random`, float trig/sqrt, or anything from `src/render` / `src/ui`. Integers only, seeded `Rng` only. `test/sim-purity.test.ts` enforces this; never weaken it. Game rules run on the fixed 10 Hz clock; rendering interpolates.
- **Graphics stay out of the rules.** `src/render` = Three.js, `src/ui` = overlay/HTML, `src/main.ts` = boot and loop.
- **Budget:** every step registers its parts in the budget overlay (`src/ui/budget.ts`: `budget.register(name, targetMs)`, `budget.measure(name, fn)` / `budget.report(name, ms)`) and keeps within its target.
- **60 fps with 400 stand-ins on the speed-test PC is a hard rule** (Ryzen 7 7700X, RTX 4070 Ti Super, 2560 x 1440, Chrome, WebGPU). If it fails, find out why and fix it before finishing.
- **Always know which GPU Chrome is using.** The PC also has a weak AMD iGPU; the red badge and the perf tool warn if Chrome is on it or on WebGL2.
- Before using a Three.js API, check `node_modules/three` source/types for 0.187.0; do not rely on memory.

## Every step ends with
1. `npm test` passes.
2. `npm run perf` → `docs/perf/step-NN.json` (set `STEP=step-NN`).
3. `npm run shots` → `docs/shots/step-NN/` (set `STEP=step-NN`).
4. A new entry at the **top** of `docs/BUILD_LOG.md`: what was built, test results, perf table, screenshot paths, notes for Elliott.

## Handy
- URL params: `?perf=1` overlay on load (F3 toggles), `?edge=0` edge scrolling off, `?standins=N` (0 hides), `?webgl=1` force WebGL2, `?seed=N`.
- Camera: `src/render/cameraRig.ts` (pure maths, tested) + `src/render/camera.ts` (input). Ground queries go through `groundHeight(dir)` in `src/render/planet.ts` (`surfaceHeight` = max(ground, sea) for the camera); cursor-to-ground through `screenToGround(x, y)`. Heights and village sites live in the rules (`src/sim/terrain.ts`, `World.terrain`); `src/render/villages.ts` reads them. Terrain drawing: `src/render/terrain*.ts`; ground material placement rules in `src/render/groundRules.ts` (shared by shader and tests), the shader in `src/render/terrainMaterial.ts`.
- Ground textures: raw art in `art/raw/t1`; `npm run textures` (offline) writes the BC1/BC5 texture arrays to `public/textures/` (committed) and the sheet to `docs/shots/step-02b/textures-sheet.png`.
- Tools hooks: `window.__perf` (numbers), `window.__game` (`setView({lat, lon | dir, altitude, heading})`, `setOverlay`, `setEdgeScroll`, `screenToGround`, `camera`, `standInDir`, `landmarks`, `groundSpots`, `terrainPending`, `startRecording`, `stopRecording`, `autopilot`, `zoomTo`, `setGroundTextures`). Shots: `ONLY=close,mid` runs a subset.
- No GPU (cloud/Linux box): `SOFTWARE_GPU=1 xvfb-run -a npm run shots` — works, but numbers are not representative.
