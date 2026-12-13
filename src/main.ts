import './ui/style.css';
import { World, TICK_MS } from './sim';
import { createRenderer } from './render/gpu';
import { buildScene } from './render/scene';
import { OrbitCamera } from './render/camera';
import { StandIns, VILLAGES } from './render/standins';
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

  const { scene } = buildScene();
  const orbit = new OrbitCamera(renderer.domElement);
  orbit.setView({ lat: VILLAGES[0].lat - 0.02, lon: VILLAGES[0].lon, altitude: 400 });

  const standIns = standInCount > 0 ? new StandIns(standInCount) : null;
  if (standIns) scene.add(standIns.mesh);

  const stats = new PerfStats(gpuInfo);
  stats.standIns = standInCount;
  const overlay = new Overlay(stats, params.get('perf') === '1');

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    orbit.setAspect(window.innerWidth / window.innerHeight);
    const pr = renderer.getPixelRatio();
    stats.resolution = `${Math.round(window.innerWidth * pr)} x ${Math.round(window.innerHeight * pr)}`;
  };
  window.addEventListener('resize', resize);
  resize();

  // Deterministic game rules on a fixed 10 Hz clock.
  const world = new World(Number(params.get('seed') ?? 1) | 0);
  let accumulator = 0;
  let last = -1;

  // Hooks for tools/ (speed check and screenshots).
  const w = window as unknown as Record<string, unknown>;
  Object.defineProperty(w, '__perf', { get: () => ({ ...stats.snapshot(), gpuInfo, tick: world.tick, checksum: world.checksum() }) });
  w.__game = {
    setView: (v: Parameters<OrbitCamera['setView']>[0]) => orbit.setView(v),
    setOverlay: (v: boolean) => overlay.setVisible(v),
    startRecording: () => stats.startRecording(),
    stopRecording: () => stats.stopRecording(),
    villages: VILLAGES,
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
    orbit.update(dts);

    renderer.render(scene, orbit.camera);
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

boot().catch((err) => {
  console.error(err);
  const el = document.createElement('pre');
  el.style.cssText = 'color:#fff;background:#600;padding:12px;position:fixed;top:0;left:0;right:0;margin:0;white-space:pre-wrap';
  el.textContent = `Spiritlands failed to start:\n${err instanceof Error ? err.stack ?? err.message : String(err)}`;
  document.body.appendChild(el);
});
