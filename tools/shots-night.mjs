// npm run shots:night (step 8): the firelit evening and night village. 400 Kin (100 per village), 60 Huts.
//   village-1630 / -1900 / -1945 / -2100 / -2330.png  the same village view through the evening
//   campfire-close-2100.png   the Campfire at the closest zoom at 21:00
//   spirit-circle-night.png   the Spirit Circle at night
//   planet-night.png          the planet at night from space
//   compare-night.png         r2-2 beside the in-game village at 21:00
//   video-evening-into-night.webm, video-campfire-close.webm, video-night-flight.webm (~15 s, 1280 x 720)
// ONLY=village,close,circle,planet,compare,videos runs a subset. Run after `npm run build`.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const STEP = process.env.STEP || 'step-08';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const { page, errors } = await openGame(browser, 'perf=0&standins=0&huts=60&time=16.5');
  await page.addStyleTag({ content: '.hut-panel, #overlay, .budget, .hut-help { display: none !important; }' });
  await page.evaluate(() => {
    const g = window.__game;
    for (let v = 0; v < 4; v++) g.huts.issue({ kind: 'spawnKin', village: v, count: 100, wander: true });
  });
  const site = (type) =>
    page.evaluate((t) => {
      const h = window.__game.huts.list().find((x) => x.type === t);
      return { dir: h.dir, fwd: h.fwd };
    }, type);
  const fire = await site(1);
  const circle = await site(2);
  // A point `m` metres from a site along its front (negative: behind), as a unit direction.
  const off = (s, m, side = 0) => {
    const R = 200;
    const r = [s.fwd[1] * s.dir[2] - s.fwd[2] * s.dir[1], s.fwd[2] * s.dir[0] - s.fwd[0] * s.dir[2], s.fwd[0] * s.dir[1] - s.fwd[1] * s.dir[0]];
    const p = s.dir.map((c, k) => c + (s.fwd[k] * m + r[k] * side) / R);
    const n = Math.hypot(...p);
    return p.map((v) => v / n);
  };
  const view = (v) => page.evaluate((x) => window.__game.setView(x), v);
  const clock = (h, rate = 0) => page.evaluate(({ h, rate }) => window.__game.setClock(h, rate), { h, rate });
  const shot = async (name) => {
    await page.screenshot({ path: `${dir}/${name}.png` });
    console.log(`Saved ${dir}/${name}.png`);
    return `${dir}/${name}.png`;
  };
  const rec = async (name, during) => {
    await page.screencast.start({ path: `${dir}/${name}.webm`, size: { width: 1280, height: 720 }, fps: 30 });
    await during();
    await page.screencast.stop();
    console.log(`Saved ${dir}/${name}.webm`);
  };
  // The village view: from beyond the Campfire's dance ground, looking back over it to the Huts and the Circle.
  const villageView = { dir: off(fire, 7, -2), toward: fire.dir, altitude: 13 };

  if (want('village') || want('compare')) {
    // The routine runs on the rules' clock: play it from 16:30 (people walk to the fire at dusk, home after 22:00).
    for (const [h, rate, wait] of [
      [16.5, 0, 6000],
      [19.0, 0, 9000],
      [19.75, 0, 20000],
      [21.0, 0, 20000],
    ]) {
      await clock(h, rate);
      await view(villageView);
      await settle(page, wait);
      await shot(`village-${String(Math.floor(h)).padStart(2, '0')}${String(Math.round((h % 1) * 60)).padStart(2, '0')}`);
    }
  }
  if (want('compare')) {
    const left = await sharp('docs/reference/r2/r2-2_night_village.png').resize(1280, 720, { fit: 'cover' }).toBuffer();
    const right = await sharp(`${dir}/village-2100.png`).resize(1280, 720, { fit: 'cover' }).toBuffer();
    await sharp({ create: { width: 2560, height: 720, channels: 3, background: '#000' } })
      .composite([{ input: left, left: 0, top: 0 }, { input: right, left: 1280, top: 0 }])
      .png()
      .toFile(`${dir}/compare-night.png`);
    console.log(`Saved ${dir}/compare-night.png`);
  }
  if (want('close')) {
    await clock(21.0);
    await view({ dir: off(fire, 3.5, 1), toward: fire.dir, altitude: 0 });
    await page.evaluate(() => window.__game.zoomTo(0));
    await settle(page, 6000);
    await shot('campfire-close-2100');
  }
  if (want('circle')) {
    await clock(21.5);
    await view({ dir: off(circle, 9), toward: circle.dir, altitude: 3 });
    await settle(page, 6000);
    await shot('spirit-circle-night');
  }
  if (want('planet')) {
    await clock(21.0);
    await view({ dir: fire.dir, altitude: 1200, heading: 0 });
    await settle(page, 6000);
    await shot('planet-night');
  }
  if (want('village')) {
    await clock(23.5);
    await view(villageView);
    await settle(page, 30000);
    await shot('village-2330');
  }
  if (want('videos')) {
    // Evening into night in 15 s: 17:30 to 22:00 (the Y key does it in ~90 s; here faster, for a short clip).
    await clock(17.5);
    await view(villageView);
    await settle(page, 4000);
    await rec('video-evening-into-night', async () => {
      await clock(17.5, 108);
      await sleep(15000);
    });
    await clock(21.0);
    await view({ dir: off(fire, 5, 1.5), toward: fire.dir, altitude: 0 });
    await settle(page, 8000);
    await rec('video-campfire-close', async () => {
      await page.evaluate(() => window.__game.autopilot({ screensPerSecond: 0, turnPerSecond: 0.035 }));
      await sleep(5000);
      await page.keyboard.press('l'); // logs on the fire: it flares, then burns back down
      await sleep(10000);
      await page.evaluate(() => window.__game.autopilot(null));
    });
    await view({ dir: off(fire, 12), toward: fire.dir, altitude: 8 });
    await settle(page, 4000);
    await rec('video-night-flight', async () => {
      await page.evaluate(() => {
        window.__game.autopilot({ screensPerSecond: 0, turnPerSecond: 0.03 });
        window.__game.zoomTo(1500);
      });
      await sleep(8000);
      await page.evaluate(() => window.__game.zoomTo(10));
      await sleep(7000);
      await page.evaluate(() => window.__game.autopilot(null));
    });
  }
  if (errors.length) console.log(`Console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
} finally {
  await browser?.close();
  preview.kill();
}
