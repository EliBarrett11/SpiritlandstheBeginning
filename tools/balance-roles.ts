/** How long ten of each kind take to bring down an empty Hut, a Watch Tower and a lodge. SET as in balance.ts. */
import { DESTROYED, HUT, LODGE_SHIELD, TOWER } from '../src/sim/buildings';
import { COMBAT } from '../src/sim/economy';
import { World } from '../src/sim/world';
import { lodgeSpot } from '../test/train10b.helpers';

Object.assign(COMBAT, JSON.parse(process.env.SET ?? '{}'));
const NAMES = ['Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade'];
for (const [name, type] of [['Hut', HUT], ['Watch Tower', TOWER], ['lodge', LODGE_SHIELD]] as const)
  for (let role = 0; role <= 4; role++) {
    const w = new World(3);
    w.step();
    w.issue({ kind: 'despawn', ids: w.units.list.map((u) => u.id) });
    const n = w.buildings.list.length;
    w.issue({ kind: 'place', ...lodgeSpot(w, type), progress: 1000, type });
    w.step();
    const b = w.buildings.list[n];
    b.village = 1;
    const c = [...(w.units as unknown as { info(b: unknown): { door: [number, number, number] } }).info(b).door] as [number, number, number];
    const old = new Set(w.units.list.map((u) => u.id));
    w.issue({ kind: 'spawnArmy', village: 0, role, count: 10, at: c });
    w.step();
    const ids = w.units.list.filter((u) => !old.has(u.id)).map((u) => u.id);
    let k = 0;
    for (; k < 3000 && b.state !== DESTROYED; k++) {
      if (k % 50 === 0) w.issue({ kind: 'attack', ids: ids.filter((id) => !w.units.byId(id)?.foeB), building: b.id });
      w.step();
    }
    console.log(`${name.padEnd(12)} ${NAMES[role].padEnd(13)} ${k < 3000 ? `${k / 10} s` : 'still stands after 300 s'} (${ids.length})`);
  }
