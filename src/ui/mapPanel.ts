/**
 * Step 194: what hangs under the map at the top right: the tribe's mark and people, the time and weather where the
 * player looks, how full the homes are, and one button that sends idle Kin to every empty bed. Two stones on the map's
 * rim pause the match and open the settings.
 */
import type { DayPart } from '../render/timeOfDay';
import type { SkyState } from '../render/weatherLook';
import { TRIBE_ART } from './banners';
import { ic, ICON_HUT, ICON_LIFE, ICON_SETTINGS } from './icons';

const PART: Record<DayPart, string> = { day: 'Day', dusk: 'Dusk', night: 'Night', dawn: 'Dawn' };
/** Step 100: the weather there. */
const SKY: Record<SkyState, string> = { clear: 'clear', gathering: 'clouding over', overcast: 'overcast', clearing: 'clearing', rain: 'rain', snow: 'snow', sand: 'blowing sand', wind: 'strong wind', drizzle: 'drizzle', ash: 'falling ash', leaves: 'wind and rain', peaks: 'cold wind', storm: 'thunderstorm' };

/** "Day, 12:30, clear" (quarter hours; no sky: the match has no weather). */
export function dayText(part: DayPart, hour: number, sky: SkyState | null): string {
  const q = Math.floor(hour * 4) % 96;
  return `${PART[part]}, ${Math.floor(q / 4)}:${String((q % 4) * 15).padStart(2, '0')}${sky ? `, ${SKY[sky]}` : ''}`;
}

export interface MapPanelInfo {
  tribe: number;
  people: number;
  most: number;
  kin: number;
  homes: number;
  state: 'room' | 'nearly' | 'full' | 'most';
  empty: number;
  /** How many idle Kin could fill them now. */
  fillers: number;
  /** A word on food when it is short ('' none). */
  food: string;
  hungry: boolean;
}

export class MapPanel {
  readonly el = document.createElement('div');
  readonly pauseBtn = document.createElement('button');
  private readonly mark: HTMLImageElement;
  private readonly q: (c: string) => HTMLElement;
  private last = '';
  private day = '';
  private note = '';

  constructor(h: { fill(): void; settings(): void; pause(): void }) {
    this.el.className = 'lk map-panel';
    this.el.innerHTML = `<div class="map-ring pf carved"></div><div class="hide map-hang"><div class="belt"></div><div class="map-body">
      <div class="map-tribe"><img alt="" draggable="false"><div><span class="num map-n"></span> <span class="map-of"></span><br><span class="map-day"></span></div></div>
      <div class="map-note"></div><div class="map-food"></div>
      <div class="map-homes" title="Homes: the Kin living in Huts, and the room for them. Warriors need no home. When every home is taken, births stop: build a Hut or let one grow.">
        <div class="map-row">${ic(ICON_HUT, 23)}<span class="num map-h"></span><span class="map-of map-hw"></span></div><div class="groove"><i></i></div></div>
      <button class="stone fb map-fill" title="Sends idle Kin to every empty bed. The more beds are filled, the faster new Kin are born.">${ic(ICON_LIFE, 22)}<span></span></button><div class="map-full">Every bed is filled</div>
    </div></div>`;
    this.q = (c) => this.el.querySelector(c) as HTMLElement;
    this.mark = this.q('img') as HTMLImageElement;
    this.pauseBtn.className = 'stone rb map-pause';
    this.pauseBtn.innerHTML = '<svg width="14" height="15" viewBox="0 0 13 14" aria-hidden="true"><path d="M1 0h4v14H1zM8 0h4v14H8z" fill="#f1dfb8"/></svg><b></b>';
    this.pauseBtn.title = 'Pause (F10)';
    const gear = document.createElement('button');
    gear.className = 'stone rb map-gear';
    gear.innerHTML = ic(ICON_SETTINGS, 23);
    gear.title = 'Settings (Esc)';
    this.el.append(this.pauseBtn, gear);
    const press = (e: HTMLElement, fn: () => void): void => e.addEventListener('click', () => {
      e.blur();
      fn();
    });
    press(this.pauseBtn, h.pause);
    press(gear, h.settings);
    press(this.q('.map-fill'), h.fill);
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(this.el);
  }

  setDay(text: string): void {
    if (text !== this.day) this.q('.map-day').textContent = this.day = text;
  }

  /** The match clock (on hover), the speed when it is not 1, and a line that matters now (her return). */
  setMatch(clock: string, speed: number, note: string): void {
    this.q('.map-day').title = `Match time ${clock}`;
    const b = this.pauseBtn.querySelector('b')!, s = speed === 1 ? '' : `${speed}×`;
    if (b.textContent !== s) b.textContent = s;
    if (note !== this.note) this.q('.map-note').textContent = this.note = note;
  }

  update(i: MapPanelInfo): void {
    const key = JSON.stringify(i);
    if (key === this.last) return;
    this.last = key;
    const src = `${import.meta.env.BASE_URL}ui/look/${TRIBE_ART[i.tribe & 3]}_mark.webp`;
    if (this.mark.getAttribute('src') !== src) this.mark.src = src;
    this.q('.map-n').textContent = String(i.people);
    this.q('.map-tribe .map-of').textContent = `of ${i.most} people`;
    this.q('.map-h').textContent = `${i.kin} of ${i.homes}`;
    this.q('.map-hw').textContent = i.state === 'full' ? 'homes, births stopped' : 'homes taken';
    this.q('.map-homes').dataset.state = i.state;
    this.q('.groove i').style.width = `${Math.min(100, Math.round((i.kin * 100) / Math.max(1, i.homes)))}%`;
    const fill = this.q('.map-fill') as HTMLButtonElement;
    fill.style.display = i.empty ? '' : 'none';
    fill.disabled = !i.fillers;
    fill.querySelector('span')!.textContent = `Fill Huts: ${i.empty} empty ${i.empty === 1 ? 'bed' : 'beds'}`;
    this.q('.map-full').style.display = i.homes && !i.empty ? '' : 'none';
    const f = this.q('.map-food');
    f.textContent = i.food;
    f.classList.toggle('bad', i.hungry);
  }
}
