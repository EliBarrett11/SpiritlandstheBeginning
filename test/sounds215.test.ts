/** Step 215: what had no sound: quiet work, life at home, canoes and balloons, herds and Wanderers. */
import { describe, expect, it } from 'vitest';
import { runDuel } from '../src/ai/duel';
import { Happenings } from '../src/render/happenings';
import { World } from '../src/sim';
import { HERD_RUN } from '../src/sim/herds';
import { ALIVE, EVE_INSIDE, DO_DANCE, DO_GATHER, KIN, ROLE_KIN, ROLE_SINGER, ROLE_WANDERER } from '../src/sim/units';
import { BALLOON, BOAT } from '../src/sim/vessels';

const none: unknown[] = [];
/** A world that holds only what the sounds look at, with one person in it. */
function small(more: Record<string, unknown>) {
  const told: string[] = [];
  const u: Record<string, unknown> = { id: 1, type: KIN, role: ROLE_KIN, state: ALIVE, h: [1, 0, 0], converted: -1, castTick: -1, spell: -1, castAt: [0, 0, 0], p: [1, 0, 0], acting: false, act: 0, work: 0, inside: false,
    fireB: 0, douse: 0, tree: -1, order: 0, actId: -1, swingKind: 0, log: 0, basket: 0, vessel: 0, shelter: false, craft: 0, craftT: 0, drill: 0, chant: false, wildSit: false, grove: 0, ...more };
  const herd = { id: 1, mode: 0, p: [1, 0, 0] }, vessel = { id: 1, kind: BALLOON as number, speed: 0, gone: -1, grounded: true, seats: [0], p: [1, 0, 0] };
  const units = { list: [u], struck: none, byId: () => u, buildingHurt: new Map(), storms: new Map(), wyrms: none, births: none, vessels: { list: [vessel] }, food: { herds: { list: [herd] } }, woods: { active: none, state: none }, balls: none, impacts: none,
    bolts: none, wardHits: none, pops: none, swarms: none, winds: none, drakes: none, drakesDown: none, spells: { stars: none, spears: none, stones: none, bombs: none, rains: none, quakes: none, eruptions: none, morphs: none, orbs: none } };
  const world = { tick: 5, units, buildings: { list: none, byId: () => null } };
  const h = new Happenings(world as never, (what) => told.push(what), () => true, () => true);
  const next = (n = 1): string[] => { told.length = 0; for (let k = 0; k < n; k++) { world.tick++; h.update(); } return [...told]; };
  h.update();
  next();
  return { u, herd, vessel, next, h };
}

describe('step 215: the sounds that were missing', () => {
  it('a load put down, hiding and coming out, climbing in, joining: each once', () => {
    const { u, next } = small({ log: 1, basket: 1, role: ROLE_WANDERER });
    expect(next(200)).toEqual([]);
    u.log = 0; expect(next(3)).toEqual(['logdown']);
    u.basket = 0; expect(next(3)).toEqual(['basket']);
    u.role = ROLE_KIN; u.converted = 210; expect(next(3)).toEqual(['greet']);
    u.vessel = 4; expect(next(3)).toEqual(['aboard']);
    u.shelter = u.inside = true; expect(next(3)).toEqual(['hidein']);
    u.shelter = u.inside = false; expect(next(3)).toEqual(['hideout']);
  });
  it('goes on for as long as they do it, and stops when they do', () => {
    const { u, herd, next, h } = small({ role: ROLE_SINGER, chant: true });
    expect(next(92)).toEqual(['chant', 'chant']);
    u.chant = false; u.role = ROLE_KIN; u.wildSit = true; expect(next(95)).toEqual(['camp']);
    u.wildSit = false; u.acting = true; u.act = DO_DANCE; expect(next(64)).toEqual(['dance', 'dance']);
    u.act = DO_GATHER; expect(new Set(next(48))).toEqual(new Set(['pluck']));
    // (At work in a Storehouse, by its Food Source.)
    u.acting = false; u.eve = EVE_INSIDE; h.foodAt = () => 1; expect(new Set(next(48))).toEqual(new Set(['carve']));
    h.foodAt = () => -1; u.eve = 0;
    u.acting = false; herd.mode = HERD_RUN; expect(next(64)).toEqual(['hooves', 'hooves']);
    herd.mode = 0; expect(next(200)).toEqual([]);
  });
  it('a balloon rises, burns now and then, comes down and falls apart; a canoe leaves the shore and is paddled', () => {
    const { vessel, next } = small({});
    vessel.seats[0] = 1; next();
    vessel.grounded = false; expect(next()).toEqual(['burner']);
    expect(next(75)).toEqual(['burner']);
    vessel.grounded = true; expect(next()).toEqual(['settle']);
    vessel.gone = 90; expect(next(5)).toEqual(['wreckballoon']);
    const two = small({}); two.vessel.kind = BOAT; two.vessel.seats[0] = 1; two.next();
    two.vessel.speed = 5; expect(two.next()[0]).toBe('beach');
    expect(new Set(two.next(33))).toEqual(new Set(['paddle']));
    two.vessel.speed = 0; expect(two.next(40)).toEqual([]);
    two.vessel.gone = 90; expect(two.next(5)).toEqual(['wreckcanoe']);
  });
  // (Step 247: idle warriors sit and dance at the fires; those who find no place there practise, seldom in so short a match.)
  it('is heard in a real match between two rivals', () => {
    const told = new Set<string>();
    let h: Happenings | null = null;
    runDuel(1, 2500, [4, 4], [0, 1], (w: World) => { h ??= new Happenings(w, (what) => told.add(what), () => true, () => true); h.update(); }, 0, 1, 1);
    for (const what of ['logdown', 'born', 'prayer']) expect([...told]).toContain(what);
  }, 120000);
});
