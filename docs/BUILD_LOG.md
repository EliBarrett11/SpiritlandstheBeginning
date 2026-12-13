# Build log

Newest entry at the top.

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
