/**
 * Step 194 (Elliott 2026-12-27: what appears in the world is in the world, never in a box; it floats over the building
 * when looked at, "beautifully fading in and out"): the words that float over what the mouse rests on. A name between two
 * hairlines, a notched ring with what matters most, a figure on each side, a row of diamonds, one line under them, a
 * thread of light down to the roof and an arc of light on the ground. They come after a short rest and go softly. A
 * building that was clicked keeps its mark, with its few things to do as gold rings below (`actions`).
 * Small signs float over homes and routes that need something (`StockSigns`). What the marks say is worked out in markInfo.ts.
 */
import { glossOf, named } from './names';
import * as THREE from 'three/webgpu';
import { fit } from './fit';
import { TRIBE_ART } from './banners';
import { ic, ICON_FOOD, ICON_HUT, ICON_WOOD } from './icons';

export interface MarkStat { icon: string; v: string; l: string }
export interface MarkAction {
  id: string;
  label: string;
  /** What stands in the ring: '+', or an icon. */
  face?: string;
  /** Wood it takes, and the time. */
  wood?: number;
  time?: string;
  key?: string;
  on?: boolean;
  off?: boolean;
  tip?: string;
  /** Step 254: a quiet line under its label; `pill`: one low bar of its cost and what it brings, shown when hovered over too. */
  sub?: string;
  pill?: boolean;
}
export interface MarkSpec {
  title: string;
  /** A quiet line under the name. */
  sub?: string;
  ring?: { icon: string; v: string; part: number; tint: 'gold' | 'food' | 'wood' | 'spirit' | 'good' | 'bad' };
  left?: MarkStat;
  right?: MarkStat;
  pips?: { icon: string; on: number; soon?: number; of: number; l: string };
  /** Step 196: who lives in a home, one painted face each, as on the unit banners (bright: inside, dim: out), then its free places. */
  folk?: { id: number; role: number; tribe: number; name: string; inside: boolean }[];
  free?: number;
  /** Step 247: its places still locked, each with the sign of what opens it. */
  locked?: { icon: string; tip: string }[];
  /** Step 201: what a home needs, each with its light on or out. */
  needs?: { icon: string; on: boolean; l: string; tip: string }[];
  /** How many Huts stand of those allowed: "5 of 8" (`then`: what it would become), and a light for each, eight in a row: standing, new, still to build. */
  feed?: { v: string; then?: string; on: number; low?: number; soon?: number; of: number };
  foot?: string;
  tone?: 'warn' | 'bad';
  /** A Dock's canoe or a Balloon Hut's balloon, drawn in light up to `part` (0..100). */
  art?: { boat: boolean; dye: string; part: number };
  actions?: MarkAction[];
}
export interface MarkWant {
  key: string;
  spec: MarkSpec;
  /** Where the thread ends, the middle on the ground, and how far the light on the ground reaches (m). */
  top: THREE.Vector3;
  base: THREE.Vector3;
  r: number;
  pinned: boolean;
}

const TINT = { food: '#ffb163', wood: '#e6c191', gold: '#ffd27a', spirit: '#8ff4dc', good: '#b7e58a', bad: '#ff8568' } as const;
/** The rest before a mark comes, and how long it takes to be gone (s). */
const REST = 0.2, GONE = 0.75;

const HULL = 'M44 128 C70 150 92 158 130 160 L430 160 C468 158 490 150 516 128 C508 178 474 198 420 200 L140 200 C86 198 52 178 44 128 Z';
const SKIN = 'M280 14 C340 14 376 52 376 94 C376 130 336 152 312 172 L248 172 C224 152 184 130 184 94 C184 52 220 14 280 14 Z';
let arts = 0;
function vehicle(boat: boolean, dye: string): string {
  const id = `mk-cut${arts++}`, light = 'filter: drop-shadow(0 0 6px rgba(255,190,90,.8))';
  const ghost = boat ? `<path d="${HULL}"/><path d="M280 160 V28 M286 34 L286 142 L396 142 Z"/>` : `<path d="${SKIN}"/><path d="M254 172 L260 194 M306 172 L300 194 M254 194 H306 V224 H254 Z"/>`;
  const real = boat
    ? `<path d="M280 160 V28" stroke="#ffd27a" stroke-width="4" stroke-linecap="round"/><path d="M287 34 L287 142 L396 142 Z" fill="${dye}" fill-opacity=".85" stroke="#ffd27a" stroke-width="3"/><path d="${HULL}" fill="#ffb650" fill-opacity=".32" stroke="#ffd27a" stroke-width="3.5"/><path d="M74 156 C96 170 118 174 146 175 L414 175 C442 174 464 170 486 156" fill="none" stroke="#e9d3a4" stroke-width="5" stroke-dasharray="16 9"/>`
    : `<path d="${SKIN}" fill="#ffe6b4" fill-opacity=".5" stroke="#ffd27a" stroke-width="3.5"/><path d="M280 14 C312 30 318 60 316 94 C314 130 304 152 296 172 L264 172 C256 152 246 130 244 94 C242 60 248 30 280 14 Z M280 14 C220 20 190 56 184 94 C188 128 220 146 248 172 L254 172 C226 140 212 124 211 94 C212 56 240 26 280 14 Z M280 14 C340 20 370 56 376 94 C372 128 340 146 312 172 L306 172 C334 140 348 124 349 94 C348 56 320 26 280 14 Z" fill="${dye}" fill-opacity=".85"/><path d="M254 172 L260 196 M306 172 L300 196" stroke="#e9d3a4" stroke-width="3"/><rect x="254" y="194" width="52" height="30" rx="4" fill="#ffb650" fill-opacity=".32" stroke="#ffd27a" stroke-width="3.5"/><path d="M254 204 H306 M254 214 H306" stroke="#ffd27a" stroke-width="2"/>`;
  return `<svg class="mk-art" viewBox="0 0 560 236"><defs><clipPath id="${id}"><rect/></clipPath></defs><g class="mk-ghost" fill="none" stroke="#fff0cf" stroke-width="2.5" stroke-dasharray="5 7">${ghost}</g><g clip-path="url(#${id})" style="${light}" fill="none">${real}</g></svg>`;
}

/** The parts a mark has: it is built again only when these change, so its light can run on while the figures do. */
const shapeOf = (s: MarkSpec): string => [!s.title, s.feed && `${s.feed.of}${!!s.feed.then}`, s.sub !== undefined, s.ring && `${s.ring.icon}${s.ring.tint}`, s.left?.icon, s.right?.icon, s.pips && `${s.pips.icon}${s.pips.of}`, s.folk?.map((f) => `${f.id}.${f.role}`).join(), s.free, s.locked?.map((l) => l.icon).join(), s.needs?.map((n) => n.icon).join(), s.art && `${s.art.boat}${s.art.dye}`, s.actions?.map((a) => `${a.id}${a.face}`).join()].join('|');

/** The face on each unit banner's picture (352 x 374): its middle, and how much round it shows. By role. */
const FACES = [['kin', 176, 112, 150], ['shield', 194, 100, 180], ['ember', 180, 130, 215], ['singer', 176, 115, 180], ['shade', 188, 125, 180]] as const;
export function faceStyle(tribe: number, role: number): string {
  const [art, x, y, s] = FACES[role] ?? FACES[0], pc = (at: number, all: number): string => `${(((at - s / 2) * 100) / (all - s)).toFixed(1)}%`;
  return `background-image:url(${import.meta.env.BASE_URL}ui/look/${TRIBE_ART[tribe & 3]}_${art}.webp);background-size:${((352 * 100) / s).toFixed(1)}% auto;background-position:${pc(x, 352)} ${pc(y, 374)}`;
}

const stat = (side: 'l' | 'r', s?: MarkStat): string => (s ? `<div class="st ${side}"><span class="top num">${ic(s.icon, 24)}<b data-k="${side}v"></b></span><span class="lb" data-k="${side}l"></span></div>` : '');

class Mark {
  readonly at = document.createElement('div');
  readonly el = document.createElement('div');
  readonly foot = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private shape = '';
  private last = '';
  private readonly parts = new Map<string, HTMLElement>();
  /** Its size at full scale (read only after its words changed). */
  w = 0;
  h = 0;
  /** Seconds it has been looked at (counting up from the rest), or gone. */
  t = 0;
  gone = 0;
  seen = false;
  want!: MarkWant;

  constructor(id: number, private readonly act: (key: string, id: string) => void) {
    this.at.className = 'mk-at';
    this.el.className = 'mk';
    this.at.append(this.el);
    this.foot.setAttribute('class', 'foot');
    this.foot.setAttribute('viewBox', '0 0 200 50');
    this.foot.setAttribute('preserveAspectRatio', 'none');
    this.foot.innerHTML = `<defs><linearGradient id="mk-g${id}" x1="0" x2="1"><stop offset="0" stop-color="#ffe2a6" stop-opacity="0"/><stop offset=".25" stop-color="#ffe2a6"/><stop offset=".75" stop-color="#ffe2a6"/><stop offset="1" stop-color="#ffe2a6" stop-opacity="0"/></linearGradient></defs><path d="M2 2 A98 44 0 0 0 198 2" fill="none" stroke="url(#mk-g${id})" stroke-width="7" opacity=".28" vector-effect="non-scaling-stroke"/><path d="M2 2 A98 44 0 0 0 198 2" fill="none" stroke="url(#mk-g${id})" stroke-width="2.5" stroke-dasharray="14 5 3 5" vector-effect="non-scaling-stroke"/>`;
  }

  set(w: MarkWant): void {
    this.want = w;
    const s = w.spec, key = JSON.stringify(s);
    if (key === this.last) return;
    this.last = key;
    const shape = shapeOf(s);
    if (shape !== this.shape) {
      this.shape = shape;
      this.build(s);
    }
    const text = (k: string, english: string): void => {
      const v = named(english);
      const e = this.parts.get(k);
      if (e && e.textContent !== v) e.textContent = v;
    };
    text('title', s.title);
    text('sub', s.sub ?? '');
    text('gloss', glossOf(s.title ?? ''));
    text('foot', s.foot ?? '');
    text('lv', s.left?.v ?? '');
    text('ll', s.left?.l ?? '');
    text('rv', s.right?.v ?? '');
    text('rl', s.right?.l ?? '');
    text('pl', s.pips?.l ?? '');
    this.el.classList.toggle('warn', s.tone === 'warn');
    this.el.classList.toggle('bad', s.tone === 'bad');
    if (s.ring) {
      text('ring', s.ring.v);
      this.parts.get('ring')!.classList.toggle('w', s.ring.v.length > 5);
      this.parts.get('arc')!.style.strokeDasharray = `${Math.max(0, Math.min(100, s.ring.part))} 100`;
    }
    if (s.pips) this.el.querySelectorAll('.dt').forEach((d, k) => { d.className = `dt${k < s.pips!.on ? ' on' : k < s.pips!.on + (s.pips!.soon ?? 0) ? ' soon' : ''}`; });
    if (s.feed) {
      const { v, then, on, low = 0, soon = 0 } = s.feed;
      text('fv', v);
      text('fn', then ?? '');
      this.el.querySelectorAll('.pp').forEach((d, k) => { d.className = `pp${k < on ? ' on' : k < on + low ? ' low' : k < on + low + soon ? ' new' : ''}`; });
    }
    s.folk?.forEach((f) => {
      const e = this.parts.get(`p-${f.id}`)!;
      e.classList.toggle('in', f.inside);
      const t = named(`${f.name}, ${f.inside ? 'inside' : 'out'}. Click to go there`);
      if (e.title !== t) e.title = t;
    });
    s.needs?.forEach((n, k) => {
      const e = this.parts.get(`n${k}`)!;
      e.classList.toggle('on', n.on);
      const tip = named(n.tip);
      if (e.title !== tip) e.title = tip;
      text(`nl${k}`, n.l);
    });
    if (s.art) {
      const r = this.el.querySelector('.mk-art rect')!, p = s.art.part / 100;
      // (A canoe grows from one end to the other, a balloon from the basket up.)
      const box = s.art.boat ? { x: 0, y: 0, width: 40 + 480 * p, height: 236 } : { x: 0, y: 226 - 214 * p, width: 560, height: 236 };
      for (const [k, v] of Object.entries(box)) r.setAttribute(k, String(v));
    }
    for (const a of s.actions ?? []) {
      const b = this.parts.get(`a-${a.id}`) as HTMLButtonElement;
      text(`al-${a.id}`, a.label);
      text(`as-${a.id}`, a.sub ?? '');
      text(`aw-${a.id}`, a.wood ? String(a.wood) : '');
      text(`at-${a.id}`, a.time ?? '');
      b.classList.toggle('has-wood', !!a.wood);
      b.classList.toggle('on', !!a.on);
      b.disabled = !!a.off;
      b.title = named(`${a.tip ?? a.label}${a.key ? ` (${a.key})` : ''}`);
    }
    this.w = this.at.offsetWidth;
    this.h = this.at.offsetHeight;
  }

  private build(s: MarkSpec): void {
    const ring = s.ring ? `<div class="ring" style="--c: ${TINT[s.ring.tint]}"><svg viewBox="0 0 96 96" width="96" height="96"><circle class="rk" cx="48" cy="48" r="41"/><circle class="tr" cx="48" cy="48" r="41" pathLength="100"/><circle class="pr" data-k="arc" cx="48" cy="48" r="41" pathLength="100"/></svg><span class="rc">${ic(s.ring.icon, 27)}<span class="num" data-k="ring"></span></span></div>` : '';
    const row = s.left || s.right || s.ring ? `<div class="mk-row">${stat('l', s.left)}${ring}${stat('r', s.right)}</div>` : '';
    const pips = s.pips ? `<div class="ds">${ic(s.pips.icon, 20)}${'<span class="dt"></span>'.repeat(s.pips.of)}<span class="lb" data-k="pl"></span></div>` : '';
    const folk = s.folk ? `<div class="folk of${s.folk.length + (s.free ?? 0) + (s.locked?.length ?? 0)}">${s.folk.map((f) => `<button class="fk" data-k="p-${f.id}" data-act="person${f.id}"><i style="${faceStyle(f.tribe, f.role)}"></i></button>`).join('')}${'<span class="fk none" title="A free place"></span>'.repeat(s.free ?? 0)}${(s.locked ?? []).map((l) => `<span class="fk lock" title="${named(l.tip)}">${ic(l.icon, 24)}</span>`).join('')}</div>` : '';
    const needs = s.needs ? `<div class="needs">${s.needs.map((n, k) => `<span class="nd" data-k="n${k}">${ic(n.icon, 20)}<span data-k="nl${k}"></span></span>`).join('')}</div>` : '';
    const feed = s.feed ? `<div class="feed"><div class="fv num">${ic(ICON_HUT, 26)}<b data-k="fv"></b>${s.feed.then ? `<svg width="24" height="16" viewBox="0 0 26 18"><path d="M2 9h20M15 3l7 6-7 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg><b class="then" data-k="fn"></b>` : ''}</div>${Array.from({ length: Math.ceil(s.feed.of / 8) }, (_, k) => `<div class="fr">${'<i class="pp"></i>'.repeat(Math.min(8, s.feed!.of - k * 8))}</div>`).join('')}</div>` : '';
    const pill = (a: MarkAction): string => `<button class="grow" data-k="a-${a.id}" data-act="${a.id}">${ic(ICON_WOOD, 22)}<b class="num" data-k="aw-${a.id}"></b><i></i>${ic(a.face!, 23)}<b class="num" data-k="al-${a.id}"></b></button>`;
    const acts = s.actions?.length ? `<div class="mk-acts${s.actions.every((a) => a.pill) ? ' pills' : ''}">${s.actions.map((a) => a.pill ? pill(a) : `<button class="wb" data-k="a-${a.id}" data-act="${a.id}"><span class="plus">${a.face && a.face !== '+' ? ic(a.face, 25) : '+'}</span><span class="wl"><span data-k="al-${a.id}"></span><span class="as" data-k="as-${a.id}"></span><small class="num"><i>${ic(ICON_WOOD, 18)}</i><span data-k="aw-${a.id}"></span><span data-k="at-${a.id}"></span></small></span></button>`).join('')}</div>` : '';
    this.el.innerHTML = `<span class="veil"></span><div class="mk-in">${s.art ? vehicle(s.art.boat, s.art.dye) : ''}${row}${s.title ? '<div class="nm"><i></i><span class="sc" data-k="title"></span><i class="b"></i></div><small class="gloss" data-k="gloss"></small>' : ''}${s.sub !== undefined ? '<div class="lb mk-sub" data-k="sub"></div>' : ''}${feed}${folk}${needs}${pips}<div class="ft" data-k="foot"></div>${acts}</div><span class="thread"><i></i><i></i><i></i></span>`;
    this.parts.clear();
    this.el.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => this.parts.set(e.dataset.k!, e));
    this.el.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      b.blur();
      this.act(this.want.key, b.dataset.act!);
    }));
  }
}

export class WorldMarks {
  readonly el = document.createElement('div');
  private readonly marks = new Map<string, Mark>();
  private ids = 0;
  private readonly v = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  ms = 0;

  constructor(private readonly act: (key: string, id: string) => void) {
    this.el.className = 'lk world-marks';
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(this.el);
  }

  /** Whether a mark with this key shows (its Storehouse's own sign gives way to it). */
  shows(key: string): boolean {
    const m = this.marks.get(key);
    return !!m && m.seen && !m.gone;
  }

  /** Per frame: what should be marked now (the first one wins the room where two would overlap). */
  update(wants: readonly MarkWant[], dt: number, camera: THREE.Camera): void {
    const t0 = performance.now(), W = innerWidth, H = innerHeight, z = fit().z;
    for (const w of wants) {
      let m = this.marks.get(w.key);
      if (!m) {
        this.marks.set(w.key, (m = new Mark(this.ids++, this.act)));
        this.el.append(m.foot, m.at);
      }
      m.set(w);
      m.t = m.gone ? 0 : m.t + dt;
      m.gone = 0;
      if (!m.seen && (w.pinned || m.t > REST)) {
        m.seen = true;
        m.el.classList.add('on');
        m.foot.classList.add('on');
      }
      m.el.classList.toggle('pinned', w.pinned);
    }
    // One hovered over a chosen building's own: the chosen one steps back while the other is read.
    const read = wants.some((w) => !w.pinned && this.marks.get(w.key)!.seen);
    for (const [key, m] of this.marks) {
      m.at.classList.toggle('back', read && m.want.pinned);
      if (!wants.some((w) => w.key === key)) {
        if (m.seen) {
          m.el.classList.remove('on', 'pinned');
          m.foot.classList.remove('on');
          m.seen = false;
          m.t = 0;
        }
        m.gone += dt;
        if (m.gone > GONE) {
          m.at.remove();
          m.foot.remove();
          this.marks.delete(key);
          continue;
        }
      }
      const { top, base, r } = m.want;
      const p = this.v.copy(top).project(camera), on = p.z < 1 && Math.abs(p.x) < 1.15 && Math.abs(p.y) < 1.3;
      m.at.style.display = m.foot.style.display = on ? '' : 'none';
      if (!on) continue;
      const d = camera.position.distanceTo(top), k = z * Math.max(0.72, Math.min(1, 60 / d + 0.5));
      let x = ((p.x + 1) / 2) * W, y = ((1 - p.y) / 2) * H;
      // Kept inside the window, clear of the left panel.
      const half = (m.w * k) / 2;
      x = Math.max(fit().colW + half + 8, Math.min(W - half - 8, x));
      y = Math.max(m.h * k + 8, Math.min(H - 6, y));
      m.at.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(3)})`;
      // The light on the ground: the near half of a ring round it.
      const c = this.v.copy(base).project(camera), cx = ((c.x + 1) / 2) * W, cy = ((1 - c.y) / 2) * H;
      const up = this.b.copy(base).normalize();
      const side = this.a.copy(base).sub(camera.position).cross(up).normalize().multiplyScalar(r).add(base).project(camera);
      const rx = Math.abs(((side.x + 1) / 2) * W - cx);
      const slope = Math.abs(this.a.copy(camera.position).sub(base).normalize().dot(up));
      const ry = Math.max(4, rx * slope);
      m.foot.style.transform = `translate(${(cx - rx).toFixed(1)}px, ${cy.toFixed(1)}px)`;
      m.foot.style.width = `${(rx * 2).toFixed(1)}px`;
      m.foot.style.height = `${ry.toFixed(1)}px`;
    }
    this.ms = performance.now() - t0;
  }
}

/** What always floats: a Storehouse's food and wood; while a Storehouse is placed, the food in reach. */
export interface StockSign { id: string; at: THREE.Vector3; food: number | null; wood: number | null; off: boolean; kind?: 'near' | 'far' | 'need' | 'trade' | 'raid'; note?: string; icons?: readonly string[] }

export class StockSigns {
  readonly el = document.createElement('div');
  private readonly signs = new Map<string, { el: HTMLElement; last: string; shown: boolean }>();
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  constructor() {
    this.el.className = 'lk world-stock';
    document.body.append(this.el);
  }

  update(list: readonly StockSign[], camera: THREE.Camera): void {
    const W = innerWidth, H = innerHeight, z = fit().z, left = new Set(this.signs.keys());
    for (const s of list) {
      left.delete(s.id);
      let q = this.signs.get(s.id);
      if (!q) {
        const el = document.createElement('div');
        this.el.append(el);
        this.signs.set(s.id, (q = { el, last: '', shown: true }));
      }
      const last = `${s.food}|${s.wood}|${s.off}|${s.kind}|${s.note}|${s.icons?.join()}`;
      if (last !== q.last) {
        q.last = last;
        q.el.className = `stock num${s.off ? ' off' : ''}${s.kind ? ` food-sign ${s.kind}` : ''}`;
        q.el.innerHTML = `${s.food === null ? '' : `<span class="s-food">${ic(ICON_FOOD, 28)}${s.food}</span>`}${s.wood === null ? '' : `<span class="s-wood">${ic(ICON_WOOD, 28)}${s.wood}</span>`}${s.icons?.map((i) => `<i>${ic(i, 17)}</i>`).join('') ?? ''}${s.note ? `<small>${named(s.note)}</small>` : ''}`;
      }
      const d = camera.position.distanceTo(s.at);
      // (Nothing shows through the planet.)
      const facing = this.n.copy(s.at).normalize().dot(this.v.copy(camera.position).sub(s.at)) > 0;
      const p = this.v.copy(s.at).project(camera);
      const on = facing && p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 && (s.kind === 'near' || s.kind === 'far' || d < 300);
      if (on !== q.shown) {
        q.shown = on;
        q.el.style.display = on ? '' : 'none';
      }
      if (!on) continue;
      const food = s.kind === 'near' || s.kind === 'far';
      const k = z * Math.max(food || s.kind === 'raid' ? 0.95 : s.kind === 'need' ? 0.85 : 0.55, Math.min(1, 55 / d + 0.25)) * (s.kind === 'near' ? 1.5 : food || s.kind === 'raid' ? 1.2 : s.kind === 'trade' ? 0.9 : 1);
      q.el.style.transform = `translate(${(((p.x + 1) / 2) * W).toFixed(1)}px, ${(((1 - p.y) / 2) * H).toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(3)})`;
    }
    for (const id of left) {
      this.signs.get(id)!.el.remove();
      this.signs.delete(id);
    }
  }
}
