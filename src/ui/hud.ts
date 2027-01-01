/**
 * The left panel. Step 9a began the player's interface; step 34 moved the spells to a column down the left side; step
 * 190 (Elliott approved the look on 2026-12-27) made it carved wood and hide with two tabs: Spells and Build. Units are
 * chosen with the banners (banners.ts), orders are given with the mouse and the keys, and buildings speak for
 * themselves in the world (marks.ts). The DOM is only touched when a shown value changes.
 */
import { isLodge } from '../sim/buildings';
import { glossHtml, named, OUR_NAMES } from './names';
import { ic, ICON_BALLOON, ICON_CANOE, ICON_EMBER, ICON_FIRE, ICON_HUT, ICON_LOOKOUT, ICON_PRAY, ICON_SHADE, ICON_SHIELD, ICON_SINGER, ICON_STORE, ICON_WOOD } from './icons';
import { sideCard } from './sideCard';

export interface HudInfo {
  /** Logs in the tribe's Storehouses. */
  wood: number;
  /** The Build tab called for (B), a plot being placed, and of what (its rules type; 0 a Hut). */
  build: boolean;
  placing: boolean;
  placeType: number;
  /** Step 254: the stone that glows, as the next step of a new settlement (its rules type; -1 none). */
  hint: number;
  /** Step 296: what the hint for new players speaks of: a building's stone (-1 none), or the spells. */
  lead: number;
  leadSpell: boolean;
}

export interface HudHandlers {
  hut(): void;
  /** Any other building (its rules type). */
  lodge(type: number): void;
}

type TrayTab = 'spells' | 'build';

/** What can be built: rules type, name, wood, what it is for, its icon. */
const BUILDS: [number, string, number, string, string][] = [
  [0, 'Hut', 5, 'Hut: a home for 6 people of any kind. It goes in the lit regions of your Storehouses; each Storehouse allows 4 Huts, and those linked with each other share them. Your Kin make full homes bigger by themselves when there is Wood to spare: 9 people, then 12. R or the wheel turns the plot, Shift places more. 5 wood.', ICON_HUT],
  [11, 'Storehouse', 8, 'Storehouse: stands only on a Food Source (the light shows where) and is home to 6 Kin who work it, wood store and lookout in one. Each allows 4 more Huts. It links by itself with your Storehouses on the Food Sources next to it: a trader walks between them, and each route gives both one more place. Or click the Food Source itself. 8 wood.', ICON_STORE],
  [4, 'Shieldbearer', 8, 'Shieldbearer lodge: a tall gabled hall; trains Shieldbearers, the front line. 8 wood, 3 x 3 plot.', ICON_SHIELD],
  [5, 'Emberthrower', 10, 'Emberthrower lodge: a stone round house with a chimney; trains Emberthrowers, who hurl fire. 10 wood, 3 x 3 plot.', ICON_EMBER],
  [6, 'Truthsinger', 10, 'Truthsinger lodge: a painted drum-house; trains Truthsingers, whose chant makes enemies sit. 10 wood, 3 x 3 plot.', ICON_SINGER],
  [7, 'Shade', 8, 'Shade lodge: a hidden pit-house, dug first; trains Shades, who see furthest, hide on lookout, and steal secrets and set fires in disguise. 8 wood, 3 x 3 plot.', ICON_SHADE],
  [8, 'Watch Tower', 6, 'Watch Tower: sees 45 m round; click it to call someone up to keep watch, or right-click it with warriors and one goes up, or with your Spiritcaller and she climbs in (her spells reach half as far again; it soaks the first 3 fireballs; an enemy at the door can pull her out). 6 wood, 2 x 2 plot.', ICON_LOOKOUT],
  [9, 'Dock', 6, 'Dock: a boat shed and pier, half on the shore and half over the water (the plot snaps to the nearest place that fits). Click it once built to make canoes for five (4 wood each). 6 wood, 2 x 4 plot.', ICON_CANOE],
  [10, 'Balloon Hut', 8, 'Balloon Hut: click it once built to make hide balloons for two (3 wood each), which fly over land and water. 8 wood, 3 x 3 plot.', ICON_BALLOON],
  [1, 'Campfire', 2, 'Campfire: one for each region of yours. It lights every home and building there: they see further at night, and each lit home gives a little mana. Right-click it with any unit but Kin: up to 8 rest there, sitting or dancing, and give a little mana too. 2 wood, 2 x 2 plot.', ICON_FIRE],
  [2, 'Spirit Circle', 10, 'Spirit Circle: one at a time (build a new one if yours is lost). Kin pray there by themselves and make your mana, your Spiritcaller comes back there, and it brings a large area of land round where it stands. 10 wood, 3 x 3 plot.', ICON_PRAY],
];

/** A lodge's stone bears its unit's name in English, and the lodge's own in our language. */
const full = (type: number, name: string): string => (OUR_NAMES && isLodge(type) ? `${name} lodge` : name);

export class Hud {
  readonly root = document.createElement('div');
  readonly column = document.createElement('aside');
  private readonly body = document.createElement('div');
  private readonly tabs = new Map<TrayTab, HTMLButtonElement>();
  private readonly pages = new Map<TrayTab, HTMLElement>();
  private readonly badge = document.createElement('b');
  private readonly woodEl: HTMLElement;
  private readonly slabs: [number, HTMLElement][] = [];
  private tab: TrayTab = 'spells';
  /** The tab the player last chose, and what made the last switch by itself. */
  private userTab: TrayTab = 'spells';
  private lastAuto = '';
  private casterSel = false;
  private ready = 0;
  private last = '';

  constructor(h: HudHandlers) {
    this.root.className = 'hud-root';
    this.column.className = 'lk left-panel';
    this.body.className = 'left-body hide';
    const post = document.createElement('div');
    post.className = 'left-post carved';
    this.column.append(this.body, post);
    const belt = document.createElement('div');
    belt.className = 'belt';
    const row = document.createElement('div');
    row.className = 'left-tabs';
    for (const [key, name, tip] of [['spells', 'Spells', 'Your Spiritcaller\'s spells, by the mana they take'], ['build', 'Build', 'Everything your Kin can build (B)']] as const) {
      const b = document.createElement('button');
      b.className = 'tab stone sc';
      b.textContent = name;
      b.title = named(tip);
      b.addEventListener('click', () => {
        b.blur();
        this.tab = this.userTab = key;
        this.showTab();
      });
      this.tabs.set(key, b);
      row.append(b);
    }
    this.tabs.get('spells')!.append(this.badge);
    const spells = document.createElement('div');
    spells.className = 'left-page';
    const build = document.createElement('div');
    build.className = 'left-page build-page';
    build.innerHTML = `<div class="build-wood">${ic(ICON_WOOD, 24)}<span>Wood</span><b class="num"></b></div>`;
    this.woodEl = build.querySelector('b')!;
    const grid = document.createElement('div');
    grid.className = 'build-stones';
    for (const [type, name, wood, tip, icon] of BUILDS) {
      const b = document.createElement('button');
      b.className = 'slab stone';
      if (type) b.dataset.lodge = String(type);
      b.innerHTML = `<span class="gl bld">${ic(icon, 46)}${ic(icon, 46)}${ic(icon, 46)}</span><span class="n">${named(full(type, name))}${glossHtml(full(type, name))}</span><span class="cost num">${ic(ICON_WOOD, 16)}${wood}</span>`;
      b.addEventListener('click', () => {
        b.blur();
        if (type) h.lodge(type);
        else h.hut();
      });
      b.addEventListener('pointerenter', () => sideCard.show(this, b, full(type, name), type ? '' : 'B', [[String(wood), 'wood']], tip.replace(/^[^:]+: /, '').replace(/ \d+ wood(, \d x \d plot)?\.$/, '').replace(/^./, (c) => c.toUpperCase())));
      this.slabs.push([type, b]);
      grid.append(b);
    }
    grid.addEventListener('pointerleave', () => sideCard.hide(this));
    build.append(grid);
    this.pages.set('spells', spells);
    this.pages.set('build', build);
    this.body.append(belt, row, spells, build);
    this.showTab();
    // Clicks on the interface never reach the land below.
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.column.addEventListener(t, (e) => e.stopPropagation());
    this.root.append(this.column);
    document.body.append(this.root);
  }

  /** The Spiritcaller's parts: her picture with the mana, and the spell stones. */
  mountSpells(spirit: HTMLElement, stones: HTMLElement): void {
    this.body.prepend(spirit);
    this.pages.get('spells')!.append(stones);
  }

  /** Per frame from the spells: ready charges (the Spells badge) and whether she is selected. */
  setSpells(ready: number, casterSelected: boolean): void {
    this.casterSel = casterSelected;
    if (ready === this.ready) return;
    this.ready = ready;
    this.badge.textContent = ready ? String(ready) : '';
  }

  private showTab(): void {
    for (const [k, b] of this.tabs) b.classList.toggle('on', k === this.tab);
    for (const [k, p] of this.pages) p.style.display = k === this.tab ? '' : 'none';
    if (this.tab !== 'build') sideCard.hide(this);
  }

  update(i: HudInfo): void {
    // Placing a building (or B) opens Build, selecting her opens Spells; else the tab the player last chose.
    const why = i.placing || i.build ? 'build' : this.casterSel ? 'caster' : '';
    if (why !== this.lastAuto) {
      this.lastAuto = why;
      this.tab = why === 'build' ? 'build' : why === 'caster' ? 'spells' : this.userTab;
      this.showTab();
    }
    const key = `${i.wood}|${i.placing}|${i.placeType}|${i.hint}|${i.lead}|${i.leadSpell}|${this.tab}`;
    if (key === this.last) return;
    this.last = key;
    this.woodEl.textContent = String(i.wood);
    BUILDS.forEach(([type, , wood], k) => {
      this.slabs[k][1].classList.toggle('on', i.placing && i.placeType === type);
      this.slabs[k][1].classList.toggle('short', i.wood < wood);
      this.slabs[k][1].classList.toggle('glow', i.hint === type || i.lead === type);
    });
    // (Its page is closed: the tab shines.)
    this.tabs.get('build')!.classList.toggle('glow', i.lead >= 0 && this.tab !== 'build');
    this.tabs.get('spells')!.classList.toggle('glow', i.leadSpell && this.tab !== 'spells');
  }
}
