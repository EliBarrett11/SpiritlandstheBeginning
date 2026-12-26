/** Step 158: what falls from a weather front on each terrain, as the rules know it. Pure, integer-only. */
import { ASHLANDS, FROSTMOOR, GOLDGRASS, STONECROWN, SUNSCAR } from './planetSettings';

/** Above this height rain is snow (cm above the sea): the middle of what is drawn (weatherKinds.ts PEAK_M). */
export const SNOW_CM = 4200;

/** What falls from the sky at a place (bits: a thunderstorm brings its rain, snow, sand or ash too). */
export const SKY_RAIN = 1, SKY_SNOW = 2, SKY_SAND = 4, SKY_ASH = 8, SKY_STORM = 16;
/** Step 161: night, as the sky over a Spiritcaller has it (never part of a weather front). */
export const SKY_NIGHT = 32;

/** What a front brings to a terrain, hCm above the sea (as weatherKinds.ts draws it). The sea gets rain. */
export function fallsOn(terrain: number, hCm: number): number {
  if (hCm < 0) return terrain === FROSTMOOR ? SKY_SNOW : SKY_RAIN;
  if (terrain === SUNSCAR) return SKY_SAND;
  if (terrain === ASHLANDS) return SKY_ASH;
  if (terrain === GOLDGRASS) return 0;
  if (terrain === FROSTMOOR || hCm >= SNOW_CM) return SKY_SNOW;
  return terrain === STONECROWN ? 0 : SKY_RAIN;
}
