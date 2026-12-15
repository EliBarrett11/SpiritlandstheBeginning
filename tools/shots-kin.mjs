// npm run shots:kin (step 7b): the Kin. In the unit viewer (?view=unit): a turnaround of a man and a woman, compare.png
// beside the look target (docs/reference/r4/r4-1_kin_man.png, r4-1_kin_woman.png), standing on a slope with the
// foot IK on and off, and the four detail levels side by side. In the game: a walking group close up, the 400 Kin at
// mid zoom, a group carrying logs, golden hour and night; and two ~10 s videos (a group walking past at the closest
// zoom, and the crowd from mid zoom down to close). Run after `npm run build` (npm run shots:kin does both).
// Step 7b2 adds: walkgroup (the walking group beside 7b's), singlewalk (viewer video: walk, jog, stop, turn), and in
// the game with 100 Kin: life (village life at the closest zoom), talking (a pair, then a group of 4) and taskrun (6 Kin
// given a move order) videos.
// Step 7c adds: arms (the noodle-arm fix: arms-before-after.png and video-arms.webm, in the viewer).
// ONLY=arms,turnaround,compare,slope,lods,group,walkgroup,detail,crowd,carry,golden,night,video,singlewalk,life,talking,taskrun runs a subset.
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-07c';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const GOLDEN = 17.3;
const W = 2560, H = 1440;

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};
const hidePanels = (page) => page.addStyleTag({ content: '.hut-panel, #overlay, .budget { display: none !important; }' });

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;

  // ---- The unit viewer ----
  if (want('turnaround') || want('compare') || want('slope') || want('lods') || want('singlewalk') || want('arms') || want('clips')) {
    const { page, errors } = await openGame(browser, 'view=unit&scene=empty&perf=0');
    await hidePanels(page);
    await page.evaluate((h) => window.__game.kin.view({ hour: h }), GOLDEN);
    await settle(page, 1500);
    const view = async (v, wait = 900) => {
      await page.evaluate((v) => window.__game.kin.view(v), v);
      await sleep(wait);
    };
    // A full-height person, centred: crop the middle of the frame.
    const crop = { left: Math.round(W / 2 - 330), top: 40, width: 660, height: H - 80 };
    const grab = async (v) => {
      await view(v);
      return sharp(await page.screenshot()).extract(crop).png().toBuffer();
    };
    const people = [
      ['man', { body: 0, skin: 1.5, hair: 2, hairTone: 1, beard: 0 }],
      ['woman', { body: 4, skin: 2.2, hair: 1, hairTone: 0, beard: 0 }],
    ];
    const BASE = { clip: 0, speed: 0, carry: 0, ik: 1, lod: 1, facing: 0, dist: 4.4, height: 1.0, spot: 0, tribe: 0 };
    const fronts = {};
    if (want('turnaround') || want('compare')) {
      for (const [name, look] of people) {
        const tiles = [];
        for (const yaw of [0, 45, 90, 180, 270]) tiles.push(await grab({ ...BASE, ...look, yaw }));
        fronts[name] = tiles;
        await sharp({ create: { width: crop.width * tiles.length, height: crop.height, channels: 3, background: '#000' } })
          .composite(tiles.map((t, i) => ({ input: t, left: i * crop.width, top: 0 })))
          .png().toFile(`${dir}/turnaround-${name}.png`);
        console.log(`Saved ${dir}/turnaround-${name}.png`);
      }
    }
    if (want('compare')) {
      // Each look target beside our front and three-quarter views, all at the same height.
      const rows = [];
      for (const [name] of people) {
        const ref = await sharp(`docs/reference/r4/r4-1_kin_${name}.png`).resize({ height: crop.height }).png().toBuffer();
        const rw = (await sharp(ref).metadata()).width;
        const tiles = [ref, fronts[name][0], fronts[name][1]];
        const widths = [rw, crop.width, crop.width];
        let x = 0;
        rows.push(await sharp({ create: { width: widths.reduce((a, b) => a + b), height: crop.height, channels: 3, background: '#000' } })
          .composite(tiles.map((t, i) => { const o = { input: t, left: x, top: 0 }; x += widths[i]; return o; }))
          .png().toBuffer());
      }
      const ws = await Promise.all(rows.map(async (r) => (await sharp(r).metadata()).width));
      await sharp({ create: { width: Math.max(...ws), height: crop.height * rows.length, channels: 3, background: '#000' } })
        .composite(rows.map((r, i) => ({ input: r, left: 0, top: i * crop.height })))
        .png().toBuffer()
        .then((b) => sharp(b).resize({ height: 1440 }).png().toFile(`${dir}/compare.png`));
      console.log(`Saved ${dir}/compare.png`);
    }
    if (want('slope')) {
      // Standing side-on across the slope's fall line, IK off then on; a wider frame so both feet and the ground show.
      const tiles = [];
      for (const ik of [0, 1]) {
        // Grass off for this shot only (it hides the feet).
        await page.evaluate(() => window.__game.setEffects({ grass: false, plants: false }));
        await view({ ...BASE, ...people[0][1], spot: 1, facing: 0, yaw: 90, dist: 4.2, height: 0.9, ik }, 1500);
        tiles.push(await sharp(await page.screenshot()).extract({ left: W / 2 - 500, top: 100, width: 1000, height: 1300 }).png().toBuffer());
      }
      await sharp({ create: { width: 2000, height: 1300, channels: 3, background: '#000' } })
        .composite(tiles.map((t, i) => ({ input: t, left: i * 1000, top: 0 })))
        .png().toFile(`${dir}/slope-ik-off-on.png`);
      await page.evaluate(() => window.__game.setEffects({ grass: true, plants: true }));
      console.log(`Saved ${dir}/slope-ik-off-on.png (left: IK off, right: IK on)`);
    }
    if (want('lods')) {
      // Close (with IK), close crowd, mid, far, and the far stand-in, seen from the same 3 m.
      const tiles = [];
      for (const lod of [0, 1, 2, 3, 4]) tiles.push(await grab({ ...BASE, ...people[0][1], yaw: 30, lod }));
      await sharp({ create: { width: crop.width * tiles.length, height: crop.height, channels: 3, background: '#000' } })
        .composite(tiles.map((t, i) => ({ input: t, left: i * crop.width, top: 0 })))
        .png().toFile(`${dir}/detail-levels.png`);
      console.log(`Saved ${dir}/detail-levels.png (auto, close, mid, far, stand-in)`);
    }
    if (want('singlewalk')) {
      // Side on, the closest detail level: walk (1.3 m/s), jog (2.6 m/s), stop, then a quarter turn on the spot.
      await view({ ...BASE, ...people[0][1], yaw: 90, dist: 5.2, height: 1.0, lod: 0, speed: 0 }, 1500);
      await page.screencast.start({ path: `${dir}/video-single-walk.webm`, size: { width: 1280, height: 720 }, fps: 30 });
      await sleep(600);
      for (const [speed, ms] of [[0.6, 700], [1.3, 2600], [2.6, 3000], [0, 2200]]) await view({ speed }, ms);
      // The camera stays put while the person turns (the viewer's yaw is measured from the facing).
      for (let f = 0; f <= 90; f += 6) await view({ facing: f, yaw: 90 - f }, 60);
      await sleep(1500);
      await page.screencast.stop();
      await view({ facing: 0 }, 300);
      console.log(`Saved ${dir}/video-single-walk.webm`);
    }
    if (want('clips')) {
      // Step 7c: every new clip at six moments, side-on (a sheet per group of clips).
      const names = await page.evaluate(() => window.__game.kin.clipNames());
      const fresh = names.slice(names.indexOf('chop'), names.indexOf('drown') + 1);
      const only7c = process.env.CLIPS ? process.env.CLIPS.split(',') : fresh;
      const cw = 300, chh = 520;
      const crop7 = { left: Math.round(W / 2 - 600), top: 120, width: 1200, height: 1240 };
      const rows = [];
      for (const name of only7c) {
        const meta = await page.evaluate((n) => window.__game.kin.clipInfo(n), name);
        const tiles = [];
        for (let k = 0; k < 6; k++) {
          const t = ((meta.frames - 1) / 30) * (k / 5);
          await page.evaluate((t) => window.__game.kin.setViewerFix({ t }), t);
          const yaw = name.startsWith('get-up') || name.startsWith('knock') || name.startsWith('die') ? 90 : 70;
          tiles.push(await sharp(await grab({ ...BASE, ...people[0][1], clip: names.indexOf(name) + 1, yaw, dist: 5.2, height: 0.9, lod: 0 })).resize(cw, chh, { fit: 'cover' }).png().toBuffer());
        }
        const label = Buffer.from(`<svg width="${cw * 6}" height="28"><rect width="100%" height="100%" fill="#111"/><text x="8" y="20" font-size="18" font-family="monospace" fill="#eee">${name} (${meta.source}${meta.post ? ', code: ' + meta.post : ''}) ${meta.frames} frames</text></svg>`);
        rows.push(await sharp({ create: { width: cw * 6, height: chh + 28, channels: 3, background: '#000' } })
          .composite([{ input: label, left: 0, top: 0 }, ...tiles.map((t, i) => ({ input: t, left: i * cw, top: 28 }))]).png().toBuffer());
      }
      await page.evaluate(() => window.__game.kin.setViewerFix(null));
      for (let g = 0; g < rows.length; g += 6) {
        const part = rows.slice(g, g + 6);
        const file = `${dir}/clips-${g / 6 + 1}.png`;
        await sharp({ create: { width: cw * 6, height: (chh + 28) * part.length, channels: 3, background: '#000' } })
          .composite(part.map((r, i) => ({ input: r, left: 0, top: i * (chh + 28) }))).png().toFile(file);
        console.log(`Saved ${file}`);
      }
    }
    if (want('arms')) {
      // Step 7c, the noodle-arm fix. A before/after of the worst cross-fade (idle-a into talk-a, half way, 0.7 s in:
      // with the old blend the right arm was 3.3 times its length), then a video side-on and front-on: talk, the fade
      // into listen, listen, walk, jog and stop.
      const fixed = async (legacy) => {
        await page.evaluate((l) => { window.__game.kin.setLegacyBlend(l); window.__game.kin.setViewerFix({ t: 0.7, fade: 'talk-a', w: 0.5 }); }, legacy);
        return grab({ ...BASE, ...people[0][1], clip: 1, yaw: 20, dist: 3.6, height: 1.1, lod: 0 });
      };
      const before = await fixed(true), after = await fixed(false);
      await page.evaluate(() => { window.__game.kin.setLegacyBlend(false); window.__game.kin.setViewerFix(null); });
      await sharp({ create: { width: crop.width * 2, height: crop.height, channels: 3, background: '#000' } })
        .composite([{ input: before, left: 0, top: 0 }, { input: after, left: crop.width, top: 0 }])
        .png().toFile(`${dir}/arms-before-after.png`);
      console.log(`Saved ${dir}/arms-before-after.png (left: the old blend, right: 7c)`);
      await view({ ...BASE, ...people[0][1], clip: 9, yaw: 90, dist: 4.6, height: 1.0, lod: 0, speed: 0 }, 1500);
      await page.screencast.start({ path: `${dir}/video-arms.webm`, size: { width: 1280, height: 720 }, fps: 30 });
      for (const yaw of [90, 0]) {
        await view({ yaw, clip: 9 }, 2500);
        // The talk-to-listen fade, slowed down to 1.5 s.
        for (let w = 0; w <= 1.0001; w += 0.05) {
          await page.evaluate((w) => window.__game.kin.setViewerFix({ t: 1.2 + w * 1.5, fade: 'listen-b', w }), w);
          await sleep(75);
        }
        await page.evaluate(() => window.__game.kin.setViewerFix(null));
        await view({ clip: 11 }, 2000);
        await view({ clip: 0, speed: 0 }, 600);
        for (const [speed, ms] of [[1.3, 2200], [2.6, 2400], [1.3, 1200], [0, 2200]]) await view({ speed }, ms);
      }
      await page.screencast.stop();
      console.log(`Saved ${dir}/video-arms.webm`);
    }
    if (errors.length) console.log('Viewer console:\n' + errors.slice(0, 10).join('\n'));
    await page.context().close();
  }

  // ---- The game: 400 Kin wandering round village 0 ----
  const gameShots = ['group', 'walkgroup', 'detail', 'crowd', 'carry', 'golden', 'night', 'video'].filter(want);
  if (gameShots.length) {
    const video = want('video');
    const { page, errors } = await openGame(browser, 'perf=0&standins=400');
    await hidePanels(page);
    await settle(page, 3000);
    // A group of 12 Kin near the first one: send them 25 m across the village, camera at the closest zoom on them.
    const group = async ({ carry = false, hour = GOLDEN } = {}) => {
      return page.evaluate(({ carry, hour }) => {
        const g = window.__game, k = g.kin;
        g.setTimeOfDay(hour);
        const list = k.list();
        const d0 = g.standInDir(0);
        const near = list.map((u, i) => ({ id: u.id, i, d: g.standInDir(i) }))
          .sort((a, b) => (b.d[0] * d0[0] + b.d[1] * d0[1] + b.d[2] * d0[2]) - (a.d[0] * d0[0] + a.d[1] * d0[1] + a.d[2] * d0[2]))
          .slice(0, 12);
        const ids = near.map((u) => u.id);
        // Send them ~30 m on, towards the village centre (on land).
        const v0 = g.villages[0];
        const t = d0.map((c, i) => c + (v0[i] - c) * 0.6);
        const n = Math.hypot(...t);
        const U = k.sphereUnits;
        k.issue({ kind: 'wander', ids, on: false });
        const carrying = list.filter((u) => ids.includes(u.id) && u.carrying).length > 0;
        if (carry !== carrying) k.issue({ kind: 'toggleCarry', ids });
        k.issue({ kind: 'moveUnits', ids, target: t.map((c) => Math.round((c / n) * U)) });
        k.select([]);
        return { ids, idx: near.map((u) => u.i), from: d0, to: t.map((c) => c / n) };
      }, { carry, hour });
    };
    // Village life (step 7b2) spreads the Kin over the whole village: first gather the 12 where the first one stands,
    // then send them on.
    const gathered = async (opts) => {
      const g = await group(opts);
      const send = (to) => page.evaluate(({ ids, to }) => { const k = window.__game.kin; k.issue({ kind: 'moveUnits', ids, target: to.map((c) => Math.round(c * k.sphereUnits)) }); }, { ids: g.ids, to });
      await send(g.from);
      await sleep(12000);
      await send(g.to);
      return g;
    };
    // Camera at the closest zoom, a little ahead of the group (where it is now) on its path, looking back at it.
    const watch = async (g, ahead = 0.35, altitude = 0) => {
      await sleep(2500);
      return page.evaluate(({ g, ahead, altitude }) => {
        const gm = window.__game;
        const c = [0, 0, 0];
        for (const i of g.idx) gm.standInDir(i).forEach((x, k) => (c[k] += x));
        const n = Math.hypot(...c);
        const now = c.map((x) => x / n);
        const at = now.map((x, i) => x + (g.to[i] - x) * ahead);
        gm.setView({ dir: at, altitude, toward: now.map((x, i) => 2 * x - g.to[i]) });
      }, { g, ahead, altitude });
    };
    const shot = async (name) => {
      await page.screenshot({ path: `${dir}/${name}.png` });
      const s = await page.evaluate(() => window.__game.kin.stats());
      console.log(`Saved ${dir}/${name}.png  (close ${s.posed} IK + ${s.close}, mid ${s.mid}, far ${s.far}, stand-ins ${s.standIns})`);
    };
    if (want('group')) {
      const g = await gathered();
      await watch(g, 0.2);
      await settle(page, 1500);
      await shot('walking-group-close');
    }
    if (want('walkgroup')) {
      // The group on a move order (step 7b2: orders jog) beside 7b's walking group, same framing: the middle of the frame.
      const g = await gathered();
      await watch(g, 0.2);
      await settle(page, 1500);
      await shot('walking-group-close');
      const crop = { left: 640, top: 360, width: 1280, height: 720 };
      const before = await sharp('docs/shots/step-07b/walking-group-close.png').extract(crop).png().toBuffer();
      const after = await sharp(`${dir}/walking-group-close.png`).extract(crop).png().toBuffer();
      await sharp({ create: { width: 2560, height: 720, channels: 3, background: '#000' } })
        .composite([{ input: before, left: 0, top: 0 }, { input: after, left: 1280, top: 0 }])
        .png().toFile(`${dir}/walking-group-before-after.png`);
      console.log(`Saved ${dir}/walking-group-before-after.png (left 7b, right 7b2)`);
    }
    if (want('detail')) {
      // 4h self-check: the closest zoom on a standing Kin, mid-afternoon with the sun behind the camera; the middle
      // 900 x 1100 real pixels, beside r4-1 (man) and the same crop of 7b's golden-hour close shot.
      const i = await page.evaluate(() => {
        const g = window.__game, list = g.kin.list();
        g.setTimeOfDay(15.5);
        const k = list.findIndex((u) => u.activity === 0 && !u.group);
        g.setView({ dir: g.standInDir(Math.max(0, k)), altitude: 0, heading: 70 });
        return k;
      });
      await settle(page, 3000);
      await shot('detail-closest-full');
      const crop = { left: Math.round(W / 2 - 450), top: Math.round(H / 2 - 600), width: 900, height: 1100 };
      const now = await sharp(`${dir}/detail-closest-full.png`).extract(crop).png().toBuffer();
      const before = await sharp('docs/shots/step-07b/golden-hour-close.png').extract(crop).png().toBuffer();
      const ref = await sharp('docs/reference/r4/r4-1_kin_man.png').resize({ height: 1100 }).png().toBuffer();
      const rw = (await sharp(ref).metadata()).width;
      await sharp({ create: { width: rw + 1800, height: 1100, channels: 3, background: '#000' } })
        .composite([{ input: ref, left: 0, top: 0 }, { input: before, left: rw, top: 0 }, { input: now, left: rw + 900, top: 0 }])
        .png().toFile(`${dir}/detail-closest.png`);
      console.log(`Saved ${dir}/detail-closest.png (r4-1, 7b, 7b2 at real pixels; Kin ${i})`);
    }
    if (want('carry')) {
      const g = await gathered({ carry: true });
      await watch(g, 0.2);
      await settle(page, 1500);
      await shot('carry-group');
      await page.evaluate((ids) => window.__game.kin.issue({ kind: 'toggleCarry', ids }), g.ids);
    }
    if (want('crowd')) {
      await page.evaluate((h) => { const g = window.__game; g.setTimeOfDay(h); g.setView({ dir: g.villages[0], altitude: 70, heading: 250 }); }, GOLDEN);
      await settle(page, 2500);
      await shot('crowd-400-mid');
    }
    if (want('golden')) {
      await page.evaluate((h) => { const g = window.__game; g.setTimeOfDay(h); g.setView({ dir: g.standInDir(3), altitude: 0, heading: 250 }); }, 17.6);
      await settle(page, 2500);
      await shot('golden-hour-close');
    }
    if (want('night')) {
      await page.evaluate(() => { const g = window.__game; g.setTimeOfDay(22.5); g.setView({ dir: g.standInDir(3), altitude: 0, heading: 250 }); });
      await settle(page, 2500);
      await shot('night-close');
    }
    if (video) {
      // Two ~10 s clips with Playwright's screencast (1280 x 720 webm): a group walking past at the closest zoom, and the
      // crowd from mid zoom easing down to the closest zoom.
      const g = await gathered();
      await watch(g, 0.45);
      await settle(page, 300);
      await page.screencast.start({ path: `${dir}/video-group-walking.webm`, size: { width: 1280, height: 720 }, fps: 30 });
      await sleep(10000);
      await page.screencast.stop();
      console.log(`Saved ${dir}/video-group-walking.webm`);
      await page.evaluate(() => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 90, heading: 250 }); });
      await settle(page, 1500);
      await page.screencast.start({ path: `${dir}/video-crowd-zoom.webm`, size: { width: 1280, height: 720 }, fps: 30 });
      await sleep(1000);
      await page.evaluate(() => window.__game.zoomTo(0));
      await sleep(9000);
      await page.screencast.stop();
      console.log(`Saved ${dir}/video-crowd-zoom.webm`);
    }
    if (errors.length) console.log('Game console:\n' + errors.slice(0, 10).join('\n'));
    await page.context().close();
  }

  // ---- The game with 100 Kin: village life, talking, a task run (step 7b2) ----
  const lifeShots = ['life', 'talking', 'taskrun'].filter(want);
  if (lifeShots.length) {
    const { page, errors } = await openGame(browser, 'perf=0&standins=100');
    await hidePanels(page);
    // Mid-afternoon, the sun behind the camera (golden hour from this side put everyone in silhouette).
    await page.evaluate(() => window.__game.setTimeOfDay(15.5));
    await settle(page, 3000);
    // 25 s of village life first (they spread from where they were spawned into strolls, talks and rests).
    await sleep(25000);
    const rec = async (name, ms, during) => {
      await page.screencast.start({ path: `${dir}/${name}.webm`, size: { width: 1280, height: 720 }, fps: 30 });
      if (during) await during();
      else await sleep(ms);
      await page.screencast.stop();
      console.log(`Saved ${dir}/${name}.webm`);
    };
    // The camera at the closest zoom on a point, looking from a side (heading in degrees).
    const look = (dir, heading = 70, altitude = 0) => page.evaluate(({ dir, heading, altitude }) => window.__game.setView({ dir, altitude, heading }), { dir, heading, altitude });
    // A talk group of a given size (its members' mean direction), or null.
    const talkGroup = (size) => page.evaluate((size) => {
      const g = window.__game, list = g.kin.list();
      const by = new Map();
      list.forEach((u, i) => u.group && by.set(u.group, [...(by.get(u.group) ?? []), i]));
      for (const idx of by.values()) {
        if (idx.length !== size) continue;
        const c = [0, 0, 0];
        for (const i of idx) g.standInDir(i).forEach((x, k) => (c[k] += x));
        const n = Math.hypot(...c);
        return c.map((x) => x / n);
      }
      return null;
    }, size);
    if (want('life')) {
      await look(await page.evaluate(() => window.__game.villages[0]));
      await settle(page, 3000);
      await rec('video-village-life', 10000);
    }
    if (want('talking')) {
      let pair = null, four = null;
      for (let t = 0; t < 60 && !(pair && four); t++) {
        pair = pair ?? (await talkGroup(2));
        four = four ?? (await talkGroup(4));
        if (!(pair && four)) await sleep(1000);
      }
      await rec('video-talking', 0, async () => {
        if (pair) {
          await look(pair);
          await sleep(7000);
        }
        if (four) {
          await look(four);
          await sleep(8000);
        }
      });
      if (!pair || !four) console.log(`  (found: pair ${!!pair}, group of 4 ${!!four})`);
    }
    if (want('taskrun')) {
      // 6 Kin near the village centre sent 20 m away: they jog there and settle.
      const g = await page.evaluate(() => {
        const gm = window.__game, k = gm.kin, list = k.list();
        const v0 = gm.villages[0];
        const near = list.map((u, i) => ({ id: u.id, i, d: gm.standInDir(i) }))
          .sort((a, b) => (b.d[0] * v0[0] + b.d[1] * v0[1] + b.d[2] * v0[2]) - (a.d[0] * v0[0] + a.d[1] * v0[1] + a.d[2] * v0[2]))
          .slice(0, 6);
        const c = [0, 0, 0];
        for (const u of near) u.d.forEach((x, i) => (c[i] += x));
        const n = Math.hypot(...c);
        const from = c.map((x) => x / n);
        // 20 m along a tangent.
        const ax = Math.abs(from[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const tan = [from[1] * ax[2] - from[2] * ax[1], from[2] * ax[0] - from[0] * ax[2], from[0] * ax[1] - from[1] * ax[0]];
        const tl = Math.hypot(...tan);
        const to = from.map((x, i) => x + (tan[i] / tl) * (20 / 200));
        const tn = Math.hypot(...to);
        return { ids: near.map((u) => u.id), idx: near.map((u) => u.i), from, to: to.map((x) => x / tn) };
      });
      // The camera halfway along, looking back at them from the side.
      await page.evaluate((g) => window.__game.setView({ dir: g.from.map((x, i) => (x + g.to[i]) / 2), altitude: 0, toward: g.from }), g);
      // (The camera flies there: let it arrive before recording.)
      await settle(page, 3000);
      await rec('video-task-run', 0, async () => {
        await sleep(1000);
        await page.evaluate((g) => {
          const k = window.__game.kin;
          k.select(g.ids);
          k.issue({ kind: 'moveUnits', ids: g.ids, target: g.to.map((c) => Math.round(c * k.sphereUnits)) });
        }, g);
        await sleep(9500);
      });
      await page.evaluate(() => window.__game.kin.select([]));
    }
    if (errors.length) console.log('Life console:\n' + errors.slice(0, 10).join('\n'));
    await page.context().close();
  }
} finally {
  if (browser) await browser.close();
  preview.kill();
}
