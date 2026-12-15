// npm run shots:caller (step 7d): the Spiritcaller. Stills (2560 x 1440 crops) and ~10 s videos (1280 x 720):
//   compare.png  her turnaround (front, three-quarter, side, back) beside the r4-2 reference
//   masks.png    the four masks worn (front and three-quarter) under the r5 references
//   tribes.png   four Spiritcallers side by side, one per tribe
//   video-walk   a close walk; video-cast-small-day / -night, video-cast-big-day / -night; video-appear (+ appear.png)
// ONLY=compare,masks,tribes,walk,cast,appear runs a subset. Run after `npm run build`.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const STEP = process.env.STEP || 'step-07d';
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
const hidePanels = (page) => page.addStyleTag({ content: '.hut-panel, #overlay, .budget, .hut-help { display: none !important; }' });

/** Side by side (and rows): images cropped and scaled to one cell size, with an optional label strip. */
async function montage(out, rows, cw, ch) {
  const tiles = [];
  for (const [r, row] of rows.entries())
    for (const [c, cell] of row.entries()) {
      let img = sharp(cell.file);
      if (cell.crop) img = img.extract(cell.crop);
      tiles.push({ input: await img.resize(cw, ch, { fit: 'contain', background: '#111' }).toBuffer(), left: c * cw, top: r * ch });
    }
  const cols = Math.max(...rows.map((r) => r.length));
  await sharp({ create: { width: cols * cw, height: rows.length * ch, channels: 3, background: '#111' } }).composite(tiles).png().toFile(out);
  console.log(`Saved ${out}`);
}

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const { page, errors } = await openGame(browser, 'perf=0&standins=40&callers=4');
  await hidePanels(page);
  await page.evaluate(() => window.__game.setTimeOfDay(15.5));
  await settle(page, 2000);
  // The Spiritcallers at village 0, nearest first (three more join her for the tribes shot).
  const nearest = () => page.evaluate(() => {
    const g = window.__game, v0 = g.villages[0];
    const near = g.caller.list().map((c) => ({ c, d: Math.hypot(...c.p.map((x, k) => x / Math.hypot(...c.p) - v0[k])) })).sort((a, b) => a.d - b.d).slice(0, 4);
    near.forEach((n, k) => g.caller.tribe(n.c.id, k));
    return near.map((n) => n.c.id);
  });
  const main = (await nearest())[0];
  // A camera relative to a Spiritcaller: turned yaw degrees round her from her front, dist metres, eye height h,
  // aimed at height aim.
  const frame = (id, yaw, dist, h, aim = 1.0) => page.evaluate(({ id, yaw, dist, h, aim }) => {
    const g = window.__game, inf = g.caller.info(id);
    const f = inf.feet, d = inf.dir, hd = inf.head;
    const left = [d[1] * hd[2] - d[2] * hd[1], d[2] * hd[0] - d[0] * hd[2], d[0] * hd[1] - d[1] * hd[0]];
    const a = (yaw * Math.PI) / 180;
    const pos = [0, 1, 2].map((k) => f[k] + d[k] * h + hd[k] * Math.cos(a) * dist + left[k] * Math.sin(a) * dist);
    g.caller.lookFrom({ pos, target: [0, 1, 2].map((k) => f[k] + d[k] * aim), up: d });
  }, { id, yaw, dist, h, aim });
  const free = () => page.evaluate(() => window.__game.caller.lookFrom(null));
  const shot = async (name) => {
    await page.screenshot({ path: `${dir}/${name}.png` });
    console.log(`Saved ${dir}/${name}.png`);
    return `${dir}/${name}.png`;
  };
  const rec = async (name, ms, during) => {
    await page.screencast.start({ path: `${dir}/${name}.webm`, size: { width: 1280, height: 720 }, fps: 30 });
    if (during) await during();
    else await sleep(ms);
    await page.screencast.stop();
    console.log(`Saved ${dir}/${name}.webm`);
  };
  // Her centre stays at the middle of the 2560 x 1440 frame: a portrait crop for montages.
  const portrait = { left: 780, top: 0, width: 1000, height: 1440 };

  if (want('compare')) {
    const files = [];
    for (const [k, yaw] of [0, 35, 90, 180].entries()) {
      await frame(main, yaw, 3.3, 1.1, 0.95);
      await sleep(1200);
      files.push(await shot(`turn-${k}`));
    }
    await montage(`${dir}/compare.png`, [[{ file: 'docs/reference/r4/r4-2_spiritcaller.png' }, ...files.map((file) => ({ file, crop: portrait }))]], 560, 800);
  }
  if (want('masks')) {
    const worn = [], side = [];
    for (let t = 0; t < 4; t++) {
      await page.evaluate(({ id, t }) => window.__game.caller.tribe(id, t), { id: main, t });
      await frame(main, 0, 0.95, 1.62, 1.6);
      await sleep(900);
      worn.push(await shot(`mask-${t}`));
      await frame(main, 50, 0.95, 1.7, 1.6);
      await sleep(900);
      side.push(await shot(`mask-${t}-side`));
    }
    await page.evaluate(({ id }) => window.__game.caller.tribe(id, 0), { id: main });
    const refs = ['r5-1_bison_mask', 'r5-2_heron_mask', 'r5-3_serpent_mask', 'r5-4_owl_mask'].map((n) => ({ file: `docs/reference/r5/${n}.png` }));
    const face = { left: 680, top: 0, width: 1200, height: 1200 };
    await montage(`${dir}/masks.png`, [refs, worn.map((file) => ({ file, crop: face })), side.map((file) => ({ file, crop: face }))], 600, 600);
  }
  if (want('tribes')) {
    await page.evaluate(() => window.__game.caller.spawnAt(0, 3));
    await sleep(1500);
    const ids = await nearest();
    // Gather the four in a row: send them to one spot (the rules space them out), then look at them from the front.
    const c = await page.evaluate((ids) => {
      const g = window.__game, inf = g.caller.info(ids[0]);
      const p = inf.feet.map((x, k) => x + inf.head[k] * 6);
      g.caller.move(ids, p[0], p[1], p[2]);
      return p;
    }, ids);
    await sleep(9000);
    await page.evaluate(({ ids, c }) => {
      const g = window.__game;
      const infos = ids.map((id) => g.caller.info(id));
      const ctr = [0, 1, 2].map((k) => infos.reduce((a, i) => a + i.feet[k], 0) / 4);
      const up = infos[0].dir, hd = [0, 1, 2].map((k) => infos.reduce((a, i) => a + i.head[k], 0));
      const n = Math.hypot(...hd);
      g.caller.lookFrom({ pos: [0, 1, 2].map((k) => ctr[k] + (hd[k] / n) * 6.5 + up[k] * 1.4), target: [0, 1, 2].map((k) => ctr[k] + up[k] * 0.95), up });
    }, { ids, c });
    await sleep(1500);
    await shot('tribes');
  }
  if (want('walk')) {
    await free();
    const target = await page.evaluate((id) => {
      const g = window.__game, inf = g.caller.info(id);
      const left = [inf.dir[1] * inf.head[2] - inf.dir[2] * inf.head[1], inf.dir[2] * inf.head[0] - inf.dir[0] * inf.head[2], inf.dir[0] * inf.head[1] - inf.dir[1] * inf.head[0]];
      const p = inf.feet.map((x, k) => x + left[k] * 14);
      g.caller.move([id], p[0], p[1], p[2]);
      return p;
    }, main);
    void target;
    await sleep(600);
    await rec('video-walk', 0, async () => {
      // Follow her from the side and front, 4 m away.
      const t0 = Date.now();
      while (Date.now() - t0 < 10000) {
        await frame(main, 35 + ((Date.now() - t0) / 10000) * 40, 3.8, 1.2, 0.95);
        await sleep(30);
      }
    });
    await frame(main, 35, 3.8, 1.2, 0.95);
    await sleep(300);
    await shot('walk');
  }
  if (want('cast')) {
    for (const [when, hour] of [['day', 15.5], ['night', 21.8]]) {
      await page.evaluate((h) => window.__game.setTimeOfDay(h), hour);
      for (const kind of ['small', 'big']) {
        await frame(main, 30, kind === 'big' ? 6 : 4.6, 1.5, 1.1);
        await sleep(1500);
        await rec(`video-cast-${kind}-${when}`, 0, async () => {
          const castOnce = () => page.evaluate(({ id, kind }) => {
            const g = window.__game, inf = g.caller.info(id);
            const t = inf.feet.map((x, k) => x + inf.head[k] * 5);
            g.caller.play(id, `cast-${kind}`, t[0], t[1], t[2]);
          }, { id: main, kind });
          await sleep(700);
          await castOnce();
          await sleep(kind === 'big' ? 1650 : 900);
          await shot(`cast-${kind}-${when}`);
          await sleep(kind === 'big' ? 3200 : 2200);
          await castOnce();
          await sleep(kind === 'big' ? 4400 : 5600);
        });
      }
    }
    await page.evaluate(() => window.__game.setTimeOfDay(15.5));
  }
  if (want('appear')) {
    await page.evaluate(() => window.__game.setTimeOfDay(19.2));
    await frame(main, 25, 5.5, 1.4, 1.0);
    await sleep(1500);
    await rec('video-appear', 0, async () => {
      await sleep(800);
      await page.evaluate((id) => window.__game.caller.play(id, 'appear'), main);
      await sleep(1700);
      await shot('appear');
      await sleep(6500);
    });
    await page.evaluate(() => window.__game.setTimeOfDay(15.5));
  }
  if (errors.length) console.log('Page errors:', errors.slice(0, 10));
} finally {
  await browser?.close();
  preview.kill();
}
