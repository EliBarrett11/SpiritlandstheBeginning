/** Small player settings object, saved in localStorage. A proper settings menu comes later. */
export interface Settings {
  edgeScroll: boolean;
  /** Grass density quality knob, 0.25..1 (step 5b). URL ?grass=N overrides it. */
  grassDensity: number;
}

const KEY = 'spiritlands.settings.v1';
const DEFAULTS: Settings = { edgeScroll: true, grassDensity: 1 };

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
