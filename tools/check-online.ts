// npm run check:online: an online match on this computer through the relay (server/relay/dev.ts). Ann plays in a browser;
// Ben joins with the invite link in another, then a game without pictures takes his place (two drawn games do not fit in
// a cloud machine's memory). Lobby, settings, start, orders, pauses, Ben dropping out, Ann refreshing the page, the end
// and back to the lobby; the two worlds must stay the same. COMPUTER=1 plays another, shorter one with a
// third tribe played by the computer at its strongest (step 299; too much for pauses and the rest without a GPU). Works without a GPU: SOFTWARE_GPU=1 xvfb-run -a npm run
// check:online. SHOTS=folder keeps pictures; RELAY=live plays through the relay on the internet instead.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Browser, Page } from '@playwright/test';
import { WebSocket as WS } from 'ws';
import { startDevRelay } from '../server/relay/dev';
import type { SocketLike } from '../src/net/connection';
import { rulesId } from './rulesId.mjs';
// @ts-expect-error plain JavaScript without types
import { BASE_URL, launchBrowser, startPreview } from './launch.mjs';

(globalThis as { __RULES_ID__?: string }).__RULES_ID__ = rulesId();
// (The planet grows with the tribes, and has its size before the rules are loaded, as in src/boot.ts.)
const pc = await import('../src/sim/planetConstants'), size = pc.planetFor(process.env.COMPUTER === '1' ? 3 : 2);
pc.setPlanetSize(size.radiusM, size.grid);
const { MemoryStore, saveRejoin } = await import('../src/net/connection');
const { DEV_RELAY, LIVE_RELAY, OnlineSession } = await import('../src/net/session');
const { OnlineGame } = await import('../src/net/onlineGame');
const { World } = await import('../src/sim/world');
const { LEVEL_NAMES, LEVEL_NORMAL, LEVEL_WRATH, WRATH_GIFT } = await import('../src/sim/matchOptions');
const { readSetup } = await import('../src/ui/matchSetup');

const COMPUTER = process.env.COMPUTER === '1';
const LIVE = process.env.RELAY === 'live', SHOTS = process.env.SHOTS, LOAD = 420_000;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const t0 = Date.now();
const say = (s: string): void => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s  ${s}`);
const Q = `${LIVE ? '' : 'relay=dev&'}gfx=lowest&perf=0&names=plain`;
const problems: string[] = [];
const browsers: Browser[] = [];

const preview = await startPreview();
const relay = LIVE ? null : await startDevRelay();

async function open(name: string, query: string): Promise<Page> {
  const { browser } = await launchBrowser();
  browsers.push(browser);
  const page: Page = await (await browser.newContext({ viewport: { width: 960, height: 640 } })).newPage();
  page.setDefaultTimeout(60_000);
  page.on('pageerror', (e) => problems.push(`${name}: ${String(e).slice(0, 300)}`));
  page.on('console', (m) => { if (/\[online\]/.test(m.text())) say(`${name}: ${m.text()}`); });
  await page.goto(`${BASE_URL}?${query}`);
  return page;
}
const shot = async (page: Page, name: string): Promise<void> => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, timeout: 120_000 }); };

/** Ben without pictures: the real session, lockstep and rules, at 60 frames a second. */
class Ben {
  session!: InstanceType<typeof OnlineSession>;
  game: InstanceType<typeof OnlineGame> | null = null;
  readonly store = new MemoryStore();
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(readonly code: string, info: { code: string; slot: number; token: string }) { saveRejoin(this.store, info); }
  get net() { return this.session.net!; }
  join(): void {
    this.game = null;
    this.session = new OnlineSession({ url: LIVE ? LIVE_RELAY : DEV_RELAY, code: this.code, name: 'Ben', store: this.store, lasting: null,
      // (The relay only talks to the game's own pages: a browser says which page it is on, this has to be told.)
      socketFactory: (url) => new WS(url, { origin: new URL(BASE_URL).origin }) as unknown as SocketLike });
    this.session.on = { start: (net) => {
      const setup = readSetup(new URLSearchParams(net.start.setup));
      this.game = new OnlineGame(new World(setup.seed, setup.planet), net, setup);
      net.markLoaded();
    } };
    this.timer ??= setInterval(() => { this.session.pump(); this.session.net?.frame(); }, 16);
  }
  /** The connection is gone, without a word. */
  drop(): void {
    this.session.done = true;
    this.session.conn.close();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.session.done = true; this.session.conn.close(); }
}

const until = async (what: string, ok: () => unknown, ms = LOAD): Promise<void> => {
  for (const end = Date.now() + ms; !ok();) {
    if (Date.now() > end) throw new Error(`never came: ${what}`);
    await sleep(50);
  }
};
type Hook = { __game?: { online: { net: Ben['net']; game(): NonNullable<Ben['game']> } | null } };
const tick = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hook).__game?.online?.net.tick ?? -1);
const inMatch = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => (window as unknown as Hook).__game?.online?.net.begun && !document.querySelector('.loading:not(.loading-out)'), null, { timeout: LOAD, polling: 250 });
};
const reach = async (page: Page, ben: Ben, at: number): Promise<void> => {
  await page.waitForFunction((t) => (window as unknown as Hook).__game!.online!.net.tick >= t || (window as unknown as Hook).__game!.online!.net.desync, at, { timeout: LOAD, polling: 250 });
  await until(`Ben's tick ${at}`, () => ben.net.tick >= at || ben.net.desync);
};
/** The checksums both worked out for the same ticks. */
async function same(page: Page, ben: Ben, from = 0): Promise<void> {
  const x = await page.evaluate(() => { const n = (window as unknown as Hook).__game!.online!.net; return { tick: n.tick, late: n.hitches, desync: !!n.desync, sums: n.sums.map(([t, s]) => [t, s.join()] as const) }; });
  const other = new Map(ben.net.sums.map(([t, s]) => [t, s.join()]));
  const both = x.sums.filter(([t]) => t >= from && other.has(t)), differ = both.filter(([t, s]) => other.get(t) !== s);
  say(`ticks ${x.tick} and ${ben.net.tick}: ${both.length} checksums compared, ${differ.length} differ (late ticks: ${x.late})`);
  if (!both.length || differ.length || x.desync || ben.net.desync) problems.push('the two worlds differ, or were never compared');
}
/** Some of my Kin go to the other village, some pray, a spell is set charging. (Runs in the page too: nothing from outside.) */
const orders = (o: { net: Ben['net']; game(): NonNullable<Ben['game']> }): void => {
  const w = o.game().world, v = o.net.village;
  const mine = w.units.list.filter((u) => u.village === v && u.type === 0 && u.state === 0).map((u) => u.id);
  w.issue({ kind: 'moveUnits', ids: mine.slice(0, 3), target: [...w.units.villagePos(o.net.start.tribes.find((t) => t.village !== v)!.village)] as [number, number, number] });
  w.issue({ kind: 'pray', ids: mine.slice(3, 6) });
  w.issue({ kind: 'spellCharge', village: v, spell: 4, on: v === 0 });
};
const annOrders = (page: Page): Promise<void> => page.evaluate(`(${orders.toString()})(window.__game.online)`);

let ben: Ben | null = null;
try {
  // The lobby.
  const a = await open('Ann', `${Q}&seed=3`);
  await shot(a, '01-title');
  await a.getByRole('button', { name: 'Play online' }).click();
  await a.fill('.lobby-input', 'Ann');
  await shot(a, '02-entry');
  await a.getByRole('button', { name: 'Make a lobby' }).click();
  const code = (await a.locator('.lobby-code').textContent())!;
  say(`lobby ${code}`);
  const b = await open('Ben', `join=${code}&${Q}`);
  await shot(b, '03-invited');
  await b.fill('.lobby-input', 'Ben');
  await b.locator('.lobby-join .match-go').click();
  await b.locator('.lobby-place.me').waitFor();
  await b.locator('.lobby-place.me .tribe-3').click();
  await a.getByRole('button', { name: 'Match settings' }).click();
  await sleep(2000);
  await shot(a, '04-settings');
  await a.getByRole('button', { name: '50', exact: true }).click();
  await a.getByRole('button', { name: 'Use these settings' }).click();
  await b.getByText('up to 50 people each').waitFor();
  if (COMPUTER) {
    // (Step 299: a third tribe is the computer's, at the strongest of the six; the relay must take every one.)
    await a.getByRole('button', { name: 'Add computer' }).first().click();
    // (By its text: a hovered button's name has its tip in it.)
    const strength = (l: number) => a.locator('.lobby-right > .lobby-small').filter({ hasText: new RegExp(`^${LEVEL_NAMES[l]}$`) });
    for (let l = LEVEL_NORMAL; l < LEVEL_WRATH; l++) await strength(l).click();
    await strength(LEVEL_WRATH).waitFor();
    await shot(a, '04b-strongest');
  }
  // (A refresh in the lobby keeps the place.)
  await b.reload();
  await b.locator('.lobby-place.me .tribe-3.on').waitFor();
  await b.getByRole('button', { name: 'Ready', exact: true }).click();
  await a.getByText('Everyone is ready.').waitFor();
  await shot(a, '05-lobby');
  const kept = JSON.parse((await b.evaluate(() => sessionStorage.getItem('spiritlands.rejoin')))!);
  ben = new Ben(code, kept);
  ben.join();
  await until('Ben without pictures', () => ben!.session.view?.phase === 'lobby');
  await browsers[1].close();
  if (!ben.session.view!.slots[ben.session.slot].ready) ben.session.send({ t: 'ready', on: true });
  await a.getByText('Everyone is ready.').waitFor();
  await a.getByRole('button', { name: 'Start' }).click();

  // The match.
  await until('Ben loaded', () => ben!.game);
  say('Ben is loaded');
  if (process.env.SOFTWARE_GPU === '1') await a.setViewportSize({ width: 640, height: 400 });
  await inMatch(a);
  say('Ann is loaded: the match is on');
  const given = await tick(a);
  await annOrders(a);
  orders({ net: ben.net, game: () => ben!.game! });
  await reach(a, ben, 160);
  await same(a, ben);
  const strong = ben.game!.rivals.map((r) => `${r.village}: level ${r.level}, mana ${ben!.game!.world.units.spells.tribes[r.village].pct} %`);
  // (Without a GPU Ann may load so long that the computer plays for her a while.)
  say(`the computer: ${strong.join('; ')}`);
  if (COMPUTER && (strong.length !== 1 || !strong[0].endsWith(`level ${LEVEL_WRATH}, mana ${WRATH_GIFT.manaPct} %`))) problems.push("the computer is not Spirit's Wrath");
  // (Without a GPU a picture takes seconds: Ann's orders may leave late, but must come.)
  const annsFirst = (): number => ben!.net.turns.findIndex((t) => t.some((e) => 'c' in e && e.v === 0 && e.c.kind === 'spellCharge'));
  const benAt = ben.net.tick;
  await until("Ann's first orders", () => annsFirst() >= 0 && ben!.net.tick > annsFirst() + 2, 60_000).catch(() => {});
  say(`Ann's first orders: given at tick ${given}, came in turn ${annsFirst()} (Ben was at ${benAt})`);
  const on = [0, 3].map((v) => ben!.game!.world.units.spells.tribes[v].on[4]);
  if (!on[0] || on[1]) problems.push(`orders did not arrive: ${on}`);
  await shot(a, '06-match');

  if (!COMPUTER) {
    await a.keyboard.press('F10');
    await shot(a, '07-menu');
    await a.getByRole('button', { name: /Pause for everyone/ }).click();
    await until('the pause', () => ben!.net.paused);
    await a.getByText('You paused the match for everyone.').waitFor();
    await shot(a, '08-paused');
    ben.net.pause(false);
    await a.getByText('ended the pause.').waitFor();
    ben.net.pause(true);
    await a.getByText('Ben (Owl) paused the match.').waitFor();
    await a.getByRole('button', { name: 'Go on' }).click();
    await until('going on', () => !ben!.net.paused);
    say('paused twice');

    ben.drop();
    await a.getByText('Ben (Owl) lost the connection.').waitFor();
    await shot(a, '09-dropped');
    await sleep(2000);
    ben.join();
    await a.getByText('Ben (Owl) is back.').waitFor();
    await until('Ben playing', () => ben!.session.net?.canOrder);
    await reach(a, ben, (await tick(a)) + 60);
    await same(a, ben);
  }

  say('Ann refreshes the page');
  await a.reload();
  await until('Ann dropped', () => ben!.net.status[0] === 'dropped');
  await inMatch(a);
  await a.waitForFunction(() => (window as unknown as Hook).__game!.online!.net.canOrder, null, { timeout: LOAD });
  const back = await tick(a);
  say(`Ann is back at tick ${back}`);
  await annOrders(a);
  await reach(a, ben, back + 110);
  await same(a, ben, back);

  // The end: on the same tick in both games, everybody else's people are gone.
  const end = Math.max(await tick(a), ben.net.tick) + 60;
  const finish = (g: NonNullable<Ben['game']>, at: number): void => {
    const step = g.step.bind(g), w = g.world;
    g.step = (turn) => {
      // (3: DEAD. For a while: a Hut may just have a birth.)
      if (w.tick >= at && w.tick < at + 12) for (const u of w.units.list) if (u.village !== 0) { u.state = 3; u.stateT = 0; }
      step(turn);
    };
  };
  await a.evaluate(`(${finish.toString()})(window.__game.online.game(), ${end})`);
  finish(ben.game!, end);
  await reach(a, ben, end + 30);
  say(`the end: ${JSON.stringify({ winner: ben.game!.world.match.winner, endedAt: ben.game!.world.match.endedAt })}`);
  await a.locator('.match-head', { hasText: 'Victory' }).waitFor({ timeout: LOAD });
  await shot(a, '10-end');
  ben.net.ended(ben.game!.world.match.endedAt, 0);
  await sleep(500);
  await a.getByRole('button', { name: 'Back to the lobby' }).click();
  await a.locator('.lobby-place.me').waitFor({ timeout: LOAD });
  await until('the lobby again', () => ben!.session.view?.phase === 'lobby');
  await a.setViewportSize({ width: 960, height: 640 });
  // (Who the host is by now depends on who dropped out last.)
  await a.getByText(/Waiting for Ben to be ready|Press Ready when you are/).waitFor();
  await shot(a, '11-lobby-again');
  say('back in the lobby');
} catch (e) {
  problems.push(String(e).slice(0, 1200));
  await browsers[0]?.contexts()[0]?.pages()[0]?.screenshot({ path: `${SHOTS ?? '/tmp'}/failed.png`, timeout: 60_000 }).catch(() => {});
} finally {
  ben?.stop();
  await Promise.all(browsers.map((x) => x.close().catch(() => {})));
  await relay?.close();
  preview.kill();
}
for (const p of problems) console.log(`PROBLEM: ${p}`);
console.log(problems.length ? `${problems.length} problem(s)` : 'Online play works.');
process.exit(problems.length ? 1 : 0);
