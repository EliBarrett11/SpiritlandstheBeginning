/**
 * Step 269 (Elliott: "Spells should have LOS, allowing the player to fully see the spell they have cast until its effect
 * is over"): the eyes a tribe has on its own spells, wherever they are. Pure rules, the same for player and rivals.
 *
 * Most spells stay where they land: spells.ts keeps a list of what each shows and until when (`Spells.sights`, how far
 * and how long in `spellSpan`). What moves is followed here as it goes. Neither night nor a Swallowed Sun dims it, and it
 * finds nobody who is hidden: a Shade or a veiled band in it stays as hidden as from any other eye.
 */
import { SPELL_BOLT, SPELL_CALL, SPELL_DRAKE, SPELL_GATHER, SPELL_SIGHT, SPELL_SUN, SPELL_SWARM, SPELL_WIND, spellSpan } from './spells';
import { ALIVE, CALLER, ORDER_CAST, onSphere, type Units } from './units';
import { VISION, type Eye } from './vision';

const metres = (cm: number): number => Math.trunc((cm + 99) / 100);

/** Adds every spell's eyes to `out`. */
export function spellEyes(U: Units, tick: number, out: Eye[]): void {
  const g = U.graph, S = U.spells;
  const eye = (village: number, at: readonly number[], cm: number, point = -1): void => {
    if (village < 0) return;
    out.push({ point: point >= 0 ? point : g.nearest(at, g.locate(at)), p: at, tribe: village % VISION.tribes, sightM: metres(cm) });
  };
  const reach = (spell: number): number => spellSpan(spell).cm + SPELL_SIGHT.marginCm;
  for (const s of S.sights) if (s.until > tick) eye(s.village, s.at, s.cm, s.point);
  // While she casts it (the charge is spent, the ground may shake already).
  for (const u of U.list)
    if (u.type === CALLER && u.state === ALIVE && u.order === ORDER_CAST && u.castTick >= 0 && u.spell !== SPELL_SUN && u.spell !== SPELL_GATHER) eye(u.village, u.castAt, reach(u.spell));
  /** Where something flying from a to b is now. */
  const between = (a: readonly number[], b: readonly number[], t0: number, t1: number): readonly number[] => {
    const n = Math.max(1, t1 - t0), k = Math.max(0, Math.min(n, tick - t0));
    return onSphere([0, 1, 2].map((x) => a[x] + Math.trunc(((b[x] - a[x]) * k) / n)));
  };
  for (const b of U.bolts) {
    eye(b.village, between(b.from, b.to, b.t0, b.arrive), SPELL_SIGHT.marginCm);
    eye(b.village, b.to, reach(SPELL_BOLT));
  }
  for (const o of S.orbs) {
    eye(o.village, between(o.from, o.at, o.t0, o.lands), SPELL_SIGHT.marginCm);
    eye(o.village, o.at, reach(SPELL_CALL));
  }
  for (const s of U.swarms) eye(s.village, s.at, Math.max(s.rCm + SPELL_SIGHT.marginCm, reach(SPELL_SWARM)));
  for (const w of U.winds) eye(w.village, w.p, reach(SPELL_WIND));
  for (const d of U.drakes) eye(d.village, d.p, reach(SPELL_DRAKE));
  const G = U.gathering;
  if (G && G.winner === -1) eye(G.village, G.at, G.ringCm + SPELL_SIGHT.marginCm);
}
