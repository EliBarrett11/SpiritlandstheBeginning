# Spiritlands: The Beginning — standing rules

An original god game on a small 3D planet (radius 200 m, `PLANET_RADIUS_M` in `src/sim/planetConstants.ts`; sized for hour-long 1v1 matches), in a mature, hyper-realistic tribal style.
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

## Every step: speed rules and how it ends
1. **Detect the machine first.** Quick check: `nvidia-smi`, or the WebGPU adapter name in Playwright Chrome.
   - **Real GPU** (Elliott's PC, RTX 4070 Ti Super): run `npm run perf` → `docs/perf/step-NN.json` and `npm run shots` → `docs/shots/step-NN/` normally (set `STEP=step-NN`).
   - **No real GPU** (cloud machine): do NOT run `npm run perf`. Take only the 3 most useful screenshots on the software GPU (`ONLY=...`) at 1280 x 720. Elliott checks speed with F3 on the live site.
2. **Run only what changed.** While working, run only the tests for the code being changed. Run the full `npm test` once at the end; it must pass.
3. **Don't wait on slow things.** Run long commands (builds, shots, perf) in the background and keep working.
4. **Build log.** A new entry at the **top** of `docs/BUILD_LOG.md`: what was built, test results, perf table, screenshot paths, notes for Elliott. It also gets a **time report**: a small table of minutes spent on reading/planning, coding, tests, shots/perf, fixing and total, plus a line on anything that wasted time.
5. **Stop and ask, don't loop.** If the same problem survives 3 fix attempts, write what was tried in the log and ask Elliott.

## Handy
- URL params: `?perf=1` overlay on load (F3 toggles), `?edge=0` edge scrolling off, `?standins=N` (0 hides), `?webgl=1` force WebGL2, `?seed=N`.
- Camera: `src/render/cameraRig.ts` (pure maths, tested) + `src/render/camera.ts` (input). Ground queries go through `groundHeight(dir)` in `src/render/planet.ts` (`surfaceHeight` = max(ground, sea) for the camera); cursor-to-ground through `screenToGround(x, y)`. Heights and village sites live in the rules (`src/sim/terrain.ts`, `World.terrain`); `src/render/villages.ts` reads them. Terrain drawing: `src/render/terrain*.ts`; ground material placement rules in `src/render/groundRules.ts` (shared by shader and tests), the shader in `src/render/terrainMaterial.ts`.
- Ground textures: raw art in `art/raw/t1`; `npm run textures` (offline) writes the BC1/BC5 texture arrays to `public/textures/` (committed) and the sheet to `docs/shots/step-02b/textures-sheet.png`.
- Shader limits: WebGPU allows 16 textures per shader, and on Ultra the ground already reads 16. After changing a ground, water, plant or unit shader or the shadows, run `npm run check:shaders` (cloud: `SOFTWARE_GPU=1 xvfb-run -a npm run check:shaders`).
- Version label: bump `GAME_STEP` in `src/ui/version.ts` at the end of every step; the live site shows it bottom-right with the commit and build time.
- Start-up (step 103): `src/boot.ts` shows the title and match setup (`src/ui/front.ts`, `setupScreen.ts`) on a plain visit, then loads `main.ts` behind the loading screen (`src/ui/loading.ts`). Nothing the title imports may derive from the planet's size (`test/front103.test.ts`). `?start=match` goes straight in; tools must use it (or `start=showcase`).
- Match files (steps 104, 106): everything goes through `getFile` (`src/render/getFile.ts`; pictures: `KeptTextureLoader`). `src/render/preload.ts` fetches the list `src/render/matchFiles.json` ahead, behind the title: run `npm run match-files` after adding or removing textures, people files or units (`?preload=0` off). `src/render/keep.ts` keeps files on the player's computer by a hash of their content (`?keep=0` off; tools: off unless `?keep=1`). `npm run people` turns the people's PNGs into lossless WebP; the code still names them .png.
- Shapes built ahead (step 107): `src/render/shapesAhead.ts` starts workers at the title that build the animals (`ANIMAL_SHAPES`, `SHORE_SHAPES` in `wildlife.ts`) and the huts (`buildHutModels`). A new animal's shape goes into those tables. Shapes may not depend on the planet's size.
- Sound (step 197): `src/ui/soundscape.ts` (what is heard where, and the music's passages: pure, tested), `src/ui/sound.ts` (plays it, the settings), `src/render/hearing.ts` (sea, rivers, falls and fires near the camera), files in `public/sound`, made by `art/sound/make_sounds.py` (calculated, no recordings; every file equally loud, so set loudness in `soundscape.ts` and `effects.ts`). What people do (step 198): `src/ui/effects.ts` (the table) and `src/render/happenings.ts` (when); a new spell needs a line in its `LANDS`. `npm run check:sound` tries it in Chrome and looks for files missing from the site (`ONLY=sound` or `ONLY=files`; `IGPU=1` for the weak chip; `PORT=` if 4173 is taken); tools hear nothing unless `?sound=1`, and `?sound=0` turns it off.
- Mana (step 208): `MANA` and `SPELLS` (`cost`, `pace` = fewest seconds a charge takes) in `src/sim/spells.ts`; Kin kept at prayer: `Units.prayers`. A new spell needs a `pace`; one that costs `GREAT_COST` or more is a great spell (Watcher Heads give only part of it, rivals save for one at a time).
- Saved matches (step 105): a save is the player's commands plus checksums (`src/sim/record.ts`); Continue plays them forward again. So every change to the rules' state must go through `world.issue`, rivals must stay deterministic and think only inside `recorder.rivals`, and an update that changes the rules ends old saves (the game says so).
- Computer rivals: difficulty (`RIVAL` in `src/ai/rival.ts`) is how well one plays, its tribe's nature and plans (`src/ai/nature.ts`) what it wants; `hunt.ts` finishes won matches, `band.ts` raids and feints, `crossing.ts` bridges the sea. A plan comes from the map seed and `luck` in the setup, never from anything else.
- Online play (step 160): docs/ONLINE.md. A new order the interface gives must be added to `src/net/orders.ts` or it does nothing online; the page may never change the world but through `world.issue`. `npm run check:online` plays a match through the relay (cloud: `SOFTWARE_GPU=1 xvfb-run -a npm run check:online`).
- A new key or mouse control also goes into `src/ui/controlsPage.ts` (F9). People behind cover or cloud: `src/render/seeThrough.ts`, only for people the player can see.
- Tools hooks: `window.__perf` (numbers), `window.__game` (`setView({lat, lon | dir, altitude, heading})`, `setOverlay`, `setEdgeScroll`, `screenToGround`, `camera`, `standInDir`, `landmarks`, `groundSpots`, `terrainPending`, `startRecording`, `stopRecording`, `autopilot`, `zoomTo`, `setGroundTextures`). Shots: `ONLY=close,mid` runs a subset.
- No GPU (cloud/Linux box): `SOFTWARE_GPU=1 xvfb-run -a npm run shots` — works, but numbers are not representative.
