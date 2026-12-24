/**
 * Step 107: the animals' and huts' shapes are built beside the main thread (shapesWorker.ts), from the title on, instead
 * of one after the other while the match loads. Whoever needs a shape takes it from here, or builds it itself when it is
 * not here (no workers, a tool, a failure): the shapes are the same either way. No three.js here (the title uses this).
 */
export type ShapeSet = 'animals' | 'shore' | 'huts';
export type ShapeMessage = { name: string; shape: unknown } | { done: ShapeSet };

const made = new Map<string, unknown>();
let sets: Record<ShapeSet, { done: Promise<void>; go: () => void }> | null = null;

function oneSet(): { done: Promise<void>; go: () => void } {
  let go!: () => void;
  return { done: new Promise((ok) => { go = ok; }), go: () => go() };
}

/** Starts building them (once). */
export function startShapes(): void {
  if (sets || typeof Worker === 'undefined') return;
  const s = (sets = { animals: oneSet(), shore: oneSet(), huts: oneSet() });
  for (const [job, its] of [['animals', ['animals', 'shore']], ['huts', ['huts']]] as [string, ShapeSet[]][]) {
    const w = new Worker(new URL('./shapesWorker.ts', import.meta.url), { type: 'module', name: `shapes-${job}` });
    const end = (): void => { w.terminate(); for (const k of its) s[k].go(); };
    w.onmessage = (e: MessageEvent<ShapeMessage>) => {
      if ('name' in e.data) made.set(e.data.name, e.data.shape);
      else if (e.data.done === its[its.length - 1]) end();
      else s[e.data.done].go();
    };
    w.onerror = end;
    w.postMessage(job);
  }
}

/** When this set is here (or will not come). Never waits longer than building it on the main thread could take. */
export async function shapesReady(set: ShapeSet): Promise<void> {
  if (sets) await Promise.race([sets[set].done, new Promise((ok) => setTimeout(ok, 15000))]);
}

/** The shape of this name, given out once (its memory goes with it); undefined: build it here. */
export function takeShape(name: string): unknown {
  const s = made.get(name);
  made.delete(name);
  return s;
}
