// npm run shots:10b (step 10b): training warriors, commanding them, practice dummies.
// Run after `npm run build` (npm run shots:10b does both). ONLY=queue,out,panel,mixed,army,night,train,armyvideo,shade
// runs a subset. Writes docs/shots/${STEP}/ (default step-10b):
//  - queue-<lodge>.png: a line of Kin at each lodge (one inside, four waiting).
//  - out-<lodge>.png: a new warrior stepping out of each lodge.
//  - ui-lodge-panel.png: a lodge selected while training (its line, progress ring, time left, rally point).
//  - ui-mixed-selection.png: Kin and warriors selected (the kinds' icons with counts, the warriors' orders).
//  - army-formation-mid.png: a mixed army in its block after a move, at mid zoom.
//  - practice-21h.png: warriors practising at their lodges at 21:00.
//  - video-train.webm, video-army.webm, video-shade.webm (~15 s each).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { BASE_URL, launchBrowser, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-10b';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const DAY = 15.5, NIGHT = 21;
const NAMES = { 4: 'shieldbearer', 5: 'emberthrower', 6: 'truthsinger', 7: 'shade' };

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

/** A view of a lodge from its door side: `ahead` m out along the door axis, the camera `back` behind looking in. */
const viewLodge = (page, l, { altitude = 12, ahead = 5, side = 0, back = 0.06 } = {}) =>
  page.evaluate(({ l, altitude, ahead, side, back }) => {
    const R = 200;
    const up = l.dir, z = l.fwd;
    const x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
    const p = up.map((c, k) => c + (z[k] * ahead + x[k] * side) / R);
    const n = Math.hypot(...p);
    const centre = p.map((c) => c / n);
    const toward = centre.map((c, k) => c - z[k] * back);
    window.__game.setView({ dir: centre, toward, altitude });
  }, { l, altitude, ahead, side, back });

/** Playwright's own ffmpeg (VP9 only): trims a recording to its action. */
const FFMPEG = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'ffmpeg-1013', 'ffmpeg-win64.exe');
const CLIP_S = 15;

/**
 * A fresh game page (a video context when `video` names a file). For a video, call mark() when the action starts:
 * the saved clip is the CLIP_S seconds from there (the page load and setup are cut).
 */
async function open(browser, query, video = null) {
  const vdir = `${dir}/.video`;
  if (video) rmSync(vdir, { recursive: true, force: true });
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, ...(video ? { recordVideo: { dir: vdir, size: { width: 1280, height: 720 } } } : {}) });
  const page = await context.newPage();
  const t0 = Date.now();
  let from = 0;
  const mark = () => {
    from = (Date.now() - t0) / 1000;
  };
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${m.type()}: ${m.text()}`);
  });
  await page.goto(`${BASE_URL}?${query}`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 400000 });
  const close = async () => {
    if (errors.length) console.log(`Console messages (${errors.length}):\n  ${errors.slice(0, 6).join('\n  ')}`);
    if (!video) return context.close();
    const vpath = await page.video().path();
    await context.close();
    execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', from.toFixed(2), '-i', vpath, '-t', String(CLIP_S), '-an', '-c:v', 'libvpx-vp9', '-b:v', '4M', '-deadline', 'realtime', '-cpu-used', '6', `${dir}/${video}`]);
    rmSync(vdir, { recursive: true, force: true });
    console.log(`Saved ${dir}/${video} (${CLIP_S} s from ${from.toFixed(1)} s)`);
  };
  return { page, close, mark };
}

/** The player's village lived in (9 Huts, 46 Kin), the four lodges finished round it. */
async function village(page, hour = DAY) {
  await page.evaluate((h) => {
    const g = window.__game;
    g.setClock(h, 0);
    g.village.setup(0, 6, 0, 0);
    g.kin.issue({ kind: 'spawnKin', village: 0, count: 34, wander: true });
  }, hour);
  await settle(page, 1200);
  await page.evaluate(() => window.__game.village.placeLodges(true));
  await sleep(600);
  await page.evaluate(() => window.__game.village.snapHuts());
  return page.evaluate(() => window.__game.village.war.lodges());
}

/** Each lodge calls its line (5: one goes in, four wait). */
const callLines = (page, lodges, n = 5) =>
  page.evaluate(({ lodges, n }) => {
    for (const l of lodges) window.__game.kin.issue({ kind: 'trainCall', lodge: l.id, count: n });
  }, { lodges, n });

/** Instant warriors for the army shots (the 7e debug order): ids of the player's Kin made into each role. */
const makeArmy = (page, per) =>
  page.evaluate((per) => {
    const g = window.__game;
    const v0 = g.villages[0];
    const kin = g.village.war.units().filter((u) => u.role === 0 && u.order !== 8);
    const d = (u) => {
      const n = Math.hypot(...u.p);
      return Math.hypot(...u.p.map((x, k) => x / n - v0[k]));
    };
    kin.sort((a, b) => d(a) - d(b));
    const out = [];
    let k = 0;
    for (const [role, n] of per) {
      const ids = kin.slice(k, k + n).map((u) => u.id);
      k += n;
      g.kin.issue({ kind: 'train', ids, role });
      out.push(...ids);
    }
    return out;
  }, per);

/** A ground point (direction) `m` metres from a direction along a heading direction (any tangent vector). */
const along = (p, t, m) => {
  const R = 200;
  const q = p.map((c, k) => c + (t[k] * m) / R);
  const n = Math.hypot(...q);
  return q.map((c) => c / n);
};

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());

  // ---- Lines at each lodge, a warrior stepping out of each, the lodge panel ----
  if (want('queue') || want('out') || want('panel')) {
    const { page, close } = await open(browser, 'start=match&village=small&perf=0&edge=0');
    const lodges = await village(page);
    console.log('Lodges:', lodges.map((l) => `${NAMES[l.type]} ${l.id}`).join(', '));
    await callLines(page, lodges);
    // The Kin walk over and the first goes in (a few seconds of walking).
    await page.evaluate(() => window.__game.village.setSpeed(4));
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      const ls = await page.evaluate(() => window.__game.village.war.lodges());
      if (ls.every((l) => l.line.length === 5) && ls.every((l) => l.left > 0)) break;
    }
    await page.evaluate(() => window.__game.village.setSpeed(1));
    if (want('queue'))
      for (const l of lodges) {
        await viewLodge(page, l, { altitude: 9, ahead: 7, side: 1.5 });
        await settle(page, 1800);
        await page.screenshot({ path: `${dir}/queue-${NAMES[l.type]}.png` });
        console.log(`Saved ${dir}/queue-${NAMES[l.type]}.png`);
      }
    if (want('panel')) {
      const l = lodges.find((x) => x.type === 5) ?? lodges[0];
      await page.evaluate((id) => window.__game.village.selectHut(id), l.id);
      // A rally point a little way off (right-click the ground with the lodge selected does the same).
      await page.evaluate((l) => {
        const g = window.__game;
        const t = l.fwd;
        const R = 200;
        const q = l.dir.map((c, k) => c + (t[k] * 16) / R);
        const n = Math.hypot(...q);
        g.kin.issue({ kind: 'rally', lodge: l.id, target: q.map((c) => Math.round((c / n) * g.kin.sphereUnits)) });
      }, l);
      await viewLodge(page, l, { altitude: 22, ahead: 4 });
      await settle(page, 2500);
      await page.screenshot({ path: `${dir}/ui-lodge-panel.png` });
      console.log(`Saved ${dir}/ui-lodge-panel.png`);
      await page.evaluate(() => window.__game.village.selectHut(-1));
    }
    if (want('out')) {
      // Each lodge in turn: watch its door until its first warrior steps out (the rules run fast until the last 2 s).
      for (const l of lodges) {
        const made0 = (await page.evaluate((id) => window.__game.village.war.lodges().find((x) => x.id === id), l.id)).made;
        await viewLodge(page, l, { altitude: 7, ahead: 4.5, side: -1 });
        for (let i = 0; i < 200; i++) {
          const s = await page.evaluate((id) => window.__game.village.war.lodges().find((x) => x.id === id), l.id);
          if (s.made > made0) break;
          await page.evaluate((fast) => window.__game.village.setSpeed(fast ? 6 : 1), s.left > 25 || !s.line.length);
          await sleep(s.left > 25 ? 250 : 100);
        }
        await page.evaluate(() => window.__game.village.setSpeed(1));
        await sleep(1300);
        await page.screenshot({ path: `${dir}/out-${NAMES[l.type]}.png` });
        console.log(`Saved ${dir}/out-${NAMES[l.type]}.png`);
      }
    }
    printWrongGpuWarning(await page.evaluate(() => window.__perf));
    await close();
  }

  // ---- A mixed selection; the army in formation; practice at 21:00 ----
  if (want('mixed') || want('army') || want('night')) {
    const { page, close } = await open(browser, 'start=match&village=small&perf=0&edge=0');
    const lodges = await village(page);
    const ids = await makeArmy(page, [[1, 8], [2, 6], [3, 4], [4, 4]]);
    await sleep(1500);
    const c = await page.evaluate(() => window.__game.village.lodgeCentre());
    if (want('army') || want('mixed')) {
      // March them 30 m from the lodges toward the village (a group move ends in a block: shields in front).
      const v0 = await page.evaluate(() => window.__game.villages[0]);
      const t = v0.map((x, k) => x - c[k]);
      const tl = Math.hypot(...t) || 1;
      const goal = along(c, t.map((x) => x / tl), 34);
      await page.evaluate(({ ids, goal }) => {
        const g = window.__game;
        g.kin.issue({ kind: 'moveUnits', ids, target: goal.map((x) => Math.round(x * g.kin.sphereUnits)) });
      }, { ids, goal });
      await sleep(14000);
      if (want('army')) {
        await page.evaluate((goal) => window.__game.setView({ dir: goal, altitude: 55, heading: 210 }), goal);
        await settle(page, 2000);
        await page.screenshot({ path: `${dir}/army-formation-mid.png` });
        console.log(`Saved ${dir}/army-formation-mid.png`);
      }
      if (want('mixed')) {
        // A few Kin with the army, all selected: the kinds' row (click one to keep only that kind).
        const kin = await page.evaluate(() => window.__game.village.war.units().filter((u) => u.role === 0).slice(0, 5).map((u) => u.id));
        await page.evaluate(({ ids, kin, goal }) => {
          const g = window.__game;
          g.kin.issue({ kind: 'moveUnits', ids: kin, target: goal.map((x) => Math.round(x * g.kin.sphereUnits)) });
        }, { ids, kin, goal });
        await sleep(9000);
        await page.evaluate(({ sel, goal }) => {
          window.__game.village.war.select(sel);
          window.__game.setView({ dir: goal, altitude: 26, heading: 210 });
        }, { sel: [...ids.slice(0, 14), ...kin], goal });
        await settle(page, 2000);
        await page.screenshot({ path: `${dir}/ui-mixed-selection.png` });
        console.log(`Saved ${dir}/ui-mixed-selection.png`);
        await page.evaluate(() => window.__game.village.war.select([]));
      }
    }
    if (want('night')) {
      // Back to their lodges (Stop: they stay; give them lodges by training real ones as well).
      await callLines(page, lodges, 3);
      await page.evaluate(() => window.__game.village.setSpeed(6));
      for (let i = 0; i < 120; i++) {
        await sleep(500);
        const made = await page.evaluate(() => window.__game.village.war.lodges().reduce((s, l) => s + l.made, 0));
        if (made >= 10) break;
      }
      await page.evaluate(() => window.__game.village.setSpeed(1));
      await page.evaluate((h) => window.__game.setClock(h, 0), NIGHT);
      await sleep(12000);
      // The Emberthrower lodge (its fire pit, and fire in their hands), the Shieldbearers' posts beyond.
      const sh = lodges.find((l) => l.type === 5) ?? lodges[0];
      await viewLodge(page, sh, { altitude: 12, ahead: 5, side: 0, back: 0.07 });
      await settle(page, 2500);
      await page.screenshot({ path: `${dir}/practice-21h.png` });
      console.log(`Saved ${dir}/practice-21h.png`);
    }
    await close();
  }

  // ---- Videos ----
  if (want('train')) {
    const { page, close, mark } = await open(browser, 'start=match&village=small&perf=0&edge=0', 'video-train.webm');
    const lodges = await village(page);
    const l = lodges.find((x) => x.type === 4) ?? lodges[0];
    await viewLodge(page, l, { altitude: 8, ahead: 6, side: 1.5 });
    // The line forms first (sped up, off the clip); then the clip: the first in line training, stepping out a
    // Shieldbearer, and the next going in (the rules at 2x so it fits).
    await callLines(page, [l], 5);
    await page.evaluate(() => window.__game.village.setSpeed(4));
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      const s = await page.evaluate((id) => window.__game.village.war.lodges().find((x) => x.id === id), l.id);
      if (s.left > 0 && s.left < 60) break;
    }
    await page.evaluate(() => window.__game.village.setSpeed(2));
    await settle(page, 0);
    mark();
    await sleep(CLIP_S * 1000 + 500);
    await page.evaluate(() => window.__game.village.setSpeed(1));
    await close();
  }
  if (want('armyvideo')) {
    const { page, close, mark } = await open(browser, 'start=match&village=small&perf=0&edge=0', 'video-army.webm');
    await village(page);
    const ids = await makeArmy(page, [[1, 6], [2, 5], [3, 3], [4, 2]]);
    // Open ground on the far side of the village from the lodges: the army gathers 22 m out, the dummies 40-44 m out.
    const c = await page.evaluate(() => window.__game.village.lodgeCentre());
    const v0 = await page.evaluate(() => window.__game.villages[0]);
    const t0 = v0.map((x, k) => x - c[k]);
    const tl = Math.hypot(...t0) || 1;
    const t = t0.map((x) => x / tl);
    const side = [v0[1] * t[2] - v0[2] * t[1], v0[2] * t[0] - v0[0] * t[2], v0[0] * t[1] - v0[1] * t[0]];
    const start = along(v0, t, 22);
    await page.evaluate(({ ids, start }) => {
      const g = window.__game;
      g.kin.issue({ kind: 'moveUnits', ids, target: start.map((x) => Math.round(x * g.kin.sphereUnits)) });
      g.village.setSpeed(4);
    }, { ids, start });
    // Four straw dummies and three Kin-dummies (they sit for the chant).
    await page.evaluate(({ spots }) => {
      for (const [d, kind] of spots) window.__game.village.war.placeDummy(d, kind);
    }, { spots: [[-5, 0], [-1.5, 0], [2, 0], [5.5, 0], [-3, 1], [0.5, 1], [4, 1]].map(([s, kind], k) => [along(along(v0, t, 40 + (k % 2) * 3), side, s), kind]) });
    await sleep(6000);
    await page.evaluate(() => window.__game.village.setSpeed(1));
    // The camera beside the march, looking across it to the dummies.
    const cam = along(along(v0, t, 33), side, 14);
    await page.evaluate(({ cam, look }) => window.__game.setView({ dir: cam, toward: look, altitude: 16 }), { cam, look: along(v0, t, 33) });
    await settle(page, 500);
    mark();
    // Attack-move into the dummies: they march as a block, then each strikes at its own reach.
    const goal = along(v0, t, 50);
    await page.evaluate(({ ids, goal }) => {
      const g = window.__game;
      g.kin.issue({ kind: 'attackMove', ids, target: goal.map((x) => Math.round(x * g.kin.sphereUnits)) });
    }, { ids, goal });
    await sleep(CLIP_S * 1000 + 500);
    await close();
  }
  if (want('shade')) {
    const { page, close, mark } = await open(browser, 'start=match&village=small&perf=0&edge=0', 'video-shade.webm');
    await village(page);
    const [id] = await makeArmy(page, [[4, 1]]);
    await sleep(2500);
    const u = await page.evaluate((id) => window.__game.village.war.units().find((x) => x.id === id), id);
    const n = Math.hypot(...u.p);
    const p = u.p.map((x) => x / n);
    await page.evaluate((p) => window.__game.setView({ dir: p, altitude: 10, heading: 210 }), p);
    await page.evaluate((id) => window.__game.village.war.select([id]), id);
    // A close camera that follows the Shade (5 m off, at head height and a little above), past the game camera's
    // lowest view.
    await page.evaluate((id) => {
      const g = window.__game;
      const R = 200;
      let side = null;
      window.__shadeCam = setInterval(() => {
        const u = g.village.war.units().find((x) => x.id === id);
        if (!u) return;
        const n = Math.hypot(...u.p);
        const d = u.p.map((x) => x / n);
        if (!side) {
          const a = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
          const s = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
          const l = Math.hypot(...s);
          side = s.map((x) => x / l);
        }
        const h = R + g.kin.groundAt(...d);
        const target = d.map((x) => x * (h + 1.0));
        const pos = d.map((x, k) => x * (h + 2.6) + side[k] * 5);
        g.caller.lookFrom({ pos, target, up: d });
      }, 30);
    }, id);
    await settle(page, 1000);
    mark();
    await sleep(1500);
    // Disguise on (the next tribe's Kin), sneak off a few metres, the disguise off again.
    await page.evaluate(() => window.__game.village.war.key('KeyV'));
    await sleep(3500);
    await page.evaluate(() => window.__game.village.war.key('KeyN'));
    const v0 = await page.evaluate(() => window.__game.villages[0]);
    const goal = along(p, v0.map((x, k) => x - p[k]).map((x, _, a) => x / (Math.hypot(...a) || 1)), 7);
    await page.evaluate(({ id, goal }) => {
      const g = window.__game;
      g.kin.issue({ kind: 'moveUnits', ids: [id], target: goal.map((x) => Math.round(x * g.kin.sphereUnits)) });
    }, { id, goal });
    await sleep(5000);
    await page.evaluate(() => window.__game.village.war.key('KeyV', true));
    await sleep(CLIP_S * 1000 - 9500);
    await page.evaluate(() => clearInterval(window.__shadeCam));
    await close();
  }
} finally {
  await Promise.race([browser?.close(), sleep(20000)]);
  preview.kill();
}
process.exit(0);
