/**
 * Step 8: the Campfire and the Spirit Circle, the two gathering places of every village. Their layouts are shared by
 * the rules (where the Kin sit, stand and dance; what blocks walking) and the renderer (where it builds the stones,
 * seats and totem), so both agree. Pure integers: centimetres in the building's local frame (x across, z along its
 * facing, which looks towards the village centre) and angles in 6 degree steps (0 = +z, 15 = +x).
 */

/** cos(k x 6 degrees) x 1000, k = 0..59 (sin is index k + 45). */
export const COS60 = [1000, 995, 978, 951, 914, 866, 809, 743, 669, 588, 500, 407, 309, 208, 105, 0, -105, -208, -309, -407, -500, -588, -669, -743, -809, -866, -914, -951, -978, -995, -1000, -995, -978, -951, -914, -866, -809, -743, -669, -588, -500, -407, -309, -208, -105, 0, 105, 208, 309, 407, 500, 588, 669, 743, 809, 866, 914, 951, 978, 995];

/** Local point (x, z in cm) at radius r cm and angle step a (0 = +z, the open side; 15 = +x). */
export function polarCm(r: number, a: number): [number, number] {
  const k = ((a % 60) + 60) % 60;
  return [Math.trunc((r * COS60[(k + 45) % 60]) / 1000), Math.trunc((r * COS60[k]) / 1000)];
}

export const CAMPFIRE_LAYOUT = {
  /** Footprint, cells (a square). */
  cells: 2,
  /** Fire ring: stone centres at this radius; Kin keep this far from the fire's middle. */
  ringR: 75,
  blockR: 110,
  /** Log seats: their middles at benchR, at these angles (a gap at the front, towards the dance ground). */
  benchR: 262,
  benchA: [8, 15, 23, 30, 38, 45, 53] as readonly number[],
  /** Two places to sit on each seat: at seatR, two steps either side of the seat's angle. */
  seatR: 200,
  seatOff: [-2, 2] as readonly number[],
  /** Standing talk rings round the fire: their centres, in rows (radius, angle steps); the front stays open. */
  stands: [
    { r: 420, a: [10, 20, 30, 40, 50] },
    { r: 650, a: [8, 14, 20, 26, 30, 34, 40, 46, 52] },
    { r: 880, a: [6, 11, 16, 21, 26, 30, 34, 39, 44, 49, 54] },
  ] as readonly { r: number; a: readonly number[] }[],
  /** Overflow: Kin who find no place stand watching in a loose ring this far out (plus up to watchJitter). */
  watchR: 1100,
  watchJitter: 300,
  /** The dance ground: a cleared circle in front of the fire (towards the village centre). */
  danceZ: 470,
  danceR: 150,
  /** Night watch: close to the fire, warming their hands. */
  warmR: 150,
  /** The banner pole, at the back. */
  bannerA: 34,
  bannerR: 380,
} as const;

export const CIRCLE_LAYOUT = {
  cells: 3,
  /** A horseshoe of standing stones open towards the village centre (+z), the totem at the back. */
  stoneR: 340,
  stoneA: [6, 12, 18, 24, 36, 42, 48, 54] as readonly number[],
  /** Heights (cm) of the stones in order: 2-2.5 m. */
  stoneH: [205, 232, 218, 248, 241, 214, 236, 210] as readonly number[],
  stoneBlockR: 60,
  totemA: 30,
  totemR: 330,
  totemBlockR: 50,
  /** Where the Spiritcaller stands late at night: in the circle, facing the totem. */
  callerZ: 60,
} as const;

/** The seats' sitting places (local cm, and the angle step the person faces from: towards the fire). */
export function campfireSeats(): { x: number; z: number }[] {
  const L = CAMPFIRE_LAYOUT;
  const out: { x: number; z: number }[] = [];
  for (const a of L.benchA) for (const o of L.seatOff) {
    const [x, z] = polarCm(L.seatR, a + o);
    out.push({ x, z });
  }
  return out;
}

/** The standing stones (local cm, height cm, the angle step they stand at). */
export function circleStones(): { x: number; z: number; h: number; a: number }[] {
  const L = CIRCLE_LAYOUT;
  return L.stoneA.map((a, k) => {
    const [x, z] = polarCm(L.stoneR, a);
    return { x, z, h: L.stoneH[k], a };
  });
}
