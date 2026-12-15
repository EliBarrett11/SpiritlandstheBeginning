// npm run shots:warriors (step 7e): the Shieldbearer, Emberthrower, Truthsinger, Shade and Wanderer.
//   turnaround-<unit>.png  man and woman (front, three-quarter, side, back) beside the r4 sheets
//   lineup.png             the five beside a Kin and the Spiritcaller, closest zoom
//   army.png               a mixed army at mid zoom
//   video-shieldbearer / -emberthrower / -truthsinger / -shade / -wanderer (~10 s, 1280 x 720)
// ONLY=turn,lineup,army,videos (or a unit name) runs a subset. Run after `npm run build`.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const STEP = process.env.STEP || 'step-07e';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const UNITS = ['shieldbearer', 'emberthrower', 'truthsinger', 'shade', 'wanderer'];
const R4 = ['r4-3_shieldbearer', 'r4-4_emberthrower', 'r4-5_truthsinger', 'r4-6_shade', 'r4-7_wanderer'];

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
  const { page, errors } = await openGame(browser, 'perf=0&standins=80&callers=4');
  await hidePanels(page);
  await page.evaluate(() => window.__game.setTimeOfDay(15.5));
  await settle(page, 2500);
  // Village 0's Kin, nearest its centre first; a man and a woman for each role (they keep their own looks).
  const cast = await page.evaluate(() => {
    const g = window.__game, v0 = g.villages[0];
    const us = g.kin.units().map((u) => {
      const n = Math.hypot(...u.p);
      return { ...u, d: Math.hypot(...u.p.map((x, k) => x / n - v0[k])), man: g.kin.person(u.id) && g.kin.isMan(u.id) };
    }).sort((a, b) => a.d - b.d);
    const men = us.filter((u) => u.man), women = us.filter((u) => !u.man);
    const out = [];
    for (let r = 1; r <= 5; r++) out.push({ role: r, man: men[r - 1].id, woman: women[r - 1].id });
    for (const c of out) g.kin.train([c.man, c.woman], c.role);
    // Out of village life: they stand where they are told.
    g.kin.issue({ kind: 'wander', ids: out.flatMap((c) => [c.man, c.woman]), on: false });
    return { roles: out, kin: men[6].id, kinWoman: women[6].id, rest: us.slice(14, 60).map((u) => u.id) };
  });
  await sleep(600);
  // Out to open ground, 3 m apart, 16 m from the village centre (no passers-by in the turnarounds).
  await page.evaluate((roles) => {
    const g = window.__game, v = g.villages[0], S = g.kin.sphereUnits;
    const t = [v[1], -v[0], 0], tn = Math.hypot(...t);
    const e = t.map((x) => x / tn);
    const f = [v[1] * e[2] - v[2] * e[1], v[2] * e[0] - v[0] * e[2], v[0] * e[1] - v[1] * e[0]];
    const R = 200;
    roles.flatMap((c) => [c.man, c.woman]).forEach((id, k) => {
      const p = v.map((x, j) => x * R + f[j] * 16 + e[j] * (k - 4.5) * 3.2);
      const n = Math.hypot(...p);
      g.kin.issue({ kind: 'moveUnits', ids: [id], target: p.map((x) => Math.round((x / n) * S)) });
    });
  }, cast.roles);
  await sleep(14000);
  const moveTo = (ids, p) => page.evaluate(({ ids, p }) => {
    const g = window.__game, S = g.kin.sphereUnits, n = Math.hypot(...p);
    g.kin.issue({ kind: 'moveUnits', ids, target: p.map((x) => Math.round((x / n) * S)) });
  }, { ids, p });
  const info = (id) => page.evaluate((id) => window.__game.kin.person(id), id);
  // A camera relative to a person: turned yaw degrees round it from its front, dist m, eye height h, aimed at aim.
  const frame = (id, yaw, dist, h, aim = 1.0) => page.evaluate(({ id, yaw, dist, h, aim }) => {
    const g = window.__game, inf = g.kin.person(id);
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
  const rec = async (name, during) => {
    await page.screencast.start({ path: `${dir}/${name}.webm`, size: { width: 1280, height: 720 }, fps: 30 });
    await during();
    await page.screencast.stop();
    console.log(`Saved ${dir}/${name}.webm`);
  };
  const act = (id, name, at = null) => page.evaluate(({ id, name, at }) => window.__game.kin.roleAct(id, name, at), { id, name, at });
  const ahead = async (id, m) => {
    const i = await info(id);
    return i.feet.map((x, k) => x + i.head[k] * m);
  };
  const portrait = { left: 780, top: 0, width: 1000, height: 1440 };

  if (want('turn') || UNITS.some((u) => want(u))) {
    for (const [k, c] of cast.roles.entries()) {
      if (!want('turn') && !want(UNITS[k])) continue;
      const rows = [];
      for (const [sex, id] of [['man', c.man], ['woman', c.woman]]) {
        const files = [];
        for (const [j, yaw] of [0, 35, 90, 180].entries()) {
          await frame(id, yaw, 3.3, 1.1, 0.95);
          await sleep(1100);
          files.push(await shot(`t-${UNITS[k]}-${sex}-${j}`));
        }
        rows.push([{ file: `docs/reference/r4/${R4[k]}_${sex}.png` }, ...files.map((file) => ({ file, crop: portrait }))]);
      }
      await montage(`${dir}/turnaround-${UNITS[k]}.png`, rows, 500, 720);
    }
  }
  if (want('lineup')) {
    // In a row, 1.3 m apart, in front of the Kin: Kin, the five (men), the Spiritcaller.
    const base = await info(cast.kin);
    const left = [base.dir[1] * base.head[2] - base.dir[2] * base.head[1], base.dir[2] * base.head[0] - base.dir[0] * base.head[2], base.dir[0] * base.head[1] - base.dir[1] * base.head[0]];
    const ids = [cast.kin, ...cast.roles.map((c) => c.man)];
    for (const [k, id] of ids.entries()) await moveTo([id], base.feet.map((x, j) => x + base.head[j] * 4 + left[j] * (k - 3) * 1.4));
    const callerId = await page.evaluate(() => window.__game.caller.list()[0].id);
    await page.evaluate(({ id, p }) => window.__game.caller.move([id], p[0], p[1], p[2]), { id: callerId, p: base.feet.map((x, j) => x + base.head[j] * 4 + left[j] * 4 * 1.4) });
    await sleep(16000);
    const ctr = base.feet.map((x, j) => x + base.head[j] * 4 + left[j] * 0.7);
    await page.evaluate(({ ctr, up, hd }) => {
      window.__game.caller.lookFrom({ pos: ctr.map((x, k) => x + hd[k] * 7.2 + up[k] * 1.3), target: ctr.map((x, k) => x + up[k] * 0.95), up });
    }, { ctr, up: base.dir, hd: base.head });
    await sleep(1500);
    await shot('lineup');
  }
  if (want('army')) {
    // Everyone near the village trained in turn, then a mid-zoom look.
    await page.evaluate((ids) => {
      const g = window.__game;
      ids.forEach((id, k) => g.kin.train([id], k % 7 < 5 ? 1 + (k % 5) : 0));
    }, cast.rest);
    await free();
    const v = await page.evaluate(() => window.__game.villages[0]);
    await page.evaluate((v) => window.__game.setView({ dir: v, altitude: 30, heading: 0.6 }), v);
    await sleep(3000);
    await shot('army');
  }
  if (want('videos')) {
    await page.evaluate(() => window.__game.setTimeOfDay(16.5));
    const [sh, em, si, sd, wa] = cast.roles.map((c) => c.man);
    // Shieldbearer: guard, thrust, block, shove, overhead.
    await frame(sh, 40, 4.2, 1.3, 1.0);
    await sleep(1200);
    await rec('video-shieldbearer', async () => {
      await act(sh, 'guard');
      await sleep(2200);
      await act(sh, 'guard');
      await act(sh, 'thrust');
      await sleep(1800);
      await act(sh, 'block');
      await sleep(1800);
      await act(sh, 'shove');
      await sleep(1900);
      await act(sh, 'overhead');
      await sleep(2200);
    });
    // Emberthrower: the flame grows, a throw arcs and bursts, it re-ignites, a swipe.
    await frame(em, 70, 7.5, 2.2, 1.0);
    await act(em, 'flame');
    await sleep(1500);
    await rec('video-emberthrower', async () => {
      await act(em, 'flame');
      await sleep(1600);
      await act(em, 'throw', await ahead(em, 12));
      await sleep(1100);
      await shot('ember-throw');
      await sleep(2800);
      await act(em, 'throw', await ahead(em, 9));
      await sleep(3800);
      await act(em, 'swipe');
      await sleep(1600);
    });
    // Truthsinger: Kin round it, the chant, they sit facing it; the chant stops, they get up.
    const ring = cast.rest.slice(40, 46);
    await page.evaluate((ids) => window.__game.kin.train(ids, 0), ring);
    const at = await info(si);
    for (const [k, id] of ring.entries()) {
      const a = (k / ring.length) * Math.PI * 2;
      const left = [at.dir[1] * at.head[2] - at.dir[2] * at.head[1], at.dir[2] * at.head[0] - at.dir[0] * at.head[2], at.dir[0] * at.head[1] - at.dir[1] * at.head[0]];
      await moveTo([id], at.feet.map((x, j) => x + at.head[j] * Math.cos(a) * 3.2 + left[j] * Math.sin(a) * 3.2));
    }
    await page.evaluate((ids) => window.__game.kin.issue({ kind: 'wander', ids, on: false }), ring);
    await sleep(9000);
    await frame(si, 30, 7, 2.6, 0.8);
    await sleep(1000);
    await rec('video-truthsinger', async () => {
      await sleep(600);
      await act(si, 'chant');
      await sleep(4500);
      await shot('truthsinger-chant');
      await sleep(2500);
      await act(si, 'chant');
      await sleep(2600);
    });
    // Shade: disguise, sneak, set fire, reveal.
    await frame(sd, 50, 5, 1.6, 1.0);
    await sleep(1000);
    await rec('video-shade', async () => {
      await page.evaluate((id) => window.__game.kin.issue({ kind: 'disguise', id, tribe: 1 }), sd);
      await sleep(2200);
      await page.evaluate((id) => window.__game.kin.issue({ kind: 'reveal', id }), sd);
      await sleep(1500);
      await act(sd, 'sneak');
      await moveTo([sd], await ahead(sd, 5));
      await sleep(3000);
      await act(sd, 'set-fire');
      await sleep(3800);
    });
    await act(sd, 'sneak');
    // Wanderer: wander, drink, look round.
    await frame(wa, 60, 5.5, 1.6, 1.0);
    await sleep(800);
    await rec('video-wanderer', async () => {
      await moveTo([wa], await ahead(wa, 4));
      await sleep(3800);
      await act(wa, 'drink');
      await sleep(3600);
      await act(wa, 'look');
      await sleep(2800);
    });
  }
  if (errors.length) console.log('Page errors:', errors.slice(0, 10));
} finally {
  await browser?.close();
  preview.kill();
}
