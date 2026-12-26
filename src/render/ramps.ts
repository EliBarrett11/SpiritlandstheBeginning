/**
 * Step 168: Rising Paths as the ground is drawn. The rules keep heights every 3 m, which rounds off and scallops a
 * path's edges; the path itself is a simple shape (a level top, steep straight sides, square ends), so the drawn ground
 * follows that shape exactly wherever a path was laid (HeightField.hDraw). This holds what it needs: per grid point,
 * the path laid over it and the ground's height without it, and each path's line. Plain data, so the terrain workers
 * can be sent it. Graphics only: it reads the rules (Spells.ramps, rampOf, rampH0, rampH1) and never changes them.
 */
import { SPHERE_UNITS } from '../sim/cube';
import { GRID_N, PLANET_RADIUS_M } from '../sim/planetConstants';
import { LAND, type Spells } from '../sim/spells';

/** Numbers per path in `list`: both ends (m, on the sphere), heights there (m), ticks since it was cast. */
export const RAMP_STRIDE = 9;
const NP = (GRID_N + 1) * (GRID_N + 1);

/** What it reads of the rules. */
export interface RampSource {
  readonly spells: Pick<Spells, 'ramps' | 'rampOf' | 'rampH0' | 'rampH1'>;
  readonly graph: { readonly idOf: readonly Int32Array[] };
  readonly heights: readonly Int32Array[];
  /** The rules' tick now. */
  readonly tick: () => number;
}

export class RampGrid {
  /** Per face and grid point: the path over it (its number + 1; 0 none), and the ground's height without it (cm). */
  readonly own = Array.from({ length: 6 }, () => new Uint16Array(NP));
  readonly bare = Array.from({ length: 6 }, () => new Int32Array(NP));
  list: Float64Array = new Float64Array(0);

  /** Whether there is any path yet (until then the ground is drawn as if this were not here). */
  get any(): boolean {
    return this.list.length > 0;
  }

  /** Reads the rules' paths and the points of one box of a face (or, with no box, of the whole planet). */
  read(src: RampSource, face = -1, i0 = 0, j0 = 0, i1 = GRID_N, j1 = GRID_N): void {
    const { ramps, rampOf, rampH0, rampH1 } = src.spells;
    if (!ramps.length) return;
    const now = src.tick(), k = PLANET_RADIUS_M / SPHERE_UNITS;
    const list = new Float64Array(ramps.length * RAMP_STRIDE);
    ramps.forEach((r, n) => list.set([r.a[0] * k, r.a[1] * k, r.a[2] * k, r.b[0] * k, r.b[1] * k, r.b[2] * k, r.ha / 100, r.hb / 100, now - r.t0], n * RAMP_STRIDE));
    this.list = list;
    for (let f = face < 0 ? 0 : face; f <= (face < 0 ? 5 : face); f++) {
      const ids = src.graph.idOf[f], hs = src.heights[f], own = this.own[f], bare = this.bare[f];
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const q = j * (GRID_N + 1) + i, p = ids[q], n = rampOf[p];
          // Ground another spell or a building has moved since is no longer the path's.
          const live = n > 0 && (now - ramps[n - 1].t0 <= ramps[n - 1].end || hs[q] === rampH1[p]);
          own[q] = live ? n : 0;
          bare[q] = live ? rampH0[p] : hs[q];
        }
    }
  }
}

const at = new Float64Array(2);

/**
 * The ground's height (m) with path n over ground `bare` high (m), at the point (x, y, z) m from the planet's centre
 * (on the sphere of its radius): the same shape as the rules' (Spells.shape), without their grid's margin.
 */
export function rampHeight(list: Float64Array, n: number, x: number, y: number, z: number, bare: number, rough = 0): number {
  const B = LAND.bridge, o = n * RAMP_STRIDE;
  along(list, o, x, y, z);
  const past = Math.max(0, -at[0], at[0] - 1) * Math.hypot(list[o + 3] - list[o], list[o + 4] - list[o + 1], list[o + 5] - list[o + 2]);
  const t = Math.min(1, Math.max(0, at[0]));
  const top = Math.max(list[o + 6] + (list[o + 7] - list[o + 6]) * t, B.minCm / 100) + rough;
  const off = (Math.max(0, at[1] - B.halfWidthCm / 100) * B.slopeCmPerM + past * B.endCmPerM) / 100;
  const want = Math.min(top + off, Math.max(top - off, bare));
  // While it rises: rolling out from her end, as the rules' points do.
  const s = Math.min(1, Math.max(0, (list[o + 8] - t * (B.riseTicks - B.eachTicks)) / B.eachTicks));
  return bare + (want - bare) * s * s * (3 - 2 * s);
}

/** Into `at`: how far along the path (0..1) and how far to its side (m) a point is. */
function along(list: Float64Array, o: number, x: number, y: number, z: number): void {
  const ax = list[o], ay = list[o + 1], az = list[o + 2];
  const bx = list[o + 3] - ax, by = list[o + 4] - ay, bz = list[o + 5] - az;
  const px = x - ax, py = y - ay, pz = z - az;
  const t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz);
  at[0] = t;
  at[1] = Math.hypot(px - bx * t, py - by * t, pz - bz * t);
}
