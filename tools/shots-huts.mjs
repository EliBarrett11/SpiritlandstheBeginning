// npm run shots:huts (step 6b): the Hut in the viewer (?view=building) at the game's closest camera, every size and
// stage, damage step, fire and ruin; a 60-Hut village at mid zoom; a thatch close-up; night; a burning Hut; and
// compare.png beside the look target (docs/reference/r3/r3-1_hut_sizes.png). Golden hour unless noted.
// Run after `npm run build` (npm run shots:huts does both). ONLY=viewer,village,thatch,night,burning,compare runs a subset.
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-06b';
const dir = `docs/shots/${STEP}`;
const vdir = `${dir}/viewer`;
mkdirSync(vdir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const GOLDEN = 17.3;
const SIZES = ['small', 'medium', 'large'];
const STAGES = [
  ['1-plot', { progress: 0 }],
  ['2-footings', { progress: 0.1 }],
  ['3-frame', { progress: 0.36 }],
  ['4-walls', { progress: 0.62 }],
  ['5-thatch', { progress: 0.86 }],
  ['6-finished', { progress: 1 }],
  ['7-damage1', { progress: 1, damage: 1 }],
  ['8-damage2', { progress: 1, damage: 2 }],
  ['9-damage3', { progress: 1, damage: 3 }],
  ['10-burning', { progress: 1, damage: 2, fire: 0.7 }],
  ['11-ruin-5s', { progress: 1, damage: 3, ruin: 5 }],
  ['12-ruin-45s', { progress: 1, damage: 3, ruin: 45 }],
];
const BASE = { damage: 0, fire: 0, ruin: -1, tribe: 0, facing: 0, use: 0.5, hour: GOLDEN, grown: 1 };

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

/** Centre the closest camera on the Hut (or a point `ahead` metres along its door axis), looking at its door. */
const lookAtHut = (page, { altitude = 0, ahead = 0, side = 0, hut = 0 } = {}) =>
  page.evaluate(({ altitude, ahead, side, hut }) => {
    const g = window.__game;
    const h = g.huts.list()[hut];
    const R = 200;
    const up = h.dir;
    const z = h.fwd;
    const x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
    const p = up.map((c, k) => c + (z[k] * ahead + x[k] * side) / R);
    const n = Math.hypot(...p);
    const centre = p.map((c) => c / n);
    // A three-quarter view from the door side towards the back of the Hut.
    const toward = centre.map((c, k) => c - z[k] * 0.05 + x[k] * 0.02);
    g.setView({ dir: centre, toward, altitude });
  }, { altitude, ahead, side, hut });

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;

  // ---- The viewer: every size and stage at the closest camera ----
  if (want('viewer') || want('thatch') || want('burning') || want('compare')) {
    const { page, errors } = await openGame(browser, 'view=building&perf=0');
    await settle(page, 1500);
    // Turn the Hut so its door faces the low golden-hour sun (the facing whose door axis is nearest the sun).
    let best = 0;
    let bestDot = -2;
    for (let f = 0; f < 8; f++) {
      await page.evaluate((f) => window.__game.huts.view({ ...{ size: 0, progress: 1, hour: 17.3 }, facing: f }), f);
      await sleep(600);
      const d = await page.evaluate(() => {
        const h = window.__game.huts.list()[0];
        const sun = window.__game.trees.sunDir();
        return h.fwd[0] * sun[0] + h.fwd[1] * sun[1] + h.fwd[2] * sun[2];
      });
      if (d > bestDot) [best, bestDot] = [f, d];
    }
    BASE.facing = best;
    console.log(`Facing ${best} (door towards the sun, dot ${bestDot.toFixed(2)})`);
    await page.evaluate((f) => window.__game.huts.view({ facing: f }), best);
    await settle(page, 800);
    const shoot = async (file, state, cam = {}) => {
      await page.evaluate((s) => window.__game.huts.view(s), state);
      await lookAtHut(page, cam);
      await settle(page, 1200);
      await page.screenshot({ path: file });
      console.log(`Saved ${file}`);
    };
    const finished = [];
    // Medium and large as the game makes them (grown from the size below), and the longhouse built on a bare plot.
    const RUNS = [[0, 'small', 1], [1, 'medium', 1], [2, 'large', 1], [2, 'large-new', 0]];
    for (const [s, label, grown] of RUNS) {
      for (const [name, st] of STAGES) {
        if (label === 'large-new' && Number(name.split('-')[0]) > 6) continue;
        if (!want('viewer') && !(want('compare') && name === '6-finished' && grown)) continue;
        const file = `${vdir}/${label}-${name}.png`;
        await shoot(file, { ...BASE, size: s, grown, ...st });
        if (name === '6-finished' && grown) finished.push(file);
      }
    }
    if (want('viewer')) {
      // One contact sheet per size: the 12 states in a 4 x 3 grid (6 for the new longhouse).
      for (const size of ['small', 'medium', 'large', 'large-new']) {
        const states = size === 'large-new' ? STAGES.slice(0, 6) : STAGES;
        // Each tile is the middle of the frame (the Hut), without the viewer panel.
        const tiles = await Promise.all(states.map(([n]) => sharp(`${vdir}/${size}-${n}.png`).extract({ left: 560, top: 290, width: 1440, height: 810 }).resize(640, 360).toBuffer()));
        await sharp({ create: { width: 2560, height: Math.ceil(states.length / 4) * 360, channels: 3, background: '#1a1714' } })
          .composite(tiles.map((input, k) => ({ input, left: (k % 4) * 640, top: Math.floor(k / 4) * 360 })))
          .png()
          .toFile(`${dir}/stages-${size}.png`);
        console.log(`Saved ${dir}/stages-${size}.png`);
      }
    }
    if (want('thatch')) {
      // The longhouse eave and thatch at the closest zoom, centred on the side wall.
      await shoot(`${dir}/thatch-close.png`, { ...BASE, size: 2, progress: 1 }, { ahead: 1.5, side: 2.2 });
    }
    if (want('burning')) await shoot(`${dir}/burning.png`, { ...BASE, size: 1, progress: 1, damage: 2, fire: 0.75, hour: 18.6 });
    if (want('compare')) {
      // Left: the look target. Right: the three finished sizes, small to large, stacked.
      const ref = await sharp('docs/reference/r3/r3-1_hut_sizes.png').resize({ height: 1080 }).toBuffer();
      const refW = (await sharp(ref).metadata()).width;
      const ours = await Promise.all(finished.map((f) => sharp(f).extract({ left: 720, top: 365, width: 1120, height: 630 }).resize(640, 360).toBuffer()));
      await sharp({ create: { width: refW + 640, height: 1080, channels: 3, background: '#1a1714' } })
        .composite([{ input: ref, left: 0, top: 0 }, ...ours.map((input, k) => ({ input, left: refW, top: k * 360 }))])
        .png()
        .toFile(`${dir}/compare.png`);
      console.log(`Saved ${dir}/compare.png`);
    }
    if (errors.length) console.log(`Viewer console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
    await page.close();
  }

  // ---- The game with 60 Huts and 400 stand-ins ----
  if (want('village') || want('night')) {
    const { page, errors } = await openGame(browser, 'huts=60&standins=400&perf=0');
    await sleep(1500);
    const village = await page.evaluate(() => window.__game.villages[0]);
    const views = [
      ['village', 'village-60-mid.png', { dir: village, altitude: 120, heading: 250 }, GOLDEN],
      ['village', 'village-60-low.png', { dir: village, altitude: 40, heading: 250 }, GOLDEN],
      ['night', 'night.png', { dir: village, altitude: 40, heading: 250 }, 22.5],
    ];
    for (const [key, file, view, hour] of views) {
      if (!want(key)) continue;
      await page.evaluate(({ view, hour }) => {
        window.__game.setTimeOfDay(hour);
        window.__game.setView(view);
      }, { view, hour });
      await settle(page, 3000);
      await page.screenshot({ path: `${dir}/${file}` });
      const st = await page.evaluate(() => ({ p: window.__perf, h: window.__game.huts.stats() }));
      console.log(`Saved ${dir}/${file}  (${st.p.drawCalls} draws, ${st.p.triangles} tris; Huts ${st.h.huts}, ${st.h.draws} draws, ${st.h.triangles} tris)`);
    }
    const perf = await page.evaluate(() => window.__perf);
    printWrongGpuWarning(perf);
    if (errors.length) console.log(`Game console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
  }
} finally {
  await Promise.race([browser?.close(), sleep(20000)]);
  preview.kill();
}
process.exit(0);
