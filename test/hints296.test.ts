/** Step 296: hints for new players: what is told when, what ends it, that it is not told again in that match, and (step 297) what it stands over. */
import { describe, expect, it } from 'vitest';
import type { Command } from '../src/sim';
import { CAMPFIRE, HUT, LODGE_SHIELD, PROGRESS_FULL, STOREHOUSE } from '../src/sim/buildings';
import { World } from '../src/sim/world';
import { atHome, HINT_TIMES, HINTS, hintFacts, type HintFacts, HintGuide, openLand } from '../src/ui/hints';
import { glossIn, taughtHtml } from '../src/ui/names';

const none: HintFacts = { tick: 0, moved: true, wood: 20, people: 20, army: 0, huts: 0, homes: 0, stores: 1, storeSites: 1, fires: 0, lodges: 0, idleLodge: null, home: [1, 0, 0], hut: null, kin: 5, warrior: 0, her: 9, charging: false, charged: false, casts: 0, caller: true, land: null, spring: null, rival: null };
const all = HINTS.map((h) => h.id);
/** A guide that only has these left to tell. */
function guide(...left: string[]) {
  const known = all.filter((id) => left.length && !left.includes(id));
  const g = new HintGuide((id) => known.includes(id), (id) => known.push(id));
  const wait = (f: HintFacts, s: number): void => { for (let t = 0; t < s; t += 0.5) g.update(f, 0.5); };
  return { g, known, wait };
}
const hand = (kind: string, more: object = {}): Command => ({ kind, village: 0, ids: [1], ...more }) as unknown as Command;

describe('step 296: hints for new players', () => {
  it('tells a first match in order, one at a time, each going once it is done', () => {
    const { g, known, wait } = guide();
    const f = { ...none, moved: false }, told: string[] = [];
    const next = (id: string, then: () => void): void => {
      for (let t = 0; t < 260 && g.now?.id !== id; t += 0.5) g.update(f, 0.5);
      expect(g.now?.id).toBe(id);
      told.push(id);
      then();
      wait(f, HINT_TIMES.tick + 1);
      expect(g.now?.id).not.toBe(id);
      expect(known).toContain(id);
    };
    next('look', () => { f.moved = true; });
    next('goal', () => g.dismiss());
    next('hut', () => { g.gave(hand('placeHut', { type: HUT })); f.huts = 1; });
    next('charge', () => { f.charging = true; });
    next('send', () => g.gave(hand('moveUnits')));
    Object.assign(f, { homes: 2, land: { id: 3, p: [1, 0, 0] } });
    next('land', () => { g.gave(hand('placeHut', { type: STOREHOUSE })); f.storeSites = 2; });
    next('lodge', () => { g.gave(hand('placeHut', { type: LODGE_SHIELD })); f.lodges = 1; });
    Object.assign(f, { idleLodge: [0, 1, 0], charged: true });
    next('train', () => { g.gave(hand('trainCall', { lodge: 5 })); f.idleLodge = null; });
    next('cast', () => { f.casts = 1; });
    next('fire', () => { g.gave(hand('placeHut', { type: CAMPFIRE })); f.fires = 1; });
    f.spring = [0, 0, 1];
    next('spring', () => g.gave(hand('worship', { head: 100 })));
    f.army = 9;
    next('scout', () => { f.rival = [0, 1, 1]; });
    next('attack', () => g.gave(hand('attack', { building: 7 })));
    wait(f, 300);
    expect(g.now).toBe(null);
    expect([...told, 'explore'].sort()).toEqual([...all].sort());
  });

  it('never tells what the player already did, and waits before it speaks', () => {
    const { g, wait } = guide('hut', 'send');
    g.gave(hand('moveUnits'));
    g.gave(hand('placeHut'));
    wait(none, 60);
    expect(g.now).toBe(null);
    const b = guide('send');
    b.wait(none, 10);
    expect(b.g.now).toBe(null);
    b.wait(none, 4);
    expect(b.g.now?.id).toBe('send');
  });

  it('a hint not followed steps aside for the next, comes back later, and gives up in the end', () => {
    const { g, known, wait } = guide('hut', 'charge');
    wait(none, 8);
    expect(g.now?.id).toBe('hut');
    wait(none, HINT_TIMES.shown + HINT_TIMES.gap + 1);
    expect(g.now?.id).toBe('charge');
    wait(none, 3 * (HINT_TIMES.rest + HINT_TIMES.shown * 2 + 10));
    expect(known).toEqual(expect.arrayContaining(['hut', 'charge']));
    expect(g.now).toBe(null);
  });

  it('one that no longer helps goes without counting as known', () => {
    const { g, known, wait } = guide('cast');
    wait({ ...none, charged: true }, 8);
    expect(g.now?.id).toBe('cast');
    wait(none, 1);
    expect(g.now).toBe(null);
    expect(known).not.toContain('cast');
  });

  it('each stands over what it speaks of, or over home when that is gone', () => {
    const f: HintFacts = { ...none, hut: [0, 1, 0], warrior: 7, idleLodge: [0, 0, 1], land: { id: 3, p: [1, 1, 0] }, spring: [1, 0, 1], rival: [0, 1, 1] };
    const on = (id: string, g = f) => HINTS.find((h) => h.id === id)!.stands(g);
    expect(on('charge')).toEqual({ who: 9 });
    expect(on('send')).toEqual({ who: 5 });
    expect(on('scout')).toEqual({ who: 7 });
    expect(on('hut')).toEqual({ room: HUT });
    for (const [id, p] of [['look', f.home], ['goal', f.home], ['land', f.land!.p], ['train', f.idleLodge], ['fire', f.hut], ['spring', f.spring], ['attack', f.rival]] as const) expect(on(id), id).toMatchObject({ p });
    for (const h of HINTS) expect(h.stands(f), h.id).not.toBe(null);
    expect(on('land', none)).toBe(null);
    expect(atHome(none).up).toBeGreaterThan(5);
  });

  it('teaches our names with what they mean, and only real ones', () => {
    expect(taughtHtml('Build a {Hut}', true)).toBe('Build a Mirutala <i>(home)</i>');
    expect(taughtHtml('Light a {Campfire} near [F2]', true)).toBe('Light a Keshona <i>(campfire)</i> near <kbd>F2</kbd>');
    expect(taughtHtml('4 more {Hut|Huts}', false)).toBe('4 more Huts');
    for (const h of HINTS) for (const m of `${h.title} ${h.text}`.matchAll(/\{([^}|]+)/g)) expect(glossIn(m[1]), m[1]).not.toBe('');
    for (const h of HINTS) expect(`${h.title} ${h.text}`.length, h.id).toBeLessThan(170);
  });

  it('reads a real match: what the player has, and nothing of what they have not found', () => {
    const w = new World(1);
    for (const village of [0, 1]) w.issue({ kind: 'setupVillage', village, huts: 0, kin: 16, wood: 15, store: 0 });
    w.issue({ kind: 'spawnCaller', village: 0 });
    w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
    for (let k = 0; k < 30; k++) w.step();
    const see = (known: boolean) => hintFacts(w, 0, { moved: false, knows: () => known, buildings: known ? w.buildings.list : w.buildings.list.filter((b) => w.units.villageOfSite(b) === 0), wants: () => true });
    expect(see(false)).toMatchObject({ people: 16, army: 0, huts: 0, stores: 1, storeSites: 1, wood: 15, charging: false, charged: false, casts: 0, caller: true, land: null, spring: null, rival: null });
    expect(see(true).rival).not.toBe(null);
    expect(see(true).spring).not.toBe(null);
    for (let n = 0; n < 2; n++) {
      const U = w.units, at = U.villagePos(0);
      const own = w.buildings.list.find((b) => b.type === STOREHOUSE && U.villageOfSite(b) === 0)!;
      search: for (let r = 4; r < 24; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r || U.canPlaceHut(0, own.face, own.i + di, own.j + dj, 0, HUT) !== 'ok') continue;
        w.issue({ kind: 'placeHut', village: 0, face: own.face, i: own.i + di, j: own.j + dj, facing: 0, ids: [] });
        w.step();
        break search;
      }
      expect(at.length).toBe(3);
    }
    for (const b of w.buildings.list) if (b.type === HUT) w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
    w.step();
    const f = see(true);
    expect([f.huts, f.homes]).toEqual([2, 2]);
    expect(f.land).not.toBe(null);
    expect(w.units.sourceFree(0, f.land!.id)).toBe('ok');
    expect(see(false).land).toBe(null);
    // What hints stand over: their own people and buildings; whoever one stands over keeps it.
    const own = (id: number) => w.units.byId(id)!;
    expect([own(f.kin).village, own(f.her).village, f.warrior]).toEqual([0, 0, 0]);
    expect(f.hut).not.toBe(null);
    const other = w.units.list.find((u) => u.village === 0 && u.type === own(f.kin).type && u.id !== f.kin && !u.inside)!.id;
    expect(hintFacts(w, 0, { moved: false, knows: () => true, buildings: [], wants: () => true, stays: other }).kin).toBe(other);
    const before = w.checksum(), land = openLand(w, 0, LODGE_SHIELD);
    expect(land).not.toBe(null);
    const far = openLand(w, 0, HUT, w.units.villagePos(1));
    expect(far).not.toEqual(land);
    see(true);
    expect(w.checksum()).toBe(before);
  });
});
