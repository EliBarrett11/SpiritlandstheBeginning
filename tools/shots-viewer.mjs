// npm run shots:viewer: the animation viewer (?view=unit) in its village scene, with the panel showing.
// Three views: an Emberthrower throwing a fireball, the Spiritcaller's big cast, a Truthsinger chanting with Kin
// sitting round. Viewport WIDTH x HEIGHT (default 1280 x 720). ONLY=ember,caller,singer runs a subset.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { BASE_URL, launchBrowser, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-07-viewer';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const W = Number(process.env.WIDTH || 1280), H = Number(process.env.HEIGHT || 720);

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 120000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
  });
  await page.goto(`${BASE_URL}?view=unit&perf=0`);
  // Software GPUs take minutes to build every pipeline.
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 400000 });
  await page.evaluate(() => window.__game.kin.view({ hour: 17.3, rate: 1 }));
  await settle(page, 2000);
  const shot = async (name, v, waitMs) => {
    await page.evaluate((v) => window.__game.kin.view(v), v);
    await sleep(waitMs);
    await page.screenshot({ path: `${dir}/${name}.png`, timeout: 300000 });
    const info = await page.evaluate(() => ({ role: window.__game.kin.roleInfo(-1), caller: window.__game.caller.info(-1), state: window.__game.kin.viewState() }));
    console.log(`Saved ${dir}/${name}.png`, JSON.stringify({ ov: info.role?.ov, stance: info.role?.stance, fire: info.role?.fire?.toFixed(2), act: info.caller?.act, anim: info.state.anim }));
  };
  if (want('ember')) await shot('viewer-emberthrower-throw', { unit: 0, role: 2, body: 4, anim: 'act:throw', yaw: 70, dist: 5.5, height: 1.5 }, 1150);
  if (want('caller')) await shot('viewer-spiritcaller-cast', { unit: 1, anim: 'caller:cast-big', yaw: 35, dist: 5, height: 1.6 }, 2200);
  if (want('singer')) {
    // Kin wander in close first, so some are inside the chant's 9 m.
    await page.evaluate(() => window.__game.kin.view({ unit: 0, role: 3, body: 1, anim: 'move:stand', yaw: 150, dist: 14, height: 5 }));
    await sleep(1500);
    await shot('viewer-truthsinger-chant', { anim: 'act:chant' }, 3000);
  }
  console.log(errors.length ? `Page errors:\n${errors.join('\n')}` : 'No page errors.');
} finally {
  await browser?.close();
  preview.kill();
}
