// npm run shots:spells (spell book): screenshots of the Spell Test Range and the new spells at 1280 x 720, for the
// software GPU. STEP=spells-b1 ONLY=range,wall-star writes docs/shots/${STEP}/<name>.png.
// Run on a cloud box: SOFTWARE_GPU=1 xvfb-run -a node tools/shots-spells.mjs (after npm run build; loads take minutes).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { execSync } from 'node:child_process';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';

const STEP = process.env.STEP || 'spells-b1';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const VIEW = { width: 1280, height: 720 };

const settle = async (page, extra = 3000) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 240000 && calm < 3) {
    await sleep(1000);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

/** Waits for the range's setup (her band put down), then runs a few ticks so it has happened. */
async function ready(page) {
  const t0 = Date.now();
  while (Date.now() - t0 < 600000) {
    if (await page.evaluate(() => window.__game.spells.range()?.started)) break;
    await sleep(2000);
  }
  await page.evaluate(() => window.__game.village.runTicks(5));
}

/** A direction f of the way from her band's stand towards the rival village, turned sideways by `side` metres. */
const towards = (r, f, side = 0) => {
  const p = r.stand.map((x, k) => x + (r.rival[k] - x) * f);
  const n = p.map((x) => x / Math.hypot(...p));
  const t = [r.rival[0] - r.stand[0], r.rival[1] - r.stand[1], r.rival[2] - r.stand[2]];
  const s = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  const sl = Math.hypot(...s);
  return n.map((x, k) => x + (s[k] / sl) * (side / 200));
};

const SHOTS = {
  // The range as it opens: her band, the rival village ahead, the panel and the spell bar.
  range: {
    run: async (page) => {
      await ready(page);
    },
  },
  // Wall of Earth across the way to the rival, and a Falling Star in the rival village, just landed.
  'wall-star': {
    run: async (page) => {
      await ready(page);
      await page.evaluate(([w, s]) => {
        const g = window.__game;
        const r = g.spells.range();
        g.spells.cast(9, towards(r, 0.25), 0);
        g.village.runTicks(60);
        g.spells.cast(12, towards(r, 0.75), 0);
        g.village.runTicks(80);
        g.setView({ dir: towards(r, 0.35, 0), toward: r.rival, altitude: 30 });
        void w; void s;
      }, [0, 0]);
    },
  },
  // Rushing Tide among the rival's Huts: the wave has thrown people back, the low ground under water.
  tide: {
    run: async (page) => {
      await ready(page);
      await page.evaluate(() => {
        const g = window.__game;
        const r = g.spells.range();
        g.spells.cast(10, towards(r, 0.8), 0);
        g.village.runTicks(90);
        g.setView({ dir: towards(r, 0.6), toward: r.rival, altitude: 26 });
      });
    },
  },
  // Batches 2-6 smoke check (STEP=... ONLY=smoke): every new spell cast in turn near the rival, frames drawn between.
  smoke: {
    run: async (page) => {
      await ready(page);
      for (const [sp, f] of [[14, 0.2], [13, 0.1], [17, 0.1], [18, 0.1], [22, 0.85], [23, 0.85], [32, 0.8], [30, 0.5], [20, 0.9], [21, 0.9], [26, 0.3], [28, 0.4], [31, 0.1], [29, 0.4], [34, 0.5], [33, 0.5]]) {
        await page.evaluate(([s, k]) => {
          const g = window.__game;
          const r = g.spells.range();
          g.spells.cast(s, window.towards(r, k), 0);
          g.village.runTicks(70);
        }, [sp, f]);
        await sleep(4000);
      }
      await page.evaluate(() => {
        const g = window.__game;
        const r = g.spells.range();
        g.setView({ dir: window.towards(r, 0.5), toward: r.rival, altitude: 40 });
      });
    },
  },
};

const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  for (const [name, s] of Object.entries(SHOTS)) {
    if (only && !only.includes(name)) continue;
    const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.setDefaultTimeout(600000);
    await page.addInitScript(`window.towards = ${towards.toString()};`);
    await page.goto(`${BASE_URL}?spelltest=1&perf=0`);
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 900000, polling: 2000 });
    await s.run(page);
    await settle(page);
    await page.screenshot({ path: `${dir}/${name}.png`, timeout: 600000 });
    console.log(`Saved ${dir}/${name}.png`);
    if (errors.length) console.log(`Console (${errors.length}):\n  ${errors.slice(0, 6).join('\n  ')}`);
    await context.close();
  }
} finally {
  await browser.close();
  preview?.kill?.();
  if (process.platform !== 'win32') try { execSync('pkill -f "vite preview"'); } catch { /* none left */ }
}
