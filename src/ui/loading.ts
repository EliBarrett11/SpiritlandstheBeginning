/**
 * Step 103: the loading screen: the title's painting, what is being done in plain words, and a bar. Shown from Begin (or
 * a page opened straight into a match) until the first frames are drawn, so the wait is never a black page.
 *
 * The bar is the stages below in order. Within a stage it follows the bytes of the files that have arrived (the browser's
 * own resource timings, so no request is touched) against the stage's usual size; a slow drift, run by CSS so that it
 * keeps moving while the page is busy, covers the rest of the stage. It never goes back.
 */
import { parsePlanetCode } from '../sim/planetSettings';

type StageKey = 'code' | 'world' | 'land' | 'forest' | 'village' | 'people' | 'callers' | 'light';
interface Stage { key: StageKey; text: string; /** Share of the wait, about: MB unpacked, or as much time without files. */ weight: number; /** MB of files, unpacked (0: none). */ mb: number }

/** Classic planet sizes (step 103, v100's files); `terrains` more terrains add their ground and tree textures. */
export function stagesFor(terrains: number): Stage[] {
  const land = 52 + 17.5 * terrains, forest = 38 + 19 * terrains;
  return [
    { key: 'code', text: 'Waking the spirits', weight: 7, mb: 3 },
    { key: 'world', text: 'Shaping the planet', weight: 25, mb: 0 },
    { key: 'land', text: 'Downloading the land', weight: land, mb: land },
    { key: 'forest', text: 'Growing the forests', weight: forest, mb: forest },
    { key: 'village', text: 'Raising the villages', weight: 70, mb: 57 },
    { key: 'people', text: 'Gathering the tribes', weight: 255, mb: 248 },
    { key: 'callers', text: 'Calling the Spiritcallers', weight: 10, mb: 5 },
    { key: 'light', text: 'Lighting the fires', weight: 45, mb: 0 },
  ];
}

/** The bar's place (0..1) in stage k with `mb` of its files in: at most 95 % of the stage until the next one starts. */
export function progressAt(stages: readonly Stage[], k: number, mb: number): number {
  const total = stages.reduce((a, s) => a + s.weight, 0);
  const before = stages.slice(0, k).reduce((a, s) => a + s.weight, 0);
  const s = stages[k];
  return (before + s.weight * (s.mb > 0 ? Math.min(0.95, mb / s.mb) : 0)) / total;
}

class Loading {
  private el: HTMLElement | null = null;
  private bar!: HTMLElement;
  private text!: HTMLElement;
  private pct!: HTMLElement;
  private stages: Stage[] = [];
  private k = 0;
  private bytes = 0;
  private at = 0;
  private since = 0;
  private watch: PerformanceObserver | null = null;

  get shown(): boolean {
    return this.el !== null;
  }

  show(): void {
    if (this.el) return;
    const mix = parsePlanetCode(new URLSearchParams(location.search).get('land') ?? '')?.settings.mix ?? [];
    this.stages = stagesFor(mix.slice(1).filter((x) => x > 0).length);
    this.el = document.createElement('div');
    this.el.className = 'loading';
    this.el.innerHTML = '<div class="title-art"></div><div class="loading-foot"><div class="loading-row"><span class="loading-text" role="status"></span><span class="loading-pct"></span></div><div class="loading-track"><div class="loading-bar"></div></div></div>';
    this.bar = this.el.querySelector('.loading-bar')!;
    this.text = this.el.querySelector('.loading-text')!;
    this.pct = this.el.querySelector('.loading-pct')!;
    document.body.append(this.el);
    this.k = this.bytes = this.at = 0;
    this.since = performance.now();
    this.watch = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) this.bytes += (e as PerformanceResourceTiming).decodedBodySize;
      this.draw();
    });
    this.watch.observe({ type: 'resource' });
    this.draw();
  }

  /** A stage starts (the ones before it are done). Lets the page paint before the work goes on. */
  async stage(key: StageKey): Promise<void> {
    if (!this.el) return;
    this.note();
    this.k = this.stages.findIndex((s) => s.key === key);
    this.bytes = 0;
    this.draw();
    // (Two frames so the new words are on screen; a hidden tab draws none, so a timer ends the wait as well.)
    await new Promise<void>((ok) => {
      setTimeout(ok, 60);
      requestAnimationFrame(() => requestAnimationFrame(() => ok()));
    });
  }

  /** Console: what the stage that ends really took, to keep the table above true. */
  private note(): void {
    const s = this.stages[this.k], now = performance.now();
    console.info(`[loading] ${s.key}: ${(this.bytes / 1e6).toFixed(1)} MB (expected ${s.mb}), ${((now - this.since) / 1000).toFixed(1)} s`);
    this.since = now;
  }

  private draw(): void {
    if (!this.el) return;
    this.at = Math.max(this.at, progressAt(this.stages, this.k, this.bytes / 1e6));
    const next = this.k + 1 < this.stages.length ? progressAt(this.stages, this.k + 1, 0) : 1;
    this.text.textContent = this.stages[this.k].text;
    this.pct.textContent = `${Math.floor(this.at * 100)}%`;
    // The drift: on towards the stage's end over many seconds, from wherever the bar stands.
    this.bar.style.transform = `scaleX(${this.at + (next - this.at) * 0.6})`;
  }

  /** The game is drawn: the screen fades away (at once for the screenshot tools). */
  done(): void {
    const el = this.el;
    if (!el) return;
    this.note();
    this.watch?.disconnect();
    this.el = null;
    if (navigator.webdriver) { el.remove(); return; }
    el.classList.add('loading-out');
    setTimeout(() => el.remove(), 700);
  }

  /** Step 102: a saved match is played forward to where it was left: the bar starts again and shows how far it is. */
  replay(share: number, clock: string): void {
    if (!this.el) return;
    this.watch?.disconnect();
    this.bar.style.transition = 'none';
    this.bar.style.transform = `scaleX(${share})`;
    this.text.textContent = `Returning to your match (${clock})`;
    this.pct.textContent = `${Math.floor(share * 100)}%`;
  }

  /** Loading failed: say so, with a way to try again (or another button). */
  fail(err: unknown, text = 'The game could not finish loading. Check your connection and try again.', button = 'Try again', act = (): void => location.reload()): void {
    this.show();
    this.watch?.disconnect();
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
