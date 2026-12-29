// npm run shots:10a (step 10a): the four warrior lodges and the Hut floor.
// Run after `npm run build` (npm run shots:10a does both). ONLY=floor,lodges,stages,compare,village,shade,video runs a subset.
//  - floor: a Hut at the walls stage from above, by day and at 21:00 (FLOOR=before names them floor-before-*, for the
//    shots taken on the old build; otherwise floor-after-*), and floor-before-after.png when both exist.
//  - lodges: each lodge finished at the closest and mid zoom, by day and at 21:00 (lodge-<name>-<zoom>-<time>.png).
//  - stages: each lodge's stages in one sheet (stages-<name>.png).
//  - compare: compare-<name>.png, the concept beside the game view.
//  - village: the game village with all four lodges at mid zoom; shade: the Shade lodge from mid zoom.
//  - video: video-build-lodges.webm, four lodges built at once (sped up).
import { existsSync, mkdirSync, renameSync, rmSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-10a';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const DAY = 15.5, NIGHT = 21;
const LODGES = [['shieldbearer', 4], ['emberthrower', 5], ['truthsinger', 6], ['shade', 7]];
const CONCEPTS = { shieldbearer: 'r3-2_shieldbearer_lodge', emberthrower: 'r3-3_emberthrower_lodge', truthsinger: 'r3-4_truthsinger_lodge', shade: 'r3-5_shade_lodge' };
const STAGES = [['plot', 0], ['footings', 0.12], ['frame', 0.38], ['walls', 0.66], ['roof', 0.88], ['finished', 1], ['damage 2', 1, { damage: 2 }], ['burning', 1, { damage: 2, fire: 0.7 }], ['ruin', 1, { damage: 3, ruin: 6 }]];
const BASE = { damage: 0, fire: 0, ruin: -1, tribe: 0, use: 0.6, grown: 0, size: 0 };

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

/** Centre the camera on the viewed building (`ahead` metres along its door axis), from the door side. */
const lookAt = (page, { altitude = 0, ahead = 0, side = 0, back = 0.05 } = {}) =>
  page.evaluate(({ altitude, ahead, side, back }) => {
    const g = window.__game;
    const h = g.huts.viewed();
    const R = 200;
    const up = h.dir, z = h.fwd;
    const x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
    const p = up.map((c, k) => c + (z[k] * ahead + x[k] * side) / R);
    const n = Math.hypot(...p);
    const centre = p.map((c) => c / n);
    const toward = centre.map((c, k) => c - z[k] * back + x[k] * 0.02);
    g.setView({ dir: centre, toward, altitude });
  }, { altitude, ahead, side, back });

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());

  // ---- The building viewer: the floor, each lodge, stages, compare ----
  if (want('floor') || want('lodges') || want('stages') || want('compare')) {
    const { page, errors } = await openGame(browser, 'view=building&perf=0');
    await settle(page, 1500);
    const shoot = async (file, state, cam = {}) => {
      await page.evaluate((s) => window.__game.huts.view(s), state);
      // The viewer places the building at the next tick (and turns the camera to it after 250 ms): wait for it.
      await sleep(450);
      await page.waitForFunction(() => window.__game.huts.viewed() !== null, null, { timeout: 20000 });
      await lookAt(page, cam);
      await settle(page, 1400);
      await page.screenshot({ path: file });
      console.log(`Saved ${file}`);
    };
    if (want('floor')) {
      const tag = process.env.FLOOR === 'before' ? 'before' : 'after';
      // The small Hut with its walls up and no roof yet, seen from above (the closest zoom, looking down into it); facing 0
      // (the viewer's first Hut: the same view on the 9b build and this one).
      for (const [t, hour] of [['day', DAY], ['21h', NIGHT]])
        await shoot(`${dir}/floor-${tag}-${t}.png`, { ...BASE, building: 0, size: 0, facing: 0, progress: 0.72, hour }, { altitude: 2, ahead: 1.6, back: 0.012 });
      if (['day', '21h'].every((t) => existsSync(`${dir}/floor-before-${t}.png`) && existsSync(`${dir}/floor-after-${t}.png`))) {
        const crop = { left: 800, top: 280, width: 960, height: 660 };
        const tiles = [];
        for (const t of ['day', '21h']) for (const w of ['before', 'after']) tiles.push(await sharp(`${dir}/floor-${w}-${t}.png`).extract(crop).resize(960, 660).toBuffer());
        await sharp({ create: { width: 1920, height: 1320, channels: 3, background: '#1a1714' } })
          .composite(tiles.map((input, k) => ({ input, left: (k % 2) * 960, top: Math.floor(k / 2) * 660 })))
          .png().toFile(`${dir}/floor-before-after.png`);
        console.log(`Saved ${dir}/floor-before-after.png (left before, right after; top day, bottom 21:00)`);
      }
    }
    const finishedClose = {};
    for (const [name, building] of LODGES) {
      if (!want('lodges') && !want('stages') && !want('compare')) break;
      // Shade: a lower, closer view (it is a mound); the others from a little further back.
      // The closest zoom (10 m eye height, 62 degrees from straight down), focused on the lodge from the door side.
      const close = { altitude: 10, ahead: name === 'shade' ? 1.5 : 1 };
      const mid = { altitude: 55, ahead: 0 };
      if (want('lodges') || want('compare')) {
        for (const [t, hour] of [['day', DAY], ['21h', NIGHT]]) {
          const f = `${dir}/lodge-${name}-close-${t}.png`;
          await shoot(f, { ...BASE, building, facing: 2, progress: 1, hour }, close);
          if (t === 'day') finishedClose[name] = f;
          if (want('lodges')) await shoot(`${dir}/lodge-${name}-mid-${t}.png`, { ...BASE, building, facing: 2, progress: 1, hour }, mid);
        }
      }
      if (want('stages')) {
        const files = [];
        for (const [label, progress, extra] of STAGES) {
          const f = `${dir}/st-${name}-${label.replace(' ', '')}.png`;
          await shoot(f, { ...BASE, building, facing: 2, progress, hour: DAY, ...(extra ?? {}) }, close);
          files.push([f, label]);
        }
        const crop = { left: 480, top: 200, width: 1600, height: 1040 };
        const tiles = await Promise.all(files.map(([f, label]) => sharp(f).extract(crop).resize(640, 416)
          .composite([{ input: Buffer.from(`<svg width="640" height="416"><rect x="0" y="0" width="${label.length * 13 + 20}" height="34" fill="#1a1714" opacity="0.75"/><text x="10" y="24" font-family="Segoe UI, sans-serif" font-size="20" fill="#f0e6d2">${label}</text></svg>`), left: 0, top: 0 }])
          .toBuffer()));
        await sharp({ create: { width: 1920, height: 1248, channels: 3, background: '#1a1714' } })
          .composite(tiles.map((input, k) => ({ input, left: (k % 3) * 640, top: Math.floor(k / 3) * 416 })))
          .png().toFile(`${dir}/stages-${name}.png`);
        for (const [f] of files) rmSync(f);
        console.log(`Saved ${dir}/stages-${name}.png`);
      }
      if (want('compare') && finishedClose[name]) {
        const ref = await sharp(`docs/reference/r3/${CONCEPTS[name]}.png`).resize({ height: 900 }).toBuffer();
        const refW = (await sharp(ref).metadata()).width;
        const ours = await sharp(finishedClose[name]).extract({ left: 380, top: 120, width: 1800, height: 1200 }).resize({ height: 900 }).toBuffer();
        const oursW = (await sharp(ours).metadata()).width;
        await sharp({ create: { width: refW + oursW + 20, height: 900, channels: 3, background: '#1a1714' } })
          .composite([{ input: ref, left: 0, top: 0 }, { input: ours, left: refW + 20, top: 0 }])
          .png().toFile(`${dir}/compare-${name}.png`);
        console.log(`Saved ${dir}/compare-${name}.png`);
      }
    }
    if (errors.length) console.log(`Viewer console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
    await page.close();
  }

  // ---- The interface: the build bar with the lodges, a lodge site selected (its panel) ----
  if (want('ui')) {
    const { page, errors } = await openGame(browser, 'start=match&village=small&perf=0&edge=0');
    await settle(page, 1000);
    await page.evaluate(() => window.__game.village.placeLodges(false));
    await sleep(9000);
    const st = await page.evaluate(() => window.__game.village.state());
    const site = st.lodges.find((l) => l.type === 5) ?? st.lodges[0];
    await page.evaluate((s) => {
      window.__game.setView({ dir: s.dir, altitude: 30, heading: 210 });
      window.__game.village.selectHut(s.id);
    }, site);
    await settle(page, 1500);
    await page.screenshot({ path: `${dir}/ui-lodge-panel.png` });
    console.log(`Saved ${dir}/ui-lodge-panel.png`);
    // The build bar (B with nothing selected), the Shieldbearer's ghost under the cursor.
    await page.evaluate(() => window.__game.village.selectHut(-1));
    await page.keyboard.press('KeyB');
    await page.evaluate(() => window.__game.village.startPlacing(0, 4));
    await page.mouse.move(1500, 820);
    await sleep(1200);
    await page.screenshot({ path: `${dir}/ui-build-bar.png` });
    console.log(`Saved ${dir}/ui-build-bar.png`);
    if (errors.length) console.log(`UI console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
    await page.close();
  }

  // ---- The game: the village with the four lodges, the Shade lodge from mid zoom, the build video ----
  if (want('village') || want('shade') || want('video')) {
    const video = want('video');
    const vdir = `${dir}/.video`;
    if (video) rmSync(vdir, { recursive: true, force: true });
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, ...(video ? { recordVideo: { dir: vdir, size: { width: 1280, height: 720 } } } : {}) });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
    });
    const { BASE_URL } = await import('./launch.mjs');
    // The match start (village 0: 3 Huts, 12 Kin) with 6 more Huts and 30 more Kin, so the village looks lived in.
    await page.goto(`${BASE_URL}?start=match&village=small&perf=0&edge=0`);
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 400000 });
    await page.evaluate(() => {
      const g = window.__game;
      g.village.setup(0, 6, 0, 0);
      g.kin.issue({ kind: 'spawnKin', village: 0, count: 30, wander: true });
    });
    await settle(page, 1500);
    // Four lodges placed round the player's village (finished at once for the stills; built by Kin for the video).
    const placed = await page.evaluate((finish) => window.__game.village.placeLodges(finish), !video);
    console.log('Lodges placed:', JSON.stringify(placed));
    if (video) {
      await page.evaluate(() => window.__game.setTimeOfDay(15));
      const c = await page.evaluate(() => window.__game.village.lodgeCentre());
      await page.evaluate((c) => window.__game.setView({ dir: c, altitude: 32, heading: 210 }), c);
      await settle(page, 500);
      // Sped up: the rules run 8x while the camera watches (four lodges, 8 builders each at most).
      await page.evaluate(() => window.__game.village.setSpeed(8));
      const t0 = Date.now();
      while (Date.now() - t0 < 150000) {
        await sleep(2000);
        const done = await page.evaluate(() => window.__game.village.lodgesDone());
        if (done >= 4) break;
      }
      await page.evaluate(() => window.__game.village.setSpeed(1));
      await sleep(4000);
      const vpath = await page.video().path();
      await context.close();
      renameSync(vpath, `${dir}/video-build-lodges.webm`);
      rmSync(vdir, { recursive: true, force: true });
      console.log(`Saved ${dir}/video-build-lodges.webm`);
    } else {
      await page.evaluate(() => window.__game.village.snapHuts());
      const c = await page.evaluate(() => window.__game.village.lodgeCentre());
      const shade = await page.evaluate(() => window.__game.village.lodgeDir(7));
      const views = [
        ['village', 'village-lodges-mid.png', { dir: c, altitude: 75, heading: 210 }, DAY],
        ['village', 'village-lodges-mid-21h.png', { dir: c, altitude: 75, heading: 210 }, NIGHT],
        ['shade', 'shade-mid.png', { dir: shade, altitude: 60, heading: 210 }, DAY],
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
        console.log(`Saved ${dir}/${file}  (${st.p.drawCalls} draws; buildings ${st.h.huts}, ${st.h.draws} draws, ${st.h.triangles} tris)`);
      }
      printWrongGpuWarning(await page.evaluate(() => window.__perf));
      await context.close();
    }
    if (errors.length) console.log(`Game console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
  }
} finally {
  await Promise.race([browser?.close(), sleep(20000)]);
  preview.kill();
}
void readdirSync;
process.exit(0);
