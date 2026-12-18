/**
 * Step 44: the page's entry. The planet's size depends on how many tribes play (src/sim/planetConstants.ts:
 * PLANET_SIZES), and the game's modules derive constants from it when they load, so it is set here, from the address,
 * before the game itself (main.ts) is loaded.
 *  - ?planet=2|3|4 picks the planet for that many tribes (tools);
 *  - else ?rivals=a,b,c (tools' free-for-all) or ?ais=2|3 (the match setup) give the tribes: you plus the rivals;
 *  - else the 1v1 planet (200 m).
 */
import { planetFor, setPlanetSize } from './sim/planetConstants';

const q = new URLSearchParams(location.search);
const tribes = (): number => {
  const planet = Number(q.get('planet')) | 0;
  if (planet >= 2) return planet;
  if (q.get('rivals') !== null) return 1 + new Set(q.get('rivals')!.split(',').filter((x) => x.trim() !== '')).size;
  const ais = Number(q.get('ais')) | 0;
  return ais >= 2 ? 1 + ais : 2;
};
const p = planetFor(tribes());
setPlanetSize(p.radiusM, p.grid);
await import('./main');
