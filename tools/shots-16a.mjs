// Step 16a preview: the Dock (with a canoe by its pier), the Balloon Hut (with a balloon in the air) and both from
// higher up, in one page load. STEP=step-16a ONLY=dock,balloon,wide. Cloud: SOFTWARE_GPU=1 xvfb-run -a node tools/shots-16a.mjs
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { execSync } from 'node:child_process';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';

const STEP = process.env.STEP || 'step-16a';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;

const settle = async (page, extra = 4000) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 240000 && calm < 3) {
    await sleep(1000);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
  page.setDefaultTimeout(600000);
  await page.goto(`${BASE_URL}?start=match&village=small&perf=0&fog=0`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 900000, polling: 2000 });
  const at = await page.evaluate(() => window.__game.vessels.preview(0));
  console.log('preview', JSON.stringify(at));
  // LIVE=1: real vessels (the rules') with people sitting in them, in place of the drawn-only preview ones.
  if (process.env.LIVE === '1') {
    const live = await page.evaluate(() => window.__game.vessels.live(0));
    console.log('live', JSON.stringify(live));
    if (live.canoe) at.canoe = live.canoe;
    if (live.balloon) at.balloon = live.balloon;
    at.live = live;
  }
  // A free camera (pos, target) for the close looks at live vessels: [pos, target, up] in world metres.
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const close = {
    canoe: (a) => {
      const up = a.live.canoe, f = a.live.canoeFwd, side = norm(cross(up, f));
      const target = up.map((x) => x * 200.4);
      return { pos: target.map((x, k) => x + side[k] * 7 - f[k] * 3 + up[k] * 3.5), target, up };
    },
    flying: (a) => {
      const up = a.live.balloon;
      const d = a.live.balloon.map((x, k) => x - a.hut[k]);
      const back = norm(d.map((x, k) => -(x - up[k] * (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]))));
      const target = up.map((x) => x * (200 + a.live.balloonAltM + 2.5));
      return { pos: target.map((x, k) => x + back[k] * 16 + up[k] * 3), target, up };
    },
  };
  // Midday-ish light so the colours read (golden hour tints everything orange).
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const views = {
    // From over the water, looking back at the shore: pier, canoe, shed.
    dock: (a) => ({ dir: norm(a.dock.map((x, k) => x + (a.dockFwd[k] * 1.5) / 200)), toward: a.dockFwd.map((x) => -x), altitude: 14 }),
    // The hut and its balloon side by side.
    balloon: (a) => {
      const mid = norm(a.hut.map((x, k) => x + a.balloon[k]));
      const d = a.balloon.map((x, k) => x - a.hut[k]);
      const t = [mid[1] * d[2] - mid[2] * d[1], mid[2] * d[0] - mid[0] * d[2], mid[0] * d[1] - mid[1] * d[0]];
      return { dir: mid, toward: t, altitude: 30 };
    },
    // LIVE: the flying balloon (24 m up) with its people: the camera looks past the hut at the point beyond the
    // balloon where the view line through it meets the ground.
    flying: (a) => {
      const d = a.balloon.map((x, k) => x - a.hut[k]);
      const t = norm(d.map((x, k) => x - a.balloon[k] * (d[0] * a.balloon[0] + d[1] * a.balloon[1] + d[2] * a.balloon[2])));
      return { dir: norm(a.balloon.map((x, k) => x + (t[k] * 20) / 200)), toward: t, altitude: 26 };
    },
    wide: (a) => ({ dir: a.dock, toward: a.dockFwd.map((x) => -x), altitude: 45 }),
    // Close on the canoe and the people sitting in it.
    canoe: (a) => ({ dir: norm(a.canoe.map((x, k) => x + (a.dockFwd[k] * 6) / 200)), toward: a.dockFwd.map((x) => -x), altitude: 9 }),
  };
  for (const [name, v] of Object.entries(views)) {
    if (only && !only.includes(name)) continue;
    const need = name === 'balloon' || name === 'flying' ? at.hut : name === 'canoe' ? at.canoe : at.dock;
    if (!need) { console.log(`skip ${name}: not placed`); continue; }
    await page.evaluate((view) => window.__game.setView(view), v(at));
    const free = at.live && close[name] ? close[name](at) : null;
    await page.evaluate((lf) => window.__game.caller.lookFrom(lf), free);
    await settle(page);
    await page.screenshot({ path: `${dir}/${name}.png`, timeout: 600000 });
    console.log(`Saved ${dir}/${name}.png`);
  }
  await context.close();
} finally {
  await browser.close();
  preview?.kill?.();
  if (process.platform !== 'win32') try { execSync('pkill -f "vite preview"'); } catch { /* none left */ }
}
