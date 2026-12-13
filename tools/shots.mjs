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

  const shots = [
    { file: 'close.png', view: { ...village, lat: village.lat - 0.004, altitude: 30 }, overlay: false },
    { file: 'mid.png', view: { ...village, lat: village.lat - 0.02, altitude: 400 }, overlay: false },
    { file: 'planet.png', view: { lat: 0.25, lon: 0.55, altitude: 1500 }, overlay: false },
    { file: 'overlay.png', view: { ...village, lat: village.lat - 0.02, altitude: 400 }, overlay: true },
  ];
  await sleep(1500);
  for (const s of shots) {
    await page.evaluate(({ view, overlay }) => {
      window.__game.setView(view);
      window.__game.setOverlay(overlay);
    }, s);
    await sleep(s.overlay ? 2500 : 800);
    await page.screenshot({ path: `${dir}/${s.file}` });
    console.log(`Saved ${dir}/${s.file}`);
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
