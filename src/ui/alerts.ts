/**
 * Step 17d: the alert feed. A short column of carved notes above the minimap for what a player must not miss:
 *  - your people or a building under attack (one note a place every 10 s; places within 30 m count as one);
 *  - a building of yours finished; warriors ready from a lodge;
 *  - your Spiritcaller fallen, and back; the enemy Spiritcaller sighted (after 30 s unseen).
 * Each note fades after 9 s. Click a note (or press Space for the newest) and the camera flies there. Big events also
 * flash on the minimap (the caller passes a ping function). Checked twice a second; reads the rules, writes nothing.
 */
import type { World } from '../sim';
import { ALIVE, CALLER, isWarrior, ROLE_WANDERER, unitsFromCm, type Unit } from '../sim/units';
import { pointIndex } from '../sim/cube';
import type { Building } from '../sim/buildings';
import { BUILDING_TYPE_NAMES, DESTROYED, PROGRESS_FULL } from '../sim/buildings';

type V3 = [number, number, number];

interface Note {
  el: HTMLElement;
  at: V3;
  t: number;
}

const KIND_NAME = ['Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade'];

export class AlertFeed {
  readonly el = document.createElement('div');
  private readonly notes: Note[] = [];
  private last: Note | null = null;
  private lastCheck = 0;
  private readonly attackAt: { at: V3; t: number }[] = [];
  private readonly finished = new Set<number>();
  private readonly warriors = new Set<number>();
  private callerDown = false;
  private enemySeen = -1e9;
  private primed = false;

  constructor(
    private readonly world: World,
    private readonly player: () => number,
    /** Whether the player sees a unit now (fog of war). */
    private readonly sees: (u: Unit) => boolean,
    private readonly fly: (at: V3) => void,
    private readonly ping: (at: V3, colour: string) => void,
  ) {
    this.el.className = 'hud alert-feed';
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        this.jump();
      }
    });
  }

  private pos(b: Building): V3 {
    const g = this.world.units.graph, p = g.idOf[b.face][pointIndex(b.i, b.j)];
    return [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  }

  /** Space: fly to the newest note's place. */
  jump(): void {
    if (this.last) this.fly(this.last.at);
  }

  private add(text: string, at: readonly number[], kind: 'attack' | 'good' | 'caller', now: number): void {
    const el = document.createElement('div');
    el.className = `alert-note alert-${kind}`;
    el.textContent = text;
    const n: Note = { el, at: [at[0], at[1], at[2]], t: now };
    el.addEventListener('click', () => this.fly(n.at));
    this.el.prepend(el);
    this.notes.unshift(n);
    this.last = n;
    while (this.notes.length > 5) this.notes.pop()?.el.remove();
    this.ping(n.at, kind === 'attack' ? '#ff5a3c' : kind === 'caller' ? '#ffd36a' : '#bff3e6');
  }

  update(now: number): void {
    for (let k = this.notes.length - 1; k >= 0; k--) {
      const age = now - this.notes[k].t;
      if (age > 9) {
        this.notes[k].el.remove();
        this.notes.splice(k, 1);
      } else this.notes[k].el.style.opacity = String(Math.min(1, (9 - age) / 1.5));
    }
    if (now - this.lastCheck < 0.5) return;
    this.lastCheck = now;
    const w = this.world, me = this.player(), T = w.tick;
    const units = w.units;
    // Under attack: your people or buildings hit in the last half second.
    const attacked = (p: readonly number[], what: string): void => {
      for (let k = this.attackAt.length - 1; k >= 0; k--) if (now - this.attackAt[k].t > 10) this.attackAt.splice(k, 1);
      const near = (q: readonly number[]): boolean => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < unitsFromCm(3000);
      if (this.attackAt.some((a) => near(a.at))) return;
      this.attackAt.push({ at: [p[0], p[1], p[2]], t: now });
      if (this.primed) this.add(what, p, 'attack', now);
    };
    for (const u of units.list) {
      if (u.village !== me || u.state !== ALIVE || u.role === ROLE_WANDERER) continue;
      if (u.hurt >= 0 && T - u.hurt <= 5) attacked(u.p, u.type === CALLER ? 'Your Spiritcaller is under attack' : isWarrior(u) ? 'Your warriors are under attack' : 'Your Kin are under attack');
    }
    for (const [id, hit] of units.buildingHurt) {
      if (T - hit > 5) continue;
      const b = w.buildings.byId(id);
      if (!b || b.state === DESTROYED || units.villageOfSite(b) !== me) continue;
      attacked(this.pos(b), `Your ${BUILDING_TYPE_NAMES[b.type] ?? 'building'} is under attack`);
    }
    // Finished buildings.
    for (const b of w.buildings.list) {
      if (b.state === DESTROYED || b.progress < PROGRESS_FULL || this.finished.has(b.id) || units.villageOfSite(b) !== me) continue;
      this.finished.add(b.id);
      if (this.primed && b.type !== 1 && b.type !== 2 && b.type !== 3) this.add(`${BUILDING_TYPE_NAMES[b.type] ?? 'Building'} finished`, this.pos(b), 'good', now);
    }
    // Warriors ready (new warriors of yours, by kind).
    const fresh = [0, 0, 0, 0, 0];
    let freshAt: readonly number[] | null = null;
    for (const u of units.list) {
      if (u.village !== me || u.state !== ALIVE || !isWarrior(u) || u.inside || this.warriors.has(u.id)) continue;
      this.warriors.add(u.id);
      fresh[u.role]++;
      freshAt = u.p;
    }
    if (this.primed && freshAt)
      for (let r = 1; r <= 4; r++) if (fresh[r]) this.add(`${fresh[r] > 1 ? `${fresh[r]} ${KIND_NAME[r]}s` : KIND_NAME[r]} ready`, freshAt, 'good', now);
    // Spiritcallers.
    let mine: Unit | null = null, enemy: Unit | null = null;
    for (const u of units.list) {
      if (u.type !== CALLER) continue;
      if (u.village === me) mine = u;
      else if (u.state === ALIVE && this.sees(u)) enemy = u;
    }
    if (mine) {
      const down = mine.state !== ALIVE;
      if (this.primed && down && !this.callerDown) this.add('Your Spiritcaller has fallen', mine.p, 'caller', now);
      if (this.primed && !down && this.callerDown) this.add('Your Spiritcaller has returned', mine.p, 'good', now);
      this.callerDown = down;
    }
    if (enemy) {
      if (this.primed && now - this.enemySeen > 30) this.add('Enemy Spiritcaller sighted', enemy.p, 'caller', now);
      this.enemySeen = now;
    }
    this.primed = true;
  }
}
