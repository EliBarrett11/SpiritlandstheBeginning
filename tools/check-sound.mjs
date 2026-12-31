// npm run check:sound (ONLY=sound, ONLY=fight or ONLY=files for a part of it): the sound in the built game, in the real Chrome (muted, its window off the desktop):
// the title, the settings, home by day and by night, the shore, high above, silence at 0; and that no page asks for
// a file that the site does not have (tools/leftOut.mjs).
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { BASE_URL, startPreview } from './launch.mjs';

const root = new URL(BASE_URL).pathname;
const preview = await startPreview();
const problems = [];
const ok = (good, what) => { console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); if (!good) problems.push(what); };
let browser;
async function page(name, url, size = { width: 960, height: 540 }) {
  const p = await (await browser.newContext({ viewport: size })).newPage();
  p.sounds = [];
  p.on('request', (r) => {
    const f = decodeURI(new URL(r.url()).pathname);
    if (!f.startsWith(root) || f === root) return;
    const file = f.slice(root.length);
    if (file.startsWith('sound/')) p.sounds.push(file.slice(6));
    // (assets/ui/stone.jpg: the spell bar's stone, asked for at the wrong address since before the sound.)
    if (file !== 'assets/ui/stone.jpg' && !existsSync(`dist/${file}`)) problems.push(`${name} asks for ${file}`);
  });
  p.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  await p.goto(BASE_URL + url);
  return p;
}
const loaded = (p) => p.waitForFunction(() => window.__game && !document.querySelector('.loading:not(.loading-out)'), null, { timeout: 120000 });
/** Her figure is drawn a moment after the match begins. */
const shaman = (p) => p.waitForFunction(() => !!window.__game.spells.callerInfo(0), null, { timeout: 30000 });
const until = (p, fn, arg, s = 40) => p.waitForFunction(fn, arg, { timeout: s * 1000, polling: 250 }).then(() => true, () => false);

async function title() {
  const p = await page('title', '?sound=1');
  await p.getByRole('button', { name: 'Settings', exact: true }).click();
  await p.locator('[data-sound="musicLevel"]').waitFor();
  await p.waitForTimeout(3000);
  ok(p.sounds.includes('breeze.mp3'), `the title has the plains' sound (${p.sounds.join(', ')})`);
  await p.screenshot({ path: process.env.SHOT ?? 'docs/shots/step-213/settings-title.png' });
  await p.getByLabel('Sound', { exact: false }).first().uncheck();
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('spiritlands.settings.v1')).sound === false), 'the switch is saved');
  await p.context().close();
}
/** The beds playing, from a view of this kind of place (the game's own ground says where one is). */
async function match(name, url, looks) {
  const p = await page(name, `?sound=1&start=match&village=small&gfx=low&edge=0&fog=0&${url}`);
  await loaded(p);
  await p.mouse.click(480, 200);
  ok(await until(p, () => window.__game.sound().state === 'running'), `${name}: the sound runs after a click`);
  for (const [what, beds, find] of looks) {
    const found = await p.evaluate(find);
    if (!found) { ok(false, `${name}: no ${what} on this planet`); continue; }
    ok(await until(p, (b) => b.every((k) => (window.__game.sound().beds[k] ?? 0) > 0), beds, 25), `${name}: ${what}: ${beds.join(' and ')} (${JSON.stringify(await p.evaluate(() => window.__game.sound().beds))})`);
  }
  if (name === 'day') {
    // Step 198: work, feet, a selection and a spell are heard at home.
    await shaman(p);
    await p.evaluate(() => {
      const g = window.__game, me = g.spells.callerInfo(0), l = Math.hypot(...me.p), d = me.p.map((x) => x / l);
      g.setView({ dir: d, altitude: 22, heading: 0 });
      g.spells.fill(0);
      // (Mending Rain, then Spirit Bolt: her call before a bolt is two ticks long and a slow frame can miss it.)
      setTimeout(() => g.spells.cast(17, [d[0] + 0.03, d[1] + 0.03, d[2]], 0), 1500);
      setTimeout(() => g.spells.cast(6, [d[0] + 0.03, d[1] + 0.03, d[2]], 0), 7000);
    });
    const heard = (what) => until(p, (w) => window.__game.sound().log.some((x) => new RegExp(`^(${w})\\d+$`).test(x)), what, 30);
    const got = await Promise.all(['call', 'bless', 'bolt', 'blast', 'step|wade|chop|split|hammer|dig|beam'].map(async (w) => [w, await heard(w)]));
    for (const [w, good] of got) ok(good, `${name}: heard: ${w}`);
    // Step 214: her word (Sky Spear), an answer to being chosen, then one to an order given with the mouse; a rival chosen says nothing.
    await p.evaluate(() => { const g = window.__game, me = g.spells.callerInfo(0), l = Math.hypot(...me.p), d = me.p.map((x) => x / l); g.spells.cast(20, [d[0] + 0.03, d[1] + 0.03, d[2]], 0); });
    ok(await heard('voice/word-spear'), `${name}: heard: her word for Sky Spear`);
    const says = () => p.evaluate(() => window.__game.sound().log.filter((x) => /^voice\/(?!word)/.test(x)).length);
    const before = await says();
    await p.evaluate(() => { const g = window.__game; g.caller.select([g.caller.list().find((u) => u.tribe !== g.caller.list()[0].tribe).id]); });
    await p.waitForTimeout(1500);
    ok((await says()) === before, `${name}: a rival's Spiritcaller chosen says nothing`);
    await p.evaluate(() => { const g = window.__game, mine = g.caller.list()[0].tribe; g.caller.select(g.kin.units().filter((u) => u.tribe === mine && u.role === 0).slice(0, 8).map((u) => u.id)); });
    ok(await heard('voice/kin-[mw]\\d-pick'), `${name}: heard: Kin chosen`);
    await p.waitForTimeout(2500);
    await p.mouse.click(600, 200, { button: 'right' });
    ok(await heard('voice/kin-[mw]\\d-order'), `${name}: heard: Kin given an order`);
    // Step 274: those sent to help with a lodge say its name.
    await p.waitForTimeout(2500);
    const placed = await p.evaluate(() => {
      const g = window.__game, mine = g.caller.list()[0].tribe;
      g.village.placeLodges(false);
      return new Promise((done) => setTimeout(() => {
        const site = g.world.buildings.list.find((b) => b.type >= 4 && b.type <= 7), ids = g.kin.units().filter((u) => u.tribe === mine && u.role === 0).slice(0, 4).map((u) => u.id);
        if (site) g.give({ kind: 'build', ids, site: site.id });
        done(!!site);
      }, 1500));
    });
    ok(placed && await heard('voice/kin-[mw]\\d-name-\\w+lodge'), `${name}: heard: a lodge's name from its builders`);
  }
  await p.waitForTimeout(4000);
  const s = await p.evaluate(() => window.__game.sound());
  ok(s.peak > 0.001 && s.peak < 0.9, `${name}: heard, and not too loud (peak ${s.peak.toFixed(3)})`);
  console.log(`     ${name} played: ${s.log.join(', ')}`);
  await p.evaluate(() => window.__game.village.settings(true));
  await p.locator('.settings-menu [data-sound="effectLevel"]').fill('0');
  await p.locator('.settings-menu [data-sound="voiceLevel"]').fill('0');
  await p.locator('.settings-menu [data-sound="worldLevel"]').fill('0');
  await p.locator('.settings-menu [data-sound="musicLevel"]').fill('0');
  ok(await until(p, () => window.__game.sound().peak < 0.002, null, 8), `${name}: silent at 0`);
  await p.context().close();
}
/** Step 213: a fight, a fire and orders by hand: each heard by its own sound. */
async function fight() {
  const p = await page('fight', '?sound=1&start=match&village=small&gfx=low&edge=0&fog=0&seed=1&tribe=0&rival=1&weather=0');
  await loaded(p);
  await p.mouse.click(480, 200);
  await until(p, () => window.__game.sound().state === 'running');
  await shaman(p);
  await p.evaluate(() => {
    window.__heard = {};
    setInterval(() => { for (const x of window.__game.sound().log) { const k = x.replace(/\d+$/, ''); window.__heard[k] = 1; } }, 200);
    const g = window.__game, me = g.spells.callerInfo(0), l = Math.hypot(...me.p), d = me.p.map((x) => x / l), U = l;
    const n = [d[1], -d[0], 0], m = Math.hypot(...n), at = (cm) => { const v = d.map((x, i) => x * U + (n[i] / m) * (U / 40000) * cm), k = Math.hypot(...v); return v.map((x) => Math.round((x / k) * U)); };
    window.__d = d;
    g.setView({ dir: d, altitude: 28, heading: 0 });
    for (const [v, role, side] of [[0, 0, 0], [0, 1, 1], [0, 2, 2], [1, 1, 3], [1, 0, 4], [1, 2, 5]]) g.kin.issue({ kind: 'spawnArmy', village: v, role, count: 5, at: at(150 + side * 60) });
  });
  await p.waitForTimeout(3000);
  const hand = await p.evaluate(() => { const ids = window.__game.village.jobs().slice(0, 2).map((x) => x.id); window.__game.kin.select(ids); return ids.length; });
  await p.waitForTimeout(600);
  await p.mouse.click(300, 420, { button: 'right' });
  const heard = (w) => until(p, (x) => x.split('|').some((k) => window.__heard[k]), w, 35);
  const got = await Promise.all(['pick', 'go|work|fight', 'cut|bash', 'punch', 'burnhand', 'whump', 'body', 'shield', 'warn'].map(async (w) => [w, await heard(w)]));
  for (const [w, good] of got) ok(good, `fight: heard: ${w}`);
  // Step 215: a canoe or balloon with people in it, and a spot that won't do.
  await p.evaluate(() => {
    const g = window.__game, d = window.__d, l = Math.hypot(...g.spells.callerInfo(0).p), at = d.map((x) => Math.round(x * l));
    g.setView({ dir: d, altitude: 24, heading: 0 });
    g.kin.issue({ kind: 'spawnVessel', village: 0, vkind: 1, at });
    setTimeout(() => {
      const v = { id: 1 }, ids = g.village.jobs().slice(0, 2).map((x) => x.id);
      g.kin.issue({ kind: 'board', ids, vessel: v.id });
      setInterval(() => { const n = [d[1], -d[0], 0], m = Math.hypot(...n), q = d.map((x, i) => x + (n[i] / m) * 0.12), k = Math.hypot(...q); g.kin.issue({ kind: 'sail', village: 0, vessel: v.id, target: q.map((x) => Math.round((x / k) * l)) }); }, 4000);
    }, 500);
  });
  for (const w of ['aboard', 'burner']) ok(await heard(w), `fight: heard: ${w}`);
  console.log(`     fight, ${hand} chosen, heard: ${await p.evaluate(() => Object.keys(window.__heard).join(', '))}; peak ${await p.evaluate(() => window.__game.sound().peak.toFixed(3))}`);
  await p.context().close();
}
async function files(name, url) {
  const p = await page(name, url, { width: 320, height: 180 });
  await loaded(p);
  await p.waitForTimeout(1500);
  console.log(`     ${name} loaded`);
  await p.context().close();
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--mute-audio', '--window-position=-2700,40', '--window-size=1000,640',
    '--disable-features=CalculateNativeWinOcclusion', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', process.env.IGPU ? '--force_low_power_gpu' : '--force_high_performance_gpu'] });
  const only = process.env.ONLY;
  const shore = () => {
    const g = window.__game, U = Math.PI * 2;
    for (let i = 0; i < 4000; i++) {
      const y = 1 - (2 * (i + 0.5)) / 4000, r = Math.sqrt(1 - y * y), a = i * 2.39996, d = [Math.cos(a) * r, y, Math.sin(a) * r];
      const h = g.wildlife.groundAt(d);
      if (h > 0.2 && h < 0.8 && [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => { const v = [d[0] + Math.cos((k / 8) * U) * 0.08, d[1], d[2] + Math.sin((k / 8) * U) * 0.08], l = Math.hypot(...v); return g.wildlife.groundAt(v.map((x) => x / l)) < -0.5; }).length >= 3) { g.setView({ dir: d, altitude: 20, heading: 0 }); return true; }
    }
    return false;
  };
  const high = () => { window.__game.setView({ altitude: 450 }); return true; };
  const home = () => true;
  if (only === 'fight') await fight();
  else if (only !== 'files') await Promise.all([title(), fight(),
    match('day', 'seed=1&tribe=0&rival=1&weather=0', [['home', ['breeze', 'leaves', 'fire'], home], ['the shore', ['sea'], shore], ['from high above', ['gust'], high]]),
    match('night', 'seed=1&tribe=0&rival=1&weather=0&time=0', [['home by night', ['breeze', 'crickets'], home]])]);
  const q = 'start=match&village=small&gfx=ultra&sound=0&seed=1&';
  if (only !== 'sound' && only !== 'fight') {
    await Promise.all([files('Bison and Lion', `?${q}tribe=0&rival=1`), files('Serpent and Owl', `?${q}tribe=2&rival=3`)]);
    await Promise.all([files('all four', `?${q}ais=3`), files('the arena', '?arena=1&sound=0')]);
    await files('the unit viewer', '?view=unit&sound=0');
  }
} finally {
  await browser?.close();
  preview.kill();
}
console.log(problems.length ? `\n${problems.length} problems:\n${[...new Set(problems)].join('\n')}` : '\nall good');
process.exitCode = problems.length ? 1 : 0;
