// npm run shots: close / mid / coast / mountain / planet / overlay PNGs at 2560 x 1440, 10 m ground close-ups, sea views,
// and sunset / noon / night / day-night-line views.
// ONLY=close,ground-beach limits the run to some shots (handy while tuning).
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-00';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;
  const { page, errors } = await openGame(browser, 'perf=0&standins=400');
  const village = await page.evaluate(() => window.__game.villages[0]);
  const allVillages = await page.evaluate(() => window.__game.villages);
  // The rival village nearest to village 0 (largest dot product of directions).
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const nearest = allVillages.slice(1).reduce((a, b) => (dot(b, village) > dot(a, village) ? b : a));
  const lm = await page.evaluate(() => window.__game.landmarks());
  const spots = await page.evaluate(() => window.__game.groundSpots());
  console.log('Ground spots:', JSON.stringify(spots));

  // Views: dir = surface direction, altitude in metres (clamped to the camera's zoom range),
  // heading in degrees clockwise from north, or toward = a direction to face.
  const shots = [
    // Closest zoom in village 0, centred on a red stand-in, facing the sea.
    { file: 'close.png', view: { dir: 'standin0', altitude: 0, toward: lm.village0Sea }, overlay: false },
    // Village 0's headland and coast from about 300 m.
    { file: 'mid.png', view: { dir: village, altitude: 300, toward: lm.village0Sea }, overlay: false },
    // A cliff coast close up, low angle: centred on the cliff, seen from the sea.
    { file: 'coast.png', view: { dir: lm.cliff, altitude: 18, toward: lm.cliff.map((c, k) => 2 * c - lm.cliffSea[k]) }, overlay: false },
    // The highest (snowy) ridge from about 150 m.
    { file: 'mountain.png', view: { dir: lm.peak, altitude: 150, heading: 200 }, overlay: false },
    { file: 'planet.png', view: { dir: village, altitude: 1e9, heading: 0 }, overlay: false },
    { file: 'overlay.png', view: { dir: village, altitude: 300, toward: lm.village0Sea }, overlay: true },
    // Closest zoom (10 m) on each ground material.
    { file: 'ground-grass.png', view: { dir: spots.grass ?? village, altitude: 10, heading: 30 }, overlay: false },
    { file: 'ground-earth-village.png', view: { dir: village, altitude: 10, toward: lm.village0Sea }, overlay: false },
    { file: 'ground-beach.png', view: { dir: spots.sand ?? lm.village0Sea, altitude: 10, toward: lm.village0Sea }, overlay: false },
    { file: 'ground-rock-cliff.png', view: { dir: lm.cliff, altitude: 10, toward: lm.cliff.map((c, k) => 2 * c - lm.cliffSea[k]) }, overlay: false },
    { file: 'ground-forest-floor.png', view: { dir: spots.forest ?? village, altitude: 10, heading: 120 }, overlay: false },
    // Times of day (hours at home; the others use the default late afternoon).
    { file: 'sunset-close.png', view: { dir: 'standin0', altitude: 0, heading: 250 }, overlay: false, time: 17.7 },
    { file: 'sunset-mid.png', view: { dir: village, altitude: 300, heading: 250 }, overlay: false, time: 17.7 },
    { file: 'noon-mid.png', view: { dir: village, altitude: 300, toward: lm.village0Sea }, overlay: false, time: 12 },
    { file: 'night-mid.png', view: { dir: village, altitude: 300, toward: lm.village0Sea }, overlay: false, time: 22.5 },
    // From space with the day/night line across the planet.
    { file: 'planet-terminator.png', view: { dir: village, altitude: 1e9, heading: 0 }, overlay: false, time: 18.5 },
    // The sea (step 4): beach foam close up, surf on rock, turquoise shallows, the sun and moon paths, glint from space.
    { file: 'beach-close.png', view: { dir: spots.sand ?? lm.village0Sea, altitude: 12, toward: lm.village0Sea }, overlay: false },
    { file: 'cliff-surf.png', view: { dir: lm.cliffSea, altitude: 40, toward: lm.cliff }, overlay: false },
    { file: 'shallows.png', view: { dir: spots.sand ?? lm.village0Sea, altitude: 60, toward: lm.village0Sea }, overlay: false },
    { file: 'sunset-sea.png', view: { dir: lm.cliffSea, altitude: 30, heading: 250 }, overlay: false, time: 17.5 },
    { file: 'night-sea.png', view: { dir: lm.cliffSea, altitude: 30, heading: 340 }, overlay: false, time: 21 },
    { file: 'planet-glint.png', view: { dir: village, altitude: 1e9, heading: 0 }, overlay: false, time: 13 },
    // Trees (step 5a). spot: a forest edge / birch grove found from the tree list; the view centres part-way to it.
    { file: 'forest-edge-close.png', spot: 'edge', toward: 1.1, view: { altitude: 10 }, overlay: false },
    // Into a forest at the closest zoom: centred 12 m inside an edge, eye at 10 m under the crowns (the crown
    // clearance is off for this shot only), tilted to the 70 degree limit (the camera cannot look up).
    { file: 'forest-floor-close.png', spot: 'edge', toward: 1.55, view: { altitude: 10 }, canopy: false, tilt: 10, overlay: false },
    { file: 'birch-grove.png', spot: 'grove', toward: 1, view: { altitude: 30 }, overlay: false },
    { file: 'forest-mid.png', view: { dir: spots.forest ?? village, altitude: 300, heading: 30 }, overlay: false },
    // Looking through a forest edge towards the low sun (leaves lit from behind).
    { file: 'sunset-forest.png', spot: 'edge', toward: 0.5, view: { altitude: 10 }, sunSide: true, overlay: false, time: 17.6 },
    // Step 5r: closest zoom in village 0 looking toward the nearest rival village.
    { file: 'village0-to-rival.png', view: { dir: village, altitude: 0, toward: nearest }, overlay: false },
    // Step 5b: a meadow at the closest zoom in golden-hour light; a cliff-and-scree coast from mid zoom; a boulder
    // field on high ground (centred on the largest high-ground or cliff-top boulder from the rules).
    { file: 'meadow-golden.png', view: { dir: spots.grass ?? village, altitude: 0, heading: 250 }, overlay: false, time: 17.3 },
    { file: 'cliff-scree-coast.png', view: { dir: lm.cliffSea, altitude: 70, toward: lm.cliff }, overlay: false },
    { file: 'boulder-field.png', boulder: true, view: { altitude: 14, heading: 40 }, overlay: false },
  ].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.file.replace('.png', '')));
  await sleep(1500);
  for (const s of shots) {
    await page.evaluate(async ({ view, overlay, time, spot, toward, canopy, tilt, heading, sunSide, boulder }) => {
      window.__game.setTimeOfDay(time ?? 14.25);
      // The sun direction updates on the next frame.
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      window.__game.trees.setCanopyClearance(canopy !== false);
      if (spot) {
        const sp = window.__game.trees.findSpot(spot, window.__game.villages[0], sunSide ? window.__game.trees.sunDir() : null);
        const t = toward ?? 0;
        const d = sp.stand.map((c, k) => c * (1 - t) + sp.tree[k] * t);
        view = heading === undefined ? { ...view, dir: d, toward: sp.tree } : { ...view, dir: d, heading };
      }
      if (boulder) {
        // The boulder with the most others within 15 m (meadow, high ground or cliff top), weighted by size.
        const b = window.__game.ground.boulders();
        const dirs = Array.from({ length: b.count }, (_, k) => window.__game.ground.boulderDir(k));
        let best = 0;
        let bestScore = -1;
        for (let k = 0; k < b.count; k++) {
          if (b.kind[k] > 2) continue;
          let score = 0;
          for (let q = 0; q < b.count; q++) {
            const d = Math.hypot(dirs[k][0] - dirs[q][0], dirs[k][1] - dirs[q][1], dirs[k][2] - dirs[q][2]) * 200;
            if (d < 15) score += b.diamCm[q] / 100;
          }
          if (score > bestScore) [best, bestScore] = [k, score];
        }
        view = { ...view, dir: window.__game.ground.boulderDir(best) };
      }
      // 'standin0': centre on red stand-in 0 (its position right now) so people fill the close shot.
      if (view.dir === 'standin0') view = { ...view, dir: window.__game.standInDir(0) };
      window.__game.setView(view);
      window.__game.setTiltOffset(tilt ?? 0);
      window.__game.setOverlay(overlay);
    }, s);
    // Let the terrain chunks for this view finish building, then a few more frames.
    const t0 = Date.now();
    // Settled = nothing pending on 4 polls in a row (slow software GPUs draw ~1 frame a second).
    let calm = 0;
    while (Date.now() - t0 < 120000 && calm < 4) {
      await sleep(700);
      calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
    }
    // Exposure eases to the new time of day over about 2 s.
    await sleep(s.overlay ? 2500 : s.time !== undefined ? 3000 : 800);
    await page.screenshot({ path: `${dir}/${s.file}`, timeout: 120000 });
    const c = await page.evaluate(() => window.__game.camera());
    const p = await page.evaluate(() => window.__perf);
    console.log(
      `Saved ${dir}/${s.file}  (altitude ${c.altitude.toFixed(1)} m, tilt ${c.tilt.toFixed(1)} deg, eye clearance ${c.clearance.toFixed(1)} m, ` +
        `${p.drawCalls} draws, ${p.triangles} tris, ${p.terrainChunks} chunks, ${((Date.now() - t0) / 1000).toFixed(0)} s)`,
    );
  }
  // Step 5r: the planet from space, both sides (a tetrahedron shows at most 3 corners at once), the 4 villages marked.
  if (!process.env.ONLY || process.env.ONLY.split(',').includes('planet-villages')) {
    const V = allVillages;
    const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
    const sides = [unit(V[0].map((c, k) => c + V[1][k])), unit(V[2].map((c, k) => c + V[3][k]))];
    const parts = [];
    const names = ['red', 'blue', 'green', 'gold'];
    for (const [k, side] of sides.entries()) {
      // Midday on each side: 13:00 at home, then 01:00 at home (noon on the far side).
      await page.evaluate(({ d, h }) => { window.__game.setTimeOfDay(h); window.__game.setOverlay(false); window.__game.setTiltOffset(0); window.__game.setView({ dir: d, altitude: 1e9, heading: 0 }); }, { d: side, h: k === 0 ? 13 : 1 });
      let calm = 0;
      for (let k = 0; k < 120 && calm < 4; k++) { await sleep(700); calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0; }
      await sleep(3000);
      const shot = await page.screenshot();
      const vw = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
      const marks = await page.evaluate((vs) => vs.map((v) => window.__game.project(v, 15)), V);
      const meta = await sharp(shot).metadata();
      const sx = meta.width / vw.w;
      const svg = marks.map((m, i) => m.facing
        ? `<circle cx="${m.x * sx}" cy="${m.y * sx}" r="${34 * sx}" fill="none" stroke="white" stroke-width="${4 * sx}"/><text x="${m.x * sx + 44 * sx}" y="${m.y * sx + 12 * sx}" font-family="Arial, sans-serif" font-weight="bold" font-size="${30 * sx}" fill="white" stroke="black" stroke-width="${5 * sx}" paint-order="stroke">Village ${i} (${names[i]})</text>`
        : '').join('');
      const marksPng = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">${svg}</svg>`))
        .resize(meta.width, meta.height, { fit: 'fill' }).png().toBuffer();
      parts.push(await sharp(await sharp(shot).composite([{ input: marksPng }]).png().toBuffer()).resize(1280, 720, { fit: 'cover' }).toBuffer());
    }
    await sharp({ create: { width: 2568, height: 720, channels: 3, background: '#000' } })
      .composite(parts.map((input, i) => ({ input, left: i * 1288, top: 0 })))
      .png()
      .toFile(`${dir}/planet-villages.png`);
    console.log(`Saved ${dir}/planet-villages.png`);
  }
  // Wind (step 5a): three frames 0.6 s apart close to birches, side by side.
  if (!process.env.ONLY || process.env.ONLY.split(',').includes('wind-strip')) {
    await page.evaluate(() => {
      const g = window.__game;
      g.setTimeOfDay(14.25);
      g.trees.setCanopyClearance(true);
      g.setTiltOffset(0);
      g.setOverlay(false);
      const sp = g.trees.findSpot('grove', g.villages[0]);
      g.setView({ dir: sp.tree, altitude: 12, toward: sp.tree.map((c, k) => 2 * c - sp.stand[k]) });
    });
    await sleep(4000);
    const frames = [];
    for (let i = 0; i < 3; i++) {
      // The middle of the view at twice the size, so the movement shows.
      frames.push(await page.screenshot({ timeout: 120000, clip: { x: 640, y: 200, width: 1280, height: 720 } }));
      await sleep(600);
    }
    const w = 1280, h = 720;
    const parts = await Promise.all(frames.map((f) => sharp(f).resize(w, h).toBuffer()));
    await sharp({ create: { width: w * 3 + 16, height: h, channels: 3, background: '#111' } })
      .composite(parts.map((input, i) => ({ input, left: i * (w + 8), top: 0 })))
      .png()
      .toFile(`${dir}/wind-strip.png`);
    console.log(`Saved ${dir}/wind-strip.png`);
  }
  // The impostor atlas baked at load (one column per variant, one row per view), over grey.
  if (!process.env.ONLY || process.env.ONLY.split(',').includes('impostor-atlas')) {
    for (const which of ['colour', 'normal']) {
      const parts = [];
      let W = 0, H = 0;
      for (let y = 0; ; y += 128) {
        const a = await page.evaluate(([wh, yy]) => window.__game.trees.atlas(wh, yy, 128), [which, y]);
        W = a.width;
        H = a.height;
        parts.push(Buffer.from(a.data, 'base64'));
        if (y + 128 >= H) break;
      }
      await sharp(Buffer.concat(parts), { raw: { width: W, height: H, channels: 4 } }).flatten({ background: '#808080' }).png().toFile(`${dir}/impostor-atlas-${which}.png`);
      console.log(`Saved ${dir}/impostor-atlas-${which}.png`);
    }
  }
  const perf = await page.evaluate(() => window.__perf);
  console.log(`GPU: ${perf.gpu} (${perf.backend})`);
  if (launched.fallback) console.log('NOTE: software fallback browser; colours are right, but run `npm run shots` on the RTX PC for the real thing.');
  printWrongGpuWarning(perf);
  if (errors.length) console.log(`Console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
} finally {
  // A software GPU in the middle of a long frame can stall close(): give up after 20 s.
  await Promise.race([browser?.close(), sleep(20000)]);
  preview.kill();
}
// The browser may still be shutting down; the files are written.
process.exit(0);
