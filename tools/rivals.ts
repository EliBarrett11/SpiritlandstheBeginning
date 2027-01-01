/**
 * What the computer tribes do in whole matches against each other, rules only (no drawing), played as a real match is: from the
 * Spirit Circle, with food, night, weather, Wanderers and each tribe's own nature.
 *   npx tsx tools/rivals.ts 1-8                maps 1 to 8, Ruthless against Ruthless, 45 minutes at most
 *   MINUTES=45 LEVELS=hard,normal (gentle, easy, normal, hard, ruthless, wrath) VILLAGES=0,1 LAND=22202-a000000000 (a planet code's settings; fifth figure: the land's shape) LUCK=0
 * A line a tribe: its warriors trained (S Shieldbearers, E Emberthrowers, T Truthsingers), who was on its waves, the spells it cast, how
 * long its great spells lay ready, how it crossed water, when a wave of it first stood at its foe's village. Then the sums.
 * Several matches run side by side, one to a processor core.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { characterOf } from '../src/ai/nature';
import { nearestSide, Rival } from '../src/ai/rival';
import { CLASSIC, parsePlanetCode } from '../src/sim/planetSettings';
import { isGreat, SPELLS } from '../src/sim/spells';
import { ALIVE, CALLER, DEAD, DROWNED, isWarrior, ROLE_EMBER, ROLE_SHIELD, ROLE_SINGER, unitsFromCm } from '../src/sim/units';
import { World } from '../src/sim/world';
import { LEVEL_WRATH } from '../src/sim/matchOptions';
import { rivalStart } from '../src/ui/matchSetup';

const env = process.env, LV: Record<string, number> = { gentle: 0, easy: 1, normal: 2, hard: 3, ruthless: 4, wrath: 5 };
const MINUTES = Number(env.MINUTES ?? 45), LUCK = Number(env.LUCK ?? 0);
const LEVELS = (env.LEVELS ?? 'ruthless,ruthless').split(',').map((x) => LV[x.trim()]);
const VILLAGES = (env.VILLAGES ?? '0,1').split(',').map(Number);
const LAND = parsePlanetCode(env.LAND ?? '')?.settings ?? CLASSIC;
const NAMES = ['Bison', 'Lion', 'Serpent', 'Owl'], LETTER = ['K', 'S', 'E', 'T', 'D'];
const ARMY = [ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER];

interface Side { village: number; won: boolean; plan: string; trained: number[]; waves: number[][]; casts: number[]; ready: number[]; ferry: boolean; water: number; flights: number; landed: number; there: number; drowned: number; died: number; people: number; her: number }
interface Result { seed: number; winner: number; ended: number; sides: Side[] }

function play(seed: number): Result {
  const w = new World(seed, LAND), level = (k: number): number => LEVELS[k] ?? LEVELS[0];
  for (const [k, v] of VILLAGES.entries()) {
    w.issue(rivalStart(v, 0, level(k)));
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [...VILLAGES], wild: 2, food: 1, night: 1, weather: 1, gifted: VILLAGES.filter((_, k) => level(k) === LEVEL_WRATH) });
  const rs = VILLAGES.map((v, k) => new Rival(w, v, level(k), nearestSide(w, v, VILLAGES), characterOf(seed, LUCK, v)));
  const plans = rs.map((r) => r.plan?.name ?? '');
  const sides = VILLAGES.map((v, k): Side => ({ village: v, won: false, plan: plans[k], trained: [0, 0, 0, 0, 0], waves: [], casts: SPELLS.map(() => 0), ready: SPELLS.map(() => 0), ferry: false, water: 0, flights: 0, landed: 0, there: -1, drowned: 0, died: 0, people: 0, her: 0 }));
  const role = new Map<number, number>(), gone = new Set<number>(), over = new Set<number>();
  const near = (a: readonly number[], b: readonly number[], m: number): boolean => a.reduce((n, x, k) => n + (x - b[k]) ** 2, 0) < unitsFromCm(m * 100) ** 2;
  for (let t = 0; t < MINUTES * 600 && w.match.endedAt < 0; t++) {
    rs.forEach((r, k) => {
      const n = r.log.waves;
      r.step();
      if (r.log.waves > n) {
        const mix = [0, 0, 0, 0, 0];
        for (const id of (r as unknown as { waveIds: number[] }).waveIds) mix[w.units.byId(id)?.role ?? 0]++;
        sides[k].waves.push(mix);
      }
    });
    const had = VILLAGES.map((v) => [...(w.units.spells.tribes[v]?.charges ?? [])]);
    w.step();
    // (A cast is a charge gone, one at a time; her death takes them all.)
    had.forEach((h, k) => {
      const now = w.units.spells.tribes[VILLAGES[k]]?.charges ?? [], less = h.flatMap((n, i) => (now[i] === n - 1 ? [i] : []));
      if (less.length === 1) sides[k].casts[less[0]]++;
    });
    if (t % 10) continue;
    for (const u of w.units.list) {
      const k = VILLAGES.indexOf(u.village);
      if (k < 0 || u.phantomT) continue;
      if (u.state === DEAD || u.state === DROWNED) {
        if (!gone.has(u.id)) { gone.add(u.id); sides[k].died++; if (u.state === DROWNED) sides[k].drowned++; }
        continue;
      }
      if (role.get(u.id) === 0 && u.role > 0 && u.role < 5) sides[k].trained[u.role]++;
      role.set(u.id, u.role);
    }
    rs.forEach((r, k) => {
      const T = w.units.spells.tribes[VILLAGES[k]], x = (r as unknown as { ferryNeed: boolean | null; crossing: { water: number } | null });
      if (T) SPELLS.forEach((_, i) => { if (isGreat(i) && T.charges[i] > 0) sides[k].ready[i]++; });
      if (x.ferryNeed) { sides[k].ferry = true; sides[k].water ||= x.crossing?.water ?? 0; }
      const at = w.units.villagePos(r.foe), there = w.units.list.filter((u) => u.village === VILLAGES[k] && u.state === ALIVE && isWarrior(u) && near(u.p, at, 60));
      if (sides[k].ferry) for (const u of there) over.add(u.id * 8 + k);
      if (there.length >= 4 && sides[k].there < 0) sides[k].there = Math.round(t / 600);
    });
  }
  rs.forEach((r, k) => {
    const S = sides[k];
    S.won = w.match.winner === VILLAGES[k];
    S.flights = r.log.flights;
    S.landed = [...over].filter((x) => x % 8 === k).length;
    S.people = w.units.list.filter((u) => u.village === VILLAGES[k] && u.state === ALIVE && u.type !== CALLER && !u.phantomT).length;
    S.her = w.units.callerDeaths[VILLAGES[k]] ?? 0;
  });
  return { seed, winner: w.match.winner, ended: w.match.endedAt, sides };
}

const mixText = (m: readonly number[]): string => LETTER.map((l, r) => (m[r] ? `${m[r]}${l}` : '')).filter(Boolean).join('+') || '-';
const castText = (c: readonly number[], great: boolean): string => SPELLS.map((s, i) => (c[i] && isGreat(i) === great ? `${s.name} ${c[i]}` : '')).filter(Boolean).join(', ') || '-';

const arg = process.argv[2] ?? '1-8', [a, b] = arg.split('-').map(Number);
if (env.ONE) console.log(JSON.stringify(play(Number(env.ONE))));
else {
  const seeds = Array.from({ length: (b ?? a) - a + 1 }, (_, k) => a + k), out: Result[] = [];
  let next = 0;
  const work = async (): Promise<void> => {
    for (let k = next++; k < seeds.length; k = next++)
      out[k] = await new Promise<Result>((done) => {
        const p = spawn(process.execPath, [...process.execArgv, process.argv[1], 'one'], { env: { ...env, ONE: String(seeds[k]) }, stdio: ['ignore', 'pipe', 'inherit'] });
        let text = '';
        p.stdout.on('data', (d) => (text += d));
        p.on('close', () => done(JSON.parse(text)));
      });
  };
  void Promise.all(Array.from({ length: Math.min(seeds.length, availableParallelism()) }, work)).then(() => {
    const casts = SPELLS.map(() => 0), trained = [0, 0, 0, 0, 0], ready = SPELLS.map(() => 0);
    for (const r of out) {
      console.log(`map ${r.seed}: ${r.winner >= 0 ? `${NAMES[r.winner]} won at ${Math.round(r.ended / 600)} min` : 'not over'}`);
      for (const S of r.sides) {
        S.casts.forEach((n, i) => (casts[i] += n));
        S.trained.forEach((n, i) => (trained[i] += n));
        S.ready.forEach((n, i) => (ready[i] += n));
        console.log(`  ${NAMES[S.village].padEnd(7)} ${S.plan}: people ${S.people}, died ${S.died}${S.drowned ? ` (${S.drowned} drowned)` : ''}, she ${S.her}; trained ${mixText(S.trained)}; waves ${S.waves.map(mixText).join(' ') || '-'}; at the foe's from ${S.there}`);
        console.log(`          great: ${castText(S.casts, true)} (lay ready, min: ${SPELLS.map((s, i) => (S.ready[i] > 59 ? `${s.name} ${Math.round(S.ready[i] / 60)}` : '')).filter(Boolean).join(', ') || '-'}); others: ${castText(S.casts, false)}${S.ferry ? `; SEA ${S.water}: ${S.flights} trips, ${S.landed} warriors got there` : ''}`);
      }
    }
    const waves = out.flatMap((r) => r.sides.flatMap((S) => S.waves)), kinds = (m: number[]): number => ARMY.filter((r) => m[r]).length;
    console.log(`\nover ${out.filter((r) => r.winner >= 0).length} of ${out.length}; won ${VILLAGES.map((v) => `${NAMES[v]} ${out.filter((r) => r.winner === v).length}`).join(', ')}`);
    console.log(`trained ${mixText(trained)}; waves ${waves.length}: one kind ${waves.filter((m) => kinds(m) === 1).length}, two ${waves.filter((m) => kinds(m) === 2).length}, three ${waves.filter((m) => kinds(m) === 3).length}`);
    console.log(`great: ${castText(casts, true)} (lay ready, min: ${SPELLS.map((s, i) => (ready[i] ? `${s.name} ${Math.round(ready[i] / 60)}` : '')).filter(Boolean).join(', ')})\nothers: ${castText(casts, false)}`);
  });
}
