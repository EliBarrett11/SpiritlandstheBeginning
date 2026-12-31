/**
 * Test battles between armies on open ground, rules only (no drawing). Both sides attack-move at each other, on several
 * maps, each map played twice with the sides swapped.
 *   npx tsx tools/balance.ts "12S v 12E" "6S+6T v 12S" ...      K Kin, S Shieldbearer, E Emberthrower, T Truthsinger, D Shade
 *   MAPS=6 how many maps; HOLD=1 the second army stands and waits; SET='{"shieldPct":40}' tries other COMBAT numbers;
 *   GAP=22 metres apart. Several battles run side by side, one to a processor core.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { COMBAT } from '../src/sim/economy';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { DEAD, DROWNED, ORDER_ATTACK, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';

type V = [number, number, number];
const KEY = 'KSETD';
const env = process.env;
Object.assign(COMBAT, JSON.parse(env.SET ?? '{}'));
const MAPS = Number(env.MAPS ?? 6), GAP = Number(env.GAP ?? 22), HOLD = env.HOLD === '1', LIMIT = 2400;

function at(w: World, eastM: number, northM: number): V {
  const n = w.units.villagePos(0).map((x) => x / SPHERE_UNITS);
  const l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const p = n.map((x, k) => x + (e[k] * eastM + f[k] * northM) / PLANET_RADIUS_M);
  const L = Math.hypot(...p);
  return p.map((x) => Math.round((x * SPHERE_UNITS) / L)) as V;
}
const army = (s: string): [number, number][] => s.trim().split('+').map((x) => [KEY.indexOf(x.trim().slice(-1)), parseInt(x, 10)]);
const alive = (u: Unit): boolean => u.state !== DEAD && u.state !== DROWNED;

interface Result { won: number; left: [number, number]; ticks: number; swapped: number }
function battle(seed: number, armies: [number, number][][], swap: boolean): Result {
  const w = new World(seed);
  w.step();
  w.issue({ kind: 'despawn', ids: w.units.list.map((u) => u.id) });
  w.step();
  const old = new Set(w.units.list.map((u) => u.id));
  for (const side of [0, 1]) {
    let back = 0;
    // Hand-to-hand people in front, throwers behind, singers last (as a player would line them up).
    for (const [role, count] of [...armies[side]].sort((a, b) => 'DSKET'.indexOf(KEY[a[0]]) - 'DSKET'.indexOf(KEY[b[0]]))) {
      const v = swap ? 1 - side : side, dir = v === 0 ? -1 : 1;
      w.issue({ kind: 'spawnArmy', village: v, role, count, at: at(w, 40, dir * (GAP / 2 + back)) });
      back += 2 + Math.ceil(Math.sqrt(count) * 1.2);
    }
  }
  w.step();
  const mine = w.units.list.filter((u) => !old.has(u.id));
  const total = armies.flat().reduce((n, a) => n + a[1], 0);
  if (mine.length !== total) throw new Error(`map ${seed}: ${mine.length} of ${total} found room`);
  // (Of those there now: a converted one counts for its new side.)
  const of = (side: number): Unit[] => mine.filter((u) => alive(u) && u.tribe === (swap ? 1 - side : side));
  let k = 0;
  for (; k < LIMIT; k++) {
    const s = [of(0), of(1)];
    if (!s[0].length || !s[1].length) break;
    if (k % 50 === 0)
      for (const side of HOLD ? [0] : [0, 1]) {
        const ids = s[side].filter((u) => u.order !== ORDER_ATTACK && !u.chant && !u.listen).map((u) => u.id);
        const c = s[1 - side][0].p;
        if (ids.length) w.issue({ kind: 'attackMove', ids, target: [c[0], c[1], c[2]] });
      }
    w.step();
  }
  const left: [number, number] = [of(0).length, of(1).length];
  return { won: !left[1] ? 0 : !left[0] ? 1 : -1, left, ticks: k, swapped: w.units.conversions };
}

function report(line: string): void {
  const armies = line.split(' v ').map(army);
  const all: Result[] = [];
  for (let m = 1; m <= MAPS; m++) for (const swap of [false, true]) all.push(battle(m, armies, swap));
  const n = all.length, mean = (f: (r: Result) => number): string => (all.reduce((s, r) => s + f(r), 0) / n).toFixed(1);
  const a = all.filter((r) => r.won === 0).length, b = all.filter((r) => r.won === 1).length;
  console.log(`${line.padEnd(26)} ${String(a).padStart(2)}-${b}${n - a - b ? ` (${n - a - b} open)` : ''}`.padEnd(46) + ` left ${mean((r) => r.left[0])} / ${mean((r) => r.left[1])}  ${mean((r) => r.ticks / 10)} s  converted ${mean((r) => r.swapped)}`);
}

const lines = process.argv.slice(2);
if (lines.length === 1) report(lines[0]);
else {
  const out: string[] = [];
  let next = 0;
  const work = async (): Promise<void> => {
    for (let k = next++; k < lines.length; k = next++)
      out[k] = await new Promise<string>((done) => {
        const p = spawn(process.execPath, [...process.execArgv, process.argv[1], lines[k]], { stdio: ['ignore', 'pipe', 'inherit'] });
        let text = '';
        p.stdout.on('data', (d) => (text += d));
        p.on('close', () => done(text));
      });
  };
  void Promise.all(Array.from({ length: Math.min(lines.length, availableParallelism()) }, work)).then(() => process.stdout.write(out.join('')));
}
