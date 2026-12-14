// npm run shots: close / mid / coast / mountain / planet / overlay PNGs at 2560 x 1440.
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
  ];
  await sleep(1500);
  for (const s of shots) {
    await page.evaluate(({ view, overlay }) => {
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
    await sleep(s.overlay ? 2500 : 800);
    await page.screenshot({ path: `${dir}/${s.file}` });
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
  await browser?.close();
  preview.kill();
}
