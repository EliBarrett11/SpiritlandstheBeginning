/**
 * Step 19: the day/night badge on the minimap's rim: day, dusk, night or dawn where the camera looks, and the local
 * time there (in quarter hours). The DOM changes only when the text does.
 */
import type { DayPart } from '../render/timeOfDay';
import type { SkyState } from '../render/weatherLook';

const ICON: Record<DayPart, string> = { day: '☀', dusk: '◐', night: '☾', dawn: '◑' };
const NAME: Record<DayPart, string> = { day: 'Day', dusk: 'Dusk', night: 'Night', dawn: 'Dawn' };
/** Step 100: the weather there. */
const SKY: Record<SkyState, string> = { clear: 'Clear', gathering: 'Clouding over', overcast: 'Overcast', clearing: 'Clearing', rain: 'Rain', snow: 'Snow', sand: 'Blowing sand', wind: 'Strong wind', drizzle: 'Drizzle', ash: 'Falling ash', leaves: 'Wind and rain', peaks: 'Cold wind', storm: 'Thunderstorm' };

export class DayNightBadge {
  readonly el: HTMLDivElement;
  private readonly icon: HTMLSpanElement;
  private readonly text: HTMLSpanElement;
  private last = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'daynight hud-wood';
    this.el.dataset.tip = 'Day or night where you are looking, the time and the weather there. One day and night lasts about 10 minutes. At night everyone but Shades sees less far: torches, fires and Watch Towers guard a village, and Kin with lanterns are seen from far off.';
    this.icon = document.createElement('span');
    this.icon.className = 'daynight-icon';
    this.text = document.createElement('span');
    this.el.append(this.icon, this.text);
    parent.append(this.el);
  }

  /** `sky`: the weather there (null: the match has none, and the badge says nothing about it). */
  update(part: DayPart, hour: number, sky: SkyState | null = null): void {
    const q = Math.floor(hour * 4) % 96;
    const key = `${part}${q}${sky}`;
    if (key === this.last) return;
    this.last = key;
    this.el.dataset.part = part;
    this.el.classList.toggle('with-sky', !!sky);
    this.icon.textContent = ICON[part];
    this.text.textContent = `${NAME[part]} · ${Math.floor(q / 4)}:${String((q % 4) * 15).padStart(2, '0')}${sky ? ` · ${SKY[sky]}` : ''}`;
  }
}
