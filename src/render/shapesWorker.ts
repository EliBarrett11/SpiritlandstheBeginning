/** Step 107: the worker that builds the animals' or the huts' shapes (shapesAhead.ts). They do not depend on the planet. */
import type { ShapeMessage } from './shapesAhead';

const ctx = self as unknown as { onmessage: ((e: MessageEvent<string>) => void) | null; postMessage: (m: ShapeMessage) => void };
ctx.onmessage = async (e) => {
  if (e.data === 'huts') {
    const { buildHutModels } = await import('./hutKit');
    ctx.postMessage({ name: 'huts', shape: buildHutModels() });
    const { buildTribeModels } = await import('./tribeDress');
    ctx.postMessage({ name: 'tribes', shape: buildTribeModels() });
    ctx.postMessage({ done: 'huts' });
    return;
  }
  const { ANIMAL_SHAPES, SHORE_SHAPES, packShape } = await import('./wildlife');
  for (const [name, build] of Object.entries(ANIMAL_SHAPES)) ctx.postMessage({ name, shape: packShape(build()) });
  ctx.postMessage({ done: 'animals' });
  for (const [name, build] of Object.entries(SHORE_SHAPES)) ctx.postMessage({ name, shape: packShape(build()) });
  ctx.postMessage({ done: 'shore' });
};
