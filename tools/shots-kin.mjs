// npm run shots:kin (step 7b): the Kin. In the unit viewer (?view=unit): a turnaround of a man and a woman, compare.png
// beside the look target (docs/reference/r4/r4-1_kin_man.png, r4-1_kin_woman.png), standing on a slope with the
// foot IK on and off, and the four detail levels side by side. In the game: a walking group close up, the 400 Kin at
// mid zoom, a group carrying logs, golden hour and night; and two ~10 s videos (a group walking past at the closest
// zoom, and the crowd from mid zoom down to close). Run after `npm run build` (npm run shots:kin does both).
// ONLY=turnaround,compare,slope,lods,group,crowd,carry,golden,night,video runs a subset.
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-07b';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const GOLDEN = 17.3;
const W = 2560, H = 1440;

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};
const hidePanels = (page) => page.addStyleTag({ content: '.hut-panel, #overlay, .budget { display: none !important; }' });

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;

  // ---- The unit viewer ----
  if (want('turnaround') || want('compare') || want('slope') || want('lods')) {
    const { page, errors } = await openGame(browser, 'view=unit&perf=0');
    await hidePanels(page);
    await page.evaluate((h) => window.__game.kin.view({ hour: h }), GOLDEN);
    await settle(page, 1500);
    const view = async (v, wait = 900) => {
      await page.evaluate((v) => window.__game.kin.view(v), v);
      await sleep(wait);
    };
    // A full-height person, centred: crop the middle of the frame.
    const crop = { left: Math.round(W / 2 - 330), top: 40, width: 660, height: H - 80 };
    const grab = async (v) => {
      await view(v);
      return sharp(await page.screenshot()).extract(crop).png().toBuffer();
    };
    const people = [
      ['man', { body: 0, skin: 1.5, hair: 2, hairTone: 1, beard: 1 }],
      ['woman', { body: 4, skin: 2.2, hair: 1, hairTone: 0, beard: 0 }],
    ];
    const BASE = { clip: 0, speed: 0, carry: 0, ik: 1, lod: 1, facing: 0, dist: 4.4, height: 1.0, spot: 0, tribe: 0 };
    const fronts = {};
    if (want('turnaround') || want('compare')) {
      for (const [name, look] of people) {
        const tiles = [];
        for (const yaw of [0, 45, 90, 180, 270]) tiles.push(await grab({ ...BASE, ...look, yaw }));
        fronts[name] = tiles;
        await sharp({ create: { width: crop.width * tiles.length, height: crop.height, channels: 3, background: '#000' } })
          .composite(tiles.map((t, i) => ({ input: t, left: i * crop.width, top: 0 })))
          .png().toFile(`${dir}/turnaround-${name}.png`);
        console.log(`Saved ${dir}/turnaround-${name}.png`);
      }
    }
    if (want('compare')) {
      // Each look target beside our front and three-quarter views, all at the same height.
      const rows = [];
      for (const [name] of people) {
        const ref = await sharp(`docs/reference/r4/r4-1_kin_${name}.png`).resize({ height: crop.height }).png().toBuffer();
        const rw = (await sharp(ref).metadata()).width;
        const tiles = [ref, fronts[name][0], fronts[name][1]];
        const widths = [rw, crop.width, crop.width];
        let x = 0;
        rows.push(await sharp({ create: { width: widths.reduce((a, b) => a + b), height: crop.height, channels: 3, background: '#000' } })
          .composite(tiles.map((t, i) => { const o = { input: t, left: x, top: 0 }; x += widths[i]; return o; }))
          .png().toBuffer());
      }
      const ws = await Promise.all(rows.map(async (r) => (await sharp(r).metadata()).width));
      await sharp({ create: { width: Math.max(...ws), height: crop.height * rows.length, channels: 3, background: '#000' } })
        .composite(rows.map((r, i) => ({ input: r, left: 0, top: i * crop.height })))
        .png().toBuffer()
        .then((b) => sharp(b).resize({ height: 1440 }).png().toFile(`${dir}/compare.png`));
      console.log(`Saved ${dir}/compare.png`);
    }
    if (want('slope')) {
      // Standing side-on across the slope's fall line, IK off then on; a wider frame so both feet and the ground show.
      const tiles = [];
      for (const ik of [0, 1]) {
        // Grass off for this shot only (it hides the feet).
        await page.evaluate(() => window.__game.setEffects({ grass: false, plants: false }));
        await view({ ...BASE, ...people[0][1], spot: 1, facing: 0, yaw: 90, dist: 4.2, height: 0.9, ik }, 1500);
        tiles.push(await sharp(await page.screenshot()).extract({ left: W / 2 - 500, top: 100, width: 1000, height: 1300 }).png().toBuffer());
      }
      await sharp({ create: { width: 2000, height: 1300, channels: 3, background: '#000' } })
        .composite(tiles.map((t, i) => ({ input: t, left: i * 1000, top: 0 })))
        .png().toFile(`${dir}/slope-ik-off-on.png`);
      await page.evaluate(() => window.__game.setEffects({ grass: true, plants: true }));
      console.log(`Saved ${dir}/slope-ik-off-on.png (left: IK off, right: IK on)`);
    }
    if (want('lods')) {
      // Close (with IK), close crowd, mid, far, and the far stand-in, seen from the same 3 m.
      const tiles = [];
      for (const lod of [0, 1, 2, 3, 4]) tiles.push(await grab({ ...BASE, ...people[0][1], yaw: 30, lod }));
      await sharp({ create: { width: crop.width * tiles.length, height: crop.height, channels: 3, background: '#000' } })
        .composite(tiles.map((t, i) => ({ input: t, left: i * crop.width, top: 0 })))
        .png().toFile(`${dir}/detail-levels.png`);
      console.log(`Saved ${dir}/detail-levels.png (auto, close, mid, far, stand-in)`);
    }
    if (errors.length) console.log('Viewer console:\n' + errors.slice(0, 10).join('\n'));
    await page.context().close();
  }

  // ---- The game: 400 Kin wandering round village 0 ----
  const gameShots = ['group', 'crowd', 'carry', 'golden', 'night', 'video'].filter(want);
  if (gameShots.length) {
    const video = want('video');
    const { page, errors } = await openGame(browser, 'perf=0&standins=400');
    await hidePanels(page);
    await settle(page, 3000);
    // A group of 12 Kin near the first one: send them 25 m across the village, camera at the closest zoom on them.
    const group = async ({ carry = false, run = false, hour = GOLDEN } = {}) => {
      return page.evaluate(({ carry, run, hour }) => {
        const g = window.__game, k = g.kin;
        g.setTimeOfDay(hour);
        const list = k.list();
        const d0 = g.standInDir(0);
        const near = list.map((u, i) => ({ id: u.id, i, d: g.standInDir(i) }))
          .sort((a, b) => (b.d[0] * d0[0] + b.d[1] * d0[1] + b.d[2] * d0[2]) - (a.d[0] * d0[0] + a.d[1] * d0[1] + a.d[2] * d0[2]))
          .slice(0, 12);
        const ids = near.map((u) => u.id);
        // Send them ~30 m on, towards the village centre (on land).
        const v0 = g.villages[0];
        const t = d0.map((c, i) => c + (v0[i] - c) * 0.6);
        const n = Math.hypot(...t);
        const U = k.sphereUnits;
        k.issue({ kind: 'wander', ids, on: false });
        const carrying = list.filter((u) => ids.includes(u.id) && u.carrying).length > 0;
        if (carry !== carrying) k.issue({ kind: 'toggleCarry', ids });
        const running = list.filter((u) => ids.includes(u.id) && u.running).length > 0;
        if (run !== running) k.issue({ kind: 'toggleRun', ids });
        k.issue({ kind: 'moveUnits', ids, target: t.map((c) => Math.round((c / n) * U)) });
        k.select([]);
        return { ids, idx: near.map((u) => u.i), from: d0, to: t.map((c) => c / n) };
      }, { carry, run, hour });
    };
    // Camera at the closest zoom, a little ahead of the group (where it is now) on its path, looking back at it.
    const watch = async (g, ahead = 0.35, altitude = 0) => {
      await sleep(2500);
      return page.evaluate(({ g, ahead, altitude }) => {
        const gm = window.__game;
        const c = [0, 0, 0];
        for (const i of g.idx) gm.standInDir(i).forEach((x, k) => (c[k] += x));
        const n = Math.hypot(...c);
        const now = c.map((x) => x / n);
        const at = now.map((x, i) => x + (g.to[i] - x) * ahead);
        gm.setView({ dir: at, altitude, toward: now.map((x, i) => 2 * x - g.to[i]) });
      }, { g, ahead, altitude });
    };
    const shot = async (name) => {
      await page.screenshot({ path: `${dir}/${name}.png` });
      const s = await page.evaluate(() => window.__game.kin.stats());
      console.log(`Saved ${dir}/${name}.png  (close ${s.posed} IK + ${s.close}, mid ${s.mid}, far ${s.far}, stand-ins ${s.standIns})`);
    };
    if (want('group')) {
      const g = await group();
      await watch(g, 0.2);
      await settle(page, 1500);
      await shot('walking-group-close');
    }
    if (want('carry')) {
      const g = await group({ carry: true });
      await watch(g, 0.2);
      await settle(page, 1500);
      await shot('carry-group');
      await page.evaluate((ids) => window.__game.kin.issue({ kind: 'toggleCarry', ids }), g.ids);
    }
    if (want('crowd')) {
      await page.evaluate((h) => { const g = window.__game; g.setTimeOfDay(h); g.setView({ dir: g.villages[0], altitude: 70, heading: 250 }); }, GOLDEN);
      await settle(page, 2500);
      await shot('crowd-400-mid');
    }
    if (want('golden')) {
      await page.evaluate((h) => { const g = window.__game; g.setTimeOfDay(h); g.setView({ dir: g.standInDir(3), altitude: 0, heading: 250 }); }, 17.6);
      await settle(page, 2500);
      await shot('golden-hour-close');
    }
    if (want('night')) {
      await page.evaluate(() => { const g = window.__game; g.setTimeOfDay(22.5); g.setView({ dir: g.standInDir(3), altitude: 0, heading: 250 }); });
      await settle(page, 2500);
      await shot('night-close');
    }
    if (video) {
      // Two ~10 s clips with Playwright's screencast (1280 x 720 webm): a group walking past at the closest zoom, and the
      // crowd from mid zoom easing down to the closest zoom.
      const g = await group();
      await watch(g, 0.45);
      await settle(page, 300);
      await page.screencast.start({ path: `${dir}/video-group-walking.webm`, size: { width: 1280, height: 720 }, fps: 30 });
      await sleep(10000);
      await page.screencast.stop();
      console.log(`Saved ${dir}/video-group-walking.webm`);
      await page.evaluate(() => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 90, heading: 250 }); });
      await settle(page, 1500);
      await page.screencast.start({ path: `${dir}/video-crowd-zoom.webm`, size: { width: 1280, height: 720 }, fps: 30 });
      await sleep(1000);
      await page.evaluate(() => window.__game.zoomTo(0));
      await sleep(9000);
      await page.screencast.stop();
      console.log(`Saved ${dir}/video-crowd-zoom.webm`);
    }
    if (errors.length) console.log('Game console:\n' + errors.slice(0, 10).join('\n'));
    await page.context().close();
  }
} finally {
  if (browser) await browser.close();
  preview.kill();
}
