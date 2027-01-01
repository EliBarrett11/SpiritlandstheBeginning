/**
 * Step 194: what hangs under the map at the top right: the tribe's mark and people, the time and weather where the
 * player looks, and how full the homes are. Two stones on the map's rim pause the match and open the settings.
 */
import { named, namedHtml } from './names';
import type { DayPart } from '../render/timeOfDay';
import type { SkyState } from '../render/weatherLook';
import { TRIBE_ART } from './banners';
import { ic, ICON_HUT, ICON_SETTINGS, ICON_WOOD } from './icons';

const PART: Record<DayPart, string> = { day: 'Day', dusk: 'Dusk', night: 'Night', dawn: 'Dawn' };
/** Step 100: the weather there. */
const SKY: Record<SkyState, string> = { clear: 'clear', gathering: 'clouding over', overcast: 'overcast', clearing: 'clearing', rain: 'rain', snow: 'snow', sand: 'blowing sand', wall: 'wall of sand', lights: 'northern lights', ashstorm: 'ash storm', blizzard: 'blizzard', monsoon: 'monsoon', drystorm: 'dry lightning', ghostfog: 'ghost fog', leafgale: 'autumn gale', hailstorm: 'hailstorm', squall: 'sea squall', wind: 'strong wind', drizzle: 'drizzle', ash: 'falling ash', leaves: 'wind and rain', peaks: 'cold wind', storm: 'thunderstorm' };

/** "Day, 12:30, clear" (quarter hours; no sky: the match has no weather). */
export function dayText(part: DayPart, hour: number, sky: SkyState | null): string {
  const q = Math.floor(hour * 4) % 96;
  return `${PART[part]}, ${Math.floor(q / 4)}:${String((q % 4) * 15).padStart(2, '0')}${sky ? `, ${SKY[sky]}` : ''}`;
}

export interface MapPanelInfo {
  tribe: number;
  people: number;
  most: number;
  homes: number;
  state: 'room' | 'nearly' | 'full' | 'most';
  /** A word on food when it is short ('' none). */
  food: string;
  hungry: boolean;
  /** Step 254: the tribe's Wood. */
  wood: number;
}

export class MapPanel {
  readonly el = document.createElement('div');
  readonly pauseBtn = document.createElement('button');
  private readonly mark: HTMLImageElement;
  private readonly q: (c: string) => HTMLElement;
  private last = '';
  private day = '';
  private note = '';

  constructor(h: { settings(): void; pause(): void }) {
    this.el.className = 'lk map-panel';
    this.el.innerHTML = namedHtml(`<div class="map-ring pf carved"></div><div class="hide map-hang"><div class="belt"></div><div class="map-body">
      <div class="map-tribe"><img alt="" draggable="false"><div><span class="num map-n"></span> <span class="map-of"></span><br><span class="map-day"></span></div></div>
      <div class="map-note"></div><div class="map-food"></div>
      <div class="map-homes" title="Homes: your people, warriors too, and the places for them. Children come only to homes with a free place: build Huts and care for them so they grow.">
        <div class="map-row">${ic(ICON_HUT, 23)}<span class="num map-h"></span><span class="map-of map-hw"></span></div><div class="groove"><i></i></div></div>
      <div class="map-row map-wood" title="Wood: your tribe's only stockpile, for buildings and bigger homes">${ic(ICON_WOOD, 23)}<span class="num"></span><span class="map-of">Wood</span></div>
    </div></div>`);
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
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(this.el);
  }

  setDay(text: string): void {
    if (text !== this.day) this.q('.map-day').textContent = named((this.day = text));
  }

  /** The match clock (on hover), the speed when it is not 1, and a line that matters now (her return). */
  setMatch(clock: string, speed: number, note: string): void {
    this.q('.map-day').title = `Match time ${clock}`;
    const b = this.pauseBtn.querySelector('b')!, s = speed === 1 ? '' : `${speed}×`;
    if (b.textContent !== s) b.textContent = s;
    if (note !== this.note) this.q('.map-note').textContent = named((this.note = note));
  }

  update(i: MapPanelInfo): void {
    const key = JSON.stringify(i);
    if (key === this.last) return;
    this.last = key;
    const src = `${import.meta.env.BASE_URL}ui/look/${TRIBE_ART[i.tribe & 3]}_mark.webp`;
    if (this.mark.getAttribute('src') !== src) this.mark.src = src;
    this.q('.map-n').textContent = String(i.people);
    this.q('.map-tribe .map-of').textContent = `of ${i.most} people`;
    this.q('.map-h').textContent = `${i.people} of ${i.homes}`;
    this.q('.map-hw').textContent = i.people > i.homes ? `places, ${i.people - i.homes} homeless` : i.state === 'full' ? 'places, no room to grow' : 'places in homes';
    this.q('.map-homes').dataset.state = i.state;
    this.q('.groove i').style.width = `${Math.min(100, Math.round((i.people * 100) / Math.max(1, i.homes)))}%`;
    this.q('.map-wood .num').textContent = String(i.wood);
    const f = this.q('.map-food');
    f.textContent = named(i.food);
    f.classList.toggle('bad', i.hungry);
  }
}
