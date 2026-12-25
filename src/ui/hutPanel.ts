import { CARRY_FOOD, CARRY_WOOD } from '../sim/food';
import { ICON_BIRTH, ICON_BUILD, ICON_HUT, ICON_KIN, ICON_RALLY, ICON_TRAIN, ICON_WOOD } from './icons';

/** Step 10b: one Kin in a lodge's training line (its small portrait). */
export interface LineKin {
  id: number;
  inside: boolean;
  skin: string;
  hair: string;
  man: boolean;
}

/** Step 9b: what the selected Hut's panel shows (worked out by the input from the rules). */
export interface HutInfo {
  title: string;
  /** Building / lived in / growing, with the stage. */
  state: string;
  residents: number;
  cap: number;
  /** The next birth, or why there is none. */
  birth: string;
  /** Growth: how long full, or what it waits for. */
  growth: string;
  /** Wood on site / used / needed, '' when finished. */
  wood: string;
  needsWood: boolean;
  builders: number;
  /** Delete cancels it (a plot or unfinished Hut; step 10b: the last in a lodge's line). */
  canCancel: boolean;
  /** Step 130: a finished Hut's occupants (those who count, its beds, those sent inside), its two bars (0..100), and
   *  the logs growing it now would take (0: it can't grow) and whether the woodpile has them. */
  hut?: { occupants: number; beds: number; staying: number; birthPart: number; growPart: number; growCost: number; canAfford: boolean };
  /** Step 148: a Storehouse's carriers: in words, what they take (CARRY_* bits, 0: no route) and whether only wood can go there. */
  route?: { line: string; what: number; wood: boolean };
  /** Step 10a: set for a warrior lodge: what it trains, and whether it is finished. Step 10b: its training. */
  lodge?: {
    trains: string;
    ready: boolean;
    /** Step 14d: the Watch Tower (no training: its line says who stands on it). */
    tower?: boolean;
    train?: { line: LineKin[]; max: number; progress: number; left: string; rally: string; made: number; repeat: boolean; off: boolean };
  };
}

/** A queued Kin's small portrait: head and shoulders in their skin and hair, drawn in code (2D). */
function drawFace(c: HTMLCanvasElement, k: LineKin): void {
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  const bg = g.createRadialGradient(W / 2, H * 0.35, 2, W / 2, H / 2, W * 0.7);
  bg.addColorStop(0, '#3a2a1c');
  bg.addColorStop(1, '#120b07');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // Shoulders (a hide wrap), neck, head, hair.
  g.fillStyle = '#5a4130';
  g.beginPath();
  g.ellipse(W / 2, H * 1.02, W * 0.42, H * 0.3, 0, Math.PI, 0);
  g.fill();
  g.fillStyle = k.skin;
  g.fillRect(W * 0.44, H * 0.52, W * 0.12, H * 0.2);
  g.beginPath();
  g.ellipse(W / 2, H * 0.44, W * 0.17, H * 0.21, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = k.hair;
  g.beginPath();
  if (k.man) g.ellipse(W / 2, H * 0.32, W * 0.18, H * 0.11, 0, Math.PI, 0);
  else {
    g.ellipse(W / 2, H * 0.34, W * 0.2, H * 0.13, 0, Math.PI, 0);
    g.rect(W * 0.3, H * 0.34, W * 0.06, H * 0.3);
    g.rect(W * 0.64, H * 0.34, W * 0.06, H * 0.3);
  }
  g.fill();
  if (k.man) {
    g.beginPath();
    g.ellipse(W / 2, H * 0.58, W * 0.11, H * 0.07, 0, 0, Math.PI);
    g.fill();
  }
}

/** 13a-fix: portraits the line shows (the rest: "+N waiting"). */
const PORTRAITS = 8;

/** Step 9b: the selected Hut's panel (bottom, in place of the Kin panel): size, residents, births, growth, wood. */
export class HutPanel {
  readonly el = document.createElement('div');
  private readonly rows = new Map<string, HTMLElement>();
  private readonly titleEl = document.createElement('div');
  private readonly needEl = document.createElement('div');
  private readonly cancelEl = document.createElement('button');
  private readonly trainEl = document.createElement('button');
  /** Step 102: five at once, and training that goes on by itself. */
  private readonly fiveEl = document.createElement('button');
  private readonly repeatEl = document.createElement('button');
  /** Step 135: the lodge's mana on or off. */
  private readonly manaEl = document.createElement('button');
  /** Step 10b: the training line: small portraits (the one inside with a progress ring). */
  private readonly lineEl = document.createElement('div');
  private readonly moreEl = document.createElement('span');
  private readonly slots: { box: HTMLElement; face: HTMLCanvasElement; ring: SVGCircleElement; id: number; key: string }[] = [];
  /** Step 130: the birth and growth bars, and a Hut's own buttons. */
  private readonly bars = new Map<string, HTMLElement>();
  private readonly hutRow = document.createElement('div');
  private readonly growEl = document.createElement('button');
  private readonly inEl = document.createElement('button');
  private readonly outEl = document.createElement('button');
  /** Step 148: a Storehouse's route: what goes, or stop. */
  private readonly routeRow = document.createElement('div');
  private readonly routeEls: HTMLButtonElement[] = [];
  private last = '';

  constructor(onCancel: () => void, onTrain: (count: number) => void = () => {}, onLeave: (id: number) => void = () => {}, onRepeat: () => void = () => {}, onHut: (what: 'grow' | 'out' | 'in') => void = () => {}, onMana: () => void = () => {}, onRoute: (what: number) => void = () => {}) {
    this.el.className = 'hud hud-panel hud-wood hut-sel';
    this.el.style.display = 'none';
    this.titleEl.className = 'hud-count';
    const head = document.createElement('div');
    head.className = 'hud-head';
    this.needEl.className = 'hut-need';
    this.needEl.innerHTML = `${ICON_WOOD}<span>needs wood</span>`;
    head.append(this.titleEl, this.needEl);
    this.el.append(head);
    const row = (key: string, icon: string, tip: string): void => {
      const r = document.createElement('div');
      r.className = 'hut-row';
      r.dataset.tip = tip;
      r.innerHTML = `${icon}<span></span>`;
      this.rows.set(key, r.querySelector('span') as HTMLElement);
      this.el.append(r);
    };
    row('state', ICON_HUT, 'What the Hut is doing');
    const bar = (key: string): void => {
      const o = document.createElement('div');
      o.className = `hut-bar hut-bar-${key}`;
      const i = document.createElement('i');
      o.append(i);
      this.bars.set(key, i);
      this.el.append(o);
    };
    row('res', ICON_KIN, 'More people at home or sent inside: faster births and growth');
    row('birth', ICON_BIRTH, 'Faster in a larger, fuller Hut; slower as the tribe grows');
    bar('birth');
    row('growth', ICON_BUILD, 'A larger Hut: more room, more people inside, faster births');
    bar('growth');
    // Step 130: grow now, send one in, let them out.
    this.hutRow.className = 'hud-buttons';
    for (const [el, what, label, tip] of [
      [this.inEl, 'in', 'Send one in', 'The nearest idle Kin goes inside and stays. Or select people and right-click the Hut'],
      [this.outEl, 'out', 'All out', 'Everyone sent inside comes out'],
      [this.growEl, 'grow', 'Grow now', 'Grow without waiting: the emptier the bar, the more wood it takes'],
    ] as const) {
      el.className = 'hud-btn hut-train';
      el.dataset.tip = tip;
      el.innerHTML = `<span class="hud-label">${label}</span>`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onHut(what);
      });
      this.hutRow.append(el);
    }
    this.el.append(this.hutRow);
    row('wood', ICON_WOOD, 'The work: wood here and on the way, who is building');
    row('trains', ICON_KIN, 'What this lodge trains');
    row('route', ICON_KIN, 'Carriers: idle Kin take goods from this Storehouse to another. Enemies can rob them on the way');
    this.routeRow.className = 'hud-buttons';
    for (const [what, label, tip] of [
      [CARRY_FOOD, 'Food', 'Only food goes there'],
      [CARRY_WOOD, 'Wood', 'Only wood goes there'],
      [CARRY_FOOD | CARRY_WOOD, 'Both', 'Food and wood go there'],
      [0, 'Stop', 'No more carrying on this route'],
    ] as const) {
      const el = document.createElement('button');
      el.className = 'hud-btn hut-train';
      el.dataset.tip = tip;
      el.innerHTML = `<span class="hud-label">${label}</span>`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onRoute(what);
      });
      this.routeEls[what] = el;
      this.routeRow.append(el);
    }
    this.el.append(this.routeRow);
    // Step 10b: the line (one inside training, the rest waiting outside): click a portrait to send that Kin back.
    // 13a-fix: a line holds a ring round the lodge (20-26): the first PORTRAITS show, then "+N waiting".
    this.lineEl.className = 'lodge-line';
    for (let k = 0; k < PORTRAITS; k++) {
      const box = document.createElement('div');
      box.className = 'lodge-slot';
      const face = document.createElement('canvas');
      face.width = face.height = 40;
      box.innerHTML = '<svg viewBox="0 0 44 44" class="lodge-ring"><circle cx="22" cy="22" r="20" pathLength="100"/></svg>';
      box.prepend(face);
      const ring = box.querySelector('circle') as SVGCircleElement;
      const slot = { box, face, ring, id: -1, key: '' };
      box.addEventListener('click', (e) => {
        e.stopPropagation();
        if (slot.id >= 0) onLeave(slot.id);
      });
      this.slots.push(slot);
      this.lineEl.append(box);
    }
    this.moreEl.className = 'lodge-more';
    this.lineEl.append(this.moreEl);
    this.el.append(this.lineEl);
    row('left', ICON_TRAIN, 'Training runs on mana: lodges share half of what your tribe makes (all of it when no spell is charging)');
    row('rally', ICON_RALLY, 'Where new warriors go: right-click the ground with the lodge selected');
    // Step 10a: a lodge's Train button. Step 10b: it trains (the nearest idle Kin goes to the line).
    this.trainEl.className = 'hud-btn hut-train';
    this.trainEl.dataset.tip = 'Train one (T): the nearest idle Kin goes to the line. Or select Kin and right-click the lodge. It takes a Kin and mana, no wood.';
    this.trainEl.innerHTML = `${ICON_TRAIN}<span class="hud-label">Train +1</span><kbd>T</kbd>`;
    this.trainEl.addEventListener('click', (e) => {
      e.stopPropagation();
      onTrain(1);
    });
    this.fiveEl.className = this.repeatEl.className = this.manaEl.className = 'hud-btn hut-train';
    this.fiveEl.dataset.tip = 'Train five (Shift+T): the five nearest idle Kin go to the line (working ones make up the number).';
    this.fiveEl.innerHTML = '<span class="hud-label">+5</span>';
    this.fiveEl.addEventListener('click', (e) => {
      e.stopPropagation();
      onTrain(5);
    });
    this.repeatEl.dataset.tip = 'Keep training (Y): the lodge calls the next idle Kin itself, one after another, until you switch it off. It leaves your last 4 Kin, and those you keep free.';
    this.repeatEl.innerHTML = '<span class="hud-label">Keep training</span><kbd>Y</kbd>';
    this.repeatEl.addEventListener('click', (e) => {
      e.stopPropagation();
      onRepeat();
    });
    this.manaEl.innerHTML = '<span class="hud-label">Pause</span><kbd>N</kbd>';
    this.manaEl.dataset.tip = 'Pause (N): this lodge takes no mana, so your other lodges and spells get more. The one inside waits and keeps what it has.';
    this.manaEl.addEventListener('click', (e) => {
      e.stopPropagation();
      onMana();
    });
    const trainRow = document.createElement('div');
    trainRow.className = 'hud-buttons';
    trainRow.append(this.trainEl, this.fiveEl, this.repeatEl, this.manaEl);
    this.el.append(trainRow);
    this.cancelEl.className = 'hud-btn hut-cancel';
    this.cancelEl.innerHTML = '<span class="hud-label">Cancel</span><kbd>Del</kbd>';
    this.cancelEl.dataset.tip = 'Cancel: the wood goes back to the woodpile, the Kin to village life';
    this.cancelEl.addEventListener('click', (e) => {
      e.stopPropagation();
      onCancel();
    });
    this.el.append(this.cancelEl);
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
  }

  update(i: HutInfo | null): void {
    const key = i ? JSON.stringify(i) : '';
    if (key === this.last) return;
    this.last = key;
    this.el.style.display = i ? '' : 'none';
    if (!i) return;
    this.titleEl.textContent = i.title;
    this.needEl.style.display = i.needsWood ? '' : 'none';
    this.rows.get('state')!.textContent = i.builders ? `${i.state} · ${i.builders} building` : i.state;
    const h = i.hut;
    this.rows.get('res')!.textContent = h ? `${h.occupants} of ${h.beds} inside${h.staying ? ` (${h.staying} sent)` : ''} · home to ${i.residents} of ${i.cap}` : `Room for ${i.cap}`;
    for (const [key, part] of [['birth', h?.birthPart ?? 0], ['growth', h?.growPart ?? 0]] as const) {
      const el = this.bars.get(key)!;
      el.style.width = `${part}%`;
      el.parentElement!.style.display = h && (key === 'birth' || h.growCost) ? '' : 'none';
    }
    this.hutRow.style.display = h ? '' : 'none';
    if (h) {
      this.inEl.disabled = h.staying >= h.beds;
      this.inEl.classList.toggle('hud-later', this.inEl.disabled);
      this.outEl.style.display = h.staying ? '' : 'none';
      this.growEl.style.display = h.growCost ? '' : 'none';
      this.growEl.disabled = !h.canAfford;
      this.growEl.classList.toggle('hud-later', !h.canAfford);
      this.growEl.firstElementChild!.textContent = `Grow now: ${h.growCost} wood`;
    }
    this.rows.get('birth')!.textContent = i.birth;
    this.rows.get('growth')!.textContent = i.growth;
    this.rows.get('trains')!.textContent = i.lodge?.trains ?? '';
    // A lodge has no residents, births or growth; a Hut trains nobody.
    for (const k of ['res', 'birth', 'growth']) this.rows.get(k)!.parentElement!.style.display = i.lodge ? 'none' : '';
    this.rows.get('trains')!.parentElement!.style.display = i.lodge ? '' : 'none';
    const r = i.route;
    this.rows.get('route')!.textContent = r?.line ?? '';
    this.rows.get('route')!.parentElement!.style.display = r ? '' : 'none';
    this.routeRow.style.display = r?.what ? '' : 'none';
    this.routeEls.forEach((el, what) => {
      el.classList.toggle('hud-on', !!what && what === r?.what);
      el.disabled = !!r?.wood && !!(what & CARRY_FOOD);
      el.classList.toggle('hud-later', el.disabled);
    });
    const t = i.lodge?.train;
    this.trainEl.style.display = i.lodge && !i.lodge.tower ? '' : 'none';
    this.trainEl.disabled = !t;
    this.trainEl.classList.toggle('hud-later', !t);
    this.fiveEl.style.display = this.repeatEl.style.display = this.manaEl.style.display = t ? '' : 'none';
    this.repeatEl.classList.toggle('hud-on', !!t?.repeat);
    this.manaEl.classList.toggle('hud-on', !!t?.off);
    this.manaEl.firstElementChild!.textContent = t?.off ? 'Paused' : 'Pause';
    this.trainEl.dataset.tip = t ? this.trainEl.dataset.tip : 'Train: once the lodge is finished';
    this.lineEl.style.display = t ? '' : 'none';
    this.rows.get('left')!.parentElement!.style.display = t ? '' : 'none';
    this.rows.get('rally')!.parentElement!.style.display = t ? '' : 'none';
    if (t) {
      this.rows.get('left')!.textContent = t.made ? `${t.left} · ${t.made} trained here` : t.left;
      this.rows.get('rally')!.textContent = t.rally;
      this.slots.forEach((s, k) => {
        const q = t.line[k];
        s.id = q ? q.id : -1;
        s.box.classList.toggle('lodge-empty', !q);
        s.box.classList.toggle('lodge-in', !!q?.inside);
        s.box.dataset.tip = q ? (q.inside ? 'Training inside · click to send back to village life' : 'Waiting in line · click to send back to village life') : 'Room in the line';
        const fk = q ? `${q.skin}|${q.hair}|${q.man}` : '';
        if (fk !== s.key) {
          s.key = fk;
          if (q) drawFace(s.face, q);
          else (s.face.getContext('2d') as CanvasRenderingContext2D).clearRect(0, 0, 40, 40);
        }
        s.ring.style.strokeDasharray = `${q?.inside ? Math.round(t.progress * 100) : 0} 100`;
      });
      const more = t.line.length - this.slots.length;
      this.moreEl.textContent = more > 0 ? `+${more} waiting` : `${t.line.length} / ${t.max}`;
    }
    const w = this.rows.get('wood')!;
    w.textContent = i.wood;
    w.parentElement!.style.display = i.wood ? '' : 'none';
    this.cancelEl.style.display = i.canCancel ? '' : 'none';
    this.cancelEl.dataset.tip = t ? 'Cancel (Del): the last in line goes back to village life (the one inside comes out still a Kin)' : 'Cancel: the wood goes back to the woodpile, the Kin to village life';
  }
}
