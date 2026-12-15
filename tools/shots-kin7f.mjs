// Step 7f shots (after `npm run build`; the compare comes from `ONLY=compare STEP=step-07f node tools/shots-kin.mjs`):
//   group-8.png             eight Kin of village 0 (four men, four women, their own outfits) in a row on open ground
//   closest-before-after.png the man's head and chest in the unit viewer, 7b2 (left) and 7f (right), same framing
// ONLY=group,closest runs a subset.
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const dir = 'docs/shots/step-07f';
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);

if (want('closest')) {
  // The front tile of each turnaround (660 px wide), its head and chest.
  const crop = { left: 130, top: 40, width: 400, height: 560 };
  const before = await sharp('docs/shots/step-07b2/turnaround-man.png').extract(crop).resize({ height: 1120 }).png().toBuffer();
  const after = await sharp(`${dir}/turnaround-man.png`).extract(crop).resize({ height: 1120 }).png().toBuffer();
  await sharp({ create: { width: 1600, height: 1120, channels: 3, background: '#000' } })
    .composite([{ input: before, left: 0, top: 0 }, { input: after, left: 800, top: 0 }])
    .png().toFile(`${dir}/closest-before-after.png`);
  console.log(`Saved ${dir}/closest-before-after.png (left 7b2, right 7f)`);
}

if (want('group')) {
  const preview = await startPreview();
  let browser;
  try {
    ({ browser } = await launchBrowser());
    const { page } = await openGame(browser, 'perf=0&standins=80&callers=4');
    await page.addStyleTag({ content: '.hut-panel, #overlay, .budget, .hut-help { display: none !important; }' });
    await page.evaluate(() => window.__game.setTimeOfDay(15.5));
    await sleep(6000);
    const ids = await page.evaluate(() => {
      const g = window.__game, v0 = g.villages[0];
      const us = g.kin.units().map((u) => {
        const n = Math.hypot(...u.p);
        return { id: u.id, d: Math.hypot(...u.p.map((x, k) => x / n - v0[k])), man: g.kin.isMan(u.id) };
      }).sort((a, b) => a.d - b.d);
      const men = us.filter((u) => u.man).slice(0, 4), women = us.filter((u) => !u.man).slice(0, 4);
      const ids = men.flatMap((m, k) => [m.id, women[k].id]);
      g.kin.issue({ kind: 'wander', ids, on: false });
      // A row 1.1 m apart, 16 m out from the village centre.
      const v = v0, S = g.kin.sphereUnits, R = 200;
      const t = [v[1], -v[0], 0], tn = Math.hypot(...t), e = t.map((x) => x / tn);
      const f = [v[1] * e[2] - v[2] * e[1], v[2] * e[0] - v[0] * e[2], v[0] * e[1] - v[1] * e[0]];
      ids.forEach((id, k) => {
        const p = v.map((x, j) => x * R + f[j] * 16 + e[j] * (k - 3.5) * 1.1);
        const n = Math.hypot(...p);
        g.kin.issue({ kind: 'moveUnits', ids: [id], target: p.map((x) => Math.round((x / n) * S)) });
      });
      return ids;
    });
    await sleep(16000);
    // The camera 7 m in front of the row's middle, at chest height.
    await page.evaluate((ids) => {
      const g = window.__game;
      const a = g.kin.person(ids[3]), b = g.kin.person(ids[4]);
      const mid = a.feet.map((x, k) => (x + b.feet[k]) / 2), d = a.dir;
      // The row runs a -> b; the camera stands off to the side the people face (their heading on average).
      const hd = ids.map((id) => g.kin.person(id).head).reduce((s, h) => s.map((x, k) => x + h[k]), [0, 0, 0]);
      const run = b.feet.map((x, k) => x - a.feet[k]);
      let side = [d[1] * run[2] - d[2] * run[1], d[2] * run[0] - d[0] * run[2], d[0] * run[1] - d[1] * run[0]];
      const sn = Math.hypot(...side);
      side = side.map((x) => x / sn);
      if (side[0] * hd[0] + side[1] * hd[1] + side[2] * hd[2] < 0) side = side.map((x) => -x);
      const pos = mid.map((x, k) => x + side[k] * 7 + d[k] * 1.6);
      g.caller.lookFrom({ pos, target: mid.map((x, k) => x + d[k] * 0.95), up: d });
    }, ids);
    await sleep(2500);
    await page.screenshot({ path: `${dir}/group-8.png` });
    console.log(`Saved ${dir}/group-8.png`);
  } finally {
    await browser?.close();
    preview.kill();
  }
}
