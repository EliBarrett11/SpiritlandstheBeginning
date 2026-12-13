# Build log

Newest entry at the top.

---

## Step 1b — Camera lens and close-up tilt (2026-12-14)

Only the lens, closest zoom and tilt curve changed. Controls, easing, grab, poles, ground clearance and zoom-to-cursor are untouched, and their tests still pass.

### What changed
- **Field of view:** 35° vertical (was 21°).
- **Closest zoom:** **10 m** (was 15). The eye is 10.5 m above the ground directly below it.
- **Farthest zoom:** **1,431 m** (recomputed for the new FOV), where the planet fills 85% of the screen height.
- **Tilt curve** (`tiltForAltitude`, from straight down): **66° at 10 m**, easing to **50° at 60 m**, then the existing smooth turn to 0° (planet centre) at 1,431 m. For reference: 58.7° at 20 m, 54.3° at 30 m, 43.9° at 120 m, 24.4° at 300 m, 9.2° at 600 m. It is one monotonic curve made of two smoothsteps in log-altitude, both flat at their ends, so there are no kinks.
- **70° cap:** curve plus right-drag offset never goes above 70° from straight down. The ±10° right-drag stays.

### Measured
- **Tilt at 10 m is 66°, not 63°.** At 63° the top of the screen only just touched the horizon: the sky band measured **0%**. The eye sits about 20 m behind the point it looks at, and on a 500 m planet its own "down" is 2.3-2.5° different. That cancels most of the margin the brief's estimate assumed.
- Sky band by tilt: 64° = 2.4%, 65° = 5.2%, **66° = 7.9%**, 67° = 10.5%. I chose 66° to sit in the middle of the 5-10% window.
- **Horizon band at the closest zoom: 7.9% of the screen height** at the centre of the top edge. Because the planet is round, the horizon dips a little towards the sides.
- **Person size at the closest zoom: 0.106 of the screen height (1/9.4).** The target was 1/8 (0.125), so it is 15% small. That is inside the 20% allowance, so the closest height stays at 10 m. (At 63° it would have been 1/8.6.)
- **Depth:** near/far still scale with altitude.
  - Closest: near 2.6 m, far 252 m. The horizon is about 102 m away, so the far plane covers it with ~150 m to spare. Ratio about 97.
  - Farthest: near 358 m, far 2,016 m. Ratio about 6.
  - Both are far inside 24-bit depth, so there is no flicker or clipping. A test checks the horizon point is well inside the far plane.

### Placeholder sphere detail restored
- The close-up looks at the horizon about 100 m away. There, the 128 x 64 sphere from step 1 showed straight-edged facets with ~3 px kinks on the horizon line.
- It is back to 256 x 128 (sag under 1 px), so triangles are 139k again.
- This is a placeholder: step 2's terrain replaces the sphere.

### Tests
`npm test`: **26 passed**. Updated or new:
- Lens and range constants: 35°, 10 m, about 1,431 m.
- Tilt: 63-66° at 10 m, exactly 50° at 60 m, 0° at the farthest; monotonic with no jumps.
- Person size: 1/8 ±20% at the closest zoom, eye about 10 m up.
- Horizon band: 5-10% at the closest zoom, and the horizon is inside the far plane.
- The 70° cap holds at every zoom for right-drag far past +10°, and down-drag stays within -10°.

All step 1 tests still pass (clearance, poles, grab, zoom-to-cursor, easing at 60/144 fps, cost). The browser check in the real page also still passes: zoom-to-cursor held to 2 mm, grabs exact, no drift, keys, Home and edge scrolling all fine, limits 10 m and 1,431 m.

### Speed check — NOT representative (cloud container, software GPU)
| | Cloud container (software) |
|---|---|
| GPU / backend | google swiftshader / WebGPU |
| Canvas | 2560 x 1440 |
| Average FPS / 1% low | 1.40 / 0.65 |
| Average / worst frame ms | 712 / 1550 |
| Average GPU ms | 645 |
| Draw calls / triangles | 4 / 139,009 |
| Units / Game rules and interface (CPU) | 0.11 / 1.03 ms |

As in step 1, "Game rules and interface" is inflated: at 1.4 fps the F3 text refresh runs every frame. The camera itself costs under 0.02 ms. Elliott checks the real numbers on the live site with F3.

### Screenshots (software renderer)
- `docs/shots/step-01b/close.png`: 10 m, 66°, a thin band of sky at the top, people in the foreground
- `docs/shots/step-01b/mid.png`: 300 m, the whole red village
- `docs/shots/step-01b/planet.png`: farthest zoom, planet fills 85%
- `docs/shots/step-01b/pole.png`: closest zoom on the north pole; horizon and sky as anywhere else, no flip
- `docs/shots/step-01b/overlay.png`: 300 m with F3

---

## Step 1 — The camera (2026-12-14)

### What was built
- **New game camera** replacing the placeholder:
  - `src/render/cameraRig.ts` holds the camera maths. It has no DOM, so it is unit tested.
  - `src/render/camera.ts` handles mouse, keys and edge input.
  - The camera is a tangent frame on the planet stored as one quaternion: up is the surface normal under the screen centre, forward is the heading. Moving, turning and grabbing are all rotations of that frame about the planet centre. There is no latitude/longitude anywhere in the camera, so nothing spins or flips at the poles, and there is no "north" drift.
- **Shared ground and villages:**
  - `src/render/planet.ts` has `PLANET_RADIUS` and `groundHeight(dir)`. It returns 0 now; step 2's terrain plugs in here. The camera, the cursor ray and the clearance check all use it.
  - `src/render/villages.ts` holds the village centres, shared by the stand-ins and Home.
- **Zoom:** eye **15 m** above the ground at the closest. **2,713 m** at the farthest, where the planet fills 85% of the screen height.
- **Tilt:** looks down **48°** from straight down at the closest, and straight at the planet centre at the farthest. One smoothstep curve in log-altitude (`tiltForAltitude`), monotonic with no kinks. Right-drag up/down adds up to ±10°, which eases back to the curve when you zoom.
- **Mouse:**
  - The wheel zooms towards the cursor. The ground point under the cursor is held there every frame while the zoom eases.
  - Right-drag turns around the screen centre.
  - Left- or middle-drag grabs the land.
  - All three use one helper, `screenToGround(x, y)`: ray vs sphere of radius R + groundHeight, refined so it will follow terrain.
  - Grab and zoom-to-cursor work as a "ground anchor": each frame the whole rig is rotated about the planet centre so the anchored point sits under its screen point. This is exact on a sphere.
- **Keys:** WASD/arrows move, Q/E turn, Home flies smoothly back to village 0 at 120 m with a slower spring so the trip reads. Speed scales with height: one screen height per 1.6 s at any zoom.
- **Edge scrolling:** on by default. It triggers within 8 px of the edge, only when the window has focus and the pointer is inside. It can be turned off three ways: `?edge=0`, `window.__game.setEdgeScroll(bool)`, or the saved setting in localStorage (`src/ui/settings.ts`).
- **Feel:**
  - Every movement (frame, zoom, tilt) uses an exact critically damped spring step (closed form, not Euler). It is frame-rate independent by construction: 60 and 144 fps follow the same path, and it doesn't overshoot from rest or drift after you let go.
- **Never under the ground:** the eye is pushed up to at least 3 m above `groundHeight` below it, and the near plane is a quarter of the eye height, so it never reaches the ground.
- **Budget:** the camera update runs inside "Game rules and interface". It measured **under 0.02 ms** per update in the test benchmark (target: well under 0.1 ms).
- **Tools:**
  - `window.__game.setView({ lat, lon | dir, altitude, heading })`, plus `camera()`, `screenToGround()`, `setEdgeScroll()` and `standInDir()`.
  - The shots tool takes close, mid, planet, pole and overlay.

### Decisions to know about
- **Field of view: 21° vertical (not 40°).** At 40°, a person 15 m below the eye at a 48° tilt is only about 1/12 of the screen height. The person also looks shorter because we see them from above. To hit the approved "about a sixth", the FOV had to come down to 21°. The test measures 1/6 ±10%. That gives a flatter, telephoto look. If you'd rather have more perspective and smaller people, it is one constant (`FOV_DEG`). The zoom range and planet fill adjust automatically.
- **Horizon at the closest zoom: not visible.** On a 500 m planet seen from 15 m, the horizon sits 76° from straight down. With a 48° tilt the top of the screen only reaches 58° (69° with the full +10° right-drag), so no FOV or tilt within the approved ranges shows it. Showing it needs about 66° of tilt or a 56° FOV. Say if you want that.
- **Depth: near/far scaled with height, not reversed or logarithmic depth.**
  - Three 0.187 does have `reversedDepthBuffer`, but it needs extra support on the WebGL2 fallback and touches shadows later, for no gain at this scale.
  - Near = 0.25 x eye height (0.1-1000 m). Far = horizon distance + 150 m. The far/near ratio stays between ~5 and ~75 at every zoom, which is far inside what a 24-bit depth buffer handles, so there is no flicker.

### GPU time reading (side task)
- **What the number covers.** It is per frame, not summed over several frames: three's timestamp pool reports the total of the most recent frame it resolved. That frame has two GPU passes:
  1. The scene pass: clear, sky, planet and stand-ins into a 4x MSAA half-float buffer, with the MSAA resolve at the end of the pass.
  2. A full-screen output pass: AgX tone mapping and sRGB into the canvas.
- **What it doesn't cover:** the F3 overlay (plain HTML) and the browser compositor.
- **Draw calls:** the "4 draws" are the sky, the planet, the stand-ins and the output pass.
- **Why it is high on your PC.** At a 60 fps cap the RTX has almost nothing to do, so it drops to low clocks, and the timestamps measure wall time at those clocks. Treat 4.26 ms as a ceiling, not the real cost.
- **Is the output pass wasted?** No. It is how AgX tone mapping gets applied, so it stays; it will be shared with the colour effects later.
- **Waste fixed (invisible):** the placeholder sphere was 256 x 128 segments (65k triangles). It is now 128 x 64 (16k); facets sag under 0.2 px even at the farthest zoom. Triangles went from 139k to 90k.

### Tests
`npm test`: **23 passed** (4 files). The new camera tests:
- **Tilt curve:** 48° at the closest zoom, 0° at the farthest, monotonic, no jumps. At the farthest it looks straight through the planet centre.
- **Zoom range:** a person is 1/6 ±10% of the screen at the closest zoom, and the planet fills 85% at the farthest.
- **Zoom limits:** altitude stays clamped for huge, negative, NaN and Infinity input.
- **Ground clearance:** 1,000 random positions, headings, zooms and tilts over bumpy test hills (0-40 m) all keep the eye at least 3 m up, and the near plane stays below the eye's height.
- **Poles:** a full great circle through both poles gives no up-vector or orientation jump, and circling at a pole gives no flip.
- **Grab and zoom:** after a grab-drag from A to B, the grabbed point ends up under B (within 5 cm, at 15, 120 and 600 m). Zoom keeps the cursor's ground point within 5 cm. The sky returns null.
- **Feel:** the spring doesn't overshoot, the 60 and 144 fps paths match, nothing drifts after settling, and the cost is under 0.02 ms.

Browser check (Playwright, real page): zoom-to-cursor held the point to 1 mm, left- and middle-grab to 0 mm, and nothing drifted after release. WASD, Q/E, Home (lands exactly on village 0), edge scrolling and its off switch, and the 15 m and 2,713 m limits all worked.

### Speed check — NOT representative (cloud container, software GPU)
`SOFTWARE_GPU=1 xvfb-run -a npm run perf`. SwiftShader runs WebGPU on 4 CPU cores with no GPU, so only the counts are meaningful.

| | Cloud container (software) |
|---|---|
| GPU / backend | google swiftshader / WebGPU (wrong-GPU warning fired, as it should) |
| Canvas | 2560 x 1440 |
| Average FPS / 1% low | 1.48 / 0.75 |
| Average / worst frame ms | 675 / 1333 |
| Average GPU ms | 607 |
| Draw calls | 4 |
| Triangles | 90,113 (was 139,009) |
| Units (CPU) | 0.14 ms of 3.0 |
| Game rules and interface (CPU) | 0.97 ms of 1.0 |

The 0.97 ms is the F3 overlay's text refresh. It normally runs once every ~15 frames, but at 1.5 fps it runs every frame. The camera update itself is under 0.02 ms. **Elliott does the real check on the live site with F3.**

### Screenshots (software renderer)
- `docs/shots/step-01/close.png`: closest zoom (15 m, 48°), centred on a red stand-in; people are about 1/6 of the screen height
- `docs/shots/step-01/mid.png`: 300 m, the whole red village
- `docs/shots/step-01/planet.png`: farthest zoom, planet fills 85% of the height
- `docs/shots/step-01/pole.png`: closest zoom right on the north pole. It renders like anywhere else; the no-flip proof is the pole tests.
- `docs/shots/step-01/overlay.png`: 300 m with F3 on

---

## Step 0 — Fresh start (2026-12-13)

### What was built
- **Project:** Vite + TypeScript (strict), npm. `three` pinned to exactly **0.187.0** (`@types/three` 0.187.0). Vitest, Playwright. Vite `base` = `/SpiritlandstheBeginning/`.
- **Folders:** `src/sim` (rules), `src/render` (Three.js), `src/ui` (overlay), `src/main.ts` (boot), `tools/`, `docs/`, `art/raw/`.
- **Renderer** (`src/render/gpu.ts`): `WebGPURenderer` from `three/webgpu`, `powerPreference: 'high-performance'`, MSAA on, pixel ratio capped at 1.5, `trackTimestamp: true`, awaited `init()`. Backend found from `renderer.backend.isWebGPUBackend`. AgX tone mapping (present in 0.187.0), sRGB output. API names checked in `node_modules/three/src`.
- **GPU check:** a second `navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })` reads `adapter.info` into `gpuInfo`. WebGL2 fallback, Intel, "AMD Radeon(TM) Graphics", "integrated", AMD APU architectures without an RX model, and software renderers show the red top-left badge and a console warning. The badge never blocks the game. `?webgl=1` forces WebGL2 to test it.
- **Placeholder scene:** 500 m sphere (#5e6b3a, roughness 0.9), warm low sun (#ffd9a8), hemisphere fill, screen-space sky gradient, no shadows.
- **Camera** (`src/render/camera.ts`): drag to orbit, wheel to zoom from 30 m to 3 km. It tilts towards the horizon when close and looks straight down when far. Near/far planes follow height and horizon distance.
- **400 stand-ins** (`src/render/standins.ts`): one `InstancedMesh` (1 draw call) of capsules 1.75 m x 0.5 m, 100 per tribe colour, in 4 villages. They wander at 1.4 m/s along great circles with eased turning, upright to local up, and steer home when more than 45 m out. They are graphics only. `?standins=N` changes the count; 0 hides them.
- **Speed overlay** (`src/ui/overlay.ts`, F3 or `?perf=1`): GPU, backend, canvas size, FPS, frame ms avg/worst, GPU ms (timestamp queries), draws and triangles, and the 9-part frame budget (16.6 ms). The DOM is built once and updated 4x per second. **Budget module** `src/ui/budget.ts`: `register` / `report` / `measure`. Units and "Game rules and interface" report now. The same numbers are on `window.__perf`.
- **Game rules** (`src/sim`): mulberry32 `Rng` (32-bit integer maths), `World` with tick counter and FNV-1a integer checksum, 10 Hz fixed clock with accumulator in `main.ts` (render alpha computed).
- **Tools:** `npm run perf` (5 s warm-up, 30 s record, 2560 x 1440, DPR 1, headed installed Chrome) → `docs/perf/step-NN.json` + table + big wrong-GPU warning. `npm run shots` → close/mid/planet/overlay PNGs.
- **Project files:** `CLAUDE.md`, `README.md`, this log, GitHub Pages workflow (`.github/workflows/deploy.yml`: test, build, deploy on push to `main`).

### Tests
`npm test`: **8 passed** (3 files): RNG golden values for seed 12345, `nextInt` range, two worlds with the same seed match checksums every tick for 1,000 ticks, different seeds diverge, and a purity scan of every `src/sim` file. The scan bans three, DOM, window, navigator, performance, Date, timers, Math.random, float trig and render/ui imports.

### Speed check — NOT from the speed-test PC
No Windows PC was connected to this session, so `npm run perf` ran in a Linux cloud container with **no GPU**. Chrome ran on SwiftShader (CPU software WebGPU on 4 cores), under a virtual display. The software path is only a test that everything works. **The numbers say nothing about the RTX.**

| | Cloud container (software) |
|---|---|
| GPU | google swiftshader (wrong-GPU warning fired, as it should) |
| Backend | WebGPU |
| Canvas | 2560 x 1440 |
| Stand-ins | 400 |
| Average FPS | 1.32 |
| 1% low FPS | 0.71 |
| Average / worst frame ms | 756 / 1400 |
| Average GPU ms | 673 (timestamp queries work) |
| Draw calls | 4 |
| Triangles | 139,009 |
| Units (CPU) | 0.13 ms of 3.0 |
| Game rules and interface (CPU) | under 1 ms of 1.0 on a starved CPU |

The scene is 4 draw calls, about 139k triangles, no shadows and no post-processing. That is tiny for an RTX 4070 Ti Super, which should hold 60 fps with a big margin, but this is **not yet measured**. Run `npm run perf` on the speed-test PC to confirm the hard rule. That run overwrites `docs/perf/step-00.json` with `"representative": true`.

### Screenshots (software renderer; colours and framing are right)
- `docs/shots/step-00/close.png` — 30 m, madder village up close
- `docs/shots/step-00/mid.png` — 400 m
- `docs/shots/step-00/planet.png` — whole planet
- `docs/shots/step-00/overlay.png` — 400 m with the speed overlay

### Notes for Elliott
- **Run on your PC:** `npm install`, then `npm run perf` and `npm run shots`. Chrome opens in a window. Leave it in front for the 35 s.
- **If you see the red badge or the big warning:** Windows Settings > System > Display > Graphics > Google Chrome > High performance, then restart Chrome.
- The planet reads olive under the warm sun and AgX. This is a placeholder; terrain and materials come in step 2.
- Stand-ins look tilted in `close.png` because the camera pitches down (perspective). They are upright to the local surface.
- No GPU machine: `SOFTWARE_GPU=1 xvfb-run -a npm run perf` works but is slow and not representative.
- First deploy: set **Settings > Pages > Source** to **GitHub Actions** once.
