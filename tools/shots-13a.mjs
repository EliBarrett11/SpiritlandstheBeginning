// npm run shots:13a (step 13a): the new people (MetaHuman Kin and the first three warriors). Run after `npm run people`.
// ONLY=close,work,fight,tribes runs a subset. Writes docs/shots/${STEP}/ (step-13a):
//  - close-kin.png, close-shield.png, close-ember.png, close-truth.png: man and woman side by side, front and three-quarter
//    (the unit viewer, the near detail);
//  - work.png: a village at work at game zoom (chopping, carrying, building, levelling, praying, dancing round the fire);
//  - fight.png: Kin fighting with fists (man, woman), the Shieldbearer's and Emberthrower's stand-in attacks;
//  - tribes.png: a Shieldbearer and a Truthsinger in each tribe's colours (Bison, Heron, Serpent, Owl).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import sharp from 'sharp';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-13a';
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

  // ---- close-ups and tribe colours: the unit viewer (one person, the near detail)
  if (want('close') || want('tribes') || want('fight')) {
    const { page, errors } = await openGame(browser, 'view=unit&scene=empty&perf=0');
    await hidePanels(page);
    await page.evaluate((h) => window.__game.kin.view({ hour: h }), GOLDEN);
    await settle(page, 2500);
    const crop = { left: Math.round(W / 2 - 360), top: 60, width: 720, height: H - 120 };
    const grab = async (v, wait = 1400) => {
      await page.evaluate((v) => window.__game.kin.view(v), v);
      await sleep(wait);
      return sharp(await page.screenshot()).extract(crop).png().toBuffer();
    };
    const BASE = { unit: 0, clip: 0, speed: 0, carry: 0, ik: 1, lod: 0, facing: 0, dist: 3.6, height: 1.0, spot: 0, tribe: 0, path: 0, rate: 1 };
    const ROLES = [['kin', 0, 'clip:idle-a'], ['shield', 1, 'clip:idle-a'], ['ember', 2, 'clip:idle-a'], ['truth', 3, 'clip:idle-a']];
    if (want('close')) {
      for (const [name, role, anim] of ROLES) {
        const tiles = [];
        for (const body of [0, 4]) for (const yaw of [0, 35]) tiles.push(await grab({ ...BASE, role, anim, body, yaw }));
        await row(tiles, `close-${name}.png`);
      }
    }
    if (want('tribes')) {
      const tiles = [];
      for (const [role, body] of [[1, 0], [3, 4]]) for (const tribe of [0, 1, 2, 3]) tiles.push(await grab({ ...BASE, role, anim: 'clip:idle-a', body, yaw: 20, tribe }));
      await row(tiles, 'tribes.png');
    }
    if (want('fight')) {
      // Fists and the warriors' stand-in attacks, caught near the strike: man and woman Kin, Shieldbearer, Emberthrower.
      const tiles = [];
      for (const [role, body, tribe] of [[0, 0, 0], [0, 4, 1], [1, 0, 2], [2, 4, 3]]) tiles.push(await grab({ ...BASE, role, anim: 'clip:club-swing-a', loop: 1, body, yaw: 50, tribe }, 2050));
      await row(tiles, 'fight.png');
    }
    if (errors.length) console.log(`Console (${errors.length}):\n  ${errors.slice(0, 8).join('\n  ')}`);
    await page.context().close();
  }

  // ---- the village at work, at game zoom
  if (want('work')) {
    const { page, errors } = await openGame(browser, 'perf=1&edge=0&standins=60');
    await page.evaluate((h) => window.__game.setTimeOfDay(h), GOLDEN);
    // Groups of Kin near village 0: chop, build, level, pray, dance, fight; one carries.
    const plan = await page.evaluate(() => {
      const g = window.__game;
      const S = Math.hypot(...g.kin.list()[0].p);
      const v0 = g.villages[0];
      const vd = Math.hypot(...v0);
      const near = g.kin.list().filter((u) => u.tribe === 0).map((u) => ({ ...u, d: Math.hypot(u.p[0] / S - v0[0] / vd, u.p[1] / S - v0[1] / vd, u.p[2] / S - v0[2] / vd) })).sort((a, b) => a.d - b.d);
      const ids = near.map((u) => u.id);
      const huts = g.huts.list();
      const hut = huts.sort((a, b) => Math.hypot(...a.dir.map((x, i) => x - v0[i] / vd)) - Math.hypot(...b.dir.map((x, i) => x - v0[i] / vd)))[0];
      const centre = (list) => { const c = [0, 0, 0]; for (const id of list) { const u = near.find((x) => x.id === id); for (let i = 0; i < 3; i++) c[i] += u.p[i]; } const l = Math.hypot(...c); return c.map((x) => Math.round((x / l) * S)); };
      const groups = { chop: ids.slice(0, 4), build: ids.slice(4, 8), level: ids.slice(8, 11), pray: ids.slice(11, 16), dance: ids.slice(16, 24), fight: ids.slice(24, 30), carry: ids.slice(30, 33) };
      return { S, v0, hut, groups, centre: Object.fromEntries(Object.entries(groups).map(([k, l]) => [k, l.length ? centre(l) : null])) };
    });
    console.log('plan', JSON.stringify({ hut: plan.hut?.id, groups: Object.fromEntries(Object.entries(plan.groups).map(([k, v]) => [k, v.length])) }));
    await page.evaluate((plan) => {
      const g = window.__game;
      const { groups } = plan;
      // The game's debug action keys for the selected Kin: 1 chop, 2 build, 3 level, 4 pray, 5 dance, 7 fight.
      const act = (ids, key) => { g.kin.select(ids); g.kin.actKey(key); };
      act(groups.chop, 'Digit1');
      act(groups.build, 'Digit2');
      act(groups.level, 'Digit3');
      act(groups.pray, 'Digit4');
      act(groups.dance, 'Digit5');
      act(groups.fight, 'Digit7');
      g.kin.issue({ kind: 'toggleCarry', ids: groups.carry });
      g.kin.taskRun(groups.carry);
      g.kin.select([]);
    }, plan);
    await settle(page, 9000);
    if (want('work')) {
      // Framed on where the choppers and builders are now (they walk to their work).
      await page.evaluate((ids) => { const g = window.__game; const c = [0, 0, 0]; for (const u of g.kin.list()) if (ids.includes(u.id)) for (let i = 0; i < 3; i++) c[i] += u.p[i]; g.setView({ dir: c, altitude: 16, heading: 30 }); }, [...plan.groups.chop, ...plan.groups.build, ...plan.groups.carry]);
      await settle(page, 2500);
      await page.screenshot({ path: `${dir}/work.png` });
      console.log(`Saved ${dir}/work.png`);
      // The selection portrait (the new people's near detail, one instance in the portrait scene): three Kin.
      const tiles = [];
      for (const id of [plan.groups.carry[0], plan.groups.dance[0], plan.groups.dance[1]]) {
        await page.evaluate((id) => window.__game.kin.select([id]), id);
        await sleep(1500);
        tiles.push(await sharp(await page.locator('.hud-portrait canvas').screenshot()).resize(256, 256, { kernel: 'nearest' }).png().toBuffer());
      }
      await sharp({ create: { width: 256 * tiles.length, height: 256, channels: 4, background: '#222' } })
        .composite(tiles.map((input, i) => ({ input, left: 256 * i, top: 0 }))).png().toFile(`${dir}/portrait.png`);
      console.log(`Saved ${dir}/portrait.png`);
      await page.evaluate(() => window.__game.kin.select([]));
    }
    const perf = await page.evaluate(() => window.__perf);
    printWrongGpuWarning(perf);
    console.log('units', perf.units, 'draws', perf.drawCalls);
    if (errors.length) console.log(`Console (${errors.length}):\n  ${errors.slice(0, 8).join('\n  ')}`);
    await page.context().close();
  }
} finally {
  await browser?.close();
  preview.kill();
}
