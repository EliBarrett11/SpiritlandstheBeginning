/**
 * Elliott: "add a new command to send them home": over chosen people of the player's who are busy or away, one small ring.
 * A click (or L) and they go to the nearest Spirit Circle of their tribe, where Kin are idle, free to train.
 */
import { named } from './names';
import * as THREE from 'three/webgpu';
import { ALIVE, KIN, ORDER_TASK, ORDER_TRADE, type Unit } from '../sim/units';
import { fit } from './fit';
import { ic, ICON_HUT } from './icons';

/** Kin of village `me` among those chosen whom a click would send home. */
export function busyKin(units: readonly Unit[], chosen: ReadonlySet<number>, me: number, idle: (u: Unit) => boolean): Unit[] {
  if (!chosen.size) return [];
  return units.filter((u) => chosen.has(u.id) && u.village === me && u.type === KIN && u.role === 0 && u.state === ALIVE && u.order !== ORDER_TASK && u.order !== ORDER_TRADE && !u.vessel && !idle(u));
}

export interface HomeCallHost {
  units(): readonly Unit[];
  chosen(): ReadonlySet<number>;
  readonly me: number;
  idle(u: Unit): boolean;
  headOf(id: number, out: THREE.Vector3): THREE.Vector3 | null;
  send(): void;
}

export class HomeCall {
  readonly el = document.createElement('div');
  private readonly pick = document.createElement('div');
  private over = 0;
  private shown = false;
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  constructor(private readonly host: HomeCallHost) {
    this.el.className = 'lk world-disguise';
    this.pick.className = 'dg';
    this.pick.innerHTML = '<div class="dg-row"></div><span class="dg-tail"></span>';
    const b = document.createElement('button');
    b.className = 'dg-f dg-scout dg-home';
    b.title = named('Home, to the nearest Spirit Circle: they are idle there, free to train (L)');
    b.innerHTML = `${ic(ICON_HUT, 26)}<span class="dg-t">Send home</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      b.blur();
      this.host.send();
    });
    this.pick.querySelector('.dg-row')!.append(b);
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.pick.addEventListener(t, (e) => e.stopPropagation());
    this.el.append(this.pick);
    document.body.append(this.el);
  }

  /** Per frame. `off`: nothing is offered now. */
  update(camera: THREE.Camera, off: boolean): void {
    const H = this.host, us = off ? [] : busyKin(H.units(), H.chosen(), H.me, (u) => H.idle(u));
    if (!us.some((u) => u.id === this.over)) this.over = us[0]?.id ?? 0;
    const at = this.over ? H.headOf(this.over, this.v) : null;
    let on = false;
    if (at) {
      this.n.copy(at).normalize();
      at.addScaledVector(this.n, 0.35);
      const d = camera.position.distanceTo(at), facing = this.n.dot(camera.position) > at.length();
      at.project(camera);
      on = facing && at.z <= 1 && Math.abs(at.x) < 1.05 && Math.abs(at.y) < 1.05;
      if (on) {
        const k = fit().z * Math.max(0.7, Math.min(0.9, 40 / d + 0.35));
        this.pick.style.transform = `translate(${(((at.x + 1) / 2) * innerWidth).toFixed(1)}px, ${(((1 - at.y) / 2) * innerHeight).toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(3)})`;
      }
    }
    if (on !== this.shown) {
      this.shown = on;
      this.pick.classList.toggle('on', on);
    }
  }
}
