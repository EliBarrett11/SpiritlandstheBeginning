import { FOOD } from '../sim/economy';
import { FED_HUNGRY, FED_WELL } from '../sim/food';
import { ICON_BUILD, ICON_CHOP, ICON_HUT, ICON_IDLE, ICON_KIN, ICON_LIFE, ICON_LODGE, ICON_LOOKOUT, ICON_MOVE, ICON_SETTINGS, ICON_SHRINE, ICON_STOP, ICON_FOOD, ICON_STORE, ICON_WOOD } from './icons';
import { MANA, type TribeMagic } from '../sim/spells';
import { manaLost, manaUse } from './spellBar';
import { ICON_FIRE, ICON_MANA, ICON_PRAY, ICON_CANOE, ICON_BALLOON, ICON_LAND } from './icons';
import { ICON_AMOVE, ICON_ATTACK, ICON_DISGUISE, ICON_EMBER, ICON_GUARD, ICON_EYE, ICON_HOLD, ICON_MARK, ICON_PATROL, ICON_SHADE, ICON_SHIELD, ICON_SINGER, ICON_SNEAK, ICON_WARRIOR } from './icons';

/** Step 10b: the kinds in a selection (role 0 Kin .. 4 Shade): icon, one, many. */
const KINDS: [string, string, string][] = [
  [ICON_KIN, 'Kin', 'Kin'],
  [ICON_SHIELD, 'Shieldbearer', 'Shieldbearers'],
  [ICON_EMBER, 'Emberthrower', 'Emberthrowers'],
  [ICON_SINGER, 'Truthsinger', 'Truthsingers'],
  [ICON_SHADE, 'Shade', 'Shades'],
];
/** The most a tribe can be (Kin and warriors). */
const TRIBE_CAP = 100;

/**
 * Step 9a, the player's interface: a small top bar (wood, Kin, idle Kin) and, while Kin are selected, a bottom panel
 * (how many, what they are doing, and the order buttons). Quiet edges in dark carved wood and smoked hide, warm text.
 * The bottom-left corner stays free for the minimap. The DOM is only touched when a shown value changes.
 * Step 9b: Kin "23 / 28" (housing), the build bar (the Hut; later buildings greyed), what the first selected
 * Kin is doing, and a settings button.
 */
export interface HudInfo {
  wood: number;
  /** Step 144: baskets of food in the tribe's Storehouses (undefined: a match without food). Step 145: how it is fed
   *  (FED_*), how many eat, how many feed themselves, and the whole minutes the food lasts. */
  food?: { stored: number; stores: number; fed: number; mouths: number; free: number; lasts: number };
  kin: number;
  /** Step 9b: room in the village's Huts. */
  housing: number;
  /** Step 43: the tribe's population limit this match (100 when left out). */
  cap?: number;
  idle: number;
  /** The selected Kin (not warriors), null when nothing of yours is selected. */
  sel: { total: number; chopping: number; carrying: number; moving: number; idle: number; building: number; training: number } | null;
  /** Step 10b: the tribe's warriors ([all, Shieldbearers, Emberthrowers, Truthsingers, Shades]). */
  war: number[];
  /** Step 10b: the selection by kind (role 0 Kin .. 4 Shade), null when nothing is selected; how many Shades. */
  kinds: number[] | null;
  shades: number;
  /** Step 9b: what the first selected Kin is doing. */
  doing: string;
  /** An order button waiting for a click on the ground or a tree (step 10b: or a dummy). */
  mode: 'move' | 'chop' | 'attack' | 'amove' | 'guard' | 'patrol' | 'repair' | 'fire' | 'mark' | null;
  /** Step 9b: the build bar shown without a selection (B), and a Hut plot being placed. */
  build: boolean;
  placing: boolean;
  /** Step 10a: what is being placed (0 a Hut, 4-7 a lodge). */
  placeType: number;
  /** Step 16a: how many of the selection sit in a vessel (the Land button). */
  aboard: number;
  /** Step 17c: the selection's cards (up to CARD_MAX): id, kind (role 0 Kin .. 4 Shade), health 0..1, tribe dye index. */
  cards?: { id: number; role: number; hp: number }[];
  /** Step 17c: idle warriors (not on any order) in the top bar. */
  idleWar?: number;
}

export interface HudHandlers {
  /** Step 102: `all` (Shift): every idle Kin near the middle of the view. */
  idle(all: boolean): void;
  move(): void;
  chop(): void;
  stop(): void;
  life(): void;
  /** Step 9b. */
  hut(): void;
  /** Step 10a: a lodge's button (its rules type 4-7). */
  lodge(type: number): void;
  settings(): void;
  /** Step 10b: the warriors' orders, and a kind's icon (keep only that kind selected). */
  attack(): void;
  amove(): void;
  guard(): void;
  /** Step 102: warriors walk between here and a point. */
  patrol(): void;
  hold(): void;
  disguise(): void;
  sneak(): void;
  /** Step 154: Shades hide and watch from where they stand; mark an enemy. */
  lookout(): void;
  mark(): void;
  narrow(role: number): void;
  /** Step 12a: the selected Kin kneel at the Spirit Circle and pray. */
  pray(): void;
  /** Step 11a: Kin put out and mend a building; Shades set fire to one; Truthsingers chant. */
  repair(): void;
  setFire(): void;
  chant(): void;
  /** Step 16a: a balloon lands, a canoe at the shore lets its people out. */
  land(): void;
  /** Step 17c: a selection card: keep only that one (shift: drop it from the selection). */
  pick(id: number, shift: boolean): void;
  /** Step 17c: the top bar's warriors: all your warriors (idle only: the idle ones). */
  army(idleOnly: boolean): void;
}

/** Step 31: the console tray's tabs (step 35: the Spirit column's tabs: there is no bottom console any more). */
type TrayTab = 'spells' | 'build' | 'sel';

/** Step 17c: the most selection cards shown (the rest as "+N"). */
const CARD_MAX = 30;

/** Step 10a: the build bar's lodges: rules type, name, cost, tip. */
const LODGE_BTNS: [number, string, number, string][] = [
  [4, 'Shieldbearer', 8, 'Shieldbearer lodge: a tall gabled hall; trains Shieldbearers, the front line. 8 wood, 3 x 3 plot.'],
  [5, 'Emberthrower', 10, 'Emberthrower lodge: a stone round house with a chimney; trains Emberthrowers, who hurl fire. 10 wood, 3 x 3 plot.'],
  [6, 'Truthsinger', 10, 'Truthsinger lodge: a painted drum-house; trains Truthsingers, whose chant makes enemies sit. 10 wood, 3 x 3 plot.'],
  [7, 'Shade', 8, 'Shade lodge: a hidden pit-house, dug first; trains Shades, who see furthest, hide on lookout, and steal secrets and set fires in disguise. 8 wood, 3 x 3 plot.'],
  [8, 'Watch Tower', 6, 'Watch Tower: sees 45 m round; right-click it with warriors and one stands on its platform, or with your Spiritcaller and she climbs in (her spells reach half as far again; it soaks the first 3 fireballs; an enemy at the door can pull her out). 6 wood, 2 x 2 plot.'],
  [9, 'Dock', 6, 'Dock: a boat shed and pier, half on the shore and half over the water (the plot snaps to the nearest place that fits). Right-click it with Kin: each makes a canoe for five (4 wood). 6 wood, 2 x 4 plot.'],
  [10, 'Balloon Hut', 8, 'Balloon Hut: right-click it with Kin: each makes a hide balloon for two (3 wood), which flies over land and water. 8 wood, 3 x 3 plot.'],
  [11, 'Storehouse', 8, 'Storehouse: keeps wood and up to 100 baskets of food. Kin carry logs and food to the nearest one, builders fetch wood from it, and idle Kin gather food from fruit and herds within 40 m of it. Build it by a grove, by a herd or in an outpost: anywhere you have explored outside enemy land. With it selected, right-click another one and idle Kin carry goods there. Destroyed, half its goods lie on the ground for anyone. 8 wood, 3 x 3 plot.'],
  [1, 'Campfire', 2, 'Campfire: build as many as you like. A fire with log seats that lights the night and adds a little land round it (evenings are still spent at the first fire). 2 wood, 2 x 2 plot.'],
  [2, 'Spirit Circle', 10, 'Spirit Circle: one at a time (build a new one if yours is lost). Kin pray there, your Spiritcaller comes back there, and it brings a large area of land round where it stands. 10 wood, 3 x 3 plot.'],
];

const BUTTONS: [Exclude<keyof HudHandlers, 'lodge' | 'narrow' | 'pick' | 'army' | 'idle'>, string, string, string, string][] = [
  ['move', 'Move', 'M', ICON_MOVE, 'Move: then click the ground (or right-click it). Shift queues the order. Warriors end in a block, shields in front.'],
  ['chop', 'Chop', 'C', ICON_CHOP, 'Chop: then click a tree (or right-click it). They carry the logs to the woodpile.'],
  ['attack', 'Attack', 'F', ICON_ATTACK, 'Attack: then click an enemy, an enemy building or a dummy (or right-click it). Each strikes in its own way, at its own reach; Kin fight with their fists.'],
  ['amove', 'Attack-move', 'G', ICON_AMOVE, 'Attack-move: then click the ground. They march there and strike whatever they meet on the way.'],
  ['stop', 'Stop', 'H', ICON_STOP, 'Stop: they stand where they are and forget their orders.'],
  ['guard', 'Guard', 'T', ICON_GUARD, 'Guard: then click a spot. They stay within 8 m of it, strike what comes near, and return. Click your Spiritcaller instead and they go wherever she goes.'],
  ['patrol', 'Patrol', 'X', ICON_PATROL, 'Patrol: then click a spot. They walk there and back, over and over, and fight what they meet.'],
  ['hold', 'Stand ground', 'Z', ICON_HOLD, 'Stand ground: they never take a step by themselves, and strike only what is in reach.'],
  ['disguise', 'Disguise', 'V', ICON_DISGUISE, "Disguise: Shades put on another tribe's look (each press the next tribe, then their own again). Shift+V takes it off. In disguise, right-click an enemy lodge, Storehouse, woodpile or Spirit Circle to steal its secrets."],
  ['sneak', 'Sneak', 'N', ICON_SNEAK, 'Sneak: Shades go slowly, bent low (1.8 m/s). Press again to walk.'],
  ['lookout', 'Lookout', 'U', ICON_EYE, 'Lookout: Shades crouch where they stand. After 3 s still they are hidden and see 50 m (35 m otherwise). Enemies notice them within 8 m; enemy Shades and anyone up on a Watch Tower from further. With Shift: after their other orders.'],
  ['mark', 'Mark', 'Y', ICON_MARK, 'Mark: then click an enemy. It and those of its tribe close by stay on your map for a minute, wherever they go. A Shade keeps one mark at a time. (Right-click does it too, in disguise or on Lookout.)'],
  ['repair', 'Repair', 'R', ICON_BUILD, 'Repair: then click one of your buildings. A burning one: they beat the fire out (two put it out), then mend it with wood (1 log a 100 health).'],
  ['setFire', 'Set fire', 'B', ICON_FIRE, 'Set fire: then click an enemy building. The Shade kneels for 6 s and lights it; the disguise is gone after.'],
  ['chant', 'Chant', 'K', ICON_SINGER, 'Chant: Truthsingers sing where they stand. Enemies within 7 m sit and listen, and join you after 8 s (Kin) or 14 s (warriors). Hurting or moving the singer breaks it.'],
  ['pray', 'Pray', 'P', ICON_PRAY, 'Pray: they kneel at the Spirit Circle until given another order. Praying counts as work: nearly four times the mana of an idle Kin.'],
  ['land', 'Land / get out', 'L', ICON_LAND, 'Land / get out: a balloon comes down and everyone in it steps out; a canoe at the shore lets everyone out. (Right-click land with a canoe selected: it goes ashore and they walk there.)'],
  ['life', 'Village life', 'L', ICON_LIFE, 'Village life: they go home to the village (a carried log is put down).'],
];
/** Step 10b: which buttons need Kin, warriors or Shades in the selection. */
const NEEDS: Record<string, 'kin' | 'war' | 'shade' | 'singer' | 'aboard'> = { land: 'aboard', chop: 'kin', life: 'kin', pray: 'kin', repair: 'kin', amove: 'war', guard: 'war', patrol: 'war', hold: 'war', disguise: 'shade', sneak: 'shade', lookout: 'shade', mark: 'shade', setFire: 'shade', chant: 'singer' };

/** Step 9b: the build bar: the Hut, and the buildings still to come (greyed). Step 10a: the lodges are in. */
const LATER: [string, string][] = [
  ['Shrine', ICON_SHRINE],
];

type HudFood = NonNullable<HudInfo['food']>;
/** Step 145: the food runs out within FOOD_LOW_MIN minutes. */
export const FOOD_LOW_MIN = 2;
export const foodLow = (f: HudFood): boolean => f.fed !== FED_HUNGRY && f.mouths > 0 && f.lasts < FOOD_LOW_MIN;
/** Step 145: the food in the top bar: baskets, then how the tribe is fed or how long it lasts. */
export function foodText(f: HudFood): string {
  const more = f.fed === FED_HUNGRY ? 'hungry' : foodLow(f) ? (f.stored ? `${f.lasts || '&lt; 1'} min left` : 'none left') : f.fed === FED_WELL ? 'well fed' : '';
  return `${f.stored}${more ? `<em> ${more}</em>` : ''}`;
}
/** Step 145: what food does, how things stand, and what to do about it. */
export function foodTip(f: HudFood): string {
  const how = f.fed === FED_HUNGRY ? `Your tribe is hungry: births ${100 - FOOD.birthPct[0]}% slower, mana ${100 - FOOD.manaPct[0]}% lower, until there is food again.`
    : f.fed === FED_WELL ? `Well fed: births ${FOOD.birthPct[2] - 100}% faster, and everyone eats.`
    : f.mouths ? 'Content.' : `Content: your first ${f.free} people feed themselves.`;
  const eat = f.mouths ? ` ${f.mouths} eat ${Math.max(1, Math.round((f.mouths * 600) / FOOD.basketTicks))} baskets a minute${f.stored ? `; it lasts ${f.lasts || 'less than 1'} min` : ''}.` : '';
  const next = !f.stores ? ' Build a Storehouse by fruit you have found (the baskets on the map), and Kin fill it.'
    : f.fed === FED_WELL ? '' : ` Store 1 basket for every 2 people to be well fed (births ${FOOD.birthPct[2] - 100}% faster).`;
  return `Food: ${f.stored}${f.stores ? ` of ${f.stores * FOOD.storeMax}` : ''} baskets. ${how}${eat}${next}`;
}

export class Hud {
  readonly root: HTMLElement;
  private readonly top: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly woodEl: HTMLElement;
  private readonly foodEl: HTMLElement;
  private readonly foodBox: HTMLElement;
  private readonly kinEl: HTMLElement;
  private readonly idleEl: HTMLElement;
  private readonly idleBox: HTMLElement;
  /** Step 12a: mana made a minute, where it comes from on hover. */
  private readonly manaBox: HTMLElement;
  private readonly manaEl: HTMLElement;
  private lastMana = '';
  /** Step 10b: warriors in the top bar, the tribe against its cap, the selection's kinds. */
  private readonly warEl: HTMLElement;
  private readonly warBox: HTMLElement;
  private readonly tribeEl: HTMLElement;
  private readonly kindsEl: HTMLElement;
  private readonly kindEls: HTMLElement[] = [];
  private readonly countEl: HTMLElement;
  private readonly doingEl: HTMLElement;
  private readonly oneEl: HTMLElement;
  private readonly head: HTMLElement;
  private readonly orderRow: HTMLElement;
  private readonly btn = new Map<string, HTMLButtonElement>();
  private readonly hutBtn: HTMLButtonElement;
  private readonly lodgeBtns: [number, HTMLButtonElement][] = [];
  private last = '';
  private lastSel = '';
  /** Step 9b: the bottom panel is hidden while a Hut is selected (its own panel shows). */
  hidden = false;
  /** Step 17c: the bottom console (minimap socket, selection, commands), the cards, the idle warriors. */
  readonly console: HTMLElement;
  private readonly cardsEl: HTMLElement;
  private readonly cardEls: HTMLElement[] = [];
  private readonly moreCards: HTMLElement;
  private readonly idleWarBox: HTMLElement;
  private readonly idleWarEl: HTMLElement;
  private lastCards = '';
  /** Step 31: the spirit slot, the tray (tabs and pages) and the orders' slot. */
  private readonly spiritSlot: HTMLElement;
  /** Step 34: the Spirit column down the left side: her medallion, the mana orb, the Spells / Build tabs. */
  readonly column: HTMLElement;
  private readonly cmdSlot: HTMLElement;
  private readonly spellsPage: HTMLElement;
  private readonly tabBtns = new Map<TrayTab, HTMLButtonElement>();
  private readonly pages = new Map<TrayTab, HTMLElement>();
  /** Step 31: the open tab, the one the player last chose, and what made the last automatic switch. */
  private tab: TrayTab = 'spells';
  private userTab: TrayTab = 'spells';
  private lastAuto = '';
  private casterSel = false;
  private ready = 0;
  private lastBadge = '';

  constructor(h: HudHandlers) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    const stat = (icon: string, tip: string): [HTMLElement, HTMLElement] => {
      const el = document.createElement('div');
      el.className = 'hud-stat';
      el.dataset.tip = tip;
      el.innerHTML = `${icon}<span></span>`;
      return [el, el.querySelector('span') as HTMLElement];
    };
    this.top = document.createElement('div');
    this.top.className = 'hud-top hud-wood';
    let w: HTMLElement, k: HTMLElement;
    [w, this.woodEl] = stat(ICON_WOOD, 'Wood: logs on your woodpile and in your Storehouses');
    [this.foodBox, this.foodEl] = stat(ICON_FOOD, 'Food');
    [k, this.kinEl] = stat(ICON_KIN, "Kin / room in your Huts (full Huts bring new Kin; warriors don't live in Huts)");
    [this.warBox, this.warEl] = stat(ICON_WARRIOR, 'Warriors');
    let tr: HTMLElement;
    [tr, this.tribeEl] = stat(ICON_HUT, `Your tribe: Kin and warriors, out of the most a tribe can be (${TRIBE_CAP})`);
    [this.idleBox, this.idleEl] = stat(ICON_IDLE, 'Idle Kin: each click (or F1 or .) adds one more to your selection. Shift+click selects every idle Kin near where you are looking.');
    this.idleBox.classList.add('hud-click');
    this.idleBox.addEventListener('click', (e) => h.idle(e.shiftKey));
    // Step 17c: warriors click to select the whole army (F2); idle warriors (F3) beside the idle Kin.
    this.warBox.classList.add('hud-click');
    this.warBox.addEventListener('click', () => h.army(false));
    [this.idleWarBox, this.idleWarEl] = stat(ICON_HOLD, 'Idle warriors: click (or ,) to select them; F2 or a click on Warriors selects your whole army');
    this.idleWarBox.classList.add('hud-click');
    this.idleWarBox.addEventListener('click', () => h.army(true));
    [this.manaBox, this.manaEl] = stat(ICON_MANA, 'Mana');
    this.manaBox.classList.add('hud-mana');
    const gear = document.createElement('div');
    gear.className = 'hud-stat hud-click hud-gear';
    gear.dataset.tip = 'Settings (Esc)';
    gear.innerHTML = ICON_SETTINGS;
    gear.addEventListener('click', () => h.settings());
    this.top.append(w, this.foodBox, k, this.warBox, tr, this.manaBox, this.idleBox, this.idleWarBox, gear);
    this.panel = document.createElement('div');
    this.panel.className = 'hud-panel hud-wood';
    this.panel.style.display = 'none';
    const body = document.createElement('div');
    body.className = 'hud-body';
    this.head = document.createElement('div');
    this.head.className = 'hud-head';
    this.countEl = document.createElement('div');
    this.countEl.className = 'hud-count';
    this.doingEl = document.createElement('div');
    this.doingEl.className = 'hud-doing';
    this.oneEl = document.createElement('div');
    this.oneEl.className = 'hud-one';
    this.head.append(this.countEl, this.doingEl);
    // Step 10b: a mixed selection's kinds, with counts: click one to keep only that kind.
    this.kindsEl = document.createElement('div');
    this.kindsEl.className = 'hud-kinds';
    KINDS.forEach(([icon, , many], role) => {
      const el = document.createElement('div');
      el.className = 'hud-kind';
      el.dataset.tip = `${many}: click to select only these`;
      el.innerHTML = `${icon}<span></span>`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        h.narrow(role);
      });
      this.kindEls.push(el);
      this.kindsEl.append(el);
    });
    this.orderRow = document.createElement('div');
    this.orderRow.className = 'hud-buttons';
    for (const [key, label, hot, icon, tip] of BUTTONS) {
      const b = document.createElement('button');
      b.className = 'hud-btn hud-tile';
      b.dataset.tip = `${label} (${hot}). ${tip}`;
      b.innerHTML = `${icon}<span class="hud-label">${label}</span><kbd>${hot}</kbd>`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        h[key]();
      });
      this.btn.set(key, b);
      this.orderRow.append(b);
    }
    // Step 9b: the build bar.
    const buildRow = document.createElement('div');
    buildRow.className = 'hud-buttons hud-build';
    const tag = document.createElement('span');
    tag.className = 'hud-tag';
    tag.innerHTML = `${ICON_BUILD}<kbd>B</kbd>`;
    tag.dataset.tip = 'Build (B)';
    this.hutBtn = document.createElement('button');
    this.hutBtn.className = 'hud-btn hud-tile';
    this.hutBtn.dataset.tip = 'Hut (B), 5 wood: houses 4 Kin, grows to 7 and 10. Click a plot, R / wheel turns it, Shift places more (the same Kin build them one after another).';
    this.hutBtn.innerHTML = `${ICON_HUT}<span class="hud-label">Hut</span><span class="hud-cost">${ICON_WOOD}5</span><kbd>B</kbd>`;
    this.hutBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      h.hut();
    });
    buildRow.append(tag, this.hutBtn);
    for (const [type, name, cost, tip] of LODGE_BTNS) {
      const b = document.createElement('button');
      b.className = 'hud-btn hud-tile';
      b.dataset.tip = tip;
      b.dataset.lodge = String(type);
      // Step 17c: each lodge's tile shows the mark of the warrior it trains.
      const mark = type === 8 ? ICON_LOOKOUT : type === 9 ? ICON_CANOE : type === 10 ? ICON_BALLOON : type === 11 ? ICON_STORE : type === 1 ? ICON_FIRE : type === 2 ? ICON_PRAY : KINDS[type - 3]?.[0] ?? ICON_LODGE;
      b.innerHTML = `${mark}<span class="hud-label">${name}</span><span class="hud-cost">${ICON_WOOD}${cost}</span>`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        h.lodge(type);
      });
      this.lodgeBtns.push([type, b]);
      buildRow.append(b);
    }
    void LATER;
    // Step 17c: the selection's cards: each person's mark and health; click keeps only it, Shift+click drops it.
    this.cardsEl = document.createElement('div');
    this.cardsEl.className = 'hud-cards';
    for (let n = 0; n < CARD_MAX; n++) {
      const c = document.createElement('div');
      c.className = 'hud-card';
      c.innerHTML = '<b></b><i><u></u></i>';
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(c.dataset.id);
        if (id >= 0) h.pick(id, e.shiftKey);
      });
      this.cardEls.push(c);
      this.cardsEl.append(c);
    }
    this.moreCards = document.createElement('div');
    this.moreCards.className = 'hud-more';
    this.cardsEl.append(this.moreCards);
    body.append(this.head, this.kindsEl, this.oneEl, this.cardsEl);
    this.panel.append(body);
    // Step 17c: the bottom console: a carved band with the minimap's socket (left), the selection (middle) and the
    // command grid (right: the orders of what is selected, and the build tiles).
    // Step 35 (Elliott): no bottom console at all: the minimap sits on the screen at the top right and the column
    // runs the full height of the left side, with a third tab, Selected (the selection and its orders).
    // Step 31: the Spirit console. Step 34 (Elliott): the spells move to a stone column down the left side: her
    // medallion at the top, the mana orb under it, then the Spells / Build tabs and their slabs, the mana flowing down
    // into them. The bottom console keeps the minimap, the selection (middle) and its orders (right).
    this.console = document.createElement('div');
    this.console.className = 'hud-console hud-wood';
    const mapSlot = document.createElement('div');
    mapSlot.className = 'hud-mapslot';
    this.column = document.createElement('div');
    this.column.className = 'spirit-column';
    this.spiritSlot = document.createElement('div');
    this.spiritSlot.className = 'hud-spiritslot';
    const selSlot = document.createElement('div');
    selSlot.className = 'hud-selslot';
    const cmdSlot = document.createElement('div');
    cmdSlot.className = 'hud-cmdslot';
    this.cmdSlot = cmdSlot;
    this.orderRow.classList.add('hud-grid');
    buildRow.classList.add('hud-grid');
    const tabs = document.createElement('div');
    tabs.className = 'tray-tabs';
    const tab = (key: TrayTab, label: string, tip: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'tray-tab';
      b.innerHTML = `<span>${label}</span><b class="tray-badge"></b>`;
      b.dataset.tip = tip;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.tab = key;
        this.userTab = key;
        this.showTab();
      });
      tabs.append(b);
      this.tabBtns.set(key, b);
      return b;
    };
    tab('spells', 'Spells', 'Spells: her mana and the spells it charges');
    tab('build', 'Build', 'Build (B): Huts, lodges and the rest');
    tab('sel', 'Units', 'What you have selected, their orders and what they are doing');
    this.spellsPage = document.createElement('div');
    this.spellsPage.className = 'tray-page tray-spells';
    this.pages.set('spells', this.spellsPage);
    const buildPage = document.createElement('div');
    buildPage.className = 'tray-page tray-build';
    buildPage.append(buildRow);
    this.pages.set('build', buildPage);
    const selPage = document.createElement('div');
    selPage.className = 'tray-page tray-sel';
    selPage.append(this.panel, cmdSlot);
    this.pages.set('sel', selPage);
    this.column.append(this.spiritSlot, tabs, this.spellsPage, buildPage, selPage);
    cmdSlot.append(this.orderRow);
    this.console.append(mapSlot, selSlot);
    this.showTab();
    // Clicks on the interface never reach the land below.
    for (const el of [this.top, this.console, this.column]) for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) el.addEventListener(t, (e) => e.stopPropagation());
    this.root.append(this.top, this.column);
    document.body.appendChild(this.root);
  }

  /** Step 135: mana in the top bar: what the tribe makes a minute; on hover, who makes it and where it goes. */
  setMana(T: TribeMagic): void {
    const f = T.from;
    const key = `${T.income}|${T.charging}|${T.training}|${T.start}|${Object.values(f).join(',')}`;
    if (key === this.lastMana) return;
    this.lastMana = key;
    this.manaEl.innerHTML = `${Math.round(T.income / 1000)}<em> /min</em>`;
    this.manaBox.classList.toggle('mana-lost', manaLost(T));
    const parts: string[] = [];
    const part = (n: number, each: number, what: string): void => {
      if (n) parts.push(`${Math.round((n * each) / 1000)} from ${what}`);
    };
    part(f.caller, MANA.callerMilli, 'your Spiritcaller');
    part(f.working, MANA.busyMilli, `${f.working} Kin working`);
    part(f.resting, MANA.busyMilli, `${f.resting} resting in Huts`);
    part(f.idle, MANA.idleMilli, `${f.idle} idle Kin`);
    part(f.warMoving, MANA.warMoveMilli, `${f.warMoving} warriors moving`);
    part(f.warIdle, MANA.idleMilli, `${f.warIdle} warriors standing`);
    this.manaBox.dataset.tip = `Mana a minute: ${parts.join(', ') || 'none'}. A Kin working or resting makes nearly four times as much as an idle one. ${manaUse(T)}.`;
  }

  /** Step 17c: the selection cards (only when more than one is selected; one shows only what they are doing). */
  private cards(list: { id: number; role: number; hp: number }[]): void {
    const key = list.length > 1 ? list.map((c) => `${c.id}:${c.role}:${Math.round(c.hp * 20)}`).join(',') : '';
    if (key === this.lastCards) return;
    this.lastCards = key;
    this.cardsEl.style.display = list.length > 1 ? '' : 'none';
    const n = list.length > 1 ? Math.min(CARD_MAX, list.length) : 0;
    this.cardEls.forEach((el, k) => {
      if (k >= n) {
        el.style.display = 'none';
        el.dataset.id = '-1';
        return;
      }
      const c = list[k];
      el.style.display = '';
      if (el.dataset.id !== String(c.id) || el.dataset.role !== String(c.role)) {
        el.dataset.id = String(c.id);
        el.dataset.role = String(c.role);
        (el.querySelector('b') as HTMLElement).innerHTML = KINDS[c.role]?.[0] ?? ICON_KIN;
        el.dataset.tip = `${KINDS[c.role]?.[1] ?? 'Kin'}: click to select only this one, Shift+click to drop it`;
      }
      const u = el.querySelector('u') as HTMLElement;
      u.style.width = `${Math.round(Math.max(0, Math.min(1, c.hp)) * 100)}%`;
      u.className = c.hp > 0.6 ? '' : c.hp > 0.3 ? 'mid' : 'low';
    });
    this.moreCards.style.display = list.length > CARD_MAX ? '' : 'none';
    this.moreCards.textContent = `+${list.length - CARD_MAX}`;
  }

  /** Step 31: the Spirit console's parts (the spirit slot's content, the Spells page and its hover card). */
  mountSpells(spirit: HTMLElement, tray: HTMLElement, trails?: HTMLElement): void {
    this.spiritSlot.append(spirit);
    this.spellsPage.append(tray);
    // Step 33: the magic trails lie over the column (step 34: they flow down from the orb into the slabs).
    if (trails) this.column.append(trails);
  }

  /** Step 31: per frame from the spells: ready charges (the Spells badge) and whether she alone is selected. */
  setSpells(ready: number, casterSelected: boolean): void {
    this.ready = ready;
    this.casterSel = casterSelected;
  }

  /**
   * Step 31: the smart tabs. Placing a building (or B) opens Build; selecting her alone opens Spells; otherwise the
   * column goes back to the tab the player last chose (step 34: the selection is always in the bottom console).
   */
  private smartTab(why: string, selected: number): void {
    if (why !== this.lastAuto) {
      this.lastAuto = why;
      this.tab = why === 'build' ? 'build' : why === 'sel' ? 'sel' : why === 'caster' ? 'spells' : this.userTab === 'sel' ? 'spells' : this.userTab;
      this.showTab();
    }
    const bk = `${this.ready}|${selected}`;
    if (bk === this.lastBadge) return;
    this.lastBadge = bk;
    const sb = this.tabBtns.get('spells')!.querySelector('b') as HTMLElement;
    sb.textContent = this.ready ? String(this.ready) : '';
    sb.style.display = this.ready ? '' : 'none';
    const sel = this.tabBtns.get('sel')!;
    (sel.querySelector('b') as HTMLElement).textContent = selected ? String(selected) : '';
    sel.classList.toggle('tray-off', !selected);
    if (!selected && this.tab === 'sel') {
      this.tab = this.userTab === 'sel' ? 'spells' : this.userTab;
      this.showTab();
    }
  }

  private showTab(): void {
    for (const [k, b] of this.tabBtns) b.classList.toggle('on', k === this.tab);
    for (const [k, p] of this.pages) p.style.display = k === this.tab ? '' : 'none';
  }

  update(i: HudInfo): void {
    const key = `${i.wood}|${i.food?.stored}|${i.food?.stores}|${i.food?.fed}|${i.food?.mouths}|${i.food?.lasts}|${i.kin}|${i.housing}|${i.cap ?? TRIBE_CAP}|${i.idle}|${i.mode}|${i.placing}|${i.placeType}|${i.war.join(',')}|${i.idleWar ?? 0}`;
    if (key !== this.last) {
      this.last = key;
      this.woodEl.textContent = String(i.wood);
      this.foodBox.style.display = i.food ? '' : 'none';
      if (i.food) {
        this.foodEl.innerHTML = foodText(i.food);
        this.foodBox.classList.toggle('food-low', foodLow(i.food));
        this.foodBox.classList.toggle('food-out', i.food.fed === FED_HUNGRY);
        this.foodBox.classList.toggle('food-well', i.food.fed === FED_WELL);
        this.foodBox.classList.toggle('hud-none', i.food.stores === 0 && i.food.mouths === 0);
        this.foodBox.dataset.tip = foodTip(i.food);
      }
      this.kinEl.innerHTML = `${i.kin}<em> / ${i.housing}</em>`;
      this.idleEl.textContent = `${i.idle} idle`;
      this.idleBox.classList.toggle('hud-none', i.idle === 0);
      this.idleWarEl.textContent = `${i.idleWar ?? 0} idle`;
      this.idleWarBox.classList.toggle('hud-none', !i.idleWar);
      this.btn.get('move')!.classList.toggle('hud-on', i.mode === 'move');
      this.btn.get('chop')!.classList.toggle('hud-on', i.mode === 'chop');
      for (const m of ['attack', 'amove', 'guard', 'repair'] as const) this.btn.get(m)!.classList.toggle('hud-on', i.mode === m);
      this.btn.get('setFire')!.classList.toggle('hud-on', i.mode === 'fire');
      this.btn.get('mark')!.classList.toggle('hud-on', i.mode === 'mark');
      this.warEl.textContent = String(i.war[0]);
      this.warBox.classList.toggle('hud-none', i.war[0] === 0);
      this.warBox.dataset.tip = `Warriors: ${[1, 2, 3, 4].map((r) => `${i.war[r]} ${i.war[r] === 1 ? KINDS[r][1] : KINDS[r][2]}`).join(' · ')}`;
      this.tribeEl.innerHTML = `${i.kin + i.war[0]}<em> / ${i.cap ?? TRIBE_CAP}</em>`;
      (this.tribeEl.parentElement as HTMLElement).dataset.tip = `Your tribe: Kin and warriors, out of the most a tribe can be (${i.cap ?? TRIBE_CAP})`;
      this.hutBtn.classList.toggle('hud-on', i.placing && i.placeType === 0);
      for (const [t, b] of this.lodgeBtns) b.classList.toggle('hud-on', i.placing && i.placeType === t);
    }
    const s = i.kinds ? i.sel : null;
    const kinds = i.kinds;
    this.cards(i.cards ?? []);
    this.smartTab(i.placing || i.build ? 'build' : s ? 'sel' : this.casterSel ? 'caster' : 'none', s ? s.total : 0);
    const sk = s && kinds ? `${i.aboard}|${s.total}|${s.chopping}|${s.carrying}|${s.moving}|${s.idle}|${s.building}|${s.training}|${kinds.join(',')}|${i.doing}|${this.hidden}` : `${i.build}|${this.hidden}`;
    if (sk === this.lastSel) return;
    this.lastSel = sk;
    // Step 17c: the middle shows the selection (or nothing: a selected building's own panel sits there); the
    // command grid the orders of the selection, and the build tiles with nothing of yours selected or Kin in it.
    // Step 31: the tray's Selected tab holds the selection; the right slot only the orders (gone with nothing
    // selected, so the tray takes the room). A selected building's own panel sits over the tray.
    const show = !this.hidden && !!s;
    this.panel.style.display = show ? '' : 'none';
    this.orderRow.style.display = show ? '' : 'none';
    this.cmdSlot.style.display = show ? '' : 'none';
    if (!show) return;
    this.head.style.display = s ? '' : 'none';
    this.oneEl.style.display = s ? '' : 'none';
    this.kindsEl.style.display = 'none';
    if (!s || !kinds) return;
    // Step 10b: one kind: "5 Kin", "3 Shieldbearers"; mixed: how many, and the kinds' icons.
    const nKinds = kinds.filter((n) => n > 0).length;
    const all = kinds.reduce((a, b) => a + b, 0);
    const only = kinds.findIndex((n) => n > 0);
    this.countEl.textContent = nKinds === 1 ? `${all} ${all === 1 ? KINDS[only][1] : KINDS[only][2]}` : `${all} selected`;
    this.kindsEl.style.display = nKinds > 1 ? '' : 'none';
    this.kindEls.forEach((el, r) => {
      el.style.display = kinds[r] ? '' : 'none';
      (el.querySelector('span') as HTMLElement).textContent = String(kinds[r]);
    });
    const war = all - kinds[0];
    for (const [key] of BUTTONS) {
      const need = NEEDS[key];
      const on = !need || (need === 'aboard' ? i.aboard > 0 : need === 'kin' ? kinds[0] > 0 : need === 'war' ? war > 0 : need === 'singer' ? kinds[3] > 0 : i.shades > 0);
      this.btn.get(key)!.style.display = on ? '' : 'none';
    }
    const parts: string[] = [];
    if (s.training) parts.push(`${s.training} training`);
    if (s.building) parts.push(`${s.building} building`);
    if (s.chopping) parts.push(`${s.chopping} chopping`);
    if (s.carrying) parts.push(`${s.carrying} carrying`);
    if (s.moving) parts.push(`${s.moving} moving`);
    if (s.idle) parts.push(`${s.idle} idle`);
    if (war && kinds[0]) parts.push(`${war} ${war === 1 ? 'warrior' : 'warriors'}`);
    this.doingEl.textContent = parts.join(' · ');
    this.oneEl.textContent = i.doing;
  }
}
