// Step 277: the tower of a Storehouse in the running game (software GPU): clicked apart from the Storehouse, it calls an Emberthrower
// up; a Shieldbearer sent by a right-click takes over. SOFTWARE_GPU=1 xvfb-run -a node tools/look-277.mjs (after npm run build and
// npm run people); pictures in OUT (default /tmp/look-277). FISH=1: a fishing Storehouse put up for it.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-277', fish = process.env.FISH === '1';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e.stack ?? e).slice(0, 400)));
  page.setDefaultTimeout(500000);
  const t0 = Date.now(), say = (...s) => console.log(Math.round((Date.now() - t0) / 1000), ...s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&gfx=low&rivals=1&seed=${process.env.SEED ?? 1}&village=small`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  const G = (f, a) => page.evaluate(([f, a]) => new Function('g', 'a', `return (${f})(g, a)`)(window.__game, a), [f.toString(), a]);
  await G((g) => g.setTimeOfDay(11));
  if (fish) {
    const l = (v) => v.map((x) => x / Math.hypot(...v));
    const own = (await G((g) => g.tower.stores()))[0], src = (await G((g) => g.food.sources())).filter((s) => !s.held).map((s) => ({ ...s, dir: l(s.dir) })).sort((a, b) => Math.hypot(...a.dir.map((x, k) => x - own.mid[k])) - Math.hypot(...b.dir.map((x, k) => x - own.mid[k])));
    say(JSON.stringify(src.slice(0, 6)));
  }
  const store = async () => (await G((g) => g.tower.stores()))[0];
  const S = await store();
  const heading = Number(process.env.HEADING ?? 0);
  await G((g, a) => { const n = Math.hypot(...g.caller.list().find((c) => c.tribe === 0).p), at = a.dir.map((x) => Math.round(x * n)); for (const role of [1, 2]) g.kin.issue({ kind: 'spawnArmy', village: 0, role, count: 2, at }); g.setView({ dir: a.mid, altitude: 26, heading: a.heading }); }, { ...S, heading });
  await sleep(9000);
  const marks = () => page.evaluate(() => [...document.querySelectorAll('.world-marks .mk')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '));
  const spot = (d, m) => G((g, a) => g.toScreen(a.d, a.m), { d, m });
  const shot = async (n) => { await page.screenshot({ path: `${out}/${n}.png` }); say(n, await marks(), JSON.stringify((await store()).up)); };
  const top = await spot(S.dir, S.m + 0.5), mid = await spot(S.mid, S.m - 4.4);
  await page.mouse.click(...mid);
  await sleep(4000);
  await shot('1-storehouse');
  await page.mouse.click(...top);
  await sleep(4000);
  await shot('2-tower');
  await page.locator('.mk.pinned [data-act=tower2]').click();
  await page.waitForFunction(() => window.__game.tower.stores()[0].up.length === 1, null, { polling: 500 });
  await sleep(6000);
  await shot('3-up');
  const first = (await store()).up[0];
  await page.keyboard.press('Escape');
  await G((g, a) => { const u = g.war.units().find((x) => x.role === 1 && !a.includes(x.id)); g.war.select([u.id]); }, [first]);
  await page.mouse.move(...top);
  await sleep(4000);
  await shot('4-hover');
  await page.mouse.click(...top, { button: 'right' });
  await sleep(3000);
  await page.waitForFunction((f) => { const u = window.__game.tower.stores()[0].up; return u.length === 1; }, first, { polling: 500 });
  say('still kept by', JSON.stringify((await store()).up), 'of', first);
  await G((g, a) => g.setView({ dir: a.dir, altitude: 14, heading: a.heading }), { ...S, heading });
  await sleep(6000);
  await shot('5-close');
} finally { await browser.close(); preview.kill(); }
