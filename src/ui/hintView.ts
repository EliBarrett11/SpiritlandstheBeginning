/** Step 296: the hint that is up, as a strap at the top of the news beside the left panel (hints.ts says which). */
import { ic } from './icons';
import type { Hint, HintGuide } from './hints';
import { taughtHtml } from './names';

export class HintView {
  readonly el = document.createElement('div');
  private up: Hint | null = null;
  private place: readonly number[] | null = null;

  constructor(private readonly guide: HintGuide, private readonly fly: (p: readonly number[]) => void) {
    this.el.className = 'strap hint';
    this.el.style.display = 'none';
    this.el.setAttribute('role', 'status');
    this.el.addEventListener('click', () => { if (this.place) this.fly(this.place); });
  }

  update(place: readonly number[] | null): void {
    const h = this.guide.now;
    this.place = place;
    if (h !== this.up) {
      this.up = h;
      this.el.style.display = h ? '' : 'none';
      if (h) {
        this.el.innerHTML = `${ic(h.icon, 38)}<span><b>${taughtHtml(h.title)}</b><span>${taughtHtml(h.text)}</span></span>`;
        const x = document.createElement('button');
        x.className = 'hint-x';
        x.textContent = '×';
        x.title = 'Got it. Settings (Esc) turns hints off';
        x.setAttribute('aria-label', x.title);
        x.addEventListener('click', (e) => {
          e.stopPropagation();
          x.blur();
          this.guide.dismiss();
          this.update(null);
        });
        this.el.append(x);
        // (In again, also when one follows another.)
        this.el.style.animation = 'none';
        void this.el.offsetWidth;
        this.el.style.animation = '';
      }
    }
    this.el.classList.toggle('followed', this.guide.followed);
    this.el.classList.toggle('leads', !!place);
    this.el.title = place ? 'Click: look there' : '';
  }
}
