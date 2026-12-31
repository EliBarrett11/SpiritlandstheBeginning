/** Step 194: the hide card beside the left panel that tells about the stone under the mouse (a spell, a building). */
import { glossOf, named } from './names';
type Fact = readonly [value: string, what: string];
type Line = readonly [kind: 'good' | 'bad' | 'how', text: string] | null;

class SideCard {
  private el: HTMLElement | null = null;
  private owner: unknown = null;

  show(owner: unknown, beside: HTMLElement, title: string, key: string, facts: readonly Fact[], text: string, lines: readonly Line[] = []): void {
    this.owner = owner;
    if (!this.el) {
      this.el = document.createElement('div');
      document.body.append(this.el);
    }
    const e = this.el, z = Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1;
    e.className = 'lk side-card hide';
    e.replaceChildren();
    const add = (tag: string, cls: string, t: string, to: HTMLElement = e): HTMLElement => {
      const x = document.createElement(tag);
      x.className = cls;
      x.textContent = named(t);
      to.append(x);
      return x;
    };
    const head = add('div', 'sc side-head', title), small = glossOf(title);
    if (small) add('small', 'gloss', small, head);
    if (key) add('kbd', '', key, head);
    add('div', 'belt', '');
    const body = add('div', 'side-body', '');
    const row = add('div', 'side-facts', '', body);
    for (const [v, what] of facts) {
      const f = add('span', '', '', row);
      add('b', 'num', v, f);
      add('small', '', what, f);
    }
    add('p', '', text, body);
    for (const l of lines) if (l) add('p', `side-${l[0]}`, l[1], body);
    const r = beside.getBoundingClientRect();
    e.style.top = `${Math.max(10, Math.min(innerHeight - e.offsetHeight * z - 10, r.top - 6)) / z}px`;
  }

  hide(owner: unknown): void {
    if (this.owner !== owner) return;
    this.owner = null;
    if (this.el) this.el.className = 'lk side-card hide gone';
  }
}
export const sideCard = new SideCard();
