/**
 * Step 25: the Combat Arena (?arena=1). Two small armies (Bison red against Lion blue) meet on a chosen piece of
 * ground well away from the villages and fight it out, to see how unit-on-unit combat looks and plays. Pick a matchup
 * (or set the numbers with - and +), the ground (flat, a slope with red uphill, a shore with blue's backs to deep
 * water, a cliff edge behind blue) and the rules: the proposed rules from Elliott's answers on the combat design page
 * (COMBAT2: up to four on one enemy, flanks, the shield's block, hit feedback, the Shade's first strike, wading, much
 * faster fights, no nerve, Kin stand and fight) or today's.
 * Replay (Enter), Repeat, slow motion, a close or wide camera, and a line on who won, how fast, and how.
 *
 * No tuning here (Elliott describes changes in words): rules live in src/sim/economy.ts (COMBAT, COMBAT2).
 * Interface only: the stage is set through world.issue (spawnArmy, attackMove, attack, disguise, despawn, combatRules).
 */
import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { ALIVE, CALLER, DEAD, DOWN, DROWNED, FLYING, ORDER_ATTACK, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';

type V3 = [number, number, number];

export interface ArenaHooks {
  readonly world: World;
  /** Her Spiritcaller's stand (unit direction) and the village directions: the stage keeps well away from them. */
  readonly stand: V3;
  villageDirs(): V3[];
  /** Ground height above sea level (m) at a direction. */
  ground(dir: V3): number;
  setView(dir: V3, toward: V3, altitude: number): void;
  setSpeed(n: number): void;
}

/** The roles an army can have, in the order they stand (front to back) and are listed. */
const ROLES = [ROLE_SHIELD, ROLE_SHADE, ROLE_KIN, ROLE_SINGER, ROLE_EMBER] as const;
const ROLE_LABEL: Record<number, string> = {
  [ROLE_SHIELD]: 'Shieldbearers', [ROLE_EMBER]: 'Emberthrowers', [ROLE_SINGER]: 'Truthsingers', [ROLE_SHADE]: 'Shades', [ROLE_KIN]: 'Kin',
};
/** Metres behind the front each role starts (Emberthrowers at the back). */
const ROLE_BACK: Record<number, number> = { [ROLE_SHIELD]: 0, [ROLE_SHADE]: 1, [ROLE_KIN]: 0, [ROLE_SINGER]: 3, [ROLE_EMBER]: 6 };

type Army = Record<number, number>;
const army = (o: Partial<Record<'s' | 'e' | 't' | 'h' | 'k', number>>): Army => ({
  [ROLE_SHIELD]: o.s ?? 0, [ROLE_EMBER]: o.e ?? 0, [ROLE_SINGER]: o.t ?? 0, [ROLE_SHADE]: o.h ?? 0, [ROLE_KIN]: o.k ?? 0,
});
const PRESETS: readonly { name: string; red: Army; blue: Army }[] = [
  { name: '5 Shieldbearers v 5 Shieldbearers', red: army({ s: 5 }), blue: army({ s: 5 }) },
  { name: '5 Shieldbearers v 5 Emberthrowers', red: army({ s: 5 }), blue: army({ e: 5 }) },
  { name: 'Mixed: 4+3 v 4+3', red: army({ s: 4, e: 3 }), blue: army({ s: 4, e: 3 }) },
  { name: '3 Shades v 3 Shields + 3 Embers', red: army({ h: 3 }), blue: army({ s: 3, e: 3 }) },
  { name: '2 Truthsingers + 3 Shields v 6 Shields', red: army({ t: 2, s: 3 }), blue: army({ s: 6 }) },
  { name: '3 Truthsingers v 4 Emberthrowers', red: army({ t: 3 }), blue: army({ e: 4 }) },
  { name: '8 Kin v 8 Kin', red: army({ k: 8 }), blue: army({ k: 8 }) },
  { name: 'Big mixed: 10 v 10', red: army({ s: 4, e: 3, t: 1, h: 2 }), blue: army({ s: 4, e: 3, t: 1, h: 2 }) },
];

export type Ground = 'flat' | 'slope' | 'shore' | 'cliff';
const GROUND_NAME: Record<Ground, string> = { flat: 'Flat', slope: 'Slope', shore: 'Shore', cliff: 'Cliff edge' };
const GROUND_NOTE: Record<Ground, string> = {
  flat: 'Open, level grass.',
  slope: 'Red starts uphill (5 to 8 m higher).',
  shore: "Blue fights with its back to deep water: a shove or a blast drowns.",
  cliff: 'Blue fights with a drop of over 6 m behind it.',
};
/** Half the gap between the two fronts at the start (m). */
const GAP_M = 8;

const toSphere = (d: readonly number[]): V3 => {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [Math.round((d[0] / l) * SPHERE_UNITS), Math.round((d[1] / l) * SPHERE_UNITS), Math.round((d[2] / l) * SPHERE_UNITS)];
};

export interface Spot { c: THREE.Vector3; axis: THREE.Vector3 }
interface Tally { left: number; running: number; dead: number; drowned: number; turned: number; broke: number }

/** The nearest spot to her stand (over 60 m from her and every village) that fits the ground; axis: red to blue. */
export function findArenaSpot(kind: Ground, standDir: V3, villages: V3[], ground: (d: V3) => number, R: number): Spot | null {
    const stand = new THREE.Vector3(...standDir).normalize();
    const keep = [stand, ...villages.map((v) => new THREE.Vector3(...v).normalize())];
    const g = (c: THREE.Vector3, ax: THREE.Vector3, side: THREE.Vector3, s: number, q = 0): number => {
      const d = c.clone().addScaledVector(ax, s / R).addScaledVector(side, q / R).normalize();
      return ground(d.toArray() as V3);
    };
    const N = 3000, golden = Math.PI * (3 - Math.sqrt(5));
    let best: Spot | null = null, bs = -Infinity;
    for (let k = 0; k < N; k++) {
      const y = 1 - (2 * (k + 0.5)) / N, r = Math.sqrt(1 - y * y), a = golden * k;
      const c = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      if (keep.some((v) => v.angleTo(c) * R < 60)) continue;
      const far = stand.angleTo(c) * R;
      if (far - 60 > 400 || -far / 100 <= bs - 10) continue;
      const h0 = ground(c.toArray() as V3);
      if (h0 < 0.8) continue;
      const t1 = new THREE.Vector3(0, 1, 0).cross(c).normalize();
      if (t1.lengthSq() < 0.5) t1.set(1, 0, 0);
      const t2 = new THREE.Vector3().crossVectors(c, t1);
      for (let n = 0; n < 16; n++) {
        const ang = (n * Math.PI) / 8;
        const ax = t1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t2, Math.sin(ang));
        const side = new THREE.Vector3().crossVectors(c, ax);
        const hs = [-16, -12, -8, -4, 0, 4, 8, 12, 16].map((s) => g(c, ax, side, s));
        const wide = [-9, 0, 9].flatMap((s) => [g(c, ax, side, s, -6), g(c, ax, side, s, 6)]);
        let score = -Infinity;
        if (kind === 'flat') {
          const all = [...hs, ...wide], lo = Math.min(...all), hi = Math.max(...all);
          if (lo > 1 && hi - lo < 1.5 && n < 8) score = -(hi - lo) * 10;
        } else if (kind === 'slope') {
          const drop = g(c, ax, side, -9) - g(c, ax, side, 9);
          let mono = true;
          for (let i = 1; i < hs.length; i++) if (hs[i] > hs[i - 1] + 0.3) mono = false;
          const across = Math.max(...wide.slice(2, 4)) - Math.min(...wide.slice(2, 4));
          if (mono && Math.min(...hs) > 1 && drop >= 5 && drop <= 8 && across < 1.5) score = -Math.abs(drop - 6.5) * 4;
        } else if (kind === 'shore') {
          const land = hs.slice(0, 7), sea = Math.min(hs[7], hs[8]);
          const lo = Math.min(...land);
          const flat = Math.max(...land) - lo;
          if (lo > 0.4 && flat < 3 && sea < -1.5 && Math.min(...wide.slice(0, 4)) > 0.4) score = -flat * 4;
        } else {
          const land = hs.slice(0, 7), lo = Math.min(...land), flat = Math.max(...land) - lo;
          const drop = g(c, ax, side, 10) - Math.min(hs[7], hs[8]);
          if (lo > 1 && flat < 2.5 && drop > 6 && Math.min(hs[7], hs[8]) > -0.5 && Math.min(...wide.slice(0, 4)) > 1) score = -flat * 3 + Math.min(drop, 12);
        }
        if (score === -Infinity) continue;
        score -= far / 100;
        if (score > bs) {
          bs = score;
          // Shore and cliff: the fight's middle a little inland of the edge (blue's back to it).
          const shift = kind === 'shore' || kind === 'cliff' ? -6 : 0;
          best = { c: c.clone().addScaledVector(ax, shift / R).normalize(), axis: ax.clone() };
        }
      }
    }
    return best;
}


export class Arena {
  readonly el: HTMLElement;
  private readonly side: HTMLElement;
  private red: Army = { ...PRESETS[0].red };
  private blue: Army = { ...PRESETS[0].blue };
  private preset = 0;
  private ground: Ground = 'flat';
  private newRules = true;
  private wide = false;
  private auto = false;
  private speed = 1;
  private readonly spots = new Map<Ground, Spot | null>();
  private spot: Spot | null = null;
  /** The fight: ids per side (spawned by tick t0 + 2), their tribe at the start, who has ever run. */
  private ids: [number[], number[]] = [[], []];
  private tribeAt = new Map<number, number>();
  private everRan = new Set<number>();
  private t0 = -1;
  private maxIdBefore = 0;
  private ended = -1;
  private result = '';
  private live = '';
  private readonly rM: number;

  constructor(private readonly h: ArenaHooks, planetRadiusM: number) {
    this.rM = planetRadiusM;
    this.el = document.createElement('div');
    this.el.className = 'spell-shop';
    this.side = document.createElement('div');
    this.side.className = 'hud hud-wood shop-list arena-list';
    this.el.append(this.side);
    document.body.appendChild(this.el);
    this.drawSide();
    addEventListener('keydown', (e) => {
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        this.replay();
      }
    });
  }

  // ---------------------------------------------------------------- the ground
  private find(kind: Ground): Spot | null {
    if (!this.spots.has(kind)) this.spots.set(kind, findArenaSpot(kind, this.h.stand, this.h.villageDirs(), (d) => this.h.ground(d), this.rM));
    return this.spots.get(kind) ?? null;
  }

  private at(s: number, q = 0): V3 {
    const sp = this.spot as Spot;
    const side = new THREE.Vector3().crossVectors(sp.c, sp.axis);
    return toSphere(sp.c.clone().addScaledVector(sp.axis, s / this.rM).addScaledVector(side, q / this.rM).toArray());
  }

  // ---------------------------------------------------------------- the fight
  private stageUnits(): number[] {
    return [...this.ids[0], ...this.ids[1]];
  }

  /** Clears the stage and starts the chosen fight again. */
  replay(): void {
    const W = this.h.world;
    const old = W.units.list.filter((u) => this.tribeAt.has(u.id) || this.stageUnits().includes(u.id)).map((u) => u.id);
    if (old.length) W.issue({ kind: 'despawn', ids: old });
    this.spot = this.find(this.ground) ?? this.find('flat');
    if (!this.spot) {
      this.result = 'No room for a fight found on this planet.';
      this.showResult();
      return;
    }
    W.issue({ kind: 'combatRules', on: this.newRules });
    const sides: [number, Army, number][] = [[0, this.red, -1], [1, this.blue, 1]];
    for (const [v, a, dir] of sides)
      for (const role of ROLES)
        if (a[role] > 0) W.issue({ kind: 'spawnArmy', village: v, role, count: a[role], at: this.at(dir * (GAP_M + ROLE_BACK[role])) });
    this.ids = [[], []];
    this.tribeAt.clear();
    this.everRan.clear();
    this.t0 = W.tick;
    this.ended = -1;
    this.result = '';
    this.live = '';
    this.maxIdBefore = W.units.list.reduce((m, u) => Math.max(m, u.id), 0);
    this.camera();
    this.showResult();
  }

  private camera(): void {
    if (!this.spot) return;
    const { c, axis } = this.spot;
    const side = new THREE.Vector3().crossVectors(c, axis);
    const eye = c.clone().addScaledVector(side, (this.wide ? 30 : 16) / this.rM).normalize();
    this.h.setView(eye.toArray() as V3, c.toArray() as V3, this.wide ? 60 : 26);
  }

  /** Per frame: collects the stage's people, sends them at each other, keeps the score and calls the end. */
  update(): void {
    const W = this.h.world;
    if (this.t0 < 0) {
      if (W.tick > 5 && W.units.list.some((u) => u.type === CALLER && u.village === 0 && u.state === ALIVE)) this.replay();
      return;
    }
    const dt = W.tick - this.t0;
    if (dt >= 2 && !this.ids[0].length && !this.ids[1].length) {
      const fresh = W.units.list.filter((u) => u.id > this.maxIdBefore && u.type !== CALLER);
      for (const u of fresh) {
        this.ids[u.village === 0 ? 0 : 1].push(u.id);
        this.tribeAt.set(u.id, u.tribe);
      }
      // Shades go in disguised as the other side's Kin (under today's rules a disguised Shade can't fight).
      if (this.newRules) for (const u of fresh) if (u.role === ROLE_SHADE) W.issue({ kind: 'disguise', id: u.id, tribe: u.village === 0 ? 1 : 0 });
      W.issue({ kind: 'attackMove', ids: this.ids[0], target: this.at(GAP_M + 10) });
      W.issue({ kind: 'attackMove', ids: this.ids[1], target: this.at(-GAP_M - 10) });
      return;
    }
    if (!this.ids[0].length && !this.ids[1].length) return;
    const byId = new Map(W.units.list.map((u) => [u.id, u]));
    // Kin are not warriors: they fight only when sent at someone, so each idle one is sent at the nearest enemy.
    if (dt % 10 === 0 && this.ended < 0)
      for (const side of [0, 1] as const)
        for (const id of this.ids[side]) {
          const u = byId.get(id);
          if (!u || u.role !== ROLE_KIN || u.state !== ALIVE || u.order === ORDER_ATTACK || u.routed || u.tribe !== this.tribeAt.get(id)) continue;
          let best = -1, bd = Infinity;
          for (const oid of this.ids[1 - side]) {
            const o = byId.get(oid);
            if (!o || o.state !== ALIVE || o.tribe === u.tribe) continue;
            const d = (o.p[0] - u.p[0]) ** 2 + (o.p[1] - u.p[1]) ** 2 + (o.p[2] - u.p[2]) ** 2;
            if (d < bd) {
              bd = d;
              best = oid;
            }
          }
          if (best >= 0) W.issue({ kind: 'attack', ids: [id], unit: best, building: 0 });
        }
    const tally = (side: 0 | 1): Tally => {
      const t: Tally = { left: 0, running: 0, dead: 0, drowned: 0, turned: 0, broke: 0 };
      for (const id of this.ids[side]) {
        const u = byId.get(id);
        if (!u || u.state === DEAD) t.dead++;
        else if (u.state === DROWNED) t.drowned++;
        else if (u.tribe !== this.tribeAt.get(id)) t.turned++;
        else if (u.state === ALIVE || u.state === FLYING || u.state === DOWN) {
          if (u.routed) {
            t.running++;
            this.everRan.add(id);
          } else t.left++;
        }
        if (this.everRan.has(id)) t.broke++;
      }
      return t;
    };
    const r = tally(0), b = tally(1);
    const secs = (Math.max(0, (this.ended >= 0 ? this.ended : W.tick) - this.t0 - 2) / 10).toFixed(1);
    this.live = `Red ${r.left} fighting${r.running ? `, ${r.running} running` : ''} · Blue ${b.left} fighting${b.running ? `, ${b.running} running` : ''} · ${secs} s`;
    if (this.ended < 0 && (r.left === 0 || b.left === 0 || dt > 1800)) {
      this.ended = W.tick;
      this.report(r, b, secs);
    }
    this.showResult();
    if (this.auto && this.ended >= 0 && W.tick - this.ended > 50) this.replay();
  }

  private report(r: Tally, b: Tally, secs: string): void {
    const winner = r.left > 0 && b.left === 0 ? 'Red wins' : b.left > 0 && r.left === 0 ? 'Blue wins' : r.left === 0 && b.left === 0 ? 'Nobody left standing' : 'No winner after 3 minutes';
    const side = (name: string, t: Tally): string => {
      const bits = [`${t.dead} killed`];
      if (t.drowned) bits.push(`${t.drowned} drowned`);
      if (t.turned) bits.push(`${t.turned} converted`);
      if (t.broke) bits.push(`${t.broke} broke and ran`);
      return `${name}: ${bits.join(', ')}.`;
    };
    let text = `${winner} in ${secs} s. ${side('Red', r)} ${side('Blue', b)}`;
    if (this.newRules) {
      const s = this.h.world.units.arenaStats;
      text += ` Blocks ${s.blocks}, side blows ${s.flanks}, back blows ${s.backstabs}${s.firstStrikes ? `, Shade first strikes ${s.firstStrikes}` : ''}.`;
    }
    this.result = text;
  }

  private showResult(): void {
    const l = this.side.querySelector('.arena-live');
    if (l) l.textContent = this.live || 'Setting up...';
    const r = this.side.querySelector('.shop-result');
    if (r) r.textContent = this.result || 'Last fight: (still going)';
  }

  // ---------------------------------------------------------------- the panel
  private button(text: string, fn: () => void, cls = ''): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'hud-btn ' + cls;
    b.textContent = text;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    return b;
  }

  private drawSide(): void {
    const el = this.side;
    el.replaceChildren();
    const div = (cls: string, text: string, to: HTMLElement = el): HTMLElement => {
      const x = document.createElement('div');
      x.className = cls;
      x.textContent = text;
      to.append(x);
      return x;
    };
    const row = (...kids: HTMLElement[]): HTMLElement => {
      const r = document.createElement('div');
      r.className = 'shop-row';
      r.append(...kids);
      el.append(r);
      return r;
    };
    div('shop-title', 'Combat Arena');
    div('shop-note', 'Pick a fight and watch it, then tell me in words what to change.');
    div('shop-page', 'Matchup');
    PRESETS.forEach((p, k) => {
      el.append(this.button(p.name, () => {
        this.preset = k;
        this.red = { ...p.red };
        this.blue = { ...p.blue };
        this.drawSide();
        this.replay();
      }, 'shop-spell' + (k === this.preset ? ' hud-on' : '')));
    });
    div('shop-page', 'Armies (red v blue)');
    for (const role of ROLES) {
      const r = document.createElement('div');
      r.className = 'arena-count';
      const count = (a: Army, v: number): HTMLElement => {
        const box = document.createElement('span');
        box.className = 'arena-num ' + (v === 0 ? 'arena-red' : 'arena-blue');
        box.append(
          this.button('−', () => { a[role] = Math.max(0, a[role] - 1); this.preset = -1; this.drawSide(); }, 'arena-pm'),
          Object.assign(document.createElement('b'), { textContent: String(a[role]) }),
          this.button('+', () => { a[role] = Math.min(20, a[role] + 1); this.preset = -1; this.drawSide(); }, 'arena-pm'),
        );
        return box;
      };
      r.append(count(this.red, 0), Object.assign(document.createElement('span'), { className: 'arena-role', textContent: ROLE_LABEL[role] }), count(this.blue, 1));
      el.append(r);
    }
    row(this.button('Fight these armies', () => this.replay()));
    div('shop-page', 'Ground');
    row(...(Object.keys(GROUND_NAME) as Ground[]).map((g) => this.button(GROUND_NAME[g], () => { this.ground = g; this.replay(); this.drawSide(); }, g === this.ground ? 'hud-on' : '')));
    div('shop-note', GROUND_NOTE[this.ground] + (this.spots.has(this.ground) && !this.spots.get(this.ground) ? ' (none found nearby: flat ground used)' : ''));
    div('shop-page', 'Rules');
    row(
      this.button('Proposed rules', () => { this.newRules = true; this.drawSide(); this.replay(); }, this.newRules ? 'hud-on' : ''),
      this.button("Today's rules", () => { this.newRules = false; this.drawSide(); this.replay(); }, this.newRules ? '' : 'hud-on'),
    );
    div('shop-note', this.newRules
      ? 'Your choices: up to four on one enemy (one each side, free enemies first), side and back blows, the shield blocks, hit feedback, Shades strike first from disguise, half damage wading, much faster fights; everyone fights to the death and Kin stand and fight.'
      : 'Combat as it is in the game now.');
    div('shop-page', 'Play');
    row(
      this.button('Replay (Enter)', () => this.replay()),
      this.button(this.auto ? 'Repeat: on' : 'Repeat: off', () => { this.auto = !this.auto; this.drawSide(); }, this.auto ? 'hud-on' : ''),
      this.button(this.wide ? 'Wide view' : 'Close view', () => { this.wide = !this.wide; this.camera(); this.drawSide(); }),
    );
    row(...([['Slow', 0.25], ['Normal', 1], ['Fast', 3]] as const).map(([t, n]) => this.button(t, () => { this.speed = n; this.h.setSpeed(n); this.drawSide(); }, this.speed === n ? 'hud-on' : '')));
    div('shop-page', 'The fight');
    div('shop-note arena-live', '');
    div('shop-note shop-result', '');
    this.showResult();
  }
}
