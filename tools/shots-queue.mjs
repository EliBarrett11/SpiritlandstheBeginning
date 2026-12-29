// npm run shots:queue (cloud queue steps 14a-15c): a few screenshots of each step at 1280 x 720, for the software GPU.
// STEP=step-14a ONLY=caller-ring writes docs/shots/${STEP}/<name>.png. Each step adds its shots to SHOTS below.
// Run on a cloud box: SOFTWARE_GPU=1 xvfb-run -a npm run shots:queue (loads take minutes there; timeouts are long).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { execSync } from 'node:child_process';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';

const STEP = process.env.STEP || 'step-14a';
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

/** name -> { query, run(page) }: run sets the scene up; the shot is taken after it settles. */
const SHOTS = {
  // 14a: the selected Spiritcaller with her new selection ring.
  'caller-ring': {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        g.spells.select(0);
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 6, heading: 30 });
      });
    },
  },
  // 14b: the minimap at game zoom over village 0, and from high up.
  minimap: {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 45, heading: 20 });
      });
    },
  },
  'minimap-high': {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 260, heading: 60 });
      });
    },
  },
  // 14c: the fog of war from high over village 0 (explored land round the village, the rest dark), and at game zoom
  // looking out from the village edge (seen, then explored-grey, then black).
  'fog-high': {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 220, heading: 0 });
      });
    },
  },
  'fog-edge': {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 70, heading: 0 });
      });
    },
  },
  // 14d: a Watch Tower by village 0 with a Shieldbearer on its platform, close; and from higher up (its 45 m sight).
  tower: {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await towerUp(page);
      await page.evaluate(() => {
        const g = window.__game;
        const t = g.tower.info()[0];
        const c = g.spells.callerInfo(0);
        // Centred on the tower, seen from the side away from the village centre (like the Hut viewer frames a lodge).
        const cl = Math.hypot(...c.p), cd = c.p.map((x) => x / cl);
        const away = t.dir.map((x, k) => x - cd[k]);
        const al = Math.hypot(...away) || 1;
        const toward = t.dir.map((x, k) => x - (away[k] / al) * 0.01);
        g.setView({ dir: t.dir, toward, altitude: 16 });
      });
    },
  },
  'tower-sight': {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await towerUp(page);
      await page.evaluate(() => {
        const g = window.__game;
        const t = g.tower.info()[0];
        g.setView({ dir: t.dir, altitude: 120, heading: 0 });
      });
    },
  },
  // 14e: an Earthshake just cast into the village (lumps, cracks, wrecked huts, people down), and a Sinking Mire beside it.
  quake: {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await castNear(page, 4, 9, 0.6);
      await sleep(25000);
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 32, heading: 20 });
      });
    },
  },
  mire: {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await castNear(page, 5, 11, -0.8);
      await sleep(20000);
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 14, heading: 200 });
      });
    },
  },
  // 15c: Spirit Bolt in flight / bursting, a Stinging Swarm, a Whirlwind among the Huts (each cast by village 0's
  // Spiritcaller a few metres away; the frame is taken while the spell is still at work).
  bolt: {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 18, heading: 30 });
      });
      await sleep(8000);
      // The far end of her reach, so the bolt is in the air for a few ticks; the rules step by hand to the tick after
      // it leaves her hand, then stop (setSpeed 0) so the frame catches it mid-flight.
      await castNear(page, 6, 25, 0.5);
      await page.evaluate(() => {
        const g = window.__game;
        g.village.setSpeed(0);
        for (let k = 0; k < 120 && g.spells.magicLive().bolts === 0; k++) g.village.runTicks(1);
        g.village.runTicks(1);
      });
      await sleep(6000);
    },
  },
  swarm: {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 14, heading: 160 });
      });
      await sleep(8000);
      // A software-GPU frame takes seconds, so the rules step by hand until the swarm is out, then 2 s more.
      await castNear(page, 7, 8, -0.4);
      await page.evaluate(() => {
        const g = window.__game;
        for (let k = 0; k < 120 && g.spells.magicLive().swarms === 0; k++) g.village.runTicks(1);
        g.village.runTicks(20);
      });
      await sleep(8000);
    },
  },
  whirlwind: {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 26, heading: 20 });
      });
      await sleep(8000);
      await castNear(page, 8, 12, 0.6);
      await page.evaluate(() => {
        const g = window.__game;
        for (let k = 0; k < 120 && g.spells.magicLive().winds === 0; k++) g.village.runTicks(1);
        g.village.runTicks(30);
      });
      await sleep(8000);
    },
  },
  // 15a: the computer rival's village (village 1) after 8 minutes of play, and a Hard rival's wave at your village
  // after 9 minutes (the rules run ahead with runTicks: a software-GPU frame takes seconds).
  rival: {
    query: 'start=match&village=small&perf=0&fog=0',
    run: async (page) => {
      await page.evaluate(() => window.__game.village.runTicks(4800));
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(1);
        g.setView({ dir: c.p, altitude: 60, heading: 0 });
      });
    },
  },
  'rival-wave': {
    query: 'start=match&village=small&perf=0&fog=0&ai=hard',
    run: async (page) => {
      await page.evaluate(() => window.__game.village.runTicks(5200));
      await page.evaluate(() => {
        const g = window.__game;
        // Her Spiritcaller may have fallen to the wave: then frame one of village 0's Huts.
        const c = g.spells.callerInfo(0);
        const h = g.village.state().huts.find((x) => x.village === 0);
        g.setView({ dir: c ? c.p : h.dir, altitude: 70, heading: 0 });
      });
    },
  },
  // 15b: the title on a plain visit; the pause menu in a match; the end screen after a Hard rival's raids (the rules
  // run ahead until the match ends).
  title: {
    query: 'perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 38, heading: 25 });
      });
    },
  },
  pause: {
    query: 'start=match&village=small&perf=0',
    run: async (page) => {
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(0);
        g.setView({ dir: c.p, altitude: 45, heading: 20 });
        g.match.pause(true);
      });
    },
  },
  end: {
    query: 'start=match&village=small&perf=0&fog=0&ai=hard',
    run: async (page) => {
      for (let k = 0; k < 40; k++) {
        const done = await page.evaluate(() => {
          window.__game.village.runTicks(1000);
          return window.__game.match.info().endedAt >= 0;
        });
        if (done) break;
      }
      await page.evaluate(() => {
        const g = window.__game;
        const c = g.spells.callerInfo(1) ?? g.spells.callerInfo(0);
        if (c) g.setView({ dir: c.p, altitude: 60, heading: 0 });
      });
    },
  },
  // 16b: a Hard rival's outpost (its first Watch Tower away from home, with the land it opened built on) after 15
  // minutes; and on a map whose villages no crowd can walk between (seed 5), its warriors flying over by balloon.
  'rival-outpost': {
    query: 'start=match&village=small&perf=0&fog=0&ai=hard',
    run: async (page) => {
      await page.evaluate(() => window.__game.village.runTicks(9000));
      await page.evaluate(() => {
        const g = window.__game;
        const r = g.match.rival();
        const t = r.towers.find((x) => x.progress >= 1000) ?? r.towers[0];
        const c = g.spells.callerInfo(r.village);
        g.setView({ dir: t ? t.dir : c.p, altitude: 55, heading: 0 });
      });
    },
  },
  'rival-flight': {
    query: 'seed=5&start=match&village=small&perf=0&fog=0&ai=hard',
    run: async (page) => {
      for (let k = 0; k < 60; k++) {
        const ok = await page.evaluate((first) => {
          window.__game.village.runTicks(first ? 9000 : 100);
          return window.__game.match.rival().balloons.some((b) => b.aboard > 0 && b.altM > 15);
        }, k === 0);
        if (ok) break;
      }
      await page.evaluate(() => {
        const g = window.__game;
        const b = g.match.rival().balloons.find((x) => x.aboard > 0 && x.altM > 15) ?? g.match.rival().balloons[0];
        const c = g.spells.callerInfo(1);
        g.setView({ dir: b ? b.dir : c.p, altitude: 70, heading: 0 });
      });
    },
  },
};

/** 14e: fills village 0's spells and has its Spiritcaller cast spell s about m metres from her (side: -1..1 turn). */
async function castNear(page, s, m, side) {
  await page.evaluate(([s, m, side]) => {
    const g = window.__game;
    g.spells.fill(0);
    const c = g.spells.callerInfo(0);
    const l = Math.hypot(...c.p), n = c.p.map((x) => x / l);
    // A tangent: n x (0,1,0) turned by `side`.
    let t = [-n[2], 0, n[0]];
    const b = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
    t = t.map((x, k) => x + b[k] * side);
    const tl = Math.hypot(...t);
    const dir = n.map((x, k) => x + (t[k] / tl) * (m / 200));
    g.spells.cast(s, dir, 0);
  }, [s, m, side]);
}

/** 14d: places a finished tower by village 0, trains a Shieldbearer and sends it up; waits until it stands there. */
async function towerUp(page) {
  await page.evaluate(() => window.__game.tower.place(0));
  await sleep(1500);
  await page.evaluate(() => window.__game.tower.man(0));
  const t0 = Date.now();
  while (Date.now() - t0 < 300000) {
    const m = await page.evaluate(() => window.__game.tower.info()[0]?.manned);
    if (m) break;
    await sleep(2000);
  }
}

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
    await page.goto(`${BASE_URL}?${s.query}`);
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
  // npx leaves its vite child running on Linux: end it too, or the next run finds the port taken.
  if (process.platform !== 'win32') try { execSync('pkill -f "vite preview"'); } catch { /* none left */ }
}
