import './ui/style.css';
import { World, TICK_MS, DEFAULT_SEED } from './sim';
import { createRenderer } from './render/gpu';
import { buildScene } from './render/scene';
import { GameCamera, type ViewSpec } from './render/camera';
import { settings, saveSettings } from './ui/settings';
import { StandIns } from './render/standins';
import { setVillages, villageCount, villageDir } from './render/villages';
import { setGroundHeight } from './render/planet';
import { HeightField, cubeToDir } from './render/terrainMath';
import { TerrainView } from './render/terrain';
import { budget } from './ui/budget';
import { PerfStats } from './ui/perfStats';
import { Overlay } from './ui/overlay';
import { showGpuBadge } from './ui/gpuBadge';

const MAX_TICKS_PER_FRAME = 5; // avoid a spiral of death after a long stall

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const standInCount = Math.max(0, Math.min(100000, Number(params.get('standins') ?? 400) | 0));
  const app = document.getElementById('app') as HTMLElement;

  const { renderer, gpuInfo } = await createRenderer(app);
  console.info('[gpu]', gpuInfo);
  showGpuBadge(gpuInfo);

  // Deterministic game rules on a fixed 10 Hz clock. The world generates the planet's height grid from the seed.
  const seedParam = params.get('seed');
  const world = new World(seedParam === null ? DEFAULT_SEED : Number(seedParam) | 0);
  const heightField = new HeightField(world.terrain);
  setGroundHeight((x, y, z) => heightField.groundDir(x, y, z));
  setVillages(world.terrain);

  const { scene, sea } = buildScene();
  const terrain = new TerrainView(world.terrain, heightField);
  scene.add(terrain.group);
  const edgeParam = params.get('edge');
  const cam = new GameCamera(renderer.domElement, edgeParam === null ? settings.edgeScroll : edgeParam !== '0');

  const standIns = standInCount > 0 ? new StandIns(standInCount, (x, y, z) => heightField.groundDir(x, y, z)) : null;
  if (standIns) scene.add(standIns.mesh);

  const stats = new PerfStats(gpuInfo);
  stats.standIns = standInCount;
  const overlay = new Overlay(stats, params.get('perf') === '1');

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    cam.setAspect(window.innerWidth / window.innerHeight);
    const pr = renderer.getPixelRatio();
    stats.resolution = `${Math.round(window.innerWidth * pr)} x ${Math.round(window.innerHeight * pr)}`;
  };
  window.addEventListener('resize', resize);
  resize();

  let accumulator = 0;
  let last = -1;

  // Hooks for tools/ (speed check and screenshots).
  const w = window as unknown as Record<string, unknown>;
  Object.defineProperty(w, '__perf', { get: () => ({ ...stats.snapshot(), gpuInfo, tick: world.tick, checksum: world.checksum() }) });
  w.__game = {
    setView: (v: ViewSpec) => cam.setView(v),
    setEdgeScroll: (on: boolean) => {
      settings.edgeScroll = cam.edgeScroll = on;
      saveSettings();
    },
    screenToGround: (x: number, y: number) => cam.screenToGround(x, y)?.toArray() ?? null,
    camera: () => ({ altitude: cam.rig.altitude, tilt: cam.rig.tiltDeg, eye: cam.rig.eye.toArray(), clearance: cam.rig.eyeClearance() }),
    setOverlay: (v: boolean) => overlay.setVisible(v),
    startRecording: () => stats.startRecording(),
    stopRecording: () => stats.stopRecording(),
    standInDir: (i: number) => standIns?.dirOf(i) ?? null,
    villages: Array.from({ length: villageCount() }, (_, i) => villageDir(i).toArray()),
    terrainPending: () => terrain.pending,
    /** Places for screenshots: highest peak and a cliff coast near village 0 (directions). */
    landmarks: () => findLandmarks(world, heightField),
    seed: world.seed,
    ready: true,
  };

  renderer.setAnimationLoop((time: number) => {
    const now = time;
    const dt = last < 0 ? 16.67 : now - last;
    last = now;
    const dts = Math.min(dt, 100) / 1000;

    const t0 = performance.now();
    accumulator += Math.min(dt, 250);
    let ticks = 0;
    while (accumulator >= TICK_MS && ticks < MAX_TICKS_PER_FRAME) {
      world.step();
      accumulator -= TICK_MS;
      ticks++;
    }
    if (ticks === MAX_TICKS_PER_FRAME) accumulator = 0;
    const alpha = accumulator / TICK_MS; // interpolation factor for rendering between ticks
    void alpha;
    budget.report('Game rules and interface', performance.now() - t0);

    if (standIns) budget.measure('Units', () => standIns.update(dts));
    budget.measure('Game rules and interface', () => cam.update(dts));
    budget.measure('Terrain', () => terrain.update(cam.camera));
    // The placeholder sea is a static sphere: no per-frame CPU work (its GPU cost is in the GPU total).
    budget.measure('Sea', () => {
      sea.visible = true;
    });

    renderer.render(scene, cam.camera);
    stats.terrainChunks = terrain.drawn;
    stats.terrainPending = terrain.pending;
    stats.drawCalls = renderer.info.render.drawCalls;
    stats.triangles = renderer.info.render.triangles;
    if (gpuInfo.timestamps) {
      renderer.resolveTimestampsAsync('render').then((ms) => {
        if (typeof ms === 'number' && ms > 0) stats.gpuMs = ms;
      });
    }

    stats.frame(now, dt);
    budget.measure('Game rules and interface', () => overlay.update(now));
    budget.endFrame();
  });
}

/** Tool-only: finds a snowy peak and a cliff coast near village 0, as unit directions. */
function findLandmarks(world: World, hf: HeightField): { peak: number[]; cliff: number[]; cliffSea: number[]; village0Sea: number[] } {
  const info = world.terrain.info();
  const d = [0, 0, 0];
  cubeToDir(info.highest.face, info.highest.i, info.highest.j, d);
  const peak = [...d];
  // Cliff: the steepest drop into the sea within 400 m of village 0; also the sea direction from village 0.
  const v0 = villageDir(0);
  let best = 0;
  let cliff = v0.toArray() as number[];
  let cliffSea = cliff;
  let sx = 0, sy = 0, sz = 0;
  const v = world.terrain.villages[0];
  for (let dj = -140; dj <= 140; dj += 2) {
    for (let di = -140; di <= 140; di += 2) {
      const s = v.i + di;
      const t = v.j + dj;
      if (s < 1 || t < 1 || s > 255 || t > 255) continue;
      cubeToDir(v.face, s, t, d);
      const h = hf.smooth(v.face, s, t);
      if (h < 0 && di * di + dj * dj < 50 * 50) {
        sx += d[0] - v0.x;
        sy += d[1] - v0.y;
        sz += d[2] - v0.z;
      }
      const drop = h - Math.min(hf.smooth(v.face, s + 2, t), hf.smooth(v.face, s - 2, t), hf.smooth(v.face, s, t + 2), hf.smooth(v.face, s, t - 2));
      if (h > 6 && drop > best && di * di + dj * dj > 30 * 30) {
        best = drop;
        cliff = [...d];
        // Direction of the sea below it.
        const lo = [[2, 0], [-2, 0], [0, 2], [0, -2]].reduce((a, b) => (hf.smooth(v.face, s + b[0], t + b[1]) < hf.smooth(v.face, s + a[0], t + a[1]) ? b : a));
        cubeToDir(v.face, s + lo[0] * 4, t + lo[1] * 4, d);
        cliffSea = [...d];
      }
    }
  }
  return { peak, cliff, cliffSea, village0Sea: [v0.x + sx, v0.y + sy, v0.z + sz] };
}

boot().catch((err) => {
  console.error(err);
  const el = document.createElement('pre');
  el.style.cssText = 'color:#fff;background:#600;padding:12px;position:fixed;top:0;left:0;right:0;margin:0;white-space:pre-wrap';
  el.textContent = `Spiritlands failed to start:\n${err instanceof Error ? err.stack ?? err.message : String(err)}`;
  document.body.appendChild(el);
});
