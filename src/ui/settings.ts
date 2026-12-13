/** Small player settings object, saved in localStorage. A proper settings menu comes later. */
export interface Settings {
  edgeScroll: boolean;
}

const KEY = 'spiritlands.settings.v1';
const DEFAULTS: Settings = { edgeScroll: true };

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
