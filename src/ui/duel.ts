/**
 * The Fight Viewer (?arena=1&duel=kin,kin): one fighter against one, by the real game's rules (COMBAT, never COMBAT2),
 * with a camera that goes all the way in, at full speed, with pause and frame by
 * frame, each side's health and a list of every blow. For looking only: it changes no rule and no look.
 */
import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import type { Unit } from '../sim/units';
import { ALIVE, CALLER, DEAD, DOWN, DROWNED, FLYING, ORDER_ATTACK, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER } from '../sim/units';
import { COMBAT } from '../sim/economy';
import { SPHERE_UNITS } from '../sim/cube';
import { findArenaSpot, type Spot } from './arena';

type V3 = [number, number, number];
export interface DuelHooks {
  readonly world: World;
  readonly stand: V3;
  villageDirs(): V3[];
  ground(dir: V3): number;
  setView(dir: V3, toward: V3, altitude: number): void;
  /** The blow drawn for a fighter now (the clip's name). */
  blow(id: number): string;
  /** Tools: how a blow meets the other. */
  strike(id: number, foe: number): unknown;
  /** Tools: a Shaman held in one of her clips (null: let go). */
  hold(h: { id: number; clip: string; t: number } | null): void;
}

/** Not a role in the rules: each tribe's own Spiritcaller, brought here. */
const SHAMAN = -1;
const ROLES: Record<string, { role: number; name: string; gap: number }> = {
  kin: { role: ROLE_KIN, name: 'Kin', gap: 4 },
  shield: { role: ROLE_SHIELD, name: 'Shieldbearer', gap: 4 },
  ember: { role: ROLE_EMBER, name: 'Emberthrower', gap: 7 },
  singer: { role: ROLE_SINGER, name: 'Truthsinger', gap: 5 },
  shade: { role: ROLE_SHADE, name: 'Shade', gap: 4 },
  shaman: { role: SHAMAN, name: 'Shaman', gap: 5 },
};
const TRIBE = ['Bison', 'Lion'] as const;
/** ?duel=battle: two whole armies, each with its Shaman: role, how many, how far behind the front (m). */
const ARMY = [[ROLE_SHIELD, 6, 0], [ROLE_KIN, 9, 2.5], [ROLE_SHADE, 3, 4], [ROLE_SINGER, 2, 6], [ROLE_EMBER, 4, 8]] as const, FRONT = 10;
const VIEWS = [['Side', 90, 8, 3.6], ['Behind Bison', 20, 14, 3.4], ['Behind Lion', 200, 14, 3.4], ['Low', 65, 1, 2.4], ['Above', 90, 55, 6], ['Wide', 90, 22, 11]] as const;
const CSS = `body.duel > *:not(#app):not(canvas):not(.duel-ui):not(.loading):not(script) { display: none !important; }
.duel-ui { position: fixed; z-index: 40; color: #f3e4c4; font: 15px/1.35 'Palatino Linotype', Georgia, serif; text-shadow: 0 1px 2px #000; }
.duel-box { background: rgba(24, 15, 9, 0.84); border: 1px solid rgba(255, 220, 160, 0.22); border-radius: 10px; padding: 10px 12px; }
.duel-panel { left: 14px; top: 14px; width: 268px; }
.duel-panel h1 { font-size: 19px; margin: 0 0 4px; } .duel-panel h2 { font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #d9b77a; margin: 10px 0 4px; }
.duel-panel button { font: inherit; font-size: 13px; color: inherit; background: rgba(90, 62, 36, 0.75); border: 1px solid rgba(255, 220, 160, 0.25); border-radius: 6px; padding: 3px 8px; margin: 0 4px 4px 0; cursor: pointer; }
.duel-panel button:hover { border-color: #f0c070; } .duel-panel button.on { background: #b8874e; color: #1c1108; text-shadow: none; }
.duel-panel select { font: inherit; font-size: 14px; width: 118px; background: #3a2818; color: inherit; border: 1px solid rgba(255, 220, 160, 0.3); border-radius: 6px; padding: 3px; }
.duel-panel small { display: block; opacity: .8; font-size: 12px; }
.duel-top { top: 14px; left: 50%; transform: translateX(-50%); display: flex; gap: 26px; align-items: center; }
.duel-top .bar { width: 300px; height: 13px; border-radius: 7px; background: rgba(0,0,0,.55); overflow: hidden; margin-top: 3px; } .duel-top .bar i { display: block; height: 100%; }
.duel-log { right: 14px; top: 14px; width: 330px; max-height: 46vh; overflow: hidden; font-size: 13.5px; } .duel-log div { white-space: nowrap; }`;

const el = (tag: string, cls = '', text = ''): HTMLElement => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const pretty = (clip: string): string => (clip === 'push' || clip === 'shield-bash' ? 'shove' : clip.replace(/^[a-z]+-/, ''));

export class Duel {
  rate = 1;
  private paused = false;
  private stepMs = 0;
  private roles: [string, string];
  private spot: Spot | null = null;
  private ids: [number, number] = [0, 0];
  private t0 = -1;
  private maxId = 0;
  private lastTick = -1;
  private was: { swing: number; hp: number; state: number; listen: number }[] = [];
  /** The camera on one of the two alone (0, 1), or on both (-1). */
  private only = -1;
  /** Drawn back as the two are further apart, so that both stay in the picture (m). */
  private back = 0;
  /** Every blow, hit, fall and death of this fight (read by tools too). */
  readonly events: { s: number; side: number; what: string; hp: number }[] = [];
  over = false;
  /** Two armies, not two people: everyone of each. */
  private readonly battle: boolean;
  private armies: number[][] = [[], []];
  private free = true;
  private gameAlt = 10;
  yaw = 90;
  pitch = 8;
  dist = 3.6;
  private readonly mid = new THREE.Vector3();
  private midSet = false;
  private readonly panel = el('div', 'duel-ui duel-box duel-panel');
  private readonly top = el('div', 'duel-ui duel-box duel-top');
  private readonly log = el('div', 'duel-ui duel-box duel-log');
  private readonly rM: number;

  constructor(private readonly h: DuelHooks, planetRadiusM: number, canvas: HTMLElement, pair: string) {
    this.rM = planetRadiusM;
    this.battle = pair === 'battle';
    const [a, b] = this.battle ? ['shaman', 'shaman'] : pair.split(',');
    this.roles = [ROLES[a] ? a : 'kin', ROLES[b] ? b : 'kin'];
    document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
    document.body.classList.add('duel');
    document.body.append(this.panel, this.top, this.log);
    this.draw();
    let drag = false;
    const on = (t: string, f: (e: never) => void): void => addEventListener(t, f as EventListener, { capture: true, passive: false });
    on('pointerdown', (e: PointerEvent) => { if (e.target !== canvas || !this.free) return; drag = true; e.stopImmediatePropagation(); e.preventDefault(); });
    on('pointerup', (e: PointerEvent) => { if (drag) e.stopImmediatePropagation(); drag = false; });
    on('pointermove', (e: PointerEvent) => {
      if (!drag) return;
      this.yaw -= e.movementX * 0.3;
      this.pitch = Math.max(-2, Math.min(88, this.pitch + e.movementY * 0.25));
      e.stopImmediatePropagation();
    });
    on('wheel', (e: WheelEvent) => {
      if (e.target !== canvas || !this.free) return;
      this.dist = Math.max(0.9, Math.min(60, this.dist * Math.exp(Math.sign(e.deltaY) * 0.12)));
      e.preventDefault();
      e.stopImmediatePropagation();
    });
    on('keydown', (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.code;
      if (k === 'Space') this.paused = !this.paused;
      else if (k === 'Period') { this.paused = true; this.stepMs += 1000 / 30; }
      else if (k === 'Enter') this.replay();
      else if (k === 'KeyH') for (const x of [this.panel, this.top, this.log]) x.style.display = x.style.display ? '' : 'none';
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.draw();
    });
  }

  /** The frame's length as everything drawn and ruled should see it (ms). */
  dt(raw: number): number {
    if (!this.paused) return Math.min(raw, 100) * this.rate;
    const s = this.stepMs;
    this.stepMs = 0;
    return s;
  }

  /** Tools: moves everything on by ms and stops there. */
  step(ms: number): void { this.paused = true; this.stepMs += ms; }

  /** Tools: people and rules slowed down together. */
  setRate(n: number): void { this.rate = n; this.paused = false; this.draw(); }

  private at(s: number): V3 {
    const sp = this.spot as Spot;
    const v = sp.c.clone().addScaledVector(sp.axis, s / this.rM).normalize();
    return [Math.round(v.x * SPHERE_UNITS), Math.round(v.y * SPHERE_UNITS), Math.round(v.z * SPHERE_UNITS)];
  }

  /** The nearest flat place with no tree within 13 m (or the one furthest from any), so that nothing stands before the camera. */
  private clear(sp: Spot | null): Spot | null {
    if (!sp) return null;
    const t = this.h.world.trees, side = new THREE.Vector3().crossVectors(sp.c, sp.axis), near: THREE.Vector3[] = [], v = new THREE.Vector3();
    for (let k = 0; k < t.count; k++) if (v.set(t.pos[3 * k], t.pos[3 * k + 1], t.pos[3 * k + 2]).normalize().distanceTo(sp.c) * this.rM < 60) near.push(v.clone());
    let best = sp, bs = -Infinity;
    for (let a = -30; a <= 30; a += 3) for (let b = -30; b <= 30; b += 3) {
      const c = sp.c.clone().addScaledVector(sp.axis, a / this.rM).addScaledVector(side, b / this.rM).normalize();
      const h = [[0, 0], [-7, 0], [7, 0], [0, -7], [0, 7]].map(([x, y]) => this.h.ground(c.clone().addScaledVector(sp.axis, x / this.rM).addScaledVector(side, y / this.rM).normalize().toArray() as V3));
      const lo = Math.min(...h), rough = Math.max(...h) - lo;
      if (lo < 1 || rough > 1.6) continue;
      const room = near.reduce((m, d) => Math.min(m, d.distanceTo(c) * this.rM), 99), score = Math.min(room, 13) * 4 - Math.hypot(a, b) * 0.3 - rough * 3;
      if (score > bs) { bs = score; best = { ...sp, c, axis: sp.axis.clone().addScaledVector(c, -sp.axis.dot(c)).normalize() }; }
    }
    return best;
  }

  replay(): void {
    const W = this.h.world;
    // (A Shaman still on the ground from the last fight gets up first.)
    if (this.roles.some((r, v) => ROLES[r].role === SHAMAN && W.units.list.some((u) => u.type === CALLER && u.village === v && (u.state === DOWN || u.state === FLYING)))) { this.t0 = -1; return; }
    const old = W.units.list.filter((u) => this.ids.includes(u.id) && u.type !== CALLER).map((u) => u.id);
    if (old.length) W.issue({ kind: 'despawn', ids: old });
    this.spot ??= this.clear(findArenaSpot('flat', this.h.stand, this.h.villageDirs(), (d) => this.h.ground(d), this.rM));
    if (!this.spot) return;
    W.issue({ kind: 'combatRules', on: false });
    const gap = this.battle ? FRONT + 11 : Math.max(...this.roles.map((r) => ROLES[r].gap));
    const gone = this.armies.flat();
    if (gone.length) W.issue({ kind: 'despawn', ids: W.units.list.filter((u) => gone.includes(u.id) && u.type !== CALLER).map((u) => u.id) });
    this.armies = [[], []];
    if (this.battle) for (const v of [0, 1]) for (const [role, count, back] of ARMY) W.issue({ kind: 'spawnArmy', village: v, role, count, at: this.at((v ? 1 : -1) * (FRONT + back)) });
    this.roles.forEach((r, v) => ROLES[r].role === SHAMAN ? this.bring(v, false) : W.issue({ kind: 'spawnArmy', village: v, role: ROLES[r].role, count: 1, at: this.at(v ? gap : -gap) }));
    this.maxId = W.units.list.reduce((m, u) => Math.max(m, u.id), 0);
    this.ids = [0, 0];
    this.t0 = W.tick;
    this.over = false;
    this.events.length = 0;
    this.midSet = false;
    this.paused = false;
    if (!this.free) this.gameView(this.gameAlt);
    else this.h.setView(this.spot.c.toArray() as V3, this.spot.c.clone().add(this.spot.axis).toArray() as V3, 10);
    this.log.replaceChildren();
    this.draw();
  }

  /** A tribe's Spiritcaller to her end of the line, whole again (a new one if she is dead). */
  private bring(v: number, came: boolean): Unit | undefined {
    const W = this.h.world, all = W.units.list.filter((u) => u.type === CALLER && u.village === v), her = all.find((u) => u.state === ALIVE);
    if (!came && all.length > (her ? 1 : 0)) W.issue({ kind: 'despawn', ids: all.filter((u) => u !== her).map((u) => u.id) });
    if (!her) { if (!came) W.issue({ kind: 'spawnCaller', village: v }); return undefined; }
    const gap = this.battle ? FRONT + 11 : Math.max(...this.roles.map((r) => ROLES[r].gap));
    W.issue({ kind: 'stop', ids: [her.id] });
    W.issue({ kind: 'warp', ids: [her.id], target: this.at(v ? gap : -gap) });
    W.issue({ kind: 'heal', ids: [her.id] });
    return her;
  }

  gameView(alt: number): void {
    this.free = false;
    this.gameAlt = alt;
    const { c, axis } = this.spot as Spot;
    this.h.setView(c.toArray() as V3, c.clone().add(new THREE.Vector3().crossVectors(c, axis)).toArray() as V3, alt);
    this.draw();
  }

  view(yaw: number, pitch: number, dist: number, only = -1): void {
    this.free = true;
    this.only = only;
    this.yaw = yaw; this.pitch = pitch; this.dist = dist;
    this.h.setView((this.spot as Spot).c.toArray() as V3, (this.spot as Spot).c.clone().add((this.spot as Spot).axis).toArray() as V3, 10);
    this.draw();
  }

  private fighters(): (Unit | undefined)[] {
    return this.ids.map((id) => (id ? this.h.world.units.list.find((u) => u.id === id) : undefined));
  }

  /** Per frame, after the rules: finds the two, sends them at each other, writes down what happened. */
  update(): void {
    const W = this.h.world;
    if (this.t0 < 0) {
      if (W.tick > 5 && W.units.list.some((u) => u.type === CALLER && u.village === 0 && u.state === ALIVE)) this.replay();
      return;
    }
    if (W.tick === this.lastTick) return;
    this.lastTick = W.tick;
    const dt = W.tick - this.t0;
    if (this.battle) { this.war(dt); return; }
    if (!this.ids[0]) {
      if (dt < 2) return;
      const fresh = W.units.list.filter((u) => u.id > this.maxId && u.type !== CALLER);
      const [a, b] = [0, 1].map((v) => (ROLES[this.roles[v]].role === SHAMAN ? this.bring(v, true) : fresh.find((u) => u.village === v)));
      if (!a || !b) return;
      this.ids = [a.id, b.id];
      this.was = [a, b].map((u) => ({ swing: u.swing, hp: u.hp, state: u.state, listen: u.listen }));
    }
    const f = this.fighters();
    const [a, b] = f;
    if (a && b && !this.over)
      for (const [u, o] of [[a, b], [b, a]] as const)
        if (dt >= 12 && dt % 10 === 0 && u.state === ALIVE && o.state === ALIVE && u.order !== ORDER_ATTACK) W.issue({ kind: 'attack', ids: [u.id], unit: o.id, building: 0 });
    f.forEach((u, v) => {
      const w = this.was[v];
      if (!u || !w) return;
      if (u.hp < w.hp) this.note(v, `is hit for ${w.hp - Math.max(0, u.hp)}`, u.hp);
      if (u.state !== w.state) {
        if (u.state === FLYING) this.note(v, 'is knocked off their feet', u.hp);
        else if (u.state === DOWN) this.note(v, 'lands', u.hp);
        else if (u.state === ALIVE) this.note(v, 'is back up', u.hp);
        else if (u.state === DEAD) { this.note(v, 'dies', 0); this.over = true; }
      }
      if (u.listen && !w.listen) this.note(v, 'hears the chant and stops', u.hp);
      if (u.village !== v && !this.over) { this.note(v, `joins the ${TRIBE[1 - v]} tribe`, u.hp); this.over = true; }
      if (u.swing !== w.swing && u.swing >= 0) {
        const side = v, hp = u.hp, id = u.id;
        requestAnimationFrame(() => requestAnimationFrame(() => this.note(side, u.role === ROLE_EMBER && u.swingKind === 1 ? 'throws fire' : u.swingKind === 2 ? 'shoves' : `strikes: ${pretty(this.h.blow(id))}`, hp)));
      }
      w.swing = u.swing; w.hp = u.hp; w.state = u.state; w.listen = u.listen;
    });
    this.bars(f);
  }

  /** The two armies: sent at each other, and whoever stands idle at the nearest enemy, until one side is gone. */
  private war(dt: number): void {
    const W = this.h.world;
    if (!this.armies[0].length) {
      if (dt < 2) return;
      const hers = [0, 1].map((v) => this.bring(v, true));
      if (!hers[0] || !hers[1]) return;
      this.ids = [hers[0].id, hers[1].id];
      for (const v of [0, 1]) {
        this.armies[v] = W.units.list.filter((u) => u.id > this.maxId && u.type !== CALLER && u.village === v).map((u) => u.id);
        W.issue({ kind: 'attackMove', ids: this.armies[v], target: this.at((v ? -1 : 1) * (FRONT + 8)) });
        this.armies[v].push(this.ids[v]);
      }
      return;
    }
    const all = this.everyone(), up = (v: number): Unit[] => all.filter((u) => u.tribe === v && u.state !== DEAD && u.state !== DROWNED);
    if (!this.over && dt > 20 && dt % 8 === 0) for (const u of all) {
      if (u.state !== ALIVE || u.order === ORDER_ATTACK || u.listen || u.chant || (u.walking && u.role !== ROLE_KIN && u.type !== CALLER)) continue;
      let best: Unit | null = null, near = Infinity;
      for (const o of up(1 - u.tribe)) {
        const d = Math.hypot(o.p[0] - u.p[0], o.p[1] - u.p[1], o.p[2] - u.p[2]);
        if (d < near) { near = d; best = o; }
      }
      if (best) W.issue({ kind: 'attack', ids: [u.id], unit: best.id, building: 0 });
    }
    const n = [up(0).length, up(1).length];
    if (!this.over && (!n[0] || !n[1])) { this.over = true; this.note(n[0] ? 0 : 1, 'side wins', Math.max(...n)); }
    this.top.replaceChildren(...[0, 1].map((v) => { const d = el('div', '', `${TRIBE[v]}: ${n[v]} of ${this.armies[v].length}`); d.style.color = v ? '#a9ccff' : '#ffb3a2'; return d; }));
  }
  private everyone(): Unit[] {
    const ids = new Set(this.armies.flat());
    return this.h.world.units.list.filter((u) => ids.has(u.id));
  }

  private note(side: number, what: string, hp: number): void {
    const s = Math.max(0, this.h.world.tick - this.t0) / 10;
    this.events.push({ s, side, what, hp });
    const d = el('div', '', `${s.toFixed(1)} s  ${TRIBE[side]} ${ROLES[this.roles[side]].name} ${what}`);
    d.style.color = side ? '#a9ccff' : '#ffb3a2';
    this.log.prepend(d);
    while (this.log.childElementCount > 40) this.log.lastElementChild?.remove();
  }

  private bars(f: (Unit | undefined)[]): void {
    this.top.replaceChildren(...f.map((u, v) => {
      const max = ROLES[this.roles[v]].role === SHAMAN ? COMBAT.callerHp : COMBAT.hp[ROLES[this.roles[v]].role], hp = Math.max(0, u?.state === DEAD ? 0 : u?.hp ?? 0);
      const d = el('div'), bar = el('div', 'bar'), i = el('i');
      i.style.width = `${(hp / max) * 100}%`;
      i.style.background = v ? '#5b93dd' : '#cf5444';
      bar.append(i);
      d.append(el('div', '', `${TRIBE[v]} ${ROLES[this.roles[v]].name}   ${hp} / ${max}`), bar);
      return d;
    }).reverse());
  }

  /** After the game camera: the close camera, round the middle of the two. */
  pose(c: THREE.PerspectiveCamera, rawS: number): void {
    if (!this.free || !this.spot) return;
    // (A battle: the middle of the fighting. A Shaman who fell comes back at her own home first: not followed there.)
    const home = this.spot.c, here = (u: Unit): boolean => new THREE.Vector3(...(u.p as unknown as V3)).normalize().distanceTo(home) * this.rM < 45;
    const f = this.battle ? this.everyone().filter((u) => u.state === ALIVE && u.order === ORDER_ATTACK) : this.fighters().filter((u, v): u is Unit => !!u && (this.only < 0 || this.only === v) && here(u));
    const to = new THREE.Vector3();
    if (f.length) for (const u of f) to.add(new THREE.Vector3(...(u.p as unknown as V3)).normalize());
    else to.copy(this.midSet ? this.mid : this.spot.c);
    to.normalize();
    const apart = !this.battle && this.only < 0 && f.length === 2 ? Math.min(20, new THREE.Vector3(...(f[0].p as unknown as V3)).normalize().distanceTo(new THREE.Vector3(...(f[1].p as unknown as V3)).normalize()) * this.rM) : 0;
    const want = Math.max(this.dist, Math.min(16, apart + 2.6));
    this.back = this.midSet ? this.back + (want - this.back) * (1 - Math.exp(-rawS * 2.2)) : want;
    if (!this.midSet) { this.mid.copy(to); this.midSet = f.length > 0; } else this.mid.lerp(to, 1 - Math.exp(-rawS * (this.battle ? 0.8 : 4) * Math.max(0.3, this.rate))).normalize();
    const up = this.mid, ax = this.spot.axis.clone().addScaledVector(up, -this.spot.axis.dot(up)).normalize(), side = new THREE.Vector3().crossVectors(up, ax);
    const y = (this.yaw * Math.PI) / 180, p = (this.pitch * Math.PI) / 180;
    const aim = up.clone().multiplyScalar(this.rM + this.h.ground(up.toArray() as V3) + (this.roles.includes('shaman') ? 1.5 : this.back < 8 ? 1 : 0.8));
    // Yaw 0 looks from behind the Bison side along the line.
    const dir = ax.multiplyScalar(-Math.cos(y)).addScaledVector(side, Math.sin(y)).multiplyScalar(Math.cos(p)).addScaledVector(up, Math.sin(p));
    c.position.copy(aim).addScaledVector(dir, this.back);
    const n = c.position.clone().normalize(), min = this.rM + this.h.ground(n.toArray() as V3) + 0.25;
    if (c.position.length() < min) c.position.copy(n.multiplyScalar(min));
    c.up.copy(up);
    c.lookAt(aim);
    c.near = 0.05;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
  }

  private draw(): void {
    const P = this.panel, btn = (t: string, f: () => void, on = false): HTMLElement => { const b = el('button', on ? 'on' : '', t); b.addEventListener('click', () => { f(); b.blur(); }); return b; };
    const pick = (v: 0 | 1): HTMLElement => {
      const s = document.createElement('select');
      for (const [k, r] of Object.entries(ROLES)) s.append(new Option(r.name, k, false, this.roles[v] === k));
      s.addEventListener('change', () => { this.roles[v] = s.value; s.blur(); this.replay(); });
      return s;
    };
    const vs = el('div');
    vs.append(pick(0), el('span', '', ' v '), pick(1));
    P.replaceChildren(
      el('h1', '', 'Fight Viewer'), el('small', '', "Bison (red) v Lion (blue), by the real game's rules."),
      el('h2', '', 'Who fights'), vs, el('h2', '', 'Fight'), btn('Fight again (Enter)', () => this.replay()),
      btn(this.paused ? 'Go on (Space)' : 'Pause (Space)', () => { this.paused = !this.paused; this.draw(); }, this.paused), btn('One step (.)', () => { this.paused = true; this.stepMs += 1000 / 30; this.draw(); }),
      el('h2', '', 'Camera'), ...VIEWS.map(([t, y, p, d]) => btn(t, () => this.view(y, p, d))),
      btn('Closest in a match', () => this.gameView(10), !this.free && this.gameAlt === 10), btn('Usual height in a match', () => this.gameView(30), !this.free && this.gameAlt === 30),
      el('small', '', 'Drag to go round them, wheel to go in and out. H hides these boxes.'),
    );
  }
}
