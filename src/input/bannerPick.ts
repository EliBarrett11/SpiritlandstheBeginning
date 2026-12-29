/**
 * Step 224 (Elliott): whom a click on a unit banner chooses. Pure, so it can be tested without a page.
 */
export interface PickOf { id: number; idle: boolean; d: number }

/** The ones a click adds, the nearest first: idle ones, or (`anyone`) idle and busy alike; `all`: every one of them. */
export function bannerPick(kind: readonly PickOf[], chosen: ReadonlySet<number>, anyone: boolean, all: boolean): PickOf[] {
  const left = kind.filter((u) => (anyone || u.idle) && !chosen.has(u.id)).sort((a, b) => a.d - b.d || a.id - b.id);
  return all ? left : left.slice(0, 1);
}

/**
 * Whether a click adds to what is chosen, or starts afresh: it adds while everyone chosen is idle, or was picked with the
 * banners as "idle or busy" (`picked`) and has had no order since.
 */
export function bannerAdds(chosen: Iterable<number>, picked: ReadonlySet<number>, idle: (id: number) => boolean): boolean {
  for (const id of chosen) if (!picked.has(id) && !idle(id)) return false;
  return true;
}
