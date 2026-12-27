/**
 * Step 194: how large the match's interface is drawn. It fits any window (all twenty spells always show: a low window
 * gets four columns of smaller stones), and the player's UI size (Settings) makes it all larger or smaller. The sizes go
 * into CSS variables on the page: `--z` scales every part (`--zb` the unit banners), `--col-w` is the left panel's width and `--map-d` the map's.
 */
import { settings } from './settings';

export interface Fit { z: number; cols: 3 | 4; colW: number; mapD: number }

/** The UI size a player can pick (per cent). */
export const UI_SIZES = { min: 70, max: 140, step: 5 } as const;
/** The heights the left panel needs at full size, with four and with three columns of spells. */
const NEED_4 = 748, NEED_3 = 950;

export function fitOf(w: number, h: number, size = 100): Fit {
  const natural = Math.min(1.6, h / 1080, w / 1640);
  const least = Math.min(0.72, h / NEED_4);
  // Never larger than the panel's stones have room for, nor smaller than can be read.
  const z = Math.max(0.5, Math.min(Math.max(natural, least) * (size / 100), h / NEED_4, w / 1050));
  const cols = h / z < NEED_3 ? 4 : 3;
  return { z, cols, colW: Math.round((cols === 4 ? 404 : 318) * z), mapD: Math.round(214 * z) };
}

let now: Fit = { z: 1, cols: 3, colW: 318, mapD: 214 };
export const fit = (): Fit => now;

export function applyFit(): void {
  now = fitOf(innerWidth, innerHeight, settings.uiSize);
  const s = document.documentElement.style;
  s.setProperty('--z', now.z.toFixed(4));
  // (Six banners and their stones never run into the left panel.)
  s.setProperty('--zb', Math.min(now.z, (innerWidth - now.colW - 40) / 1000).toFixed(4));
  s.setProperty('--spell-cols', String(now.cols));
  s.setProperty('--col-w', `${now.colW}px`);
  s.setProperty('--map-d', `${now.mapD}px`);
}
if (typeof window !== 'undefined') window.addEventListener('resize', applyFit);
