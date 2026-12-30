/** War Fever's new look: its timing (warRun.ts), and that its sounds keep the same time as its light. */
import { describe, expect, it } from 'vitest';
import { Happenings, LANDS } from '../src/render/happenings';
import { BEAT_S, COOL_S, heartbeat, LAST_BEATS, LAST_S, maskAt, MASK_BREAK, MASK_GONE, PAINT_FROM, PAINT_S, paintAt } from '../src/render/warRun';
import { LAND, SPELL_FEVER } from '../src/sim/spells';
import { EFFECTS } from '../src/ui/effects';

const secs = LAND.fever.ticks / 10;
describe('War Fever\'s look', () => {
  it('the mask rises, opens its jaw, and only then breaks', () => {
    expect(maskAt(0)).toEqual({ up: 0, jaw: 0, apart: 0 });
    expect(maskAt(0.3).up).toBeGreaterThan(0.2);
    for (let t = 0.75; t < MASK_BREAK; t += 0.05) { const m = maskAt(t); expect(m.up).toBe(1); expect(m.jaw).toBeGreaterThan(0.85); expect(m.apart).toBe(0); }
    expect(maskAt(MASK_GONE).apart).toBe(1);
  });
  it('the paint draws itself on, burns, and cools away as the fever ends, never backwards', () => {
    let was = 0;
    for (let t = 0; t < secs; t += 0.1) { const k = paintAt(t, secs - t); expect(k).toBeGreaterThanOrEqual(was); expect(k).toBeLessThanOrEqual(1); was = k; }
    expect(paintAt(PAINT_FROM + PAINT_S, 25)).toBe(0.5);
    expect(paintAt(20, COOL_S)).toBe(0.5);
    expect(paintAt(secs, 0)).toBe(0);
  });
  it('beats twice and rests, and slows at the last', () => {
    for (let k = 1; k < 20; k++) expect(heartbeat(LAST_S + k * BEAT_S - 0.001)).toBeGreaterThan(0.95);
    expect(heartbeat(LAST_S + 0.35 * BEAT_S)).toBeLessThan(0.1);
    for (let i = 2; i < LAST_BEATS.length; i++) expect(LAST_BEATS[i] - LAST_BEATS[i - 1]).toBeGreaterThan(LAST_BEATS[i - 1] - LAST_BEATS[i - 2]);
    expect(heartbeat(0)).toBe(0);
  });
  it('sounds of its own: the drum every six seconds under the band, counted from its end, then the slowing one', () => {
    expect(LANDS[SPELL_FEVER]).toBe('warroar');
    for (const n of ['warbeat', 'warroar', 'wardrum', 'warlast'] as const) expect(EFFECTS[n]).toBeDefined();
    const told: [string, number][] = [], none: unknown[] = [];
    const u = { id: 1, type: 0, role: 1, state: 0, hitT: -1, hitKind: 0, hitBy: 0, converted: -1, veilT: 0, callT: 0, feverT: 0, castTick: -1, spell: -1, castAt: [0, 0, 0], p: [1000, 0, 0], acting: false, act: 0, work: 0, inside: false, h: [1, 0, 0], fireB: 0, douse: 0, tree: -1, order: 0, actId: -1, swingKind: 0, log: 0, basket: 0, vessel: 0, shelter: false, craft: 0, craftT: 0, drill: 0 };
    const units = { list: [u], struck: none, byId: () => u, buildingHurt: new Map(), storms: new Map(), wyrms: none, births: none, vessels: { list: none }, food: { herds: { list: none } }, woods: { active: none, state: none }, balls: none, impacts: none, bolts: none, wardHits: none, pops: none, swarms: none, winds: none, drakes: none, drakesDown: none,
      spells: { stars: none, spears: none, stones: none, bombs: none, rains: none, quakes: none, eruptions: none, morphs: none, orbs: none } };
    const world = { tick: 10, units, buildings: { list: none, byId: () => null } };
    const h = new Happenings(world as never, (what) => told.push([what, world.tick]), () => true, () => true);
    h.update();
    u.feverT = world.tick + 300;
    for (let k = 0; k < 320; k++) { world.tick++; h.update(); }
    expect(told.map((x) => x[0])).toEqual(['wardrum', 'wardrum', 'wardrum', 'wardrum', 'warlast']);
    // (Each on a beat of the light: a whole number of six seconds before the end.)
    for (const [, at] of told.slice(1)) expect((u.feverT - at) % 60).toBe(0);
  });
});
