import type { Graphics } from './graphics';

/** Small player settings object, saved in localStorage. A proper settings menu comes later. */
export interface Settings {
  /** Step 18: graphics settings (null until the first start picks them from the graphics chip). */
  graphics: Graphics | null;
  /** Step 18: the player has picked graphics settings themselves (the slow-start check then leaves them alone). */
  graphicsChosen: boolean;
  edgeScroll: boolean;
  /** Step 102: people behind trees and other cover get a line round them. */
  seeThrough: boolean;
  /** Step 108: a thin ring in the tribe's colour under every person (off unless the player wants it). */
  tribeRings: boolean;
  /** Step 156: thunderstorms flash with lightning. */
  lightning: boolean;
  /** Grass density quality knob, 0.25..1 (step 5b). URL ?grass=N overrides it. */
  grassDensity: number;
  /** Step 160: the name other players see online. */
  playerName: string;
  /** Step 272: English names in place of the game's own (names.ts). */
  plainNames: boolean;
  /** Step 296: hints for new players, and those (hints.ts) the player has followed or been told often enough. */
  hints: boolean;
  hintsDone: readonly string[];
  /** Step 194: how large the interface is, per cent of what fits the window (fit.ts). */
  uiSize: number;
  /** Step 197: sound on or off, and how loud the world and the music are (0 .. 100). Step 198: and what people do. */
  sound: boolean;
  effectLevel: number;
  worldLevel: number;
  /** Step 214: the voices. */
  voiceLevel: number;
  musicLevel: number;
}

const KEY = 'spiritlands.settings.v1';
const DEFAULTS: Settings = { graphics: null, graphicsChosen: false, edgeScroll: true, seeThrough: true, tribeRings: false, lightning: true, grassDensity: 1, playerName: '', plainNames: false, hints: true, hintsDone: [], uiSize: 100, sound: true, effectLevel: 70, worldLevel: 70, voiceLevel: 70, musicLevel: 70 };

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return { ...DEFAULTS, ...(raw ? (JSON.parse(raw) as Partial<Settings>) : {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings: Settings = load();

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* private mode etc. */
  }
}
