// npm run shots:13b (step 13b): the new Shade and Spiritcaller. Run after `npm run people`.
// ONLY=shade,disguise,spirit,staff,village runs a subset. Writes docs/shots/${STEP}/ (step-13b):
//  - close-shade.png: the Shade, man and woman, front and three-quarter (the unit viewer, the near detail);
//  - disguise.png: two disguised Shades as their own side sees them (left) and as the enemy sees them (right);
//  - spirit-tribes.png: the four tribes' Spiritcallers close up (Bison, Heron, Serpent, Owl);
//  - spirit-staff.png: a Spiritcaller with her staff in view (close on the stone), and casting (the stone brighter);
//  - village.png: a village at game zoom: the Spiritcaller stands out among her Kin.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import sharp from 'sharp';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-13b';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const W = VIEWPORT.width, H = VIEWPORT.height;
const GOLDEN = 16.5;

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};
const hidePanels = (page) => page.addStyleTag({ content: '#unitPanel,.unit-panel,#hud,.hud,#overlay,.perf,#version,.version{display:none!important}' });
const row = async (tiles, file) => {
  const metas = await Promise.all(tiles.map((t) => sharp(t).metadata()));
  const width = metas.reduce((s, m) => s + m.width, 0), height = Math.max(...metas.map((m) => m.height));
  let x = 0;
  await sharp({ create: { width, height, channels: 3, background: '#000' } })
    .composite(tiles.map((t, i) => { const c = { input: t, left: x, top: 0 }; x += metas[i].width; return c; }))
    .png().toFile(`${dir}/${file}`);
  console.log(`Saved ${dir}/${file}`);
};

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());

  // ---- close-ups: the unit viewer (one person, the near detail)
  if (want('shade') || want('spirit') || want('staff')) {
    const { page, errors } = await openGame(browser, 'view=unit&scene=empty&perf=0');
    await hidePanels(page);
    await page.evaluate((h) => window.__game.kin.view({ hour: h }), GOLDEN);
    await settle(page, 2500);
    const crop = { left: Math.round(W / 2 - 360), top: 60, width: 720, height: H - 120 };
    const grab = async (v, wait = 1400, c = crop) => {
      await page.evaluate((v) => window.__game.kin.view(v), v);
      await sleep(wait);
      return sharp(await page.screenshot()).extract(c).png().toBuffer();
    };
    const BASE = { unit: 0, clip: 0, speed: 0, carry: 0, ik: 1, lod: 0, facing: 0, dist: 3.6, height: 1.0, spot: 0, tribe: 0, path: 0, rate: 1 };
    if (want('shade')) {
      const tiles = [];
      for (const body of [0, 4]) for (const yaw of [0, 35]) tiles.push(await grab({ ...BASE, role: 4, anim: 'clip:idle-a', body, yaw }));
      await row(tiles, 'close-shade.png');
    }
    if (want('spirit')) {
      const tiles = [];
      for (const tribe of [0, 1, 2, 3]) tiles.push(await grab({ ...BASE, unit: 1, anim: 'clip:idle-a', yaw: 20, tribe, dist: 3.2, height: 1.15 }, 1800));
      await row(tiles, 'spirit-tribes.png');
    }
    if (want('staff')) {
      // Close on the staff's stone and the mask; then a cast (the stone brighter).
      const wide = { left: Math.round(W / 2 - 540), top: 0, width: 1080, height: H };
      const tiles = [await grab({ ...BASE, unit: 1, anim: 'clip:idle-a', yaw: -40, tribe: 3, dist: 1.6, height: 1.6 }, 1800, wide)];
      tiles.push(await grab({ ...BASE, unit: 1, anim: 'caller:cast-big', loop: 1, yaw: -30, tribe: 1, dist: 3.0, height: 1.3 }, 2600, wide));
      await row(tiles, 'spirit-staff.png');
    }
    const draws = await page.evaluate(() => ({ people: window.__perf?.drawCalls, callers: window.__game.caller?.stats?.() }));
    console.log('viewer', JSON.stringify(draws));
    if (errors.length) console.log(`Console (${errors.length}):\n  ${errors.slice(0, 8).join('\n  ')}`);
    await page.context().close();
  }

  // ---- in the game: the disguise and a village at game zoom
  if (want('disguise') || want('village')) {
    const { page, errors } = await openGame(browser, 'perf=1&edge=0&standins=60');
    await page.evaluate((h) => window.__game.setTimeOfDay(h), GOLDEN);
    await settle(page, 1500);
    if (want('disguise')) {
      // Two Kin of village 0 trained as Shades (man and woman), disguised as Heron (tribe 1).
      const ids = await page.evaluate(() => {
        const g = window.__game;
        const S = Math.hypot(...g.kin.list()[0].p);
        const v0 = g.villages[0], vd = Math.hypot(...v0);
        const own = g.kin.units().filter((u) => u.tribe === 0).map((u) => ({ ...u, d: Math.hypot(u.p[0] / S - v0[0] / vd, u.p[1] / S - v0[1] / vd, u.p[2] / S - v0[2] / vd) })).sort((a, b) => a.d - b.d);
        const man = own.find((u) => g.kin.isMan(u.id)), woman = own.find((u) => !g.kin.isMan(u.id));
        const ids = [man.id, woman.id];
        g.kin.train(ids, 4);
        return ids;
      });
      await sleep(1500);
      await page.evaluate((ids) => { const g = window.__game; for (const id of ids) g.kin.issue({ kind: 'disguise', id, tribe: 1 }); g.kin.select([]); }, ids);
      await sleep(1500);
      // Stand them still, side by side, and frame them close.
      await page.evaluate((ids) => {
        const g = window.__game;
        const u = g.kin.units().find((x) => x.id === ids[0]);
        g.kin.issue({ kind: 'moveUnits', ids, target: u.p });
      }, ids);
      await sleep(6000);
      const frame = async () => page.evaluate((ids) => {
        const g = window.__game;
        const us = g.kin.units().filter((x) => ids.includes(x.id));
        const c = [0, 0, 0];
        for (const u of us) for (let i = 0; i < 3; i++) c[i] += u.p[i];
        g.setView({ dir: c, altitude: 3.2, heading: 0 });
      }, ids);
      const shot = async (village) => {
        await page.evaluate((v) => window.__game.kin.viewerVillage?.(v), village);
        await frame();
        await sleep(1500);
        return sharp(await page.screenshot()).extract({ left: Math.round(W / 2 - 600), top: Math.round(H / 2 - 520), width: 1200, height: 1040 }).png().toBuffer();
      };
      const look = await page.evaluate((ids) => ids.map((id) => window.__game.kin.roleInfo(id)), ids);
      console.log('disguise (own view)', JSON.stringify(look));
      const tiles = [await shot(0), await shot(1)];
      const look1 = await page.evaluate((ids) => ids.map((id) => window.__game.kin.roleInfo(id)), ids);
      console.log('disguise (enemy view)', JSON.stringify(look1));
      await row(tiles, 'disguise.png');
      await page.evaluate(() => window.__game.kin.viewerVillage?.(0));
    }
    if (want('village')) {
      // Village 0's Spiritcaller among her Kin, at game zoom.
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.caller.list().find((x) => x.tribe === 0) ?? g.caller.list()[0];
        g.setView({ dir: c.p, altitude: 34, heading: 20 });
      });
      await settle(page, 3000);
      await page.screenshot({ path: `${dir}/village.png` });
      console.log(`Saved ${dir}/village.png`);
    }
    const perf = await page.evaluate(() => window.__perf);
    printWrongGpuWarning(perf);
    console.log('units', perf.units, 'draws', perf.drawCalls, 'callers', JSON.stringify(await page.evaluate(() => window.__game.caller.stats())));
    if (errors.length) console.log(`Console (${errors.length}):\n  ${errors.slice(0, 8).join('\n  ')}`);
    await page.context().close();
  }
} finally {
  await browser?.close();
  preview.kill();
}
