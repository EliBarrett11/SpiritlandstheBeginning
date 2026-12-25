/** Step 104: starts fetching a match's files ahead of time (src/render/preload.ts), for the graphics it will start with. */
import { probeChip } from '../render/gpuProbe';
import { matchFiles, preload, tribeFiles, tribesIn } from '../render/preload';
import { parsePlanetCode } from '../sim/planetSettings';
import { PRESETS, startPreset, type Preset } from './graphics';
import { settings } from './settings';

/** Will the match start with the Lowest preset's simple ground (which reads parts of the big texture files)? As main.ts picks it. */
async function startsSimple(q: URLSearchParams): Promise<boolean> {
  const gfx = q.get('gfx');
  if (gfx && gfx in PRESETS) return !!PRESETS[gfx as Preset].simple;
  if (navigator.webdriver) return false;
  if (settings.graphics) return !!settings.graphics.simple;
  return !!PRESETS[startPreset(await probeChip())].simple;
}

/** The files every match needs (behind the title), or everything for the match in the page's address. */
export async function preloadMatch(what: 'every match' | 'this match'): Promise<void> {
  const q = new URLSearchParams(location.search);
  if (q.get('preload') === '0') return; // tools: each file when it is needed
  const mix = what === 'this match' ? parsePlanetCode(q.get('land') ?? '')?.settings.mix ?? [] : [];
  preload.add(matchFiles(mix, await startsSimple(q)));
  if (what === 'this match') preload.add(tribeFiles(tribesIn(q)));
}
