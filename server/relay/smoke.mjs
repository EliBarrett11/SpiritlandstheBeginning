// Checks a relay that is online: makes a lobby, two players join it, start a match and give an order; both must get it
// in the same turn.
//   node server/relay/smoke.mjs https://spiritlands-online.<sub>.workers.dev
import WebSocket from 'ws';

const base = (process.argv[2] || '').replace(/\/$/, '');
if (!base) {
  console.error('usage: node server/relay/smoke.mjs <relay https url>');
  process.exit(2);
}
const origin = 'https://elibarrett11.github.io';
const fail = (msg) => {
  console.error(`relay check failed: ${msg}`);
  process.exit(1);
};

// A new workers.dev address can take a few minutes to get its certificate and to answer.
let res;
for (let attempt = 1; ; attempt++) {
  let why;
  try {
    res = await fetch(`${base}/lobby`, { method: 'POST', headers: { Origin: origin } });
    if (res.ok) break;
    why = `answered ${res.status}`;
  } catch (e) {
    why = String(e.cause?.code ?? e);
  }
  if (attempt >= 20) fail(`POST /lobby: ${why}`);
  console.log(`not ready yet (${why}), trying again in 10 s`);
  await new Promise((r) => setTimeout(r, 10000));
}
const { code } = await res.json();
if (typeof code !== 'string') fail('no lobby code');
console.log(`lobby ${code}`);

const timer = setTimeout(() => fail('timed out'), 30000);

function player(name) {
  const p = { turnOf: null, sent: 0, waits: [], seen: [] };
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/lobby/${code}`, { headers: { Origin: origin } });
  p.send = (m) => ws.send(JSON.stringify(m));
  p.until = (ok) => new Promise((resolve) => { const hit = p.seen.find(ok); if (hit) resolve(hit); else p.waits.push({ ok, resolve }); });
  ws.on('open', () => p.send({ t: 'hello', proto: 1, build: 'smoke', name }));
  ws.on('message', (data) => {
    const m = JSON.parse(String(data));
    if (m.t === 'refused') fail(`${name} refused: ${m.reason}`);
    if (m.t === 'ping') p.send({ t: 'pong', id: m.id });
    p.seen.push(m);
    p.waits = p.waits.filter((w) => !w.ok(m) || (w.resolve(m), false));
  });
  ws.on('error', (e) => fail(String(e)));
  return p;
}

const a = player('Check one');
await a.until((m) => m.t === 'welcome');
const b = player('Check two');
await b.until((m) => m.t === 'welcome');
// (Step 299: the strongest of the six computer levels; an older relay leaves the place as it was, and this times out.)
a.send({ t: 'setSlot', slot: 2, kind: 'ai', ai: 5 });
const strong = await a.until((m) => m.t === 'lobby' && m.lobby.slots[2].ai === 5);
console.log(`a computer: ${strong.lobby.slots[2].name}`);
a.send({ t: 'setSlot', slot: 2, kind: 'closed' });
await a.until((m) => m.t === 'lobby' && m.lobby.slots[2].kind === 'closed' && a.seen.indexOf(m) > a.seen.indexOf(strong));
b.send({ t: 'ready', on: true });
await a.until((m) => m.t === 'lobby' && m.lobby.slots[1].ready);
a.send({ t: 'start' });
for (const p of [a, b]) await p.until((m) => m.t === 'start');
for (const p of [a, b]) p.send({ t: 'loaded' });
await b.until((m) => m.t === 'turn');
const t0 = Date.now();
b.send({ t: 'cmd', cmd: { kind: 'stop', ids: [1] } });
const [x, y] = await Promise.all([a, b].map((p) => p.until((m) => m.t === 'turn' && m.cmds.length > 0)));
if (JSON.stringify(x) !== JSON.stringify(y)) fail(`different turns: ${JSON.stringify([x, y])}`);
console.log(`ok: an order came back to both players on tick ${x.tick} after ${Date.now() - t0} ms`);
clearTimeout(timer);
for (const p of [a, b]) p.send({ t: 'leave' });
setTimeout(() => process.exit(0), 300);
