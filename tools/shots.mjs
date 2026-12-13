// npm run shots: close / mid / planet / overlay PNGs at 2560 x 1440.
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

  // Views: lat/lon in degrees (converted once to a surface direction), altitude in metres
  // (clamped to the camera's zoom range), heading in degrees clockwise from north.
  const shots = [
    { file: 'close.png', view: { dir: 'standin0', altitude: 0, heading: 20 }, overlay: false },
    { file: 'mid.png', view: { ...village, altitude: 300, heading: 0 }, overlay: false },
    { file: 'planet.png', view: { lat: 25, lon: 30, altitude: 1e9, heading: 0 }, overlay: false },
    { file: 'pole.png', view: { lat: 90, lon: 0, altitude: 0, heading: 0 }, overlay: false },
    { file: 'overlay.png', view: { ...village, altitude: 300, heading: 0 }, overlay: true },
  ];
  await sleep(1500);
  for (const s of shots) {
    await page.evaluate(({ view, overlay }) => {
      // 'standin0': centre on red stand-in 0 (its position right now) so people fill the close shot.
      if (view.dir === 'standin0') view = { ...view, dir: window.__game.standInDir(0) };
      window.__game.setView(view);
      window.__game.setOverlay(overlay);
    }, s);
    await sleep(s.overlay ? 2500 : 300);
    await page.screenshot({ path: `${dir}/${s.file}` });
    const c = await page.evaluate(() => window.__game.camera());
    console.log(`Saved ${dir}/${s.file}  (altitude ${c.altitude.toFixed(1)} m, tilt ${c.tilt.toFixed(1)} deg, eye clearance ${c.clearance.toFixed(1)} m)`);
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
