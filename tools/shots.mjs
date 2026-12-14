// npm run shots: close / mid / coast / mountain / planet / overlay PNGs at 2560 x 1440, 10 m ground close-ups, sea views,
// and sunset / noon / night / day-night-line views.
// ONLY=close,ground-beach limits the run to some shots (handy while tuning).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-00';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;
  const { page, errors } = await openGame(browser, 'perf=0&standins=400');
  const village = await page.evaluate(() => window.__game.villages[0]);
  const lm = await page.evaluate(() => window.__game.landmarks());
  const spots = await page.evaluate(() => window.__game.groundSpots());
  console.log('Ground spots:', JSON.stringify(spots));

  // Views: dir = surface direction, altitude in metres (clamped to the camera's zoom range),
  // heading in degrees clockwise from north, or toward = a direction to face.
  const shots = [
    // Closest zoom in village 0, centred on a red stand-in, facing the sea.
    { file: 'close.png', view: { dir: 'standin0', altitude: 0, toward: lm.village0Sea }, overlay: false },
    // Village 0's headland and coast from about 300 m.
    { file: 'mid.png', view: { dir: village, altitude: 300, toward: lm.village0Sea }, overlay: false },
    // A cliff coast close up, low angle: centred on the cliff, seen from the sea.
    { file: 'coast.png', view: { dir: lm.cliff, altitude: 18, toward: lm.cliff.map((c, k) => 2 * c - lm.cliffSea[k]) }, overlay: false },
    // The highest (snowy) ridge from about 150 m.
    { file: 'mountain.png', view: { dir: lm.peak, altitude: 150, heading: 200 }, overlay: false },
    { file: 'planet.png', view: { dir: village, altitude: 1e9, heading: 0 }, overlay: false },
    { file: 'overlay.png', view: { dir: village, altitude: 300, toward: lm.village0Sea }, overlay: true },
    // Closest zoom (10 m) on each ground material.
    { file: 'ground-grass.png', view: { dir: spots.grass ?? village, altitude: 10, heading: 30 }, overlay: false },
    { file: 'ground-earth-village.png', view: { dir: village, altitude: 10, toward: lm.village0Sea }, overlay: false },
    { file: 'ground-beach.png', view: { dir: spots.sand ?? lm.village0Sea, altitude: 10, toward: lm.village0Sea }, overlay: false },
    { file: 'ground-rock-cliff.png', view: { dir: lm.cliff, altitude: 10, toward: lm.cliff.map((c, k) => 2 * c - lm.cliffSea[k]) }, overlay: false },
    { file: 'ground-forest-floor.png', view: { dir: spots.forest ?? village, altitude: 10, heading: 120 }, overlay: false },
    // Times of day (hours at home; the others use the default late afternoon).
    { file: 'sunset-close.png', view: { dir: 'standin0', altitude: 0, heading: 250 }, overlay: false, time: 17.7 },
    { file: 'sunset-mid.png', view: { dir: village, altitude: 300, heading: 250 }, overlay: false, time: 17.7 },
    { file: 'noon-mid.png', view: { dir: village, altitude: 300, toward: lm.village0Sea }, overlay: false, time: 12 },
    { file: 'night-mid.png', view: { dir: village, altitude: 300, toward: lm.village0Sea }, overlay: false, time: 22.5 },
    // From space with the day/night line across the planet.
    { file: 'planet-terminator.png', view: { dir: village, altitude: 1e9, heading: 0 }, overlay: false, time: 18.5 },
    // The sea (step 4): beach foam close up, surf on rock, turquoise shallows, the sun and moon paths, glint from space.
    { file: 'beach-close.png', view: { dir: spots.sand ?? lm.village0Sea, altitude: 12, toward: lm.village0Sea }, overlay: false },
    { file: 'cliff-surf.png', view: { dir: lm.cliffSea, altitude: 40, toward: lm.cliff }, overlay: false },
    { file: 'shallows.png', view: { dir: spots.sand ?? lm.village0Sea, altitude: 60, toward: lm.village0Sea }, overlay: false },
    { file: 'sunset-sea.png', view: { dir: lm.cliffSea, altitude: 30, heading: 250 }, overlay: false, time: 17.5 },
    { file: 'night-sea.png', view: { dir: lm.cliffSea, altitude: 30, heading: 340 }, overlay: false, time: 21 },
    { file: 'planet-glint.png', view: { dir: village, altitude: 1e9, heading: 0 }, overlay: false, time: 13 },
  ].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.file.replace('.png', '')));
  await sleep(1500);
  for (const s of shots) {
    await page.evaluate(({ view, overlay, time }) => {
      window.__game.setTimeOfDay(time ?? 14.25);
      // 'standin0': centre on red stand-in 0 (its position right now) so people fill the close shot.
      if (view.dir === 'standin0') view = { ...view, dir: window.__game.standInDir(0) };
      window.__game.setView(view);
      window.__game.setOverlay(overlay);
    }, s);
    // Let the terrain chunks for this view finish building, then a few more frames.
    const t0 = Date.now();
    // Settled = nothing pending on 4 polls in a row (slow software GPUs draw ~1 frame a second).
    let calm = 0;
    while (Date.now() - t0 < 120000 && calm < 4) {
      await sleep(700);
      calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
    }
    // Exposure eases to the new time of day over about 2 s.
    await sleep(s.overlay ? 2500 : s.time !== undefined ? 3000 : 800);
    await page.screenshot({ path: `${dir}/${s.file}`, timeout: 120000 });
    const c = await page.evaluate(() => window.__game.camera());
    const p = await page.evaluate(() => window.__perf);
    console.log(
      `Saved ${dir}/${s.file}  (altitude ${c.altitude.toFixed(1)} m, tilt ${c.tilt.toFixed(1)} deg, eye clearance ${c.clearance.toFixed(1)} m, ` +
        `${p.drawCalls} draws, ${p.triangles} tris, ${p.terrainChunks} chunks, ${((Date.now() - t0) / 1000).toFixed(0)} s)`,
    );
  }
  const perf = await page.evaluate(() => window.__perf);
  console.log(`GPU: ${perf.gpu} (${perf.backend})`);
  if (launched.fallback) console.log('NOTE: software fallback browser; colours are right, but run `npm run shots` on the RTX PC for the real thing.');
  printWrongGpuWarning(perf);
  if (errors.length) console.log(`Console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
} finally {
  // A software GPU in the middle of a long frame can stall close(): give up after 20 s.
  await Promise.race([browser?.close(), sleep(20000)]);
  preview.kill();
}
// The browser may still be shutting down; the files are written.
process.exit(0);
