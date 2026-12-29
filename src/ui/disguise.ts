/**
 * Step 234 (Elliott 2026-12-29: "a small, elegant UI display should appear above their heads with an option to select the
 * colour of either rival tribe"): over an idle Shade that is chosen, one painted face for each rival tribe, ringed in its
 * dye. A click and every idle Shade chosen walks as a Kin of that tribe; a click on the one it wears takes it off.
 * To everyone, its player too, a disguised Shade then looks like a Kin of the other tribe (peopleClips.ts shadeLook), so
 * its own player, and nobody else, sees a small golden mask over its head.
 */
import * as THREE from 'three/webgpu';
import { ALIVE, ORDER_NONE, ROLE_SHADE, type Unit } from '../sim/units';
import { TRIBE_NAMES } from '../sim/matchOptions';
import { fit } from './fit';
import { ic, ICON_DISGUISE } from './icons';
import { faceStyle } from './marks';

/** The Shades of village `me` among those chosen that stand idle: the ones a click disguises. */
export function idleSpies(units: readonly Unit[], chosen: ReadonlySet<number>, me: number, may: (u: Unit) => boolean): Unit[] {
  if (!chosen.size) return [];
  return units.filter((u) => u.role === ROLE_SHADE && chosen.has(u.id) && u.village === me && u.state === ALIVE && u.order === ORDER_NONE && !u.foeU && !u.fireB && !u.inside && !u.onTower && !u.vessel && may(u));
}

/** What a click on a tribe's face means for them: put its look on, or, when they all wear it already, take it off (-1). */
export const nextLook = (spies: readonly Unit[], tribe: number): number => (spies.length > 0 && spies.every((u) => u.disguisedAs === tribe) ? -1 : tribe);

export interface DisguiseHost {
  units(): readonly Unit[];
  chosen(): ReadonlySet<number>;
  readonly me: number;
  may(u: Unit): boolean;
  /** The rival tribes still in the match. */
  rivals(): readonly number[];
  /** Over someone's head (world), or null when they are not drawn. */
  headOf(id: number, out: THREE.Vector3): THREE.Vector3 | null;
  wear(spies: readonly Unit[], tribe: number): void;
}

export class DisguiseUi {
  readonly el = document.createElement('div');
  private readonly pick = document.createElement('div');
  private faces: { tribe: number; el: HTMLButtonElement }[] = [];
  private readonly masks: HTMLElement[] = [];
  private spies: Unit[] = [];
  private over = 0;
  private shown = false;
  private key = '';
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  constructor(private readonly host: DisguiseHost, private readonly dyes: readonly string[]) {
    this.el.className = 'lk world-disguise';
    this.pick.className = 'dg';
    this.el.append(this.pick);
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.pick.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(this.el);
  }

  private build(tribes: readonly number[]): void {
    this.pick.innerHTML = '<div class="dg-nm"><i></i><span class="sc">Disguise</span><i class="b"></i></div><div class="dg-row"></div><span class="dg-tail"></span>';
    const row = this.pick.querySelector('.dg-row')!;
    this.faces = tribes.map((tribe) => {
      const el = document.createElement('button');
      el.className = 'dg-f';
      el.style.setProperty('--dye', this.dyes[tribe % this.dyes.length]);
      el.innerHTML = `<i style="${faceStyle(tribe, 0)}"></i><span class="dg-on">${ic(ICON_DISGUISE, 17)}</span><span class="dg-t">${TRIBE_NAMES[tribe % 4]}</span>`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        el.blur();
        if (this.spies.length) this.host.wear(this.spies, nextLook(this.spies, tribe));
      });
      row.append(el);
      return { tribe, el };
    });
  }

  /** Where a point shows on the screen, into `v` (x, y in px, z the size); false behind the planet or off the screen. */
  private place(id: number, up: number, camera: THREE.Camera): boolean {
    const at = this.host.headOf(id, this.v);
    if (!at) return false;
    this.n.copy(at).normalize();
    at.addScaledVector(this.n, up);
    const d = camera.position.distanceTo(at), facing = this.n.dot(camera.position) > at.length();
    at.project(camera);
    if (!facing || at.z > 1 || Math.abs(at.x) > 1.05 || Math.abs(at.y) > 1.05) return false;
    at.set(((at.x + 1) / 2) * innerWidth, ((1 - at.y) / 2) * innerHeight, d);
    return true;
  }

  /** Per frame. `off`: nothing is offered now (a building is being placed, an order awaits its click). */
  update(camera: THREE.Camera, off: boolean): void {
    const H = this.host, z = fit().z, units = H.units(), rivals = H.rivals();
    this.spies = off || !rivals.length ? [] : idleSpies(units, H.chosen(), H.me, (u) => H.may(u));
    // Over the same one as long as it can be, so that it doesn't jump about.
    if (!this.spies.some((u) => u.id === this.over)) this.over = this.spies[0]?.id ?? 0;
    const on = this.over > 0 && this.place(this.over, 0.35, camera);
    if (on !== this.shown) {
      this.shown = on;
      this.pick.classList.toggle('on', on);
    }
    if (on) {
      const key = rivals.join();
      if (key !== this.key) {
        this.key = key;
        this.build(rivals);
      }
      for (const f of this.faces) {
        const worn = this.spies.every((u) => u.disguisedAs === f.tribe);
        f.el.classList.toggle('worn', worn);
        const tip = worn ? 'Take the disguise off (Shift + V)' : `Walk as a Kin of the ${TRIBE_NAMES[f.tribe % 4]} tribe (V)`;
        if (f.el.title !== tip) f.el.title = tip;
      }
      const k = z * Math.max(0.8, Math.min(1, 45 / this.v.z + 0.45));
      const half = 40 * this.faces.length * k, x = Math.max(fit().colW + half + 8, Math.min(innerWidth - half - 8, this.v.x)), y = Math.max(130 * k, Math.min(innerHeight - 6, this.v.y));
      this.pick.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(3)})`;
    }
    let n = 0;
    for (const u of units) {
      if (u.disguisedAs < 0 || u.village !== H.me || u.state !== ALIVE || u.inside || (on && u.id === this.over) || !this.place(u.id, 0.25, camera) || this.v.z > 260) continue;
      let m = this.masks[n];
      if (!m) {
        m = this.masks[n] = document.createElement('span');
        m.className = 'dg-mask';
        m.innerHTML = ic(ICON_DISGUISE, 24);
        this.el.append(m);
      }
      m.style.display = '';
      m.style.transform = `translate(${this.v.x.toFixed(1)}px, ${this.v.y.toFixed(1)}px) translate(-50%, -100%) scale(${(z * Math.max(0.7, Math.min(1, 40 / this.v.z + 0.35))).toFixed(3)})`;
      n++;
    }
    for (; n < this.masks.length; n++) this.masks[n].style.display = 'none';
  }
}
