/**
 * Step 102: the one saved match, kept in this browser. It holds the match's record (src/sim/record.ts), the address it
 * was started with (map, tribes, planet...) and what the title shows about it.
 */
import type { MatchRecord } from '../sim/record';

const KEY = 'spiritlands.match.v1';
const INFO = 'spiritlands.match.info.v1';

/** What the title shows, kept apart so the title need not read the whole record. */
export interface SaveInfo {
  seed: number;
  ticks: number;
  tribe: number;
  rivals: number;
  level: number;
  /** When it was saved (ms). */
  at: number;
}

export interface SavedMatch {
  /** The page's address parameters when the match began. */
  search: string;
  level: number;
  speed: number;
  /** The control groups (ids by number) and the camera. */
  groups: number[][];
  view: { dir: number[]; altitude: number } | null;
  record: MatchRecord;
}

/** Keeps the match (record: its JSON). False when the browser has no room or keeps nothing (a private window). */
export function saveMatch(info: SaveInfo, head: Omit<SavedMatch, 'record'>, record: string): boolean {
  try {
    localStorage.setItem(KEY, `${JSON.stringify(head).slice(0, -1)},"record":${record}}`);
    localStorage.setItem(INFO, JSON.stringify(info));
    return true;
  } catch {
    return false;
  }
}

export function savedInfo(): SaveInfo | null {
  try {
    const s = localStorage.getItem(INFO);
    return s && localStorage.getItem(KEY) ? (JSON.parse(s) as SaveInfo) : null;
  } catch {
    return null;
  }
}

export function loadMatch(): SavedMatch | null {
  try {
    const s = localStorage.getItem(KEY);
    return s ? (JSON.parse(s) as SavedMatch) : null;
  } catch {
    return null;
  }
}

/** The address that loads the saved match and plays it forward to where it was left (null: nothing saved). */
export function resumeUrl(): string | null {
  const s = loadMatch();
  if (!s) return null;
  const u = new URL(location.href);
  u.search = s.search;
  u.searchParams.delete('title');
  u.searchParams.set('start', 'match');
  u.searchParams.set('resume', '1');
  return u.toString();
}

export function dropMatch(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(INFO);
  } catch {
    /* nothing kept */
  }
}
