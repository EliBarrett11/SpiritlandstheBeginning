// npm run shots:11a (step 11a): fights. Run after `npm run people`. ONLY=battle,fire,chant runs a subset.
// Writes docs/shots/${STEP}/ (step-11a):
//  - battle.png: Shieldbearers and Emberthrowers (Bison) against Shieldbearers (Heron) at game zoom, health bars up;
//  - fire.png: closer on an Emberthrower volley (the twin fireballs with their trails);
//  - chant.png: Truthsingers chanting, enemy Kin kneeling to listen.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { BASE_URL, launchBrowser, printWrongGpuWarning, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-11a';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 120000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};
// A point east/north metres from village 0's centre, on the sphere (same maths as test/combat11a.test.ts).
const PLACE = `(g, e, n) => {
  const S = 344409; // SPHERE_UNITS (src/sim/cube.ts)
  const c = g.villages[0]; const L0 = Math.hypot(...c); const u = c.map((x) => x / L0);
  let E = [-u[1], u[0], 0]; const l = Math.hypot(...E); E = E.map((x) => x / l);
  const N = [u[1] * E[2] - u[2] * E[1], u[2] * E[0] - u[0] * E[2], u[0] * E[1] - u[1] * E[0]];
  const p = u.map((x, k) => x + (E[k] * e + N[k] * n) / 200); const L = Math.hypot(...p);
  return p.map((x) => Math.round((x * S) / L));
}`;

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  // Cloud rule: 1280 x 720 (the software GPU needs minutes per load, so the waits are long).
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(900000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${BASE_URL}?perf=0&edge=0&standins=0&start=showcase`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 900000 });
  await page.evaluate(() => window.__game.setTimeOfDay(16.5));
  await settle(page, 1500);
  const ids = (role, tribe) => page.evaluate(([r, t]) => window.__game.kin.units().filter((u) => u.role === r && u.tribe === t).map((u) => u.id), [role, tribe]);
  if (want('battle') || want('fire')) {
    await page.evaluate(`(() => { const g = window.__game; const at = ${PLACE};
      g.kin.issue({ kind: 'spawnArmy', village: 0, role: 1, count: 8, at: at(g, 40, -5) });
      g.kin.issue({ kind: 'spawnArmy', village: 0, role: 2, count: 6, at: at(g, 40, -12) });
      g.kin.issue({ kind: 'spawnArmy', village: 1, role: 1, count: 10, at: at(g, 40, 5) });
      g.village.runTicks(2);
    })()`);
    const A = [...(await ids(1, 0)), ...(await ids(2, 0))], B = await ids(1, 1);
    await page.evaluate(`(() => { const g = window.__game; const at = ${PLACE};
      g.kin.issue({ kind: 'attackMove', ids: ${JSON.stringify(A)}, target: at(g, 40, 20) });
      g.kin.issue({ kind: 'attackMove', ids: ${JSON.stringify(B)}, target: at(g, 40, -20) });
      g.kin.select(${JSON.stringify(A)});
      g.setView({ dir: at(g, 40, -2), altitude: 14, heading: 90 });
      g.village.runTicks(45);
    })()`);
    await settle(page, 3000);
    if (want('battle')) { await page.screenshot({ path: `${dir}/battle.png` }); console.log(`Saved ${dir}/battle.png`); }
    if (want('fire')) {
      // Wait for a fireball in the air, then frame the Emberthrowers close.
      await page.evaluate(`(() => { const g = window.__game; const at = ${PLACE}; g.setView({ dir: at(g, 40, -8), altitude: 9, heading: 90 }); })()`);
      await page.evaluate(() => { const g = window.__game; for (let k = 0; k < 60 && g.village.ballsInAir() === 0; k++) g.village.runTicks(1); g.village.runTicks(1); });
      await settle(page, 3000);
      await page.screenshot({ path: `${dir}/fire.png` }); console.log(`Saved ${dir}/fire.png`);
    }
  }
  if (want('chant')) {
    await page.evaluate(`(() => { const g = window.__game; const at = ${PLACE};
      g.kin.issue({ kind: 'spawnArmy', village: 0, role: 3, count: 3, at: at(g, -40, 0) });
      g.kin.issue({ kind: 'spawnArmy', village: 1, role: 0, count: 6, at: at(g, -40, 6) });
    })()`);
    await page.evaluate(() => window.__game.village.runTicks(2));
    const S = await ids(3, 0);
    await page.evaluate(`(() => { const g = window.__game; const at = ${PLACE}; g.kin.issue({ kind: 'chant', ids: ${JSON.stringify(S)} });
      g.setView({ dir: at(g, -40, 3), altitude: 10, heading: 0 }); g.village.runTicks(40); })()`);
    await settle(page, 3000);
    await page.screenshot({ path: `${dir}/chant.png` }); console.log(`Saved ${dir}/chant.png`);
  }
  const perf = await page.evaluate(() => window.__perf);
  printWrongGpuWarning(perf);
  console.log('units', perf.units, 'draws', perf.drawCalls);
  if (errors.length) console.log(`Console (${errors.length}):\n  ${errors.slice(0, 8).join('\n  ')}`);
} finally {
  await browser?.close();
  preview.kill();
}
