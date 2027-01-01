/** Step 212: does a single vessel called for at a yard get made in a running match? Prints each maker's fate. */
import { runDuel } from '../src/ai/duel';
import { BALLOON_HUT } from '../src/sim/buildings';
import { lodgeSpot } from '../test/train10b.helpers';
const [seedA, seedB, count] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 4), Number(process.argv[4] ?? 1)];
for (let seed = seedA; seed <= seedB; seed++) {
  let hut = 0, tries = 0, ok = 0, started = 0, t0 = 0, vs0 = 0, maker = 0, lastT = 0;
  const lost: string[] = [], times: number[] = [];
  runDuel(seed, 8000, [2, 2], [0, 1], (w) => {
    const T = w.tick, U = w.units;
    if (T < 2400) return;
    if (!hut) {
      const s = lodgeSpot(w, BALLOON_HUT, 0);
      const n = w.buildings.list.length;
      w.issue({ kind: 'place', ...s, progress: 1000, type: BALLOON_HUT });
      hut = -n - 1;
      return;
    }
    if (hut < 0) { const b = w.buildings.list[-hut - 1]; if (!b) return; b.village = 0; hut = b.id; return; }
    const b = w.units.building(hut);
    if (!b) return;
    const have = Math.max(0, ...U.vessels.list.filter((v) => v.home === hut).map((v) => v.id));
    if (!started) { w.issue({ kind: 'yardCall', building: hut, count }); started = T; vs0 = have; maker = 0; tries++; return; }
    const at = U.makersAt(hut);
    if (have > vs0) { ok++; times.push(Math.round((T - started) / 10)); started = 0; for (const v of U.vessels.list) if (v.home === hut && !U.vessels.aboard(v)) U.vessels.wreck(v, T); return; }
    if (at.length) { maker = at[0].id; lastT = at[0].craftT; }
    else { const u = U.byId(maker); lost.push(`${maker ? '' : 'NONE '}at ${T} craftT ${lastT} order ${u?.order} self ${u?.self} act ${u?.act} state ${u?.state} role ${u?.role} wood ${w.woods.wood[0]} yard ${U.yardWood.get(hut) ?? 0}`); started = 0; }
    if (started && T - started > 2400) { lost.push(`STUCK craftT ${lastT} wood ${w.woods.wood[0]} yard ${U.yardWood.get(hut) ?? 0} order ${at[0]?.order} makers ${at.length}`); started = T; }
  }, 0, 1, 1);
  console.log(`seed ${seed}: tries ${tries} ok ${ok} times ${times.join(',')}\n  ` + lost.join('\n  '));
}
