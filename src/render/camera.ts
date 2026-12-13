import * as THREE from 'three/webgpu';
import { PLANET_RADIUS } from './scene';

export const MIN_ALTITUDE = 30;
export const MAX_ALTITUDE = 3000;

export interface View {
  /** Latitude / longitude of the surface point the camera looks at, radians. */
  lat: number;
  lon: number;
  /** Camera height above the surface, metres. */
  altitude: number;
}

/**
 * Placeholder orbit camera (the real camera is step 1).
 * Looks at a surface point; tilts towards the horizon when close, straight down when far.
 */
export class OrbitCamera {
  readonly camera: THREE.PerspectiveCamera;
  view: View = { lat: 0.35, lon: 0.4, altitude: 400 };
  private target: View = { ...this.view };
  private dragging = false;
  private lastX = 0;
  private lastY = 0;

  constructor(el: HTMLElement) {
    this.camera = new THREE.PerspectiveCamera(50, 1, 1, 10000);
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointerup', (e) => {
      this.dragging = false;
      el.releasePointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      // Pan speed proportional to altitude so dragging feels the same at every zoom.
      const radPerPx = (this.target.altitude + 20) / PLANET_RADIUS / 900;
      this.target.lon -= dx * radPerPx / Math.max(0.2, Math.cos(this.target.lat));
      this.target.lat = THREE.MathUtils.clamp(this.target.lat + dy * radPerPx, -1.45, 1.45);
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const f = Math.exp(e.deltaY * 0.0015);
        this.target.altitude = THREE.MathUtils.clamp(this.target.altitude * f, MIN_ALTITUDE, MAX_ALTITUDE);
      },
      { passive: false },
    );
  }

  /** Jump straight to a view (used by tools). */
  setView(v: Partial<View>): void {
    Object.assign(this.target, v);
    this.target.altitude = THREE.MathUtils.clamp(this.target.altitude, MIN_ALTITUDE, MAX_ALTITUDE);
    Object.assign(this.view, this.target);
    this.update(0);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  private readonly up = new THREE.Vector3();
  private readonly north = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  update(dt: number): void {
    const k = dt > 0 ? 1 - Math.exp(-dt * 10) : 1;
    const v = this.view;
    v.lat += (this.target.lat - v.lat) * k;
    v.lon += (this.target.lon - v.lon) * k;
    v.altitude = Math.exp(Math.log(v.altitude) + (Math.log(this.target.altitude) - Math.log(v.altitude)) * k);

    const cl = Math.cos(v.lat);
    this.up.set(cl * Math.sin(v.lon), Math.sin(v.lat), cl * Math.cos(v.lon));
    // Local north on the sphere at the look point.
    this.north.set(-Math.sin(v.lat) * Math.sin(v.lon), Math.cos(v.lat), -Math.sin(v.lat) * Math.cos(v.lon));
    this.look.copy(this.up).multiplyScalar(PLANET_RADIUS);

    // Tilt: ~65 deg from vertical at 30 m, straight down at ~1.5 km and above.
    const t = THREE.MathUtils.clamp(Math.log(v.altitude / MIN_ALTITUDE) / Math.log(1500 / MIN_ALTITUDE), 0, 1);
    const tilt = THREE.MathUtils.degToRad(65) * (1 - t) * (1 - t);
    const cam = this.camera;
    cam.position
      .copy(this.look)
      .addScaledVector(this.up, v.altitude * Math.cos(tilt))
      .addScaledVector(this.north, -v.altitude * Math.sin(tilt));
    cam.up.copy(tilt > 0.01 ? this.up : this.north);
    cam.lookAt(this.look);

    // Near/far scale with distance so depth precision is good at both ends.
    const r = cam.position.length();
    const height = r - PLANET_RADIUS;
    const horizon = Math.sqrt(Math.max(0, r * r - PLANET_RADIUS * PLANET_RADIUS));
    cam.near = THREE.MathUtils.clamp(height * 0.02, 0.1, 50);
    cam.far = horizon + PLANET_RADIUS * 0.5 + 100;
    cam.updateProjectionMatrix();
  }
}
