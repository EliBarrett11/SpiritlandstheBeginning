/**
 * Step 246 (Elliott 2026-12-29: scouts "should mark areas of interest to the player on the map"): what the player's scouting
 * Shades come across. Fruit, herds, camps and buildings keep their own marks once found; what this adds is
 *  - enemies a scout saw, marked faint where they were last seen (those close together as one), until the place is looked
 *    at again or STALE_TICKS have gone by;
 *  - the news of each find, once, for the notes beside the panel and the flash on the map.
 * Only from what the player sees: a disguise is believed, and nothing out of sight is told. Interface only: the rules know
 * nothing of it. Pure, tested.
 */
export const STALE_TICKS = 1800;
/** A find is a scout's when one is this near it (metres), and enemies this near each other are one mark. */
export const SCOUT_M = 60, BAND_M = 14;
/** Between two notes of the same sort (ticks): the rest are marked without a word. */
const QUIET_TICKS = 200;

type P = readonly number[];
/** An enemy the player sees now, as he sees it. */
export interface Foe { readonly id: number; readonly p: P; readonly point: number; readonly tribe: number; readonly role: number; readonly caller: boolean }
/** Something the player knows of now: `key` names it for good, `what` the sort of note it gets. */
export interface Thing { readonly key: string; readonly p: P; readonly what: string }
export interface Sighting { readonly ids: number[]; readonly p: P; readonly tribe: number; readonly role: number; readonly caller: boolean }
export interface News { readonly what: string; readonly p: P }

export class ScoutFinds {
  private readonly foes = new Map<number, { foe: Foe; at: number }>();
  private readonly known = new Set<string>();
  private readonly told = new Map<string, number>();
  private primed = false;
  /** Enemies no longer in sight, where a scout last saw them. */
  sightings: Sighting[] = [];

  /** metres: how far apart two places are. sees: whether the player sees a grid point now. Returns what is new. */
  update(tick: number, scouts: readonly P[], foes: readonly Foe[], things: readonly Thing[], sees: (point: number) => boolean, metres: (a: P, b: P) => number): News[] {
    const near = (p: P): boolean => scouts.some((s) => metres(s, p) <= SCOUT_M), news: News[] = [];
    const tell = (what: string, p: P): void => {
      if (!this.primed || tick - (this.told.get(what) ?? -1e9) < QUIET_TICKS) return;
      this.told.set(what, tick);
      news.push({ what, p: [p[0], p[1], p[2]] });
    };
    for (const t of things) {
      if (this.known.has(t.key)) continue;
      this.known.add(t.key);
      if (near(t.p)) tell(t.what, t.p);
    }
    const now = new Set<number>();
    for (const f of foes) {
      now.add(f.id);
      const had = this.foes.has(f.id);
      // (One seen again by anyone moves its mark; a new one is marked by a scout only.)
      if (!had && !near(f.p)) continue;
      this.foes.set(f.id, { foe: { ...f, p: [f.p[0], f.p[1], f.p[2]] }, at: tick });
      if (!had) tell(f.role > 0 || f.caller ? 'army' : 'people', f.p);
    }
    for (const [id, s] of this.foes) if (!now.has(id) && (tick - s.at > STALE_TICKS || sees(s.foe.point))) this.foes.delete(id);
    this.sightings = [];
    for (const [id, { foe }] of this.foes) {
      if (now.has(id)) continue;
      const band = this.sightings.find((b) => b.tribe === foe.tribe && !b.caller && !foe.caller && (b.role > 0) === (foe.role > 0) && metres(b.p, foe.p) <= BAND_M);
      if (band) band.ids.push(id);
      else this.sightings.push({ ids: [id], p: foe.p, tribe: foe.tribe, role: foe.role, caller: foe.caller });
    }
    this.primed = true;
    return news;
  }
}

/** The note for a find ("village:2" names the tribe). */
export function findText(what: string, tribes: readonly string[]): string {
  const [sort, of] = what.split(':');
  if (sort === 'village') return `Your Shade found the ${tribes[+of % 4]} village`;
  if (sort === 'food') return 'Your Shade found food: fruit to pick';
  if (sort === 'herd') return 'Your Shade found food: a herd to hunt';
  if (sort === 'camp') return "Your Shade found a Wanderers' camp";
  if (sort === 'sky') return 'Your Shade found the Sky Stone';
  if (sort === 'spring') return 'Your Shade found a Spirit Spring';
  if (sort === 'building') return 'Your Shade found an enemy building';
  return sort === 'army' ? 'Your Shade spotted enemy warriors' : 'Your Shade spotted enemy people';
}
