/**
 * Step 13a-fix: picking buildings by the camera ray (src/input/buildingPick.ts) with a fake camera.
 * - A click on each lodge's roof, from tilt 50 and 66 degrees, at the closest and a mid zoom, from four sides, picks it.
 * - A click on the ground 10 m from it (towards the camera, or to either side) does not.
 * - With two buildings on the ray the nearer wins; a plot picks low (no roof yet).
 */
import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { boxTop, pickBuilding, PICK_BOXES, type PickItem } from '../src/input/buildingPick';
import { CAMPFIRE, HUT, LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, PROGRESS_FULL } from '../src/sim/buildings';
import { FOV_DEG } from '../src/render/cameraRig';

const R = 200;
/** The village ground, 10 m above the sea (as village 0 is: the old pick never reached a lodge there). */
const BASE = 10;
const FWD = [0, 0, 1], SIDE = [1, 0, 0];
/** Each lodge's roof middle (m, its own frame: x across, y up over its ground, z towards the door; from lodgeKit). */
const ROOFS: [number, number[]][] = [
  [LODGE_SHIELD, [-0.95, 4.4, -0.15]],
  [LODGE_EMBER, [-0.45, 3.4, -0.2]],
  [LODGE_TRUTH, [0, 4.5, -0.35]],
  [LODGE_SHADE, [0, 1.5, -0.45]],
];

/** A point of the lodge's frame in the world (the lodge on the top of the planet, its door looking +z). */
const world = (x: number, y: number, z: number): Vector3 =>
  new Vector3(SIDE[0] * x + FWD[0] * z, R + BASE + y, SIDE[2] * x + FWD[2] * z);

/** The game camera's pose: looking at the ground at `focus` from `alt` m up, tilted `tilt` deg from straight down. */
function camera(focus: Vector3, alt: number, tilt: number, heading: number): PerspectiveCamera {
  const c = new PerspectiveCamera(FOV_DEG, 16 / 9, 0.1, 2000);
  const t = (tilt * Math.PI) / 180, h = (heading * Math.PI) / 180;
  // Backwards (away from where it looks) along the heading, and up.
  const back = new Vector3(-Math.sin(h), 0, -Math.cos(h));
  c.position.copy(focus).addScaledVector(new Vector3(0, 1, 0), alt).addScaledVector(back, alt * Math.tan(t));
  c.up.set(0, 1, 0);
  c.lookAt(focus);
  c.updateMatrixWorld(true);
  c.updateProjectionMatrix();
  return c;
}

/** The ray through the screen point where a world point shows (as a click there sends it). */
function clickRay(c: PerspectiveCamera, p: Vector3): { o: number[]; d: number[]; ndc: Vector3 } {
  const ndc = p.clone().project(c);
  const rc = new Raycaster();
  rc.setFromCamera(new Vector2(ndc.x, ndc.y), c);
  return { o: rc.ray.origin.toArray(), d: rc.ray.direction.toArray(), ndc };
}

const item = (id: number, type: number, at: number[] = [0, 0], progress = PROGRESS_FULL): PickItem => {
  // A building `at` (x, z m) from the first, on the same flat top of the planet (near enough for tens of metres).
  const p = new Vector3(at[0], R, at[1]).normalize();
  return { id, type, up: p.toArray(), fwd: FWD, base: BASE, progress };
};

describe('13a-fix: picking buildings by the camera ray', () => {
  for (const [type, roof] of ROOFS)
    it(`lodge ${type}: its roof picks it from tilt 50 and 66, closest and mid zoom, all sides; the ground 13 m off does not`, () => {
      const items = [item(1, type)];
      for (const tilt of [50, 66])
        for (const alt of [10, 40])
          for (const heading of [0, 90, 180, 270]) {
            const c = camera(world(0, 0, 0), alt, tilt, heading);
            const r = clickRay(c, world(roof[0], roof[1], roof[2]));
            expect(Math.abs(r.ndc.x) < 1 && Math.abs(r.ndc.y) < 1, 'the roof is on screen').toBe(true);
            expect(pickBuilding(r.o, r.d, items, R)?.id, `roof, tilt ${tilt} alt ${alt} heading ${heading}`).toBe(1);
            // The ground 10 m from the middle: towards the camera, and to either side of the view.
            const h = (heading * Math.PI) / 180;
            const toCam = [-Math.sin(h), -Math.cos(h)], across = [Math.cos(h), -Math.sin(h)];
            for (const v of [toCam, across, [-across[0], -across[1]]]) {
              const g = clickRay(c, world(v[0] * 13, 0, v[1] * 13)); // step 50: the big lodges are 4/3 wider
              expect(pickBuilding(g.o, g.d, items, R), `ground 13 m off, tilt ${tilt} alt ${alt} heading ${heading}`).toBeNull();
            }
          }
    });

  it('walls and the door pick the lodge too (seen from the front)', () => {
    const items = [item(1, LODGE_SHIELD)];
    const c = camera(world(0, 0, 0), 10, 62, 180);
    for (const p of [world(-0.95, 1.2, 2.0), world(1.5, 1.5, -1), world(-0.95, 0.8, 3.6)]) {
      const r = clickRay(c, p);
      expect(pickBuilding(r.o, r.d, items, R)?.id).toBe(1);
    }
  });

  it('the nearer of two buildings on the ray wins', () => {
    // A Hut in front (towards the camera) of a lodge; the camera looks over the Hut at the lodge.
    const items = [item(1, LODGE_TRUTH), item(2, HUT, [0, 9]), item(3, CAMPFIRE, [12, 0])];
    const c = camera(world(0, 0, 0), 12, 66, 180);
    const hutRoof = clickRay(c, world(0, 3.5, 9));
    expect(pickBuilding(hutRoof.o, hutRoof.d, items, R)?.id).toBe(2);
    const lodgeRoof = clickRay(c, world(0, 4.5, -0.35));
    expect(pickBuilding(lodgeRoof.o, lodgeRoof.d, items, R)?.id).toBe(1);
  });

  it('a plot or new site picks low: its box grows with the building', () => {
    const b = PICK_BOXES[LODGE_SHIELD];
    expect(boxTop(b, 0)).toBeLessThan(2);
    expect(boxTop(b, PROGRESS_FULL)).toBe(b.y1);
    const c = camera(world(0, 0, 0), 10, 62, 180);
    // A click where the finished roof would be finds nothing on a bare plot (the ground behind it is not the plot).
    const r = clickRay(c, world(-0.95, 4.4, -2.5));
    expect(pickBuilding(r.o, r.d, [item(1, LODGE_SHIELD, [0, 0], 0)], R)).toBeNull();
    expect(pickBuilding(r.o, r.d, [item(1, LODGE_SHIELD)], R)?.id).toBe(1);
  });

  it('costs well under 0.1 ms for a village of buildings', () => {
    const items = Array.from({ length: 60 }, (_, k) => item(k + 1, LODGE_SHIELD + (k % 4), [((k % 8) - 4) * 11, (Math.trunc(k / 8) - 4) * 11]));
    const c = camera(world(0, 0, 0), 40, 50, 30);
    const r = clickRay(c, world(0, 4, 0));
    for (let k = 0; k < 200; k++) pickBuilding(r.o, r.d, items, R);
    const t0 = performance.now();
    for (let k = 0; k < 1000; k++) pickBuilding(r.o, r.d, items, R);
    expect((performance.now() - t0) / 1000).toBeLessThan(0.1);
  });
});
