/**
 * Step 44: the terrain workers' entry. A worker loads its own copy of the game's modules, so the planet's size (in the
 * worker's name: "planet:<radius m>:<grid>") is set before the chunk builder (terrainWorker.ts) is loaded. Messages that
 * arrive meanwhile are kept and handed on in order.
 */
import { setPlanetSize } from '../sim/planetConstants';

interface Scope { name: string; onmessage: ((e: MessageEvent) => void) | null }
const ctx = self as unknown as Scope;
const m = /^planet:(\d+):(\d+)$/.exec(ctx.name ?? '');
if (m) setPlanetSize(Number(m[1]), Number(m[2]));
const early: MessageEvent[] = [];
ctx.onmessage = (e) => { early.push(e); };
await import('./terrainWorker');
for (const e of early) ctx.onmessage?.(e);
