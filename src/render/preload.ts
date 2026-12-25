/**
 * Step 104: the match's files are fetched all together, ahead of the code that uses them: the ones every match needs
 * while the player is still at the title and the match setup, the chosen planet's terrains from Begin on. getFile.ts
 * hands them over. The list (matchFiles.json, made by `npm run match-files`) is only a head start: a file missing from it
 * is fetched when it is needed, as before. No three.js here (the title uses this).
 */
import { fetchKept } from './keep';
import list from './matchFiles.json';

/** The terrain sets in the order the tree textures are stacked (trees.ts), by their place in a planet's terrain mix. */
const SETS = ['desert', 'jungle', 'savanna', 'tundra', 'mire', 'ash', 'ember', 'stone', 'salt'] as const;
type Sizes = Record<string, number>;
const LIST = list as unknown as { base: Sizes; tribes: Sizes[]; ground: Record<string, Sizes>; trees: Record<string, Sizes> };

/** The files (path: bytes unpacked) a match on this planet loads. `half`: the Lowest preset reads parts of the big
 *  texture files instead (terrainTextures.ts), so those are left to it. */
export function matchFiles(mix: readonly number[], half: boolean): Sizes {
  const has = SETS.map((_, k) => (mix[k + 1] ?? 0) > 0);
  const last = has.lastIndexOf(true);
  const out: Sizes = { ...LIST.base };
  SETS.forEach((s, k) => {
    if (has[k]) Object.assign(out, LIST.ground[s]);
    // A planet's trees take every set up to its last terrain (the layer numbers stay the same on every planet).
    if (k <= last) Object.assign(out, LIST.trees[s]);
  });
  if (half) for (const f of Object.keys(out)) if (/^textures\/(terrain|kit|unit|desert|jungle|savanna|tundra|mire|ash|ember|stone|salt)-(colour|normal|surface)\.bc/.test(f)) delete out[f];
  return out;
}

/** Step 147: the files of these tribes' warriors (0 Bison, 1 Lion, 2 Serpent, 3 Owl): only the tribes that play load them. */
export function tribeFiles(tribes: readonly number[]): Sizes {
  return Object.assign({}, ...tribes.map((t) => LIST.tribes[t]));
}

/** The tribes that play as far as the address says (with two rivals the planet's sites decide: main.ts adds the rest). */
export function tribesIn(q: URLSearchParams): number[] {
  if (q.get('start') === 'showcase' || q.has('view') || ['spelltest', 'spellshop', 'arena', 'weathertest'].some((k) => q.get(k) === '1')) return [0, 1, 2, 3];
  const is = (v: string | null): boolean => v !== null && /^[0-3]$/.test(v);
  const me = is(q.get('tribe')) ? Number(q.get('tribe')) : 0;
  if (q.has('rivals')) return [...new Set([me, ...q.get('rivals')!.split(',').filter(is).map(Number)])];
  if (q.get('ais') === '3') return [0, 1, 2, 3];
  if (q.get('ais') === '2') return [me];
  const rival = q.get('rival');
  return [me, is(rival) && Number(rival) !== me ? Number(rival) : me === 0 ? 1 : 0];
}

/** Files on their way at the same time. */
const AT_ONCE = 16;

interface Job { path: string; size: number; go: () => void; done: Promise<Blob | null> }

export class Preloader {
  private readonly jobs = new Map<string, Job>();
  private readonly seen = new Set<string>();
  private readonly queue: Job[] = [];
  private running = 0;
  /** Bytes (unpacked) asked for and arrived so far. */
  asked = 0;
  arrived = 0;
  /** Called when a file has arrived. */
  onFile: (() => void) | null = null;

  constructor(private readonly base: string, private readonly get: (url: string) => Promise<Blob>) {}

  /** Asks for these files, in this order, leaving out the ones asked for before. */
  add(files: Sizes): void {
    for (const [path, size] of Object.entries(files)) {
      if (this.seen.has(path)) continue;
      this.seen.add(path);
      this.asked += size;
      let go!: () => void;
      const started = new Promise<void>((ok) => { go = ok; });
      const job: Job = {
        path, size, go,
        done: started.then(() => this.get(this.base + path)).catch(() => null).then((b) => {
          this.running--;
          this.arrived += size;
          this.onFile?.();
          this.next();
          return b;
        }),
      };
      this.jobs.set(path, job);
      this.queue.push(job);
    }
    this.next();
  }

  private next(): void {
    while (this.running < AT_ONCE && this.queue.length) this.start(this.queue.shift()!);
  }

  private start(job: Job): void {
    this.running++;
    job.go();
  }

  /** The file at this address if it was asked for (null: it was not, or it failed). Given out once: its memory goes with it. */
  take(url: string): Promise<Blob | null> | null {
    if (!url.startsWith(this.base)) return null;
    const path = url.slice(this.base.length);
    const job = this.jobs.get(path);
    if (!job) return null;
    this.jobs.delete(path);
    const at = this.queue.indexOf(job);
    if (at >= 0) { this.queue.splice(at, 1); this.start(job); } // needed now: ahead of the rest
    return job.done;
  }
}

export const preload = new Preloader(import.meta.env.BASE_URL, async (url) => {
  const r = await fetchKept(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.blob();
});

/** May the title fetch a match's files (hundreds of MB) before Begin? Not on a phone, a metered or saving connection,
 *  nor in a browser that cannot run the game well. */
export function backgroundOk(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection;
  if (c?.saveData || c?.type === 'cellular') return false;
  return !!navigator.gpu && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
}
