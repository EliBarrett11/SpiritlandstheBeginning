/**
 * Step 44: the page's entry. The planet's size depends on how many tribes play (src/sim/planetConstants.ts:
 * PLANET_SIZES), and the game's modules derive constants from it when they load, so it is set here, from the address,
 * before the game itself (main.ts) is loaded.
 *  - ?planet=2|3|4 picks the planet for that many tribes (tools);
 *  - else ?rivals=a,b,c (tools' free-for-all) or ?ais=2|3 (the match setup) give the tribes: you plus the rivals;
 *  - else the 1v1 planet (200 m).
 * Step 103: a plain visit first gets the title and the match setup (src/ui/front.ts), which write the choices into the address.
 */
import './ui/style.css';
import { loading } from './ui/loading';
import { startShapes } from './render/shapesAhead';
import { preloadMatch } from './ui/preloadMatch';
import { planetFor, setPlanetSize } from './sim/planetConstants';

/** A plain visit: not straight into a match (?start=, Restart), a viewer, a test range, nor ?title=0. */
function wantsTitle(q: URLSearchParams): boolean {
  // (Step 160: an invite link, or a refresh in an online match: the title makes the connection first.)
  if (q.has('join') || q.has('online')) return true;
  if (q.has('start') || q.get('title') === '0' || ['building', 'unit'].includes(q.get('view') ?? '')) return false;
  return !['spelltest', 'spellshop', 'arena', 'weathertest'].some((k) => q.get(k) === '1');
}

const tribes = (q: URLSearchParams): number => {
  const planet = Number(q.get('planet')) | 0;
  if (planet >= 2) return planet;
  if (q.get('rivals') !== null) return 1 + new Set(q.get('rivals')!.split(',').filter((x) => x.trim() !== '')).size;
  const ais = Number(q.get('ais')) | 0;
  return ais >= 2 ? 1 + ais : 2;
};

try {
  if (wantsTitle(new URLSearchParams(location.search))) await (await import('./ui/front')).runFront();
  startShapes();
  await preloadMatch('this match');
  loading.show();
  const p = planetFor(tribes(new URLSearchParams(location.search)));
  setPlanetSize(p.radiusM, p.grid);
  await import('./main');
} catch (err) {
  console.error(err);
  loading.fail(err);
}
