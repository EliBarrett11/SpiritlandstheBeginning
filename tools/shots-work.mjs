// npm run shots:work (step 7c): the Kin at work and in trouble, in the game. Each scene a still (2560 x 1440) and a
// ~10 s video (1280 x 720): chopping close up, a building crew on a Hut, a prayer group, a dance at night, a club
// fight (two pairs and one on a dummy), a blast with ragdolls, wading a ford, a beach blast into deep water (they
// drown), and 400 Kin at mid zoom doing mixed work. ONLY=chop,build,pray,dance,fight,blast,ford,beach,mixed runs a subset.
// Run after `npm run build`.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-07c';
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

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;
  const scenes = ['chop', 'build', 'pray', 'dance', 'fight', 'blast', 'ford', 'beach'].filter(want);
  if (scenes.length) {
    const { page, errors } = await openGame(browser, 'perf=0&standins=120&huts=60');
    await hidePanels(page);
    await page.evaluate(() => window.__game.setTimeOfDay(15.5));
    await settle(page, 3000);
    await sleep(8000);
    const shot = async (name) => {
      await page.screenshot({ path: `${dir}/${name}.png` });
      console.log(`Saved ${dir}/${name}.png`);
    };
    const rec = async (name, ms, during) => {
      await page.screencast.start({ path: `${dir}/${name}.webm`, size: { width: 1280, height: 720 }, fps: 30 });
      if (during) await during();
      else await sleep(ms);
      await page.screencast.stop();
      console.log(`Saved ${dir}/${name}.webm`);
    };
    const look = (d, heading = 70, altitude = 0) => page.evaluate(({ d, heading, altitude }) => window.__game.setView({ dir: d, altitude, heading }), { d, heading, altitude });
    // Kin not yet used, nearest a direction.
    const used = new Set();
    const nearest = (n, d) => page.evaluate(({ n, d, used }) => {
      const g = window.__game;
      return g.kin.list().map((u, i) => ({ id: u.id, i, s: g.standInDir(i) }))
        .filter((u) => !used.includes(u.id))
        .sort((a, b) => (b.s[0] * d[0] + b.s[1] * d[1] + b.s[2] * d[2]) - (a.s[0] * d[0] + a.s[1] * d[1] + a.s[2] * d[2]))
        .slice(0, n).map((u) => u.id);
    }, { n, d, used: [...used] });
    const centreOf = (ids) => page.evaluate((ids) => {
      const g = window.__game, list = g.kin.list();
      const c = [0, 0, 0];
      list.forEach((u, i) => ids.includes(u.id) && g.standInDir(i).forEach((x, k) => (c[k] += x)));
      const n = Math.hypot(...c);
      return c.map((x) => x / n);
    }, ids);
    const act = async (ids, key) => {
      ids.forEach((id) => used.add(id));
      await page.evaluate(({ ids, key }) => {
        const k = window.__game.kin;
        k.select(ids);
        k.actKey(key);
        k.select([]);
      }, { ids, key });
    };
    const moveTo = (ids, d) => page.evaluate(({ ids, d }) => {
      const k = window.__game.kin;
      k.issue({ kind: 'moveUnits', ids, target: d.map((c) => Math.round(c * k.sphereUnits)) });
    }, { ids, d });
    const village = await page.evaluate(() => window.__game.villages[0]);
    // Off along a tangent by m metres (bearing 0 / 90 / ...).
    const offset = (d, m, bearing) => {
      const ax = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const e1 = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
      const l1 = Math.hypot(...e1);
      const t1 = e1.map((x) => x / l1);
      const t2 = [d[1] * t1[2] - d[2] * t1[1], d[2] * t1[0] - d[0] * t1[2], d[0] * t1[1] - d[1] * t1[0]];
      const b = (bearing * Math.PI) / 180;
      const v = d.map((x, k) => x + ((t1[k] * Math.cos(b) + t2[k] * Math.sin(b)) * m) / 200);
      const n = Math.hypot(...v);
      return v.map((x) => x / n);
    };

    if (want('chop')) {
      const ids = await nearest(3, offset(village, 25, 40));
      await act(ids, 'Digit1');
      await sleep(25000);
      await look(await centreOf(ids), 100);
      await settle(page, 2500);
      await shot('chop-close');
      await rec('video-chop', 10000);
    }
    if (want('build')) {
      const ids = await nearest(5, village);
      await act(ids, 'Digit2');
      await sleep(25000);
      await look(await centreOf(ids), 160, 3);
      await settle(page, 2500);
      await shot('build-crew');
      await rec('video-build', 12000);
    }
    if (want('pray')) {
      const ids = await nearest(8, village);
      await act(ids, 'Digit4');
      await sleep(25000);
      await look(await centreOf(ids), 20, 2);
      await settle(page, 2500);
      await rec('video-pray', 10000);
      await shot('pray-group');
    }
    if (want('fight')) {
      const ids = await nearest(5, offset(village, 20, 200));
      await act(ids, 'Digit7');
      await sleep(20000);
      await look(await centreOf(ids), 120, 1);
      await settle(page, 2500);
      await shot('club-fight');
      await rec('video-club-fight', 10000);
    }
    if (want('dance')) {
      await page.evaluate(() => window.__game.setTimeOfDay(21.6));
      const ids = await nearest(8, offset(village, 18, 300));
      await act(ids, 'Digit5');
      await sleep(22000);
      await look(await centreOf(ids), 60, 2);
      await settle(page, 2500);
      await shot('dance-night');
      await rec('video-dance-night', 10000);
      await page.evaluate(() => window.__game.setTimeOfDay(15.5));
    }
    if (want('blast')) {
      // Ten Kin gathered on a spot, then a blast among them.
      const spot = offset(village, 12, 120);
      const ids = await nearest(10, spot);
      ids.forEach((id) => used.add(id));
      await moveTo(ids, spot);
      await sleep(18000);
      const c = await centreOf(ids);
      await look(c, 70, 4);
      await settle(page, 2000);
      await rec('video-blast-ragdolls', 0, async () => {
        await sleep(1000);
        await page.evaluate((c) => window.__game.kin.blastAt(c[0] * 200, c[1] * 200, c[2] * 200), offset(c, 1.6, 0));
        await sleep(1700);
        await shot('blast-ragdolls');
        await sleep(9000);
      });
    }
    // Shallow and deep water near the village (the drawn ground; the rules' deep is 0.9 m).
    const water = await page.evaluate((vs) => { let ford = null, beach = null; for (const v of vs) { const r = ((v) => {
      const g = window.__game;
      const off = (d, m, bearing) => {
        const ax = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const e1 = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
        const l1 = Math.hypot(...e1);
        const t1 = e1.map((x) => x / l1);
        const t2 = [d[1] * t1[2] - d[2] * t1[1], d[2] * t1[0] - d[0] * t1[2], d[0] * t1[1] - d[1] * t1[0]];
        const b = (bearing * Math.PI) / 180;
        const w = d.map((x, k) => x + ((t1[k] * Math.cos(b) + t2[k] * Math.sin(b)) * m) / 200);
        const n = Math.hypot(...w);
        return w.map((x) => x / n);
      };
      const h = (d) => g.kin.groundAt(d[0], d[1], d[2]);
      let ford = null, beach = null;
      for (let m = 10; m <= 120 && !(ford && beach); m += 2)
        for (let a = 0; a < 360; a += 4) {
          const p = off(v, m, a);
          const hp = h(p);
          if (!ford && hp < -0.35 && hp > -0.7) {
            // Land 8 m back towards the village.
            const back = off(v, m - 8, a);
            if (h(back) > 0.3 && h(back) < 2 && h(off(v, m - 4, a)) < 1) ford = { wet: p, dry: back };
          }
          if (!beach && hp > 0.15 && hp < 0.6) {
            const sea = off(v, m + 4, a);
            if (h(sea) < -1.4) beach = { sand: p, sea, land: off(v, m - 5, a) };
          }
        }
      return { ford, beach };
    })(v); ford = ford ?? r.ford; beach = beach ?? r.beach; } return { ford, beach }; }, await page.evaluate(() => window.__game.villages));
    if (want('ford')) {
      if (!water.ford) console.log('  no ford found near village 0');
      else {
        const ids = await nearest(5, water.ford.dry);
        ids.forEach((id) => used.add(id));
        await moveTo(ids, water.ford.dry);
        await sleep(20000);
        console.log('  ford ground (m): wet', await page.evaluate((d) => window.__game.kin.groundAt(...d), water.ford.wet), 'dry', await page.evaluate((d) => window.__game.kin.groundAt(...d), water.ford.dry));
        await page.evaluate(() => window.__game.setEffects({ trees: false }));
        await look(water.ford.wet, 90, 10);
        await settle(page, 2000);
        await rec('video-wading', 0, async () => {
          await moveTo(ids, water.ford.wet);
          await sleep(6000);
          await shot('wading');
          await sleep(5000);
        });
      }
    }
    if (want('beach')) {
      if (!water.beach) console.log('  no beach with deep water found near village 0');
      else {
        const ids = await nearest(6, water.beach.sand);
        ids.forEach((id) => used.add(id));
        await moveTo(ids, water.beach.sand);
        await sleep(22000);
        await look(water.beach.sand, 90, 3);
        await settle(page, 2000);
        await rec('video-beach-drowning', 0, async () => {
          await sleep(1000);
          // A blast on the landward side throws them out to sea.
          const b = water.beach;
          const c = b.sand.map((x, k) => x + (b.land[k] - x) * 0.45);
          await page.evaluate((c) => window.__game.kin.blastAt(c[0] * 200, c[1] * 200, c[2] * 200), c);
          await sleep(1300);
          await shot('beach-drowning');
          await sleep(8000);
        });
        console.log('  left after the beach blast:', await page.evaluate((ids) => window.__game.kin.list().filter((u) => ids.includes(u.id)).length, ids), 'of', ids.length);
      }
    }
    if (errors.length) console.log('Console:\n' + errors.slice(0, 10).join('\n'));
    await page.context().close();
  }
  if (want('mixed')) {
    const { page, errors } = await openGame(browser, 'perf=0&standins=400&huts=60');
    await hidePanels(page);
    await page.evaluate(() => window.__game.setTimeOfDay(15.5));
    await settle(page, 3000);
    await sleep(5000);
    await page.evaluate(() => {
      const g = window.__game, k = g.kin, v0 = g.villages[0];
      const list = k.list().map((u, i) => ({ id: u.id, d: g.standInDir(i) }));
      list.sort((a, b) => (b.d[0] * v0[0] + b.d[1] * v0[1] + b.d[2] * v0[2]) - (a.d[0] * v0[0] + a.d[1] * v0[1] + a.d[2] * v0[2]));
      const keys = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit7', 'Digit1', 'Digit2', 'Digit3', 'Digit5', 'Digit7'];
      keys.forEach((key, n) => {
        k.select(list.slice(40 + n * 25, 65 + n * 25).map((u) => u.id));
        k.actKey(key);
      });
      k.select([]);
    });
    await sleep(25000);
    await page.evaluate(() => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 70, heading: 250 }); });
    await settle(page, 2500);
    await page.screenshot({ path: `${dir}/mixed-400-mid.png` });
    console.log(`Saved ${dir}/mixed-400-mid.png`);
    await page.screencast.start({ path: `${dir}/video-mixed-400.webm`, size: { width: 1280, height: 720 }, fps: 30 });
    await sleep(2000);
    await page.evaluate(() => window.__game.zoomTo(14));
    await sleep(8000);
    await page.screencast.stop();
    console.log(`Saved ${dir}/video-mixed-400.webm`);
    if (errors.length) console.log('Console:\n' + errors.slice(0, 10).join('\n'));
    await page.context().close();
  }
} finally {
  if (browser) await browser.close();
  preview.kill();
}
