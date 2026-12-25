/**
 * Step 133 (Elliott's brother's play test): the Spiritcaller moves with a group; big enemy spells are announced without
 * giving away what the fog hides; the card of an enemy unit or building; the Sky Stone in words; shakes only on screen.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { World } from '../src/sim/world';
import { ALIVE, CALLER, KIN, ORDER_CAST, ROLE_SHADE, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { SPELL_MOUNTAIN, SPELL_BOLT, SPELL_QUAKE } from '../src/sim/spells';
import { SKY_RULES } from '../src/sim/skystone';
import { spellWarning } from '../src/ui/spellWarn';
import { buildingInfo, unitInfo } from '../src/ui/inspect';
import { crackingText, skyNote } from '../src/ui/skyText';
import { onScreen } from '../src/render/shakeGate';

const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function world(): { w: World; her: Unit; foe: Unit } {
  const w = new World(1);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: 2, kin: 10, wood: 2 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  for (let k = 0; k < 3; k++) w.step();
  const c = (v: number): Unit => w.units.list.find((u) => u.type === CALLER && u.village === v && u.state === ALIVE)!;
  return { w, her: c(0), foe: c(1) };
}
const kinOf = (w: World, v: number): Unit[] => w.units.list.filter((u) => u.type === KIN && u.village === v && u.state === ALIVE);
/** The other Spiritcaller casting, as the rules leave her in the middle of a cast. */
function casting(foe: Unit, spell: number, at: readonly number[]): void {
  foe.order = ORDER_CAST;
  foe.spell = spell;
  foe.castTick = 1;
  foe.castAt[0] = at[0]; foe.castAt[1] = at[1]; foe.castAt[2] = at[2];
}

describe('step 133: play-test feedback', () => {
  it('one move order takes the Spiritcaller along with warriors and Kin', () => {
    const { w, her } = world();
    const group = kinOf(w, 0).slice(0, 5);
    w.issue({ kind: 'train', ids: group.slice(0, 3).map((u) => u.id), role: ROLE_SHIELD });
    w.step();
    w.step();
    const target = [...kinOf(w, 0)[8].p] as [number, number, number];
    w.issue({ kind: 'moveUnits', ids: [...group, her].map((u) => u.id), target });
    for (let k = 0; k < 400; k++) w.step();
    for (const u of [...group, her]) expect(dist(u.p, target)).toBeLessThan(unitsFromCm(900));
  });

  it('warns of a big spell on your village, notes one you can see, and says nothing of one hidden in the fog', () => {
    const { w, her, foe } = world();
    const home = w.units.villagePos(0), theirs = w.units.villagePos(1);
    casting(foe, SPELL_MOUNTAIN, home);
    expect(spellWarning(w, 0, foe, () => false)).toMatchObject({ level: 'warn', text: 'The Lion Spiritcaller is casting Fire Mountain on your village' });
    casting(foe, SPELL_QUAKE, theirs);
    expect(spellWarning(w, 0, foe, () => false)).toBeNull();
    expect(spellWarning(w, 0, foe, () => true)?.level).toBe('note');
    // Small spells, your own, and one she is still walking to are not announced.
    casting(foe, SPELL_BOLT, home);
    expect(spellWarning(w, 0, foe, () => true)).toBeNull();
    casting(foe, SPELL_MOUNTAIN, home);
    foe.castTick = -1;
    expect(spellWarning(w, 0, foe, () => true)).toBeNull();
    casting(her, SPELL_MOUNTAIN, home);
    expect(spellWarning(w, 0, her, () => true)).toBeNull();
  });

  it('the card names an enemy, but a disguised Shade reads as a Kin until revealed', () => {
    const { w, foe } = world();
    expect(unitInfo(w, foe)).toMatchObject({ title: 'Spiritcaller', owner: 'Lion tribe' });
    const spy = kinOf(w, 1)[0];
    spy.role = ROLE_SHADE;
    spy.disguisedAs = 0;
    expect(unitInfo(w, spy)).toMatchObject({ title: 'Kin', owner: 'Bison tribe' });
    w.issue({ kind: 'reveal', id: spy.id });
    w.step();
    w.step();
    w.step();
    expect(unitInfo(w, spy)).toMatchObject({ title: 'Shade', owner: 'Lion tribe' });
  });

  it('a building out of sight shows no health or state', () => {
    const { w } = world();
    const b = w.buildings.list.find((x) => w.units.villageOfSite(x) === 1)!;
    b.fire = 5;
    expect(buildingInfo(w, b, true)).toMatchObject({ owner: 'Lion tribe', state: 'On fire' });
    expect(buildingInfo(w, b, false)).toMatchObject({ health: null, state: 'Out of sight now' });
  });

  it('the Sky Stone says what it does, how long it takes, and when it is spent', () => {
    const { w } = world();
    const S = w.units.sky!;
    expect(crackingText(S, 8)).toContain('about 2 min');
    expect(crackingText(S, 1)).toContain('about 16 min');
    S.work = SKY_RULES.needKinTicks / 2;
    expect(skyNote(S, 0, ['Bison', 'Lion'])).toContain('50% cracked');
    S.hatchedAt = 5;
    S.releasedBy = 1;
    expect(skyNote(S, 0, ['Bison', 'Lion'])).toContain('hatched for the Lion tribe');
  });

  it('a place counts as on screen only in front of the camera and inside the view', () => {
    const cam = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 1000);
    cam.position.set(0, 0, 100);
    cam.updateMatrixWorld(true);
    expect(onScreen(new THREE.Vector3(0, 0, 0), cam)).toBe(true);
    expect(onScreen(new THREE.Vector3(200, 0, 0), cam)).toBe(false);
    expect(onScreen(new THREE.Vector3(0, 0, 150), cam)).toBe(false);
  });
});
