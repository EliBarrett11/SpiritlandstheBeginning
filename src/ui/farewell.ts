/**
 * Step 258: how a Spiritcaller's death is told: a beat of near-silence, her staff, her spirit; then drum and horn if you
 * felled her, or, if she was yours, the world dulled and the edges of the screen dark for a moment, and then where and
 * when she returns. Of a death nobody of yours saw: only a horn, far off. No slowing of the game, no moving of the view.
 */
import { BREAK_S, type Fallen, type Returned } from '../render/passing';
import type { EffectName } from './effects';

export interface FarewellDeps {
  player: () => number;
  /** A sound at a place, or (no place) of the news. */
  play: (what: EffectName, at: readonly number[] | null) => void;
  /** How near a place is to what the player looks at (0..1, as it is heard). */
  near: (at: readonly number[]) => number;
  hush: (forS: number, k: number) => void;
  dull: (forS: number) => void;
  /** The news of it, and of her return. */
  tell: (f: Fallen) => void;
  await: () => void;
  back: (r: Returned) => void;
}

/** When each part comes, s after she has fallen. */
export const TOLD_S = 0.95, WAIT_TOLD_S = 3.2, DARK_S = 4.2;
/** How dark the edges are, s after. */
export const darkness = (t: number): number => {
  const a = Math.min(1, Math.max(0, (t - 0.15) / 0.6)), b = Math.min(1, Math.max(0, (t - 1.9) / (DARK_S - 1.9)));
  return t >= DARK_S ? 0 : a * a * (3 - 2 * a) * (1 - b * b * (3 - 2 * b));
};

export class Farewell {
  private readonly todo: { in: number; run: () => void }[] = [];
  private darkT = 1e9;
  private el: HTMLElement | null = null;

  constructor(private readonly d: FarewellDeps) {}

  fell(f: Fallen): void {
    const d = this.d, me = d.player(), mine = f.village === me, won = f.by === me && !mine;
    if (!f.seen && !won) { this.after(1, () => d.play('farhorn', null)); return; }
    const k = mine || won ? 1 : d.near(f.at);
    if (k > 0.05) d.hush(BREAK_S + 0.1, k);
    if (f.seen) this.after(BREAK_S, () => { d.play('staffbreak', f.at); d.play('spiritout', f.at); });
    if (won) this.after(TOLD_S, () => d.play('triumph', null));
    if (mine) {
      d.dull(3.4);
      this.darkT = 0;
      this.after(TOLD_S, () => d.play('herfall', null));
      this.after(WAIT_TOLD_S, () => d.await());
    }
    this.after(TOLD_S, () => d.tell(f));
  }

  returned(r: Returned): void {
    if (r.seen) this.d.play('descend', r.at);
    if (r.village === this.d.player()) this.after(0.6, () => this.d.back(r));
  }

  private after(s: number, run: () => void): void { this.todo.push({ in: s, run }); }

  /** dt: seconds since the last frame. */
  update(dt: number): void {
    for (let i = 0; i < this.todo.length; i++) {
      const x = this.todo[i];
      x.in -= dt;
      if (x.in > 0) continue;
      this.todo.splice(i--, 1);
      x.run();
    }
    if (this.darkT > DARK_S && !this.el) return;
    this.darkT += dt;
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.className = 'grief-dark';
      document.body.appendChild(this.el);
    }
    const k = darkness(this.darkT);
    this.el.style.opacity = k.toFixed(3);
    if (this.darkT > DARK_S) { this.el.remove(); this.el = null; }
  }
}
