/**
 * Step 181 (Elliott): armies as one badge. Seen from far off a band of warriors is a heap of overlapping markers, so
 * those of one tribe standing close together on the screen (or on the big map) are gathered into groups, each drawn as
 * one shield with its number. Pure: points in, groups out.
 *
 * Groups hold together: a warrior joins within `reach` of a group's middle but leaves only beyond KEEP times that, and
 * two groups become one only when their middles come within JOIN times it, so badges do not flicker as people move.
 */
export interface GroupPoint {
  id: number;
  /** Only points with the same side are grouped. */
  side: number;
  /** The warrior's kind (ROLE_*). */
  role: number;
  x: number;
  y: number;
}

export interface ArmyGroup {
  readonly side: number;
  ids: number[];
  /** Its middle. */
  x: number;
  y: number;
  /** The most common kind among them. */
  role: number;
}

/** Fewer than this stay as single markers. */
export const ARMY_LEAST = 3;
const KEEP = 1.35;
const JOIN = 0.6;

const middle = (g: ArmyGroup, at: ReadonlyMap<number, GroupPoint>): void => {
  let x = 0, y = 0;
  const kinds = new Map<number, number>();
  for (const id of g.ids) {
    const p = at.get(id)!;
    x += p.x;
    y += p.y;
    kinds.set(p.role, (kinds.get(p.role) ?? 0) + 1);
  }
  g.x = x / g.ids.length;
  g.y = y / g.ids.length;
  let most = 0;
  for (const [role, n] of kinds) if (n > most || (n === most && role < g.role)) {
    most = n;
    g.role = role;
  }
};

export class ArmyGroups {
  groups: ArmyGroup[] = [];

  /** Groups these points afresh, starting from the groups there were. */
  regroup(points: readonly GroupPoint[], reach: number): ArmyGroup[] {
    const at = this.follow(points);
    const taken = new Set<number>();
    for (const g of this.groups) {
      g.ids = g.ids.filter((id) => Math.hypot(at.get(id)!.x - g.x, at.get(id)!.y - g.y) <= reach * KEEP);
      for (const id of g.ids) taken.add(id);
    }
    this.groups = this.groups.filter((g) => g.ids.length);
    for (const p of points) {
      if (taken.has(p.id)) continue;
      let best: ArmyGroup | null = null, bd = reach;
      for (const g of this.groups) {
        const d = g.side === p.side ? Math.hypot(p.x - g.x, p.y - g.y) : Infinity;
        if (d <= bd) {
          bd = d;
          best = g;
        }
      }
      if (best) best.ids.push(p.id);
      else this.groups.push({ side: p.side, ids: [p.id], x: p.x, y: p.y, role: p.role });
    }
    for (const g of this.groups) middle(g, at);
    // The larger takes in the smaller.
    this.groups.sort((a, b) => b.ids.length - a.ids.length || a.ids[0] - b.ids[0]);
    for (let i = 0; i < this.groups.length; i++)
      for (let j = this.groups.length - 1; j > i; j--) {
        const a = this.groups[i], b = this.groups[j];
        if (a.side !== b.side || Math.hypot(a.x - b.x, a.y - b.y) > reach * JOIN) continue;
        a.ids.push(...b.ids);
        this.groups.splice(j, 1);
        middle(a, at);
      }
    return this.groups;
  }

  /** The same groups, moved with their people (every frame, between two regroupings). */
  follow(points: readonly GroupPoint[]): Map<number, GroupPoint> {
    const at = new Map(points.map((p) => [p.id, p]));
    for (const g of this.groups) g.ids = g.ids.filter((id) => at.get(id)?.side === g.side);
    this.groups = this.groups.filter((g) => g.ids.length);
    for (const g of this.groups) middle(g, at);
    return at;
  }
}
