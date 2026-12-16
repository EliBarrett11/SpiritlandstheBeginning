/**
 * Step 19: the day/night badge on the minimap's rim: day, dusk, night or dawn where the camera looks, and the local
 * time there (in quarter hours). The DOM changes only when the text does.
 */
import type { DayPart } from '../render/timeOfDay';

const ICON: Record<DayPart, string> = { day: '☀', dusk: '◐', night: '☾', dawn: '◑' };
const NAME: Record<DayPart, string> = { day: 'Day', dusk: 'Dusk', night: 'Night', dawn: 'Dawn' };

export class DayNightBadge {
  readonly el: HTMLDivElement;
  private readonly icon: HTMLSpanElement;
  private readonly text: HTMLSpanElement;
  private last = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'daynight hud-wood';
    this.el.dataset.tip = 'Day or night where you are looking, and the time there. One day and night lasts about 5 minutes.';
    this.icon = document.createElement('span');
    this.icon.className = 'daynight-icon';
    this.text = document.createElement('span');
    this.el.append(this.icon, this.text);
    parent.append(this.el);
  }

  update(part: DayPart, hour: number): void {
    const q = Math.floor(hour * 4) % 96;
    const key = `${part}${q}`;
    if (key === this.last) return;
    this.last = key;
    this.el.dataset.part = part;
    this.icon.textContent = ICON[part];
    this.text.textContent = `${NAME[part]} · ${Math.floor(q / 4)}:${String((q % 4) * 15).padStart(2, '0')}`;
  }
}
