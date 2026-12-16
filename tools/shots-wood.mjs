// npm run shots:wood (step 9a): commanding Kin, chopping and carrying wood. Stills at 2560 x 1440: the interface by
// day and at night, a box selection, the forest edge mid-chop with a fallen tree, the woodpile at 5 / 20 / 60 logs,
// a cleared patch with stumps and saplings; videos (~15 s, 1280 x 720): a close chop, the wood run, orders given.
// ONLY=ui,night,box,chop,pile,cleared,vchop,vrun,vorders runs a subset. Run after `npm run build`.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-09a';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const { page, errors } = await openGame(browser, 'perf=0&standins=0&huts=60');
  await page.addStyleTag({ content: '.perf-overlay, .hut-help { display: none !important; }' });
  await page.evaluate(() => {
    const g = window.__game;
    for (let v = 0; v < 4; v++) g.huts.issue({ kind: 'spawnKin', village: v, count: 60, wander: true });
    g.setTimeOfDay(15.5);
  });
  await sleep(1500);
  const settle = async (extra = 1500) => {
    for (let i = 0; i < 60 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    await sleep(extra);
  };
  const shot = async (name) => {
    await page.screenshot({ path: `${dir}/${name}.png` });
    console.log(`Saved ${dir}/${name}.png`);
  };
  const rec = async (name, during) => {
    await page.screencast.start({ path: `${dir}/${name}.webm`, size: { width: 1280, height: 720 }, fps: 30 });
    await during();
    await page.screencast.stop();
    console.log(`Saved ${dir}/${name}.webm`);
  };
  // The player's woodpile and the trees nearest it.
  const site = await page.evaluate(() => {
    const g = window.__game, w = g.wood;
    const pile = w.state().piles.find((p) => p.village === 0);
    // The forest edge nearest the woodpile: the tree with the most others within 12 m (closer counts more).
    const near = w.treesNear(pile.dir, 140).map(([t, d]) => ({ t, d, p: w.treePos(t) }));
    let best = near[0], bs = -1;
    for (const a of near) {
      const n = near.filter((b) => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) < 12).length;
      const sc = n - a.d / 40;
      if (sc > bs) { bs = sc; best = a; }
    }
    const nb = Math.hypot(...best.p);
    return { pile, trees: w.treesNear(best.p.map((x) => x / nb), 60).map((t) => t[0]) };
  });
  const own = await page.evaluate(() => window.__game.wood.own());
  // Kin nearest a direction (own village), not yet used.
  const used = new Set();
  const nearestKin = async (n, d) => {
    const ids = await page.evaluate(({ n, d, used }) => {
      const g = window.__game;
      return g.wood.work().filter((u) => !used.includes(u.id))
        .map((u) => ({ id: u.id, s: (u.p[0] * d[0] + u.p[1] * d[1] + u.p[2] * d[2]) / Math.hypot(...u.p) }))
        .sort((a, b) => b.s - a.s).slice(0, n).map((u) => u.id);
    }, { n, d, used: [...used] });
    ids.forEach((id) => used.add(id));
    return ids;
  };
  /** Runs rules ticks (fast) until test() is true (or max ticks). */
  const skipUntil = async (test, max = 3000) => {
    for (let n = 0; n < max; n += 20) {
      if (await page.evaluate(test)) return true;
      await page.evaluate(() => window.__game.wood.skip(20));
    }
    return false;
  };
  const treeDir = (t) => page.evaluate((t) => { const p = window.__game.wood.treePos(t); const n = Math.hypot(...p); return p.map((x) => x / n); }, t);
  /** A view from a point `back` m from dir (away from the pile), toward dir. */
  const lookAt = async (d, altitude, back = 8, side = 0, eye = 0, ref = site.pile.dir) => {
    await page.evaluate(({ d, altitude, back, side, pile, eye }) => {
      const g = window.__game;
      // Away from the pile along the ground, plus a sideways step.
      const t = pile.map((x, k) => x - d[k]);
      const dot = t[0] * d[0] + t[1] * d[1] + t[2] * d[2];
      const f = t.map((x, k) => x - dot * d[k]);
      const fl = Math.hypot(...f) || 1;
      const fw = f.map((x) => x / fl);
      const sd = [d[1] * fw[2] - d[2] * fw[1], d[2] * fw[0] - d[0] * fw[2], d[0] * fw[1] - d[1] * fw[0]];
      const p = d.map((x, k) => x + (fw[k] * back + sd[k] * side) / 200);
      const n = Math.hypot(...p);
      g.setView({ dir: p.map((x) => x / n), toward: d, altitude });
      // eye > 0: a set camera eye m above the ground there, looking at the point 1 m above d.
      if (eye > 0) {
        const pd = p.map((x) => x / n);
        const pos = pd.map((x) => x * (200 + g.kin.groundAt(...pd) + eye));
        const target = d.map((x) => x * (200 + g.kin.groundAt(...d) + 1));
        g.caller.lookFrom({ pos, target, up: pd });
      } else g.caller.lookFrom(null);
    }, { d, altitude, back, side, pile: ref, eye });
  };

  // Chopping: 30 Kin on the 15 trees nearest the woodpile (2 a tree), the rest of village 0 lives.
  const choppers = await nearestKin(30, site.pile.dir);
  await page.evaluate(({ ids, trees }) => {
    const w = window.__game.wood;
    for (let k = 0; k < 15; k++) w.chop(ids.slice(k * 2, k * 2 + 2), trees[k]);
  }, { ids: choppers, trees: site.trees });
  void own;

  if (want('ui') || want('night') || want('box')) {
    await page.evaluate((ids) => window.__game.kin.select(ids), choppers);
    await sleep(25000);
    const mid = async () => {
      await page.evaluate((d) => window.__game.setView({ dir: d, altitude: 45, heading: 210 }), site.pile.dir);
      await settle(2500);
    };
    if (want('ui')) {
      await mid();
      await shot('interface-day');
    }
    if (want('box')) {
      await page.evaluate(() => window.__game.kin.select([]));
      await mid();
      await page.mouse.move(700, 420);
      await page.mouse.down();
      await page.mouse.move(1500, 900, { steps: 12 });
      await page.mouse.move(1900, 1100, { steps: 12 });
      await sleep(300);
      await shot('box-selection');
      await page.mouse.up();
      await sleep(800);
      await shot('box-selected');
      await page.evaluate((ids) => window.__game.kin.select(ids), choppers);
    }
    if (want('night')) {
      await page.evaluate(() => window.__game.setTimeOfDay(21));
      await mid();
      await sleep(3000);
      await shot('interface-night');
      await page.evaluate(() => window.__game.setTimeOfDay(15.5));
    }
  }

  if (want('chop') || want('vchop')) {
    // The forest edge: a tree being cut by two, with a fallen one near it.
    await skipUntil(() => { const st = window.__game.wood.state(); return st.active.filter((a) => a.state === 1).length >= 2; });
    await sleep(3000);
    const t = await page.evaluate(({ trees }) => {
      const st = window.__game.wood.state();
      const fallen = st.active.filter((a) => a.state === 1 && trees.slice(0, 15).includes(a.t));
      return (fallen[0] ?? st.active[0])?.t ?? trees[0];
    }, { trees: site.trees });
    const d = await treeDir(t);
    await lookAt(d, 0, 10, 4, 2.6);
    await settle(2000);
    if (want('chop')) await shot('forest-edge-chop');
    if (want('vchop')) {
      // A fresh tree near the camera, two Kin fell it.
      const fresh = await page.evaluate(({ trees }) => {
        const st = window.__game.wood.state();
        const busy = new Set(st.active.map((a) => a.t));
        return trees.find((x, k) => k >= 15 && !busy.has(x));
      }, { trees: site.trees });
      const ids = await nearestKin(2, await treeDir(fresh));
      await page.evaluate(({ ids, fresh }) => window.__game.wood.chop(ids, fresh), { ids, fresh });
      const fd = await treeDir(fresh);
      await lookAt(fd, 0, 15, 9, 3.4);
      await settle(500);
      // Wait until they are cutting, then film the fall from the side (it falls away from the first chopper).
      for (let i = 0; i < 160; i++) {
        const cutting = await page.evaluate((ids) => window.__game.wood.work().filter((u) => ids.includes(u.id) && u.job === 2).length, ids);
        if (cutting >= 1) break;
        await sleep(500);
      }
      const sideV = await page.evaluate((t) => window.__game.wood.side(t), fresh);
      const sl = Math.hypot(...sideV) || 1;
      const sv = sideV.map((x) => x / sl);
      // Perpendicular on the ground: up x side.
      const perp = [fd[1] * sv[2] - fd[2] * sv[1], fd[2] * sv[0] - fd[0] * sv[2], fd[0] * sv[1] - fd[1] * sv[0]];
      const ref = fd.map((x, k) => x + perp[k] * 0.05);
      await lookAt(fd, 0, -16, 0, 3.2, ref.map((x) => x / Math.hypot(...ref)));
      await rec('video-chop-close', () => sleep(15000));
    }
  }

  if (want('vrun')) {
    await page.evaluate(() => window.__game.caller.lookFrom(null));
    await page.evaluate((d) => window.__game.setView({ dir: d, altitude: 30, heading: 150 }), site.pile.dir);
    await settle(1500);
    await rec('video-wood-run', async () => {
      await page.evaluate(() => window.__game.zoomTo(18));
      await sleep(15000);
    });
  }

  if (want('vorders')) {
    await page.evaluate(() => window.__game.caller.lookFrom(null));
    // Orders given with the mouse: a box selection, a right-click move, then Shift right-click a tree queued.
    await page.evaluate((d) => window.__game.setView({ dir: d, altitude: 35, heading: 30 }), site.pile.dir);
    await settle(1500);
    await rec('video-orders', async () => {
      await page.mouse.move(900, 500);
      await sleep(600);
      await page.mouse.down();
      await page.mouse.move(1700, 1000, { steps: 30 });
      await page.mouse.up();
      await sleep(1200);
      await page.mouse.click(1300, 300, { button: 'right' });
      await sleep(3000);
      // Shift: queued chop orders on two trees, the markers and lines show.
      const pts = await page.evaluate(({ trees }) => {
        const g = window.__game;
        return trees.slice(15, 30).map((t) => ({ t, s: g.project(g.wood.treePos(t), 0.8) })).filter((x) => x.s.facing && x.s.x > 200 && x.s.x < 2360 && x.s.y > 200 && x.s.y < 1240).slice(0, 2);
      }, { trees: site.trees });
      await page.keyboard.down('Shift');
      for (const p of pts) {
        await page.mouse.move(p.s.x, p.s.y, { steps: 15 });
        await sleep(400);
        await page.mouse.click(p.s.x, p.s.y, { button: 'right' });
        await sleep(900);
      }
      await sleep(2500);
      await page.keyboard.up('Shift');
      await sleep(5000);
    });
  }

  if (want('pile')) {
    const pileView = async () => {
      const v0 = await page.evaluate(() => window.__game.villages[0]);
      await lookAt(site.pile.dir, 0, -6.5, 2.5, 2.8, v0);
      await settle(1500);
    };
    for (const n of [5, 20, 60]) {
      await page.evaluate(({ id, n }) => window.__game.wood.setPile(id, n), { id: site.pile.id, n });
      await pileView();
      await sleep(4000); // the pile grows in (eased)
      await shot(`woodpile-${n}`);
    }
  }

  if (want('cleared')) {
    // Let the choppers work (fast), then the regrowth: stumps, saplings.
    await page.evaluate(() => window.__game.wood.skip(2400));
    await sleep(2000);
    const t = await page.evaluate(() => {
      const st = window.__game.wood.state();
      const s = st.active.find((a) => a.state === 3) ?? st.active.find((a) => a.state === 2);
      return s?.t;
    });
    if (t !== undefined) {
      await lookAt(await treeDir(t), 2, 13, 2, 4);
      await settle(3000);
      await shot('cleared-stumps-saplings');
    }
  }
  console.log('errors', JSON.stringify(errors.filter((e) => !e.startsWith('warning')).slice(0, 10)));
} finally {
  await browser?.close();
  preview.kill();
}
