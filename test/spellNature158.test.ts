/** Step 158: the ground a spell lands on makes some stronger; the sky over a Spiritcaller makes some charge faster. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { ASHLANDS, CLASSIC, cleanSettings, FROSTMOOR, GOLDGRASS, GREENWILD, GREENWOOD, MIREFEN, SALTSHORE, STONECROWN, SUNSCAR, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { fallsOn, SKY_ASH, SKY_RAIN, SKY_SAND, SKY_SNOW, SKY_STORM } from '../src/sim/skyKinds';
import { aimText, chargePct, chargeRates, natureText, STORM_CHAIN, strengthOn } from '../src/sim/spellNature';
import { COMING_SPELLS, LAND, LIVE_SPELLS, MAGIC, SPELLS, Spells, SPELL_BOLT, SPELL_EMBERS, SPELL_FEVER, SPELL_HOST, SPELL_HUNGER, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_DRAKE, SPELL_SPEAR, SPELL_SWARM, SPELL_TRANCE, SPELL_VEIL, SPELL_WIND, unitsCm } from '../src/sim/spells';
import { ALIVE, CALLER, KIN, ROLE_KIN, type Unit } from '../src/sim/units';
import { frontCentre, WEATHER, Weather, WEATHER_CALM, WEATHER_WILD } from '../src/sim/weather';
import { World } from '../src/sim/world';
import { fallAt, frontAt, stormAt } from '../src/render/weatherLook';

type V = [number, number, number];
const only = (t: number): World => {
  const mix = Array.from({ length: TERRAIN_COUNT }, (_, k) => (k === t ? 10 : 0));
  const w = new World(3, cleanSettings({ ...CLASSIC, mix }));
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 8, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 8, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
};
const callerOf = (w: World): Unit => w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
const pin = (w: World, storm: boolean): void => {
  w.issue({ kind: 'weatherPin', at: [...callerOf(w).p] as V, radiusM: 75, storm });
  run(w, 12);
};

/** Those in matches, and those next in line. */
const ALL = [...LIVE_SPELLS, ...COMING_SPELLS];

describe('step 158: which spells the land and the sky help', () => {
  it('the ground: Elliott\'s list, a quarter stronger, every other spell and terrain as ever', () => {
    const strong: [number, number[]][] = [[SPELL_EMBERS, [ASHLANDS]], [SPELL_MOUNTAIN, [ASHLANDS]], [SPELL_HUNGER, [MIREFEN, SALTSHORE]], [SPELL_SWARM, [GREENWILD, MIREFEN]], [SPELL_WIND, [SUNSCAR, GOLDGRASS]], [SPELL_QUAKE, [STONECROWN]], [SPELL_VEIL, [MIREFEN]], [SPELL_TRANCE, [GREENWOOD]], [SPELL_DRAKE, [STONECROWN]], [SPELL_FEVER, [GOLDGRASS]], [SPELL_HOST, [FROSTMOOR]]];
    for (const s of ALL) for (let t = 0; t < TERRAIN_COUNT; t++)
      expect(strengthOn(s, t)).toBe(strong.find(([x]) => x === s)?.[1].includes(t) ? 125 : 100);
  });

  it('the sky: half as fast again, and fire slower in rain and snow; nothing else is ever hindered', () => {
    expect([SKY_STORM, SKY_SAND, SKY_RAIN, SKY_ASH].map((k) => ALL.filter((s) => chargePct(s, k) > 100))).toEqual([[SPELL_SPEAR, SPELL_FEVER], [SPELL_WIND], [SPELL_HUNGER, SPELL_VEIL], [SPELL_EMBERS]]);
    expect(chargePct(SPELL_EMBERS, SKY_RAIN)).toBe(67);
    expect(chargePct(SPELL_EMBERS, SKY_SNOW | SKY_STORM)).toBe(67);
    for (let sky = 0; sky < 32; sky++) for (const s of ALL) if (s !== SPELL_EMBERS) expect(chargePct(s, sky)).toBeGreaterThanOrEqual(100);
    expect(new Set(chargeRates(0))).toEqual(new Set([100]));
  });

  it('what falls on each terrain', () => {
    expect([GREENWOOD, SUNSCAR, GREENWILD, GOLDGRASS, FROSTMOOR, MIREFEN, ASHLANDS, 7, STONECROWN, SALTSHORE].map((t) => fallsOn(t, 500))).toEqual([SKY_RAIN, SKY_SAND, SKY_RAIN, 0, SKY_SNOW, SKY_RAIN, SKY_ASH, SKY_RAIN, 0, SKY_RAIN]);
    expect(fallsOn(GREENWOOD, 5000)).toBe(SKY_SNOW);
    expect(fallsOn(SUNSCAR, -300)).toBe(SKY_RAIN);
  });

  it('says so in words', () => {
    expect(natureText(SPELL_BOLT)).toBe('');
    expect(natureText(SPELL_EMBERS)).toContain('a third slower in rain or snow');
    expect(aimText(SPELL_WIND, SUNSCAR, 0)).toBe('Sunscar: travels 25% further');
    expect(aimText(SPELL_WIND, GREENWOOD, 0)).toBe('');
    expect(aimText(SPELL_SPEAR, GREENWOOD, SKY_RAIN | SKY_STORM)).toContain(String(STORM_CHAIN));
  });
});

describe('step 158: the rules\' sky is the one that is drawn', () => {
  it('rain and storms stand where the badge says, to within a metre or two', () => {
    let n = 0, wrong = 0, wet = 0, stormy = 0;
    for (const [seed, level] of [[1, WEATHER_CALM], [5, WEATHER_WILD]] as const) {
      const W = new Weather(seed);
      const w = new World(seed);
      W.start(level, w.terrain.villages.slice(0, 2).map((site, village) => ({ village, site })), 0);
      for (let t = 0; t < 20000; t++) {
        W.step(t);
        if (t % 97 || !W.fronts.length) continue;
        const now = W.fronts.map((f) => frontAt(f, t));
        for (const f of W.fronts) for (let k = 0; k < 6; k++) {
          const c = frontCentre(f, t), h = Spells.hash(t * 7 + k, f.id);
          const p = [0, 1, 2].map((a) => c[a] + (((h >>> (a * 9)) & 511) - 256) * 700);
          const l = Math.hypot(p[0], p[1], p[2]);
          const q = p.map((x) => Math.round((x / l) * SPHERE_UNITS)) as V;
          const sky = W.skyAt(q, t, GREENWOOD, 500), falls = fallAt(now, q), thunder = stormAt(now, q);
          n++;
          if (sky & SKY_RAIN) wet++;
          if (sky & SKY_STORM) stormy++;
          // (Within a hair of the mark either way is right.)
          if (Math.abs(falls - 0.4) > 0.03 && !!(sky & SKY_RAIN) !== falls > 0.4) wrong++;
          if (Math.abs(thunder - 0.4) > 0.03 && !!(sky & SKY_STORM) !== thunder > 0.4) wrong++;
        }
      }
    }
    expect(wet).toBeGreaterThan(200);
    expect(stormy).toBeGreaterThan(50);
    expect(n - wet).toBeGreaterThan(200);
    expect(wrong).toBe(0);
  });

  it('no weather: no sky; it is over when the front has gone', () => {
    const W = new Weather(1);
    expect(W.skyAt([SPHERE_UNITS, 0, 0], 500, GREENWOOD, 100)).toBe(0);
    W.start(WEATHER_CALM, [{ village: 0, site: new World(1).terrain.villages[0] }], 0);
    W.step(500);
    const f = W.fronts[0], mid = f.startTick + WEATHER.lifeTicks / 2;
    expect(W.skyAt(frontCentre(f, mid), mid, GREENWOOD, 100) & SKY_RAIN).toBe(SKY_RAIN);
    expect(W.skyAt(frontCentre(f, mid), mid + WEATHER.lifeTicks, GREENWOOD, 100)).toBe(0);
  });
});

describe('step 158: charging', () => {
  it('a storm over her: Sky Spear gathers half as much again, Ember Rain a third less, Spirit Bolt the same', () => {
    const w = only(GREENWOOD), T = w.units.spells.tribes[0];
    pin(w, true);
    expect(T.sky).toBe(SKY_RAIN | SKY_STORM);
    T.start = 0;
    w.units.spells.greatFrom = 0;
    for (const s of [SPELL_SPEAR, SPELL_EMBERS, SPELL_BOLT]) w.units.spells.toggle(0, s, true);
    w.units.spells.give(T, 1500);
    expect([SPELL_SPEAR, SPELL_EMBERS, SPELL_BOLT].map((s) => T.stored[s])).toEqual([750, 335, 500]);
    // Gone, or she is dead: as ever.
    w.issue({ kind: 'weatherPin' });
    run(w, 12);
    expect(T.rate[SPELL_SPEAR]).toBe(100);
  });

  it('a helped spell never gathers more than it can hold, and what it leaves goes to the others', () => {
    const w = only(GREENWOOD), S = w.units.spells, T = S.tribes[0];
    pin(w, true);
    T.start = 0;
    S.fill(0);
    T.charges[SPELL_SPEAR]--;
    T.charges[SPELL_BOLT]--;
    T.stored[SPELL_SPEAR] = SPELLS[SPELL_SPEAR].cost * 1000 - 100;
    T.stored[SPELL_BOLT] = 0;
    S.toggle(0, SPELL_SPEAR, true);
    S.toggle(0, SPELL_BOLT, true);
    const full = T.charges[SPELL_SPEAR] + 1;
    // 67 is all it needs of its half of the 600: Spirit Bolt has the rest.
    S.give(T, 600);
    expect(T.charges[SPELL_SPEAR]).toBe(full);
    expect(T.stored[SPELL_SPEAR]).toBe(0);
    expect(T.stored[SPELL_BOLT]).toBe(533);
  });

  it('the front must stand over her, not over the village', () => {
    const w = only(GREENWOOD), her = callerOf(w);
    w.issue({ kind: 'weatherPin', at: her.p.map((x) => -x) as V, radiusM: 75, storm: true });
    run(w, 12);
    expect(w.units.spells.tribes[0].sky).toBe(0);
  });

  for (const [t, sky, s] of [[SUNSCAR, SKY_SAND, SPELL_WIND], [ASHLANDS, SKY_ASH, SPELL_EMBERS], [MIREFEN, SKY_RAIN, SPELL_HUNGER]] as const)
    it(`terrain ${t}: its own weather charges its spell`, () => {
      const w = only(t);
      pin(w, false);
      expect(w.units.spells.tribes[0].sky).toBe(sky);
      expect(w.units.spells.tribes[0].rate[s]).toBe(150);
    });
});

describe('step 158: strength where it lands', () => {
  /** Lands a spell at the other village, on this terrain. */
  const land = (t: number, spell: number): World => {
    const w = only(t);
    w.units.spells.land(spell, 0, callerOf(w).p, w.units.villagePos(1));
    return w;
  };
  it('Ember Rain falls a quarter wider on the Ashlands', () => {
    expect(land(ASHLANDS, SPELL_EMBERS).units.spells.rains[0].r).toBe(unitsCm(1500));
    expect(land(GREENWOOD, SPELL_EMBERS).units.spells.rains[0].r).toBe(unitsCm(LAND.embers.radiusCm));
  });
  it('Fire Mountain pours a quarter more lava there, for a quarter longer', () => {
    const w = land(ASHLANDS, SPELL_MOUNTAIN), S = w.units.spells;
    while (S.eruptions[0].t0 < 0) w.step();
    expect(S.eruptions[0].until - S.eruptions[0].t0).toBe((LAND.lava.pourTicks * 125) / 100);
  });
  it("Sea's Hunger and Earthshake change more ground", () => {
    const size = (t: number, s: number): number => land(t, s).units.spells.morphs[0].pts.length;
    expect(size(STONECROWN, SPELL_QUAKE)).toBeGreaterThan(size(GREENWOOD, SPELL_QUAKE) * 1.3);
    const w = only(MIREFEN), g = w.units.graph, at = w.units.villagePos(1), H = (): number => 300;
    const pts = (pct: number): number => Spells.shape(g, H, SPELL_HUNGER, at, at, 0, () => false, pct).pts.length;
    expect(pts(125)).toBeGreaterThan(pts(100) * 1.2);
    expect(w.units.strengthAt(SPELL_HUNGER, at)).toBe(125);
  });
  it('a Whirlwind goes on a quarter longer over desert, a Stinging Swarm is a quarter wider over jungle', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cast = (w: World, spell: number): void => (w.units as any).magic({ ...callerOf(w), spell, castAt: w.units.villagePos(1) });
    const d = only(SUNSCAR), j = only(GREENWILD), g = only(GREENWOOD);
    cast(d, SPELL_WIND);
    cast(g, SPELL_WIND);
    cast(j, SPELL_SWARM);
    expect(d.units.winds[0].until - d.units.winds[0].t0).toBe(Math.trunc(MAGIC.wind.ticks * 1.25));
    expect(g.units.winds[0].until - g.units.winds[0].t0).toBe(MAGIC.wind.ticks);
    expect(j.units.swarms[0].rCm).toBe(Math.trunc(MAGIC.swarm.radiusCm * 1.25));
  });
  it('a Sky Spear jumps to 5 people in a thunderstorm, 3 without', () => {
    const chain = (storm: boolean): number => {
      const w = only(GREENWOOD), at = w.units.villagePos(1);
      w.issue({ kind: 'spawnAt', village: 1, target: [...at] as V, count: 12, role: ROLE_KIN });
      if (storm) w.issue({ kind: 'weatherPin', at: [...at] as V, radiusM: 75, storm: true });
      run(w, 2);
      const foe = w.units.list.filter((u) => u.village === 1 && u.type === KIN && u.state === ALIVE).at(-1)!;
      w.units.spells.land(SPELL_SPEAR, 0, callerOf(w).p, foe.p);
      return w.units.spells.spears[0].chain.length;
    };
    expect(chain(false)).toBe(LAND.spear.chainN);
    expect(chain(true)).toBe(STORM_CHAIN);
  });
});
