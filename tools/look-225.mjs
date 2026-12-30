// Step 225: idle people round their Shaman in the running game (software GPU): they kneel to her, and break off for an order.
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-225.mjs (after npm run build); pictures in OUT (default /tmp/look-225).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-225';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.setDefaultTimeout(300000);
  const t0 = Date.now(), say = (s) => console.log(Math.round((Date.now() - t0) / 1000), s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&gfx=low&rivals=1`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  const at = await page.evaluate(() => {
    const g = window.__game;
    g.setTimeOfDay(11);
    const her = g.caller.list().find((c) => c.tribe === 0), n = Math.hypot(...her.p);
    g.setView({ dir: her.p.map((x) => x / n), altitude: 14 });
    return { her, n };
  });
  await sleep(4000);
  // To open ground beside the Huts: her, some Kin and warriors of each kind.
  const set = await page.evaluate(({ her, n }) => {
    const g = window.__game, q = g.screenToGround(660, 380), v = Array.isArray(q) ? q : q.point ?? q.dir ?? [q.x, q.y, q.z], m = Math.hypot(...v), dir = v.map((x) => x / m);
    const side = [dir[1], -dir[0], 0], l = Math.hypot(...side), at = (d) => { const p = dir.map((x, k) => x + (side[k] / l) * (d / 200)), r = Math.hypot(...p); return p.map((x) => Math.round((x / r) * n)); };
    const kin = g.kin.list().filter((u) => u.tribe === 0).slice(0, 8).map((u) => u.id);
    g.kin.issue({ kind: 'warp', ids: [her.id], target: at(0) });
    g.kin.issue({ kind: 'warp', ids: kin, target: at(4.5) });
    for (const [role, d] of [[1, -4], [2, -7], [3, 8]]) g.kin.issue({ kind: 'spawnArmy', village: 0, role, count: 3, at: at(d) });
    g.setView({ dir, altitude: 7 });
    return { kin };
  }, at);
  const phases = () => page.evaluate(() => { const c = {}; for (const u of window.__game.kin.list()) if (u.tribe === 0) { const k = window.__game.kin.worship(u.id); c[k] = (c[k] ?? 0) + 1; } return c; });
  for (let k = 0; k < 9; k++) {
    await sleep(20000);
    await page.screenshot({ path: `${out}/worship-${k}.png` });
    say(`${k} ${JSON.stringify(await phases())}`);
  }
  // An order: up and off at once.
  const moved = await page.evaluate(async () => {
    const g = window.__game, ids = g.kin.list().filter((u) => u.tribe === 0 && !['off', 'wait', 'face'].includes(g.kin.worship(u.id))).map((u) => u.id);
    const p = g.kin.list().find((u) => u.id === ids[0]).p, n = Math.hypot(...p);
    const q = [p[0], p[1], p[2] + n * 0.1], m = Math.hypot(...q);
    g.kin.issue({ kind: 'moveUnits', ids, target: q.map((x) => Math.round((x / m) * n)) });
    const walking = () => g.kin.list().filter((u) => ids.includes(u.id) && u.action !== 0).length;
    for (let k = 0; k < 60 && !walking(); k++) await new Promise((r) => setTimeout(r, 250));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { ordered: ids.length, walking: walking(), after: ids.map((id) => g.kin.worship(id)) };
  });
  say(JSON.stringify(moved));
} finally { await browser.close(); preview.kill(); }
