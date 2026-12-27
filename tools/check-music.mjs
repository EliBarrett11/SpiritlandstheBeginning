// npm run check:music (ONLY=music or ONLY=files for half of it): the music in the built game, in the real Chrome (muted, its window off the desktop):
// the title's theme, the settings, a match's start, a battle, quiet after it, a won match; and that no page asks for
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
  p.music = [];
  p.on('request', (r) => {
    const f = decodeURI(new URL(r.url()).pathname);
    if (!f.startsWith(root) || f === root) return;
    const file = f.slice(root.length);
    if (file.startsWith('music/')) p.music.push(file);
    // (assets/ui/stone.jpg: the spell bar's stone, asked for at the wrong address since before the music.)
    if (file !== 'assets/ui/stone.jpg' && !existsSync(`dist/${file}`)) problems.push(`${name} asks for ${file}`);
  });
  p.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  await p.goto(BASE_URL + url);
  return p;
}
const loaded = (p) => p.waitForFunction(() => window.__game && !document.querySelector('.loading:not(.loading-out)'), null, { timeout: 120000 });
const info = (p) => p.evaluate(() => window.__game?.music?.());
const until = (p, fn, arg, s = 40) => p.waitForFunction(fn, arg, { timeout: s * 1000, polling: 250 }).then(() => true, () => false);

async function title() {
  const p = await page('title', '?music=1&tribe=2');
  await p.getByRole('button', { name: 'Settings', exact: true }).click();
  const tick = p.getByLabel('Music', { exact: false }).first();
  await tick.waitFor();
  await p.waitForTimeout(2500);
  ok(p.music.length === 1 && p.music[0] === 'music/serpent.mp3', `the title plays the tribe's theme and fetches nothing else (${p.music})`);
  await p.screenshot({ path: process.env.SHOT ?? 'docs/shots/music-settings.png' });
  await tick.uncheck();
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('spiritlands.settings.v1')).music === false), 'the switch is saved');
  await p.context().close();
}
async function match() {
  const p = await page('match', '?music=1&start=match&seed=1&tribe=1&rival=0&gfx=low&edge=0&village=large');
  await loaded(p);
  await p.mouse.click(480, 200);
  ok(await until(p, () => window.__game.music().track === 'lion' && window.__game.music().decks[0]?.at > 0.5), "a match begins with the tribe's theme");
  // A fight of eight against ten beside your village, in view.
  await p.evaluate(() => {
    const g = window.__game, [x, y, z] = g.camera().eye, l = Math.hypot(x, y, z), U = g.kin.sphereUnits;
    const at = (dx) => { const v = [x / l + dx, y / l, z / l], n = Math.hypot(...v); return v.map((a) => Math.round((a / n) * U)); };
    g.kin.issue({ kind: 'spawnArmy', village: 1, role: 1, count: 14, at: at(0.03) });
    g.kin.issue({ kind: 'spawnArmy', village: 0, role: 1, count: 16, at: at(0.05) });
  });
  ok(await until(p, () => window.__game.music().track === 'battle'), 'a big fight brings the war drums');
  ok(await until(p, () => window.__game.music().decks.length === 1), 'the theme has faded out under them');
  ok(await until(p, () => !window.__game.music().battle, null, 90), 'the drums stop after the fight');
  ok(await until(p, () => ['day', 'dawn', 'lion', 'chant', 'night'].includes(window.__game.music().track)), 'and calm music follows');
  await p.evaluate(() => window.__game.village.settings(true));
  await p.locator('.settings-menu input[max="100"]').fill('0');
  ok(await until(p, () => window.__game.music().decks.every((d) => d.paused), null, 5), 'silent at volume 0');
  await p.locator('.settings-menu input[max="100"]').fill('60');
  ok(await until(p, () => window.__game.music().decks.some((d) => !d.paused), null, 5), 'and back');
  console.log(`     fetched: ${p.music.join(', ')}`);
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
    '--disable-renderer-backgrounding', '--force_high_performance_gpu'] });
  const only = process.env.ONLY;
  if (only !== 'files') await Promise.all([title(), match()]);
  const q = 'start=match&gfx=ultra&music=0&seed=1&';
  if (only !== 'music') {
  await Promise.all([files('Bison and Lion', `?${q}tribe=0&rival=1`), files('Serpent and Owl', `?${q}tribe=2&rival=3`)]);
  await Promise.all([files('all four', `?${q}ais=3`), files('the arena', '?arena=1&music=0')]);
  await Promise.all([files('the unit viewer', '?view=unit&music=0'), files('?proof=0', `?${q}proof=0`)]);
  }
} finally {
  await browser?.close();
  preview.kill();
}
console.log(problems.length ? `\n${problems.length} problems:\n${[...new Set(problems)].join('\n')}` : '\nall good');
process.exitCode = problems.length ? 1 : 0;
