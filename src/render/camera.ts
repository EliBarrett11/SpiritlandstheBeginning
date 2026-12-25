import { clearanceHeight, surfaceHeight } from './planet';
import { MathUtils, Vector3 } from 'three';
import { CameraRig, type Anchor } from './cameraRig';
import { villageDir } from './villages';

export { FOV_DEG, MIN_ALTITUDE, MAX_ALTITUDE } from './cameraRig';

/** Home: village 0 at this altitude. */
export const HOME_ALTITUDE = 120;
/** Seconds to cross one screen height with keys or edge scrolling, at any zoom. */
const SCREEN_CROSS_SECONDS = 1.6;
/** Q/E turn speed, rad/s. */
const TURN_SPEED = 1.6;
const EDGE_PX = 8;
const WHEEL_ZOOM_PER_PIXEL = 0.0022; // one 100 px notch = x1.25 altitude
const RIGHT_DRAG_TURN_PER_PX = 0.005; // rad per pixel
const RIGHT_DRAG_TILT_PER_PX = 0.08; // degrees per pixel

const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1],
  KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export interface ViewSpec {
  /** Surface direction (any length), or lat/lon in degrees. */
  dir?: [number, number, number];
  lat?: number;
  lon?: number;
  /** Face towards this surface direction (overrides heading). */
  toward?: [number, number, number];
  altitude?: number;
  /** Degrees clockwise from north. */
  heading?: number;
}

/**
 * The game camera: CameraRig (maths) + mouse/keyboard/edge input.
 * Wheel = zoom to cursor, right-drag = turn (and small tilt), whatever is selected (step 133: Alt+right-drag draws
 * your selected units' formation line), middle/left-drag = grab the land,
 * WASD/arrows = move, Q/E = turn, Home = fly to village 0, screen-edge scrolling.
 */
export class GameCamera {
  /** Left-drag grabs the land (step 7b turns this off in the game: left-drag box-selects Kin). */
  leftGrabs = true;
  /** Step 9a: a key the orders use just now (S = Stop while your Kin are selected): the camera leaves it alone. */
  keyTaken: (code: string) => boolean = () => false;
  /** Step 17a: an Alt+right-drag that starts here is the game's (a formation line), not a turn. A plain right-drag always turns. */
  rightDragTaken: (x: number, y: number) => boolean = () => false;
  /** Step 9b: the wheel is used for something else just now (turning a Hut plot being placed): no zoom. */
  wheelTaken: (e: WheelEvent) => boolean = () => false;
  /** Step 102: what the camera stays with (its ground direction now; null when it is gone), or null. Moving it yourself ends it. */
  follow: (() => Vector3 | null) | null = null;
  private followFlights = 0;
  readonly rig: CameraRig;
  edgeScroll: boolean;

  private readonly keys = new Set<string>();
  private pointerX = -1;
  private pointerY = -1;
  private pointerInside = false;
  private grabbing = false;
  private turning = false;
  private lastX = 0;
  private lastY = 0;
  private zoomAnchorAt: [number, number] | null = null;

  /** Step 40: `homeVillage` is the player's village (the start view and the Home key). */
  constructor(private readonly el: HTMLElement, edgeScroll: boolean, private readonly homeVillage = 0) {
    this.rig = new CameraRig(el.clientWidth / Math.max(1, el.clientHeight), surfaceHeight, clearanceHeight);
    this.edgeScroll = edgeScroll;
    this.rig.setView(villageDir(this.homeVillage), HOME_ALTITUDE, 0);

    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    el.addEventListener('pointerup', (e) => this.onPointerUp(e));
    el.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // Pointer inside the window (for edge scrolling).
    window.addEventListener('pointermove', (e) => {
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      this.pointerInside = true;
    });
    document.addEventListener('pointerleave', () => (this.pointerInside = false));
    document.documentElement.addEventListener('pointerleave', () => (this.pointerInside = false));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.pointerInside = false;
    });
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
  }

  get camera() {
    return this.rig.camera;
  }

  setAspect(aspect: number): void {
    this.rig.camera.aspect = aspect;
    this.rig.pose();
  }

  /** Screen pixel (relative to the canvas) to the ground point under it, or null for sky. */
  screenToGround(x: number, y: number, out = new Vector3()): Vector3 | null {
    const [nx, ny] = this.toNdc(x, y);
    return this.rig.ndcToGround(nx, ny, out);
  }

  setView(v: ViewSpec): void {
    const dir = v.dir
      ? new Vector3(...v.dir)
      : (() => {
          const lat = MathUtils.degToRad(v.lat ?? 0);
          const lon = MathUtils.degToRad(v.lon ?? 0);
          return new Vector3(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
        })();
    let heading = v.heading ?? 0;
    if (v.toward) {
      // Heading (clockwise from north) that looks from dir towards the `toward` direction.
      const up = dir.clone().normalize();
      const ref = Math.abs(up.y) > 0.999 ? new Vector3(0, 0, -Math.sign(up.y)) : new Vector3(0, 1, 0);
      const north = ref.addScaledVector(up, -ref.dot(up)).normalize();
      const east = new Vector3().crossVectors(north, up);
      const t = new Vector3(...v.toward).addScaledVector(up, -new Vector3(...v.toward).dot(up));
      heading = MathUtils.radToDeg(Math.atan2(t.dot(east), t.dot(north)));
    }
    this.rig.anchor = null;
    this.rig.setView(dir, v.altitude ?? this.rig.targetAltitude, heading);
  }

  /** Step 102: fly to something and stay with it. */
  startFollow(at: () => Vector3 | null): void {
    const p = at();
    if (!p) return;
    this.rig.flyTo(p);
    this.follow = at;
    this.followFlights = this.rig.flights;
  }

  home(): void {
    this.rig.flyTo(villageDir(this.homeVillage), HOME_ALTITUDE);
  }

  // ---------------------------------------------------------------- per frame

  update(dt: number): void {
    const rig = this.rig;
    // Keys and edge scrolling: speed scales with the ground span on screen.
    let mx = 0;
    let my = 0;
    for (const k of this.keys) {
      const m = MOVE_KEYS[k];
      if (m) {
        mx += m[0];
        my += m[1];
      }
    }
    if (this.edgeScroll && this.pointerInside && !this.grabbing && !this.turning && document.hasFocus()) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (this.pointerX >= 0) {
        if (this.pointerX <= EDGE_PX) mx -= 1;
        else if (this.pointerX >= w - 1 - EDGE_PX) mx += 1;
        if (this.pointerY <= EDGE_PX) my += 1;
        else if (this.pointerY >= h - 1 - EDGE_PX) my -= 1;
      }
    }
    if (this.follow) {
      // Step 102: moving, grabbing the land or flying elsewhere lets go; turning, tilting and zooming don't.
      const p = mx !== 0 || my !== 0 || this.grabbing || rig.flights !== this.followFlights ? null : this.follow();
      if (p) {
        this.dropZoomAnchor();
        rig.track(p);
      } else this.follow = null;
    }
    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      const step = (rig.screenGroundSpan() / SCREEN_CROSS_SECONDS) * dt;
      rig.moveBy((mx / len) * step, (my / len) * step);
      this.dropZoomAnchor();
    }
    let turn = 0;
    if (this.keys.has('KeyQ')) turn += 1;
    if (this.keys.has('KeyE')) turn -= 1;
    if (turn !== 0) {
      rig.rotateBy(turn * TURN_SPEED * dt);
      this.dropZoomAnchor();
    }

    rig.update(dt);

    // The zoom anchor ends when the zoom has settled.
    if (this.zoomAnchorAt && !this.grabbing && Math.abs(rig.current.logAlt - rig.target.logAlt) < 1e-4) this.dropZoomAnchor();
  }

  // ---------------------------------------------------------------- input

  private toNdc(x: number, y: number): [number, number] {
    const w = this.el.clientWidth || 1;
    const h = this.el.clientHeight || 1;
    return [(x / w) * 2 - 1, 1 - (y / h) * 2];
  }

  private local(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private setAnchor(x: number, y: number, point: Vector3): void {
    const [nx, ny] = this.toNdc(x, y);
    const a: Anchor = { ndcX: nx, ndcY: ny, point };
    this.rig.anchor = a;
  }

  private dropZoomAnchor(): void {
    if (this.zoomAnchorAt && !this.grabbing) this.rig.anchor = null;
    this.zoomAnchorAt = null;
  }

  private onPointerDown(e: PointerEvent): void {
    const [x, y] = this.local(e);
    this.lastX = x;
    this.lastY = y;
    if (e.button === 2) {
      if (e.altKey && this.rightDragTaken(e.clientX, e.clientY)) return;
      this.turning = true;
      this.dropZoomAnchor();
      this.el.setPointerCapture(e.pointerId);
    } else if ((e.button === 0 && this.leftGrabs) || e.button === 1) {
      if (e.button === 1) e.preventDefault(); // no autoscroll
      // Left-drag grabs the land unless it selects units (leftGrabs off); middle-drag always grabs.
      const p = this.screenToGround(x, y);
      if (!p) return;
      this.dropZoomAnchor();
      this.grabbing = true;
      this.setAnchor(x, y, p);
      this.el.setPointerCapture(e.pointerId);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const [x, y] = this.local(e);
    if (this.grabbing && this.rig.anchor) {
      const [nx, ny] = this.toNdc(x, y);
      this.rig.anchor.ndcX = nx;
      this.rig.anchor.ndcY = ny;
      this.rig.applyAnchor();
    } else if (this.turning) {
      this.rig.rotateBy(-(x - this.lastX) * RIGHT_DRAG_TURN_PER_PX);
      this.rig.tiltBy((y - this.lastY) * RIGHT_DRAG_TILT_PER_PX);
    } else if (this.zoomAnchorAt && Math.hypot(x - this.zoomAnchorAt[0], y - this.zoomAnchorAt[1]) > 3) {
      this.dropZoomAnchor();
    }
    this.lastX = x;
    this.lastY = y;
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
    if (this.grabbing) {
      this.grabbing = false;
      this.rig.anchor = null;
    }
    this.turning = false;
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.wheelTaken(e)) return;
    const scale = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const steps = e.deltaY * scale * WHEEL_ZOOM_PER_PIXEL;
    if (!this.grabbing) {
      const [x, y] = this.local(e);
      const p = this.screenToGround(x, y);
      if (p) {
        this.setAnchor(x, y, p);
        this.zoomAnchorAt = [x, y];
      } else {
        this.dropZoomAnchor(); // cursor on sky: zoom about the screen centre
      }
    }
    this.rig.zoomBy(steps);
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Home') {
      if (down) this.home();
      e.preventDefault();
      return;
    }
    if (MOVE_KEYS[e.code] || e.code === 'KeyQ' || e.code === 'KeyE') {
      if (down && this.keyTaken(e.code)) return;
      if (down) this.keys.add(e.code);
      else this.keys.delete(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    }
  }
}
