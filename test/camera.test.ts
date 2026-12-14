import { MathUtils, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  CameraRig, CLOSE_TILT_DEG, FOV_DEG, KNEE_ALTITUDE, MAX_ALTITUDE, MAX_TILT_DEG, MIN_ALTITUDE, MIN_CLEARANCE, PLANET_FILL,
  dampStep, tiltForAltitude,
} from '../src/render/cameraRig';
import { PLANET_RADIUS } from '../src/render/planet';

const R = PLANET_RADIUS;
const DT = 1 / 60;

/** Deterministic test randomness. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDir(r: () => number): Vector3 {
  const z = r() * 2 - 1;
  const a = r() * Math.PI * 2;
  const s = Math.sqrt(1 - z * z);
  return new Vector3(s * Math.cos(a), z, s * Math.sin(a));
}

/** Bumpy test terrain (0..40 m) so clearance is really exercised. */
const hills = (d: Vector3): number => 20 + 20 * Math.sin(d.x * 23) * Math.cos(d.y * 17) * Math.sin(d.z * 11 + 1);

describe('tilt curve', () => {
  it('uses the step 1b lens and range: 35 deg FOV, 10 m closest, planet fills 85% at the farthest', () => {
    expect(FOV_DEG).toBe(35);
    expect(MIN_ALTITUDE).toBe(10);
    // Farthest altitude scales with the planet: ~573 m at R = 200 (~2,004 m at R = 700).
    expect(MAX_ALTITUDE / PLANET_RADIUS).toBeGreaterThan(2.8);
    expect(MAX_ALTITUDE / PLANET_RADIUS).toBeLessThan(2.92);
  });

  // 60-65 deg on the 200 m planet (63-68 on the 700 m one): the horizon dips more, see CLOSE_TILT_DEG.
  it('is ~60-65 deg at 10 m, 50 deg by 60 m, and 0 (planet centre) at the farthest', () => {
    expect(tiltForAltitude(MIN_ALTITUDE)).toBeCloseTo(CLOSE_TILT_DEG, 6);
    expect(CLOSE_TILT_DEG).toBeGreaterThanOrEqual(60);
    expect(CLOSE_TILT_DEG).toBeLessThanOrEqual(65);
    expect(CLOSE_TILT_DEG).toBeLessThanOrEqual(MAX_TILT_DEG);
    expect(KNEE_ALTITUDE).toBe(60);
    expect(tiltForAltitude(60)).toBeCloseTo(50, 6);
    expect(tiltForAltitude(30)).toBeGreaterThan(50);
    expect(tiltForAltitude(30)).toBeLessThan(CLOSE_TILT_DEG);
    expect(tiltForAltitude(MAX_ALTITUDE)).toBeCloseTo(0, 9);
  });

  it('never changes direction (monotonic) and has no jumps', () => {
    let prev = Infinity;
    for (let i = 0; i <= 2000; i++) {
      const alt = MIN_ALTITUDE * Math.pow(MAX_ALTITUDE / MIN_ALTITUDE, i / 2000);
      const t = tiltForAltitude(alt);
      expect(t).toBeLessThanOrEqual(prev + 1e-12);
      if (prev !== Infinity) expect(prev - t).toBeLessThan(0.1);
      prev = t;
    }
  });

  it('right-drag tilt never takes the view above 70 deg from straight down', () => {
    const rig = new CameraRig(16 / 9);
    for (let i = 0; i <= 60; i++) {
      const alt = MIN_ALTITUDE * Math.pow(MAX_ALTITUDE / MIN_ALTITUDE, i / 60);
      rig.setView(new Vector3(0.1, 0.9, 0.3), alt, 0);
      rig.tiltBy(1000); // way past +10
      for (let k = 0; k < 120; k++) rig.update(DT);
      expect(rig.tiltDeg).toBeLessThanOrEqual(MAX_TILT_DEG + 1e-9);
      expect(rig.tiltDeg).toBeLessThanOrEqual(tiltForAltitude(alt) + 10 + 1e-6);
      rig.tiltBy(-1000);
      for (let k = 0; k < 120; k++) rig.update(DT);
      expect(rig.tiltDeg).toBeGreaterThanOrEqual(Math.max(0, tiltForAltitude(alt) - 10) - 1e-6);
    }
    expect(MAX_TILT_DEG).toBe(70);
  });

  it('at the farthest zoom the camera looks straight at the planet centre', () => {
    const rig = new CameraRig(16 / 9);
    rig.setView(randomDir(rng(3)), MAX_ALTITUDE, 37);
    const look = new Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion);
    const toCentre = rig.eye.clone().negate().normalize();
    expect(look.dot(toCentre)).toBeGreaterThan(1 - 1e-9);
  });
});

describe('zoom range', () => {
  it('closest zoom: a 1.75 m person at the screen centre is about 1/8 of the screen height', () => {
    const rig = new CameraRig(2560 / 1440);
    rig.setView(new Vector3(0.3, 0.8, 0.5), MIN_ALTITUDE, 0);
    const feet = rig.focus.clone();
    const head = feet.clone().addScaledVector(rig.up, 1.75);
    const frac = Math.abs(head.project(rig.camera).y - feet.project(rig.camera).y) / 2;
    // Within 20% of 1/8.
    expect(frac).toBeGreaterThan(0.125 * 0.8);
    expect(frac).toBeLessThan(0.125 * 1.2);
    // Eye is ~10 m above the ground.
    expect(rig.eyeClearance()).toBeGreaterThan(9.9);
    expect(rig.eyeClearance()).toBeLessThan(11);
  });

  it('closest zoom: a thin band of sky (5-10% of the screen) shows above the horizon, and the far plane reaches it', () => {
    const rig = new CameraRig(2560 / 1440);
    rig.setView(new Vector3(-0.2, 0.4, 0.9), MIN_ALTITUDE, 0);
    // Scan down the centre column from the top until rays hit the ground.
    let y = 1;
    while (y > 0 && !rig.ndcToGround(0, y)) y -= 0.0005;
    const band = (1 - y) / 2;
    expect(band).toBeGreaterThan(0.05);
    expect(band).toBeLessThan(0.10);
    // The horizon point (just below the band) is inside the far plane, with margin.
    const p = rig.ndcToGround(0, y)!;
    const viewDir = new Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion);
    const depth = p.clone().sub(rig.camera.position).dot(viewDir);
    expect(depth).toBeLessThan(rig.camera.far * 0.8);
    expect(rig.camera.near).toBeLessThan(rig.eyeClearance() * 0.5);
  });

  it('farthest zoom: the planet fills about 85% of the screen height', () => {
    const rig = new CameraRig(2560 / 1440);
    rig.setView(new Vector3(1, 0, 0), MAX_ALTITUDE, 0);
    const d = rig.eye.length();
    const frac = Math.tan(Math.asin(R / d)) / Math.tan(MathUtils.degToRad(FOV_DEG / 2));
    expect(frac).toBeCloseTo(PLANET_FILL, 3);
  });

  it('altitude is clamped to [closest, farthest] whatever input arrives', () => {
    const rig = new CameraRig();
    const inputs = [1e9, -1e9, 50, -50, 0.3, -0.3, NaN, Infinity, -Infinity, 1e-12];
    for (const s of inputs) {
      rig.zoomBy(s);
      for (let i = 0; i < 30; i++) rig.update(DT);
      expect(rig.targetAltitude).toBeGreaterThanOrEqual(MIN_ALTITUDE - 1e-9);
      expect(rig.targetAltitude).toBeLessThanOrEqual(MAX_ALTITUDE + 1e-9);
      expect(rig.altitude).toBeGreaterThanOrEqual(MIN_ALTITUDE - 1e-6);
      expect(rig.altitude).toBeLessThanOrEqual(MAX_ALTITUDE + 1e-6);
    }
    for (const a of [0, -5, 1e7, NaN]) {
      rig.setView(new Vector3(0, 1, 0), a, 0);
      expect(Number.isFinite(rig.altitude)).toBe(true);
      expect(rig.altitude).toBeGreaterThanOrEqual(MIN_ALTITUDE - 1e-9);
      expect(rig.altitude).toBeLessThanOrEqual(MAX_ALTITUDE + 1e-9);
    }
  });
});

describe('ground clearance', () => {
  it('eye stays >= 3 m above the ground for 1,000 random positions, headings, zooms and tilts', () => {
    const r = rng(42);
    const rig = new CameraRig(16 / 9, hills);
    let worst = Infinity;
    for (let i = 0; i < 1000; i++) {
      const alt = MIN_ALTITUDE * Math.pow(MAX_ALTITUDE / MIN_ALTITUDE, r());
      rig.setView(randomDir(r), alt, r() * 360);
      rig.tiltBy((r() * 2 - 1) * 20);
      rig.moveBy((r() * 2 - 1) * 200, (r() * 2 - 1) * 200);
      for (let k = 0; k < 5; k++) rig.update(DT);
      worst = Math.min(worst, rig.eyeClearance());
      // The near plane never reaches the ground below the eye.
      expect(rig.camera.near).toBeLessThan(rig.eyeClearance());
    }
    expect(worst).toBeGreaterThanOrEqual(MIN_CLEARANCE - 1e-6);
  });
});

describe('pole safety', () => {
  it('moving through both poles keeps the camera up vector and heading continuous', () => {
    const rig = new CameraRig(16 / 9);
    rig.setView(new Vector3(0, 0, 1), MIN_ALTITUDE, 0); // on the equator, facing north
    const prevQ = new Quaternion().copy(rig.camera.quaternion);
    const prevUp = new Vector3().copy(rig.camera.up);
    let maxStep = 0;
    let passedNorth = false;
    let passedSouth = false;
    // Walk forward one full great circle (through north pole, then south pole).
    const stepM = 2;
    const steps = Math.ceil((2 * Math.PI * R) / stepM) + 200;
    for (let i = 0; i < steps; i++) {
      rig.moveBy(0, stepM);
      rig.update(DT);
      if (rig.up.y > 0.9999) passedNorth = true;
      if (rig.up.y < -0.9999) passedSouth = true;
      maxStep = Math.max(maxStep, rig.camera.quaternion.angleTo(prevQ));
      const upTurn = rig.camera.up.angleTo(prevUp);
      expect(upTurn).toBeLessThan(0.02);
      prevQ.copy(rig.camera.quaternion);
      prevUp.copy(rig.camera.up);
    }
    expect(passedNorth).toBe(true);
    expect(passedSouth).toBe(true);
    expect(maxStep).toBeLessThan(0.02); // no sudden jump anywhere (2 m steps -> ~0.004 rad)
  });

  it('right vector never flips while circling at a pole', () => {
    const rig = new CameraRig(16 / 9);
    rig.setView(new Vector3(0, 1, 0), MIN_ALTITUDE, 0);
    let prev = rig.right.clone();
    for (let i = 0; i < 2000; i++) {
      rig.rotateBy(0.01);
      rig.moveBy(1, 0);
      rig.update(DT);
      expect(rig.right.angleTo(prev)).toBeLessThan(0.05);
      prev = rig.right.clone();
    }
  });
});

describe('grab-drag and zoom-to-cursor', () => {
  it('dragging from A to B leaves the grabbed ground point under B', () => {
    for (const alt of [MIN_ALTITUDE, 120, 600]) {
      const rig = new CameraRig(16 / 9);
      rig.setView(new Vector3(0.2, 0.7, 0.4), alt, 30);
      const A: [number, number] = [-0.3, -0.2];
      const B: [number, number] = [0.25, 0.3];
      const p = rig.ndcToGround(A[0], A[1]);
      expect(p).not.toBeNull();
      const grabbed = p!.clone();
      // Drag in 10 pointer moves, rendering frames in between.
      rig.anchor = { ndcX: A[0], ndcY: A[1], point: grabbed };
      for (let i = 1; i <= 10; i++) {
        rig.anchor.ndcX = A[0] + ((B[0] - A[0]) * i) / 10;
        rig.anchor.ndcY = A[1] + ((B[1] - A[1]) * i) / 10;
        rig.applyAnchor();
        rig.update(DT);
      }
      rig.anchor = null;
      for (let i = 0; i < 60; i++) rig.update(DT); // let go: nothing may drift
      const under = rig.ndcToGround(B[0], B[1])!;
      expect(under.distanceTo(grabbed)).toBeLessThan(0.05 + alt * 0.0005);
    }
  });

  it('zooming keeps the ground point under the cursor', () => {
    const rig = new CameraRig(16 / 9);
    rig.setView(new Vector3(-0.4, 0.5, 0.7), 300, 0);
    const c: [number, number] = [0.5, -0.4];
    const p = rig.ndcToGround(c[0], c[1])!.clone();
    rig.anchor = { ndcX: c[0], ndcY: c[1], point: p };
    for (const steps of [-0.5, -0.5, -1, 0.3]) {
      rig.zoomBy(steps);
      for (let i = 0; i < 20; i++) {
        rig.update(DT);
        expect(rig.ndcToGround(c[0], c[1])!.distanceTo(p)).toBeLessThan(0.05);
      }
    }
  });

  it('screenToGround returns null for the sky', () => {
    const rig = new CameraRig(16 / 9);
    rig.setView(new Vector3(0, 1, 0), MAX_ALTITUDE, 0);
    expect(rig.ndcToGround(0.99, 0.99)).toBeNull();
    expect(rig.ndcToGround(0, 0)).not.toBeNull();
  });
});

describe('feel', () => {
  it('critically damped step: no overshoot from rest, and frame-rate independent', () => {
    let x60 = 10, v60 = 0, x144 = 10, v144 = 0;
    for (let i = 0; i < 60; i++) {
      [x60, v60] = dampStep(x60, v60, 10, 1 / 60);
      expect(x60).toBeGreaterThanOrEqual(0);
    }
    for (let i = 0; i < 144; i++) [x144, v144] = dampStep(x144, v144, 10, 1 / 144);
    expect(Math.abs(x60 - x144)).toBeLessThan(1e-9);
    expect(Math.abs(v60 - v144)).toBeLessThan(1e-9);
  });

  it('easing follows the same path at 60 and 144 fps, and nothing drifts after it settles', () => {
    const run = (fps: number): Vector3[] => {
      const rig = new CameraRig(16 / 9);
      rig.setView(new Vector3(0, 0.6, 0.8), 200, 10);
      // One input burst (move, turn, zoom, tilt), then let it ease.
      rig.moveBy(15, 40);
      rig.rotateBy(0.5);
      rig.zoomBy(-0.6);
      rig.tiltBy(6);
      const samples: Vector3[] = [];
      const dt = 1 / fps;
      for (let i = 1; i <= fps * 3; i++) {
        rig.update(dt);
        if (i % (fps / 4) === 0) samples.push(rig.eye.clone()); // every 0.25 s
      }
      const settled = rig.eye.clone();
      for (let i = 0; i < fps * 2; i++) rig.update(dt);
      expect(rig.eye.distanceTo(settled)).toBeLessThan(1e-3);
      return samples;
    };
    const a = run(60);
    const b = run(144);
    a.forEach((p, i) => expect(p.distanceTo(b[i])).toBeLessThan(1e-3));
  });

  it('camera update costs well under 0.1 ms', () => {
    const rig = new CameraRig(16 / 9);
    rig.setView(new Vector3(0, 0.6, 0.8), 200, 10);
    for (let i = 0; i < 2000; i++) { rig.moveBy(0.1, 0.2); rig.update(DT); }
    const n = 20000;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { rig.moveBy(0.1, 0.2); rig.update(DT); }
    const ms = (performance.now() - t0) / n;
    expect(ms).toBeLessThan(0.02);
  });
});
