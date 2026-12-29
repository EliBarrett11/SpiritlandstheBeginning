// npm run shots:12a (step 12a): mana and the first land spells. Run after `npm run build` (shots:12a does both).
// ONLY=spells,night,ui,pray,vbridge,vlevel,vhunger,vmountain runs a subset. Writes docs/shots/${STEP}/ (step-12a):
//  - <spell>-before.png / <spell>-after.png: each spell from the same camera at mid zoom (bridge, level, sea-hunger,
//    fire-mountain).
//  - fire-mountain-21h.png: Fire Mountain at 21:00 with lava running.
//  - ui-spellbar-<spell>.png: the spell bar with the targeting ghost of each spell.
//  - pray-circle.png: Kin praying at the Spirit Circle.
//  - video-bridge.webm, video-level.webm, video-sea-hunger.webm, video-fire-mountain.webm (~15 s each; the
//    mountain sped up through the cooling).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { BASE_URL, launchBrowser, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-12a';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const DAY = 15.5, NIGHT = 21;
const SPELL = { bridge: 0, level: 1, hunger: 2, mountain: 3 };
const FILE = { bridge: 'bridge', level: 'level', hunger: 'sea-hunger', mountain: 'fire-mountain' };

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

const FFMPEG = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'ffmpeg-1013', 'ffmpeg-win64.exe');
const CLIP_S = 15;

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

/** The player's village lived in (9 Huts, 46 Kin), every spell charged; returns the spell spots. */
async function village(page, hour = DAY) {
  await page.evaluate((h) => {
    const g = window.__game;
    g.setClock(h, 0);
    g.village.setup(0, 6, 0, 0);
    g.kin.issue({ kind: 'spawnKin', village: 0, count: 34, wander: true });
    g.spells.fill(0);
  }, hour);
  await settle(page, 1200);
  await page.evaluate(() => window.__game.village.snapHuts());
  const spots = await page.evaluate(() => window.__game.spells.spots(0));
  console.log('spots', JSON.stringify(spots));
  return spots;
}

/** A unit direction m metres from d towards e (along the ground). */
const toward = (d, e, m) => {
  const p = d.map((c, k) => c + ((e[k] - c) * m) / (Math.hypot(...e.map((x, k) => x - d[k])) * 200));
  const l = Math.hypot(...p);
  return p.map((c) => c / l);
};
/** The camera for a spell: looking at the target from the village's side (facing away from `from`), at an altitude. */
const viewSpell = (page, at, from, altitude = 55, back = 50) => {
  void back;
  const beyond = toward(at, from, -30);
  return page.evaluate(({ at, beyond, altitude }) => window.__game.setView({ dir: at, toward: beyond, altitude }), { at, beyond, altitude });
};

/** Moves her and waits until she stands (up to 40 s). */
async function walkCaller(page, to) {
  await page.evaluate((to) => {
    const g = window.__game;
    const id = g.spells.caller(0);
    const l = Math.hypot(...to);
    g.kin.issue({ kind: 'moveUnits', ids: [id], target: to.map((x) => Math.round((x / l) * 344409)) });
  }, to);
  const t0 = Date.now();
  await sleep(1500);
  while (Date.now() - t0 < 40000) {
    const moving = await page.evaluate(() => window.__game.spells.callerInfo(0)?.order === 1);
    if (!moving) break;
    await sleep(500);
  }
  const p = await page.evaluate(() => window.__game.spells.callerInfo(0)?.p);
  const l = Math.hypot(...p);
  console.log(`  she stands ${(Math.hypot(...p.map((x, k) => x / l - to[k])) * 200).toFixed(1)} m from the spot`);
}

/** Casts and waits until the spell's land change has finished (and the ground redo settled). */
async function castAndWait(page, spell, at, extraS = 2) {
  const before = await page.evaluate(() => window.__game.spells.state().finished.length);
  await page.evaluate(({ spell, at }) => window.__game.spells.cast(spell, at), { spell, at });
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    await sleep(500);
    const s = await page.evaluate(() => window.__game.spells.state());
    if (s.finished.length > before && s.morphs === 0) break;
  }
  await sleep(extraS * 1000);
  await settle(page, 600);
}

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const Q = 'start=match&village=small&perf=0&edge=0';

  if (want('spells')) {
    const { page, close } = await open(browser, Q);
    printWrongGpuWarning(await page.evaluate(() => window.__perf));
    const spots = await village(page);
    const home = await page.evaluate(() => window.__game.villages[0]);
    for (const name of (process.env.SPELLS ?? 'level,hunger,bridge,mountain').split(',')) {
      const at = name === 'bridge' ? spots.bridge?.to : spots[name];
      if (!at) {
        console.log(`no spot for ${name}`);
        continue;
      }
      if (name === 'bridge') await walkCaller(page, spots.bridge.from);
      const mid = name === 'bridge' ? toward(spots.bridge.from, spots.bridge.to, 10) : at;
      await viewSpell(page, mid, home, name === 'mountain' ? 70 : 55, name === 'mountain' ? 75 : 50);
      await settle(page, 800);
      await page.screenshot({ path: `${dir}/${FILE[name]}-before.png` });
      await castAndWait(page, SPELL[name], at, name === 'mountain' ? 6 : 2);
      await viewSpell(page, mid, home, name === 'mountain' ? 70 : 55, name === 'mountain' ? 75 : 50);
      await settle(page, 1000);
      await page.screenshot({ path: `${dir}/${FILE[name]}-after.png` });
      console.log(`Saved ${FILE[name]} before / after`);
    }
    await close();
  }

  if (want('night')) {
    const { page, close } = await open(browser, Q);
    const spots = await village(page, NIGHT);
    const home = await page.evaluate(() => window.__game.villages[0]);
    await page.evaluate(({ at }) => window.__game.spells.cast(3, at), { at: spots.mountain });
    await viewSpell(page, spots.mountain, home, 40, 55);
    await sleep(36000);
    await settle(page, 500);
    await page.screenshot({ path: `${dir}/fire-mountain-21h.png` });
    console.log('Saved fire-mountain-21h.png');
    await close();
  }

  if (want('ui')) {
    const { page, close } = await open(browser, Q);
    const spots = await village(page);
    const home = await page.evaluate(() => window.__game.villages[0]);
    await walkCaller(page, spots.bridge?.from ?? toward(home, spots.level, 20));
    await page.evaluate(() => window.__game.spells.select(0));
    for (const name of ['bridge', 'level', 'hunger', 'mountain']) {
      const at = name === 'bridge' ? spots.bridge?.to : spots[name];
      if (!at) continue;
      await viewSpell(page, at, home, 45, 45);
      await settle(page, 400);
      const [x, y] = await page.evaluate((at) => window.__game.spells.toScreen(at), at);
      await page.mouse.move(x, y);
      await page.evaluate((s) => window.__game.spells.aim(s), SPELL[name]);
      await sleep(900);
      // The tooltip of the spell's button too.
      const b = await page.$$('.spell-btn');
      const box = await b[SPELL[name]].boundingBox();
      await page.screenshot({ path: `${dir}/ui-spellbar-${FILE[name]}.png` });
      if (name === 'mountain' && box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await sleep(500);
        await page.screenshot({ path: `${dir}/ui-spellbar-tooltip.png`, clip: { x: box.x - 500, y: box.y - 360, width: 1000, height: 480 } });
      }
      await page.evaluate((s) => window.__game.spells.aim(s), SPELL[name]);
      console.log(`Saved ui-spellbar-${FILE[name]}.png`);
    }
    await close();
  }

  if (want('pray')) {
    const { page, close } = await open(browser, Q);
    await village(page);
    const c = await page.evaluate(() => window.__game.spells.circle(0));
    await page.evaluate(() => {
      const g = window.__game;
      const kin = g.village.war.units().filter((u) => u.role === 0).slice(0, 14).map((u) => u.id);
      g.spells.pray(kin);
    });
    await sleep(14000);
    const home = await page.evaluate(() => window.__game.villages[0]);
    await viewSpell(page, c, home, 9, 14);
    await settle(page, 2500);
    await page.screenshot({ path: `${dir}/pray-circle.png` });
    console.log('Saved pray-circle.png');
    await close();
  }

  for (const name of ['bridge', 'level', 'hunger', 'mountain']) {
    if (!want(`v${name}`)) continue;
    const { page, close, mark } = await open(browser, Q, `video-${FILE[name]}.webm`);
    const spots = await village(page, name === 'mountain' ? 17.5 : DAY);
    const home = await page.evaluate(() => window.__game.villages[0]);
    const at = name === 'bridge' ? spots.bridge?.to : spots[name];
    if (!at) {
      await close();
      continue;
    }
    if (name === 'bridge') await walkCaller(page, spots.bridge.from);
    const mid = name === 'bridge' ? toward(spots.bridge.from, spots.bridge.to, 10) : at;
    await viewSpell(page, mid, home, name === 'mountain' ? 48 : 34, name === 'mountain' ? 62 : 38);
    await settle(page, 800);
    mark();
    await page.evaluate(({ s, at }) => window.__game.spells.cast(s, at), { s: SPELL[name], at });
    if (name === 'mountain') {
      // The growth and the first lava at normal speed, then faster through the flow and the cooling.
      await sleep(7000);
      await page.evaluate(() => window.__game.village.setSpeed(4));
      await sleep(3000);
      await page.evaluate(() => window.__game.village.setSpeed(16));
      await sleep(6000);
    } else await sleep(CLIP_S * 1000 + 500);
    await close();
  }
} finally {
  await Promise.race([browser?.close(), sleep(20000)]);
  preview.kill();
}
process.exit(0);
