/**
 * Step 103: the loading screen: the title's painting, what is being done in plain words, and a bar. Shown from Begin (or
 * a page opened straight into a match) until the first frames are drawn, so the wait is never a black page.
 *
 * The bar counts two things (step 104): the bytes of the match's files that have arrived since the screen came up
 * (preload.ts fetches them all together) and the work stages below that are done. A slow drift, run by CSS so that it
 * keeps moving while the page is busy, goes some way into the stage under way. The bar never goes back.
 */
import { titleArt } from './titleArt';
import { named } from './names';
import { preload } from '../render/preload';

type StageKey = 'code' | 'world' | 'land' | 'forest' | 'village' | 'people' | 'callers' | 'light';
/** The stages in order: what the player reads, and the work's share of the bar in MB of files that take as long. */
export const STAGES: readonly { key: StageKey; text: string; work: number }[] = [
  { key: 'code', text: 'Waking the spirits', work: 5 },
  { key: 'world', text: 'Shaping the planet', work: 35 },
  { key: 'land', text: 'Downloading the land', work: 5 },
  { key: 'forest', text: 'Growing the forests', work: 10 },
  { key: 'village', text: 'Raising the villages', work: 25 },
  { key: 'people', text: 'Gathering the tribes', work: 35 },
  { key: 'callers', text: 'Calling the Spiritcallers', work: 5 },
  { key: 'light', text: 'Lighting the fires', work: 40 },
];

/** The bar's place (0..1): stages before `k` done, `inMb` of `allMb` of files in. */
export function progressAt(k: number, inMb: number, allMb: number): number {
  const work = STAGES.reduce((a, s) => a + s.work, 0);
  const done = STAGES.slice(0, k).reduce((a, s) => a + s.work, 0);
  return (done + Math.min(inMb, allMb)) / (work + allMb);
}

class Loading {
  private el: HTMLElement | null = null;
  private bar!: HTMLElement;
  private text!: HTMLElement;
  private pct!: HTMLElement;
  private k = 0;
  /** Bytes that had arrived before the screen came up (fetched behind the title). */
  private before = 0;
  private at = 0;
  private since = 0;

  get shown(): boolean {
    return this.el !== null;
  }

  show(): void {
    if (this.el) return;
    this.el = document.createElement('div');
    this.el.className = 'loading';
    this.el.innerHTML = '<div class="loading-foot"><div class="loading-row"><span class="loading-text" role="status"></span><span class="loading-pct"></span></div><div class="loading-track"><div class="loading-bar"></div></div></div>';
    this.el.prepend(titleArt(false));
    this.bar = this.el.querySelector('.loading-bar')!;
    this.text = this.el.querySelector('.loading-text')!;
    this.pct = this.el.querySelector('.loading-pct')!;
    document.body.append(this.el);
    this.k = this.at = 0;
    this.before = preload.arrived;
    this.since = performance.now();
    preload.onFile = () => this.draw();
    this.draw();
  }

  /** A stage starts (the ones before it are done). Lets the page paint before the work goes on. */
  async stage(key: StageKey): Promise<void> {
    if (!this.el) return;
    this.note();
    this.k = STAGES.findIndex((s) => s.key === key);
    this.draw();
    // (Two frames so the new words are on screen; a hidden tab draws none, so a timer ends the wait as well.)
    await new Promise<void>((ok) => {
      setTimeout(ok, 60);
      requestAnimationFrame(() => requestAnimationFrame(() => ok()));
    });
  }

  /** Console: how long the stage that ends took, and the files in by then. */
  private note(): void {
    const now = performance.now();
    console.info(`[loading] ${STAGES[this.k].key}: ${((now - this.since) / 1000).toFixed(1)} s, files ${Math.round(preload.arrived / 1e6)} of ${Math.round(preload.asked / 1e6)} MB`);
    this.since = now;
  }

  private draw(): void {
    if (!this.el) return;
    const inMb = (preload.arrived - this.before) / 1e6, allMb = (preload.asked - this.before) / 1e6;
    this.at = Math.max(this.at, progressAt(this.k, inMb, allMb));
    this.text.textContent = named(STAGES[this.k].text);
    this.pct.textContent = `${Math.floor(this.at * 100)}%`;
    // The drift: on into the stage under way over many seconds, from wherever the bar stands.
    const next = progressAt(this.k + 1, inMb, allMb);
    this.bar.style.transform = `scaleX(${this.at + Math.max(0, next - this.at) * 0.8})`;
  }

  /** The game is drawn: the screen fades away (at once for the screenshot tools). */
  done(): void {
    const el = this.el;
    if (!el) return;
    this.note();
    preload.onFile = null;
    this.el = null;
    if (navigator.webdriver) { el.remove(); return; }
    el.classList.add('loading-out');
    setTimeout(() => el.remove(), 700);
  }

  /** Step 102: a saved match is played forward to where it was left: the bar starts again and shows how far it is. */
  replay(share: number, clock: string): void {
    if (!this.el) return;
    preload.onFile = null;
    this.bar.style.transition = 'none';
    this.bar.style.transform = `scaleX(${share})`;
    this.text.textContent = `Returning to your match (${clock})`;
    this.pct.textContent = `${Math.floor(share * 100)}%`;
  }

  /** Step 160: this computer is ready, another player's is not yet. */
  wait(text: string): void {
    if (!this.el || this.text.textContent === text) return;
    preload.onFile = null;
    this.text.textContent = text;
    this.pct.textContent = '';
    this.bar.style.transform = 'scaleX(1)';
  }

  /** Loading failed: say so, with a way to try again (or another button). */
  fail(err: unknown, text = 'The game could not finish loading. Check your connection and try again.', button = 'Try again', act = (): void => location.reload()): void {
    this.show();
    preload.onFile = null;
    const el = this.el!;
    el.classList.add('loading-failed');
    this.text.textContent = text;
    this.pct.textContent = '';
    const again = document.createElement('button');
    again.className = 'match-btn';
    again.textContent = button;
    again.addEventListener('click', act);
    const why = document.createElement('div');
    why.className = 'loading-why';
    why.textContent = err instanceof Error ? err.message : String(err);
    el.querySelector('.loading-foot')!.append(why, again);
  }
}

export const loading = new Loading();
