/**
 * Step 17b: reading the map at any zoom. A 2D canvas over the game (under the health bars) draws:
 *  - Unit markers. As people get small on screen (zooming out) each gets a marker in its tribe's dye, shaped by what
 *    it is: Kin a small bead; warriors a carved shield plate with their kind's mark (Shieldbearer, Emberthrower,
 *    Truthsinger, Shade); the Spiritcaller a sun crest. Yours have a bone rim, other tribes' a black rim with a
 *    blood-red edge. Markers grow a little as the camera goes out, so units stay readable from orbit. Selected units'
 *    markers get a bright ring.
 *  - The enemy Spiritcaller is always marked: a crest over her head at every zoom, with a slow pulsing ring.
 *  - Building badges. As buildings get small on screen, each standing building gets a round badge over it in its
 *    tribe's dye with its type's mark (Hut, the four lodges, Watch Tower, Dock, Balloon Hut, Spirit Circle); a site
 *    being built shows a dashed rim.
 *  - Step 182: armies. Far out, three or more warriors of a tribe close together are one shield with their number
 *    (armyGroups.ts); a click on one of yours selects them all (main). Herds, goods on the ground and the Sky Stone have
 *    badges too; a herd lost sight of leaves a faded one with a question mark where it was last seen (herdMemory.ts).
 *    Step 209: so do the Wanderers' camps.
 * Only what the player can see is marked (fog of war: other tribes' people in sight, buildings once known). People on
 * the far side of the planet are skipped. The sprites are drawn once into small canvases; a frame is drawImage calls.
 */
import * as THREE from 'three/webgpu';
import { stampToken, TOKEN } from './foodBadge';
import { ICON_BALLOON, ICON_CAMP, ICON_CANOE, ICON_EMBER, ICON_GOODS, ICON_HERD, ICON_HUT, ICON_LOOKOUT, ICON_SHADE, ICON_SHIELD, ICON_SHRINE, ICON_SINGER, ICON_SKY, ICON_SPRING, ICON_STORE, ICON_TRADE } from './icons';
import { ARMY_LEAST, ArmyGroups, type ArmyGroup, type GroupPoint } from './armyGroups';

/** The tribes' marker dyes (Bison red, Lion blue, Serpent green, Owl ochre), brightened for small sizes; Wanderers grey. */
export const TRIBE_MARK = ['#d2492f', '#4a7fd6', '#47a75b', '#ddb03a'];
const WANDERER = '#9a948a';
const BONE = '#f0e2c0';
const INK_DARK = '#140c07';
const ENEMY_EDGE = '#8e1c12';

export interface MarkerUnit {
  id: number;
  x: number;
  y: number;
  /** Person height on screen (px). */
  ph: number;
  /** Feet (world), for the far-side test. */
  feet: number[];
}

/** Step 246: enemies seen together. */
export interface SeenBand { readonly ids: number[]; readonly tribe: number; readonly role: number; readonly caller: boolean }

export interface MarkerSources {
  /** Screen points of the drawn (not hidden) people: Kin and warriors, and Spiritcallers. */
  people: () => MarkerUnit[];
  callers: () => MarkerUnit[];
  /** What a unit shows: tribe (-1 Wanderer), role (0 Kin .. 4 Shade), whether it is yours. */
  look: (id: number) => { tribe: number; role: number; mine: boolean; caller: boolean } | null;
  selected: () => ReadonlySet<number>;
  /** Step 154: enemies your Shades have marked: feet (world, written into out), and whether the player sees them now. */
  marked?: (each: (id: number, feet: THREE.Vector3, seen: boolean) => void) => void;
  /** Standing buildings the player knows of: top (world, written into out), tribe, type, finished. */
  /** Step 246: enemies a scout saw, no longer in sight: the place (world, written into out) and who. */
  sightings?: (each: (at: THREE.Vector3, s: SeenBand) => void) => void;
  buildings: (each: (top: THREE.Vector3, tribe: number, type: number, done: boolean, mine: boolean, lost?: boolean) => void) => void;
}

/** Badge mark by building type (rules types 0 Hut .. 11 Storehouse, 12 Outpost, then none (13), a herd; Campfire and Woodpile get none). */
const BUILDING_MARK: (string | null)[] = [ICON_HUT, null, ICON_SHRINE, null, ICON_SHIELD, ICON_EMBER, ICON_SINGER, ICON_SHADE, ICON_LOOKOUT, ICON_CANOE, ICON_BALLOON, ICON_STORE, ICON_TRADE, null, ICON_HERD, ICON_GOODS, ICON_SKY, ICON_CAMP, null, null, null, ICON_SPRING];
/** Step 182: the marks after the buildings' own, and their colours (none of them a tribe's). */
export const MARK_HERD = 14, MARK_GOODS = 15, MARK_SKY = 16, MARK_CAMP = 17;
/** Step 270: a Food Source: this and its kind (0 to 2). It has a painted token of its own (foodBadge.ts), larger than the badges. */
export const MARK_FOOD = 18;
/** Step 280: a Spirit Spring (in its holder's colour, or this). */
export const MARK_SPRING = 21;
const THING_DYE: Readonly<Record<number, string>> = { [MARK_HERD]: '#94713f', [MARK_GOODS]: '#6f5a3c', [MARK_SKY]: '#7d5cc4', [MARK_CAMP]: '#6d6a66', [MARK_SPRING]: '#1c7f93' };
/** People shorter than this on screen (px) are gathered into army badges, wholly so from ARMY_PX - 5. */
const ARMY_PX = 17;
/** How close together on screen (px) a band's warriors stand. */
const ARMY_REACH = 44;
const ROLE_MARK: (string | null)[] = [null, ICON_SHIELD, ICON_EMBER, ICON_SINGER, ICON_SHADE];

const SPRITE = 64;

function image(svg: string): HTMLImageElement {
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return img;
}

export class MapMarkers {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly sprites = new Map<string, HTMLCanvasElement>();
  private readonly icons = new Map<string, HTMLImageElement>();
  private readonly v = new THREE.Vector3();
  ms = 0;
  /** Settings: unit markers and building badges on (the M key... and the settings menu may switch them). */
  unitsOn = true;
  buildingsOn = true;

  constructor(private readonly src: MarkerSources) {
    Object.assign(this.canvas.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '4' });
    this.canvas.className = 'map-markers';
    document.body.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    for (const s of [...BUILDING_MARK, ...ROLE_MARK]) if (s && !this.icons.has(s)) this.icons.set(s, image(s));
  }

  /** A cached sprite: kind 'kin' | 'war' | 'caller' | 'badge', its dye, rim and mark. */
  private sprite(kind: string, dye: string, mine: boolean, mark: string | null, dashed = false): HTMLCanvasElement | null {
    const key = `${kind}|${dye}|${mine ? 1 : 0}|${dashed ? 1 : 0}|${mark ? mark.length + mark.slice(-40) : ''}`;
    const hit = this.sprites.get(key);
    if (hit) return hit;
    const icon = mark ? this.icons.get(mark) : null;
    if (icon && !icon.complete) return null;
    const c = document.createElement('canvas');
    c.width = c.height = SPRITE;
    const g = c.getContext('2d')!;
    const m = SPRITE / 2;
    const rim = mine ? BONE : INK_DARK;
    g.lineJoin = 'round';
    if (kind === 'kin') {
      g.beginPath();
      g.arc(m, m, SPRITE * 0.3, 0, Math.PI * 2);
      g.fillStyle = dye;
      g.fill();
      g.lineWidth = SPRITE * 0.1;
      g.strokeStyle = rim;
      g.stroke();
      if (!mine) {
        g.beginPath();
        g.arc(m, m, SPRITE * 0.42, 0, Math.PI * 2);
        g.lineWidth = SPRITE * 0.06;
        g.strokeStyle = ENEMY_EDGE;
        g.stroke();
      }
    } else if (kind === 'war') {
      // A carved shield plate: flat top, pointed foot.
      const path = (k: number): void => {
        const w = SPRITE * 0.38 * k, top = m - SPRITE * 0.36 * k, foot = m + SPRITE * 0.44 * k;
        g.beginPath();
        g.moveTo(m - w, top);
        g.lineTo(m + w, top);
        g.quadraticCurveTo(m + w, m + SPRITE * 0.12 * k, m, foot);
        g.quadraticCurveTo(m - w, m + SPRITE * 0.12 * k, m - w, top);
        g.closePath();
      };
      if (!mine) {
        path(1.1);
        g.lineWidth = SPRITE * 0.08;
        g.strokeStyle = ENEMY_EDGE;
        g.stroke();
      }
      path(1);
      g.fillStyle = dye;
      g.fill();
      g.lineWidth = SPRITE * 0.07;
      g.strokeStyle = rim;
      g.stroke();
      if (icon) g.drawImage(icon, m - SPRITE * 0.24, m - SPRITE * 0.28, SPRITE * 0.48, SPRITE * 0.48);
    } else if (kind === 'caller') {
      // A sun crest: eight rays round a disc, the tribe's dye, a bone (yours) or black (theirs) rim.
      g.beginPath();
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2 - Math.PI / 2;
        const r = k % 2 ? SPRITE * 0.27 : SPRITE * 0.47;
        g.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
      }
      g.closePath();
      g.fillStyle = mine ? BONE : INK_DARK;
      g.fill();
      g.beginPath();
      g.arc(m, m, SPRITE * 0.25, 0, Math.PI * 2);
      g.fillStyle = dye;
      g.fill();
      g.lineWidth = SPRITE * 0.05;
      g.strokeStyle = mine ? INK_DARK : BONE;
      g.stroke();
      // A mask's eyes.
      g.fillStyle = mine ? BONE : INK_DARK;
      g.fillRect(m - SPRITE * 0.12, m - SPRITE * 0.04, SPRITE * 0.08, SPRITE * 0.05);
      g.fillRect(m + SPRITE * 0.04, m - SPRITE * 0.04, SPRITE * 0.08, SPRITE * 0.05);
    } else {
      // A building badge: a round disc, a dark ring, the type's mark in bone.
      g.beginPath();
      g.arc(m, m, SPRITE * 0.42, 0, Math.PI * 2);
      g.fillStyle = dye;
      g.fill();
      g.lineWidth = SPRITE * 0.07;
      g.strokeStyle = mine ? BONE : INK_DARK;
      if (dashed) g.setLineDash([SPRITE * 0.1, SPRITE * 0.07]);
      g.stroke();
      g.setLineDash([]);
      if (!mine) {
        g.beginPath();
        g.arc(m, m, SPRITE * 0.47, 0, Math.PI * 2);
        g.lineWidth = SPRITE * 0.04;
        g.strokeStyle = ENEMY_EDGE;
        g.stroke();
      }
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.beginPath();
      g.arc(m, m, SPRITE * 0.32, 0, Math.PI * 2);
      g.fill();
      if (icon) g.drawImage(icon, m - SPRITE * 0.27, m - SPRITE * 0.27, SPRITE * 0.54, SPRITE * 0.54);
    }
    this.sprites.set(key, c);
    return c;
  }

  /** Step 21: 0..1 how dark it is where the camera looks: markers and badges show closer in, with a soft glow. */
  night = 0;
  private readonly glows = new Map<string, HTMLCanvasElement>();

  /** A soft round glow in a dye (drawn once). */
  private glow(dye: string): HTMLCanvasElement {
    let c = this.glows.get(dye);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = SPRITE;
    const g = c.getContext('2d')!;
    const m = SPRITE / 2;
    const gr = g.createRadialGradient(m, m, 0, m, m, m);
    gr.addColorStop(0, dye);
    gr.addColorStop(0.35, dye + 'aa');
    gr.addColorStop(1, dye + '00');
    g.fillStyle = gr;
    g.fillRect(0, 0, SPRITE, SPRITE);
    this.glows.set(dye, c);
    return c;
  }

  /** Step 182: a building's or thing's badge, for the big map (null while its picture loads, or for one without a mark). */
  badge(type: number, tribe: number, mine: boolean, done = true): HTMLCanvasElement | null {
    const mark = BUILDING_MARK[type];
    return mark ? this.sprite('badge', (type === MARK_SPRING && tribe >= 0 ? undefined : THING_DYE[type]) ?? (tribe < 0 ? WANDERER : TRIBE_MARK[tribe & 3]), mine, mark, !done) : null;
  }

  /** A warrior's shield, or the Spiritcaller's crest, for the big map. */
  shield(role: number, tribe: number, mine: boolean, caller = false): HTMLCanvasElement | null {
    return this.sprite(caller ? 'caller' : 'war', tribe < 0 ? WANDERER : TRIBE_MARK[tribe & 3], mine, caller ? null : ROLE_MARK[role]);
  }

  /** One army badge: the shield of its commonest kind and its number on a dark plate under it. Returns its width. */
  drawArmy(g: CanvasRenderingContext2D, a: ArmyGroup, size: number, tribe: number, mine: boolean, chosen: number): number {
    const s = this.shield(a.role, tribe, mine);
    const n = a.ids.length, text = String(n), fs = Math.round(size * 0.5);
    if (chosen) {
      // The bright ring: as much of it as there are of them selected.
      g.beginPath();
      g.arc(a.x, a.y, size * 0.66 + 2, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * chosen) / n);
      g.lineWidth = 2;
      g.strokeStyle = 'rgba(255,246,214,0.95)';
      g.stroke();
    }
    if (s) g.drawImage(s, a.x - size / 2, a.y - size / 2, size, size);
    g.font = `700 ${fs}px 'Palatino Linotype', 'Book Antiqua', Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const w = Math.max(fs, g.measureText(text).width) + 6, h = fs + 2, y = a.y + size * 0.52;
    g.fillStyle = 'rgba(16,9,5,0.92)';
    g.strokeStyle = mine ? BONE : ENEMY_EDGE;
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(a.x - w / 2, y - h / 2, w, h, 4);
    g.fill();
    g.stroke();
    g.fillStyle = '#fff3d6';
    g.fillText(text, a.x, y + 0.5);
    return w;
  }

  private readonly armies = new ArmyGroups();
  private armiesAt = -1;
  /** The badges drawn last frame: where, how large, whose. */
  private shownArmies: { x: number; y: number; r: number; mine: boolean; ids: number[] }[] = [];

  /** The people of your army badge at a screen point (null: none there). */
  armyAt(x: number, y: number): number[] | null {
    for (const a of this.shownArmies) if (a.mine && Math.hypot(x - a.x, y - a.y) <= a.r) return a.ids;
    return null;
  }

  update(camera: THREE.Camera, now: number): void {
    const t0 = performance.now();
    const night = this.night;
    const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
      this.canvas.width = Math.round(W * dpr);
      this.canvas.height = Math.round(H * dpr);
    }
    const g = this.g;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const cam = camera.position;
    const camL2 = cam.lengthSq();
    // A point on the far side of the planet: the line from the camera to it passes through the planet.
    const behind = (p: number[]): boolean => {
      const r2 = p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
      return p[0] * cam.x + p[1] * cam.y + p[2] * cam.z < r2 * 0.995 && camL2 > r2;
    };
    const sel = this.src.selected();
    // ---- buildings (first: under the people)
    if (this.buildingsOn) {
      const persp = camera as THREE.PerspectiveCamera;
      const f = H / 2 / Math.tan(THREE.MathUtils.degToRad((persp.fov ?? 35) / 2));
      this.src.buildings((top, tribe, type, done, mine, lost = false) => {
        if (type >= MARK_FOOD) {
          // Shown from near by to the whole planet; it gives way only to a camera right in front of the place.
          const d = top.distanceTo(cam), a = Math.min(1, Math.max(0, (d - 26) / 14));
          if (a <= 0.02 || behind([top.x, top.y, top.z])) return;
          const q = this.v.copy(top).project(camera);
          if (q.z > 1 || Math.abs(q.x) > 1.1 || Math.abs(q.y) > 1.1) return;
          const s = Math.max(TOKEN.far, Math.min(TOKEN.near, (TOKEN.near * 95) / d)), x = ((q.x + 1) / 2) * W, y = ((1 - q.y) / 2) * H - s * 0.68;
          g.globalAlpha = a;
          g.fillStyle = 'rgba(20,10,4,.75)';
          g.beginPath();
          g.moveTo(x - s * 0.12, y + s * 0.49);
          g.lineTo(x + s * 0.12, y + s * 0.49);
          g.lineTo(x, y + s * 0.68);
          g.fill();
          stampToken(g, type - MARK_FOOD, x, y, s);
          return;
        }
        const mark = BUILDING_MARK[type];
        if (!mark) return;
        const d = top.distanceTo(cam);
        const px = (8 * f) / Math.max(1, d);
        // Badges fade in as a building gets under ~70 px on screen (step 21: ~150 px at night, at half strength close in).
        const a = Math.max(Math.min(1, Math.max(0, (70 - px) / 30)), night * 0.75 * Math.min(1, Math.max(0, (150 - px) / 40)));
        if (a <= 0.02) return;
        if (behind([top.x, top.y, top.z])) return;
        const q = this.v.copy(top).project(camera);
        if (q.z > 1 || q.x < -1.1 || q.x > 1.1 || q.y < -1.1 || q.y > 1.1) return;
        const s = this.badge(type, tribe, mine, done);
        if (!s) return;
        const size = Math.max(16, Math.min(24, 14 + (70 - px) * 0.15)) * (type === 2 || type === MARK_SKY ? 1.25 : type === MARK_GOODS ? 0.85 : 1);
        const bx = ((q.x + 1) / 2) * W, by = ((1 - q.y) / 2) * H - size / 2 - 2;
        if (night > 0.05) {
          g.globalAlpha = a * night * 0.5;
          g.drawImage(this.glow((type === MARK_SPRING && tribe >= 0 ? undefined : THING_DYE[type]) ?? (tribe < 0 ? WANDERER : TRIBE_MARK[tribe & 3])), bx - size, by - size, size * 2, size * 2);
        }
        g.globalAlpha = a * (lost ? 0.5 : done ? 1 : 0.75);
        g.drawImage(s, bx - size / 2, by - size / 2, size, size);
        if (lost) drawLost(g, bx, by, size, a);
      });
    }
    // Step 246: enemies where a scout last saw them, once people are small enough on the screen to have markers.
    this.src.sightings?.((at, s) => {
      if (!this.unitsOn || behind([at.x, at.y, at.z])) return;
      const fov = (camera as THREE.PerspectiveCamera).fov ?? 35, tall = (1.75 * H) / 2 / Math.tan(THREE.MathUtils.degToRad(fov / 2)) / Math.max(1, at.distanceTo(cam));
      const a = Math.min(1, Math.max(0, (34 - tall) / 16));
      const q = this.v.copy(at).project(camera);
      if (a <= 0.02 || q.z > 1 || Math.abs(q.x) > 1.05 || Math.abs(q.y) > 1.05) return;
      drawSighting(g, this, ((q.x + 1) / 2) * W, ((1 - q.y) / 2) * H, 18, s, a * 0.6);
    });
    g.globalAlpha = 1;
    // ---- people
    const draw = (p: MarkerUnit, kind: 'kin' | 'war' | 'caller', k = 1): void => {
      const look = this.src.look(p.id);
      if (!look) return;
      if (p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > H + 20) return;
      if (behind(p.feet)) return;
      const enemyCaller = kind === 'caller' && !look.mine && look.tribe >= 0;
      // Markers fade in below ~34 px tall people; the enemy Spiritcaller is always marked.
      let a = Math.min(1, Math.max(0, (34 - p.ph) / 16));
      // Step 21: at night markers show from closer in (people up to ~70 px tall), a little fainter there.
      if (night > 0) a = Math.max(a, night * 0.8 * Math.min(1, Math.max(0, (70 - p.ph) / 24)));
      if (enemyCaller) a = Math.max(a, 0.9);
      if (!this.unitsOn && !enemyCaller) return;
      a *= k;
      if (a <= 0.02) return;
      const role = kind === 'war' ? look.role : 0;
      const dye = look.tribe < 0 ? WANDERER : TRIBE_MARK[look.tribe & 3];
      const s = this.sprite(kind, dye, look.mine, kind === 'war' ? ROLE_MARK[role] : null);
      if (!s) return;
      const grow = Math.min(1, Math.max(0, (20 - p.ph) / 18));
      const size = kind === 'kin' ? 6 + 3 * grow : kind === 'war' ? 11 + 4 * grow : 18 + 6 * grow;
      // Close up, the crest floats over her head; further out it sits on her.
      const y = enemyCaller && p.ph > 20 ? p.y - p.ph * 0.75 - size / 2 : p.y - size * 0.15;
      if (night > 0.05) {
        g.globalAlpha = a * night * 0.45;
        const gs = size * 2.4;
        g.drawImage(this.glow(dye), p.x - gs / 2, y - gs / 2, gs, gs);
      }
      g.globalAlpha = a;
      if (enemyCaller) {
        const pulse = (now * 1.6) % 1;
        g.beginPath();
        g.arc(p.x, y, size * (0.6 + pulse * 0.6), 0, Math.PI * 2);
        g.lineWidth = 2;
        g.strokeStyle = `rgba(230,70,40,${(1 - pulse) * 0.9})`;
        g.stroke();
      }
      if (sel.has(p.id)) {
        g.beginPath();
        g.arc(p.x, y, size * 0.62 + 2, 0, Math.PI * 2);
        g.lineWidth = 1.6;
        g.strokeStyle = 'rgba(255,246,214,0.95)';
        g.stroke();
      }
      g.drawImage(s, p.x - size / 2, y - size / 2, size, size);
    };
    const people = this.src.people();
    // Kin first, warriors over them, Spiritcallers on top.
    for (const p of people) {
      const l = this.src.look(p.id);
      if (l && l.role === 0) draw(p, 'kin');
    }
    const solo = this.drawArmies(people, sel, now, W, H, behind, (p, k) => draw(p, 'war', k));
    for (const p of solo) draw(p, 'war');
    for (const p of this.src.callers()) draw(p, 'caller');
    // Step 154: marked enemies: a ring with four ticks round each, and its marker where the fog hides it.
    this.src.marked?.((id, feet, seen) => {
      const look = this.src.look(id);
      if (!look || behind([feet.x, feet.y, feet.z])) return;
      const q = this.v.copy(feet).project(camera);
      if (q.z > 1 || Math.abs(q.x) > 1.02 || Math.abs(q.y) > 1.02) return;
      const x = ((q.x + 1) / 2) * W, y = ((1 - q.y) / 2) * H;
      if (!seen) {
        const s = this.sprite(look.caller ? 'caller' : look.role > 0 ? 'war' : 'kin', TRIBE_MARK[look.tribe & 3], look.mine, look.role > 0 ? ROLE_MARK[look.role] : null);
        g.globalAlpha = 0.85;
        if (s) g.drawImage(s, x - 8, y - 8, 16, 16);
      }
      g.globalAlpha = 0.9;
      g.strokeStyle = '#fff3cf';
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(x, y, 12, 0, Math.PI * 2);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        g.moveTo(x + dx * 9, y + dy * 9);
        g.lineTo(x + dx * 16, y + dy * 16);
      }
      g.stroke();
    });
    g.globalAlpha = 1;
    this.ms = performance.now() - t0;
  }

  /**
   * Step 182: the armies among these people: their badges drawn, and those of them that are fading into a badge drawn
   * fainter (`faint`). Returns the warriors in no army, to be drawn as before. (Grouped again five times a second; in
   * between the badges move with their people.)
   */
  private drawArmies(people: readonly MarkerUnit[], sel: ReadonlySet<number>, now: number, W: number, H: number, behind: (p: number[]) => boolean, faint: (p: MarkerUnit, k: number) => void): MarkerUnit[] {
    const g = this.g;
    const solo: MarkerUnit[] = [], small: GroupPoint[] = [], of = new Map<number, MarkerUnit>();
    this.shownArmies.length = 0;
    for (const p of people) {
      const l = this.src.look(p.id);
      if (!l || l.role <= 0 || l.tribe < 0) continue;
      if (!this.unitsOn || p.ph >= ARMY_PX || p.x < -60 || p.y < -60 || p.x > W + 60 || p.y > H + 60 || behind(p.feet)) {
        solo.push(p);
        continue;
      }
      of.set(p.id, p);
      small.push({ id: p.id, side: l.tribe * 2 + (l.mine ? 1 : 0), role: l.role, x: p.x, y: p.y });
    }
    if (now - this.armiesAt > 0.2 || now < this.armiesAt) {
      this.armiesAt = now;
      this.armies.regroup(small, ARMY_REACH);
    } else this.armies.follow(small);
    const badges: { a: ArmyGroup; k: number }[] = [];
    for (const a of this.armies.groups) {
      const who = a.ids.map((id) => of.get(id)!);
      for (const p of who) of.delete(p.id);
      if (who.length < ARMY_LEAST) {
        solo.push(...who);
        continue;
      }
      const ph = who.reduce((t, p) => t + p.ph, 0) / who.length;
      const k = Math.min(1, Math.max(0, (ARMY_PX - ph) / 5));
      if (k < 1) for (const p of who) faint(p, 1 - k);
      if (k > 0.02) badges.push({ a, k });
    }
    // (Come into view since they were last grouped.)
    solo.push(...of.values());
    // The larger over the smaller.
    for (const { a, k } of badges.reverse()) {
      const tribe = a.side >> 1, mine = (a.side & 1) === 1;
      const size = 20 + Math.min(12, Math.sqrt(a.ids.length) * 2);
      if (this.night > 0.05) {
        g.globalAlpha = k * this.night * 0.5;
        g.drawImage(this.glow(TRIBE_MARK[tribe & 3]), a.x - size * 1.1, a.y - size * 1.1, size * 2.2, size * 2.2);
      }
      g.globalAlpha = k;
      let chosen = 0;
      for (const id of a.ids) if (sel.has(id)) chosen++;
      this.drawArmy(g, a, size, tribe, mine, chosen);
      if (k > 0.5) this.shownArmies.unshift({ x: a.x, y: a.y + size * 0.1, r: size * 0.7, mine, ids: [...a.ids] });
    }
    g.globalAlpha = 1;
    return solo;
  }
}

/** Step 246: enemies last seen here, on either map: their faded shield (a bead for Kin, a crest for a Spiritcaller) and how many. */
export function drawSighting(g: CanvasRenderingContext2D, art: Pick<MapMarkers, 'shield' | 'drawArmy'>, x: number, y: number, size: number, s: SeenBand, alpha: number): void {
  g.globalAlpha = alpha;
  if (!s.caller && s.role > 0 && s.ids.length >= ARMY_LEAST) art.drawArmy(g, { side: s.tribe * 2, ids: s.ids, x, y, role: s.role }, size, s.tribe, false, 0);
  else if (s.caller || s.role > 0) {
    const pic = art.shield(s.role, s.tribe, false, s.caller);
    if (pic) g.drawImage(pic, x - size / 2, y - size / 2, size, size);
  } else {
    g.fillStyle = TRIBE_MARK[s.tribe & 3];
    g.strokeStyle = INK_DARK;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(x, y, size * 0.24, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  drawLost(g, x, y, size, Math.min(1, alpha * 1.6));
  g.globalAlpha = 1;
}

/** A question mark at a faded badge's corner: last seen here. */
export function drawLost(g: CanvasRenderingContext2D, x: number, y: number, size: number, alpha: number): void {
  g.globalAlpha = alpha * 0.9;
  g.font = `700 ${Math.round(size * 0.7)}px Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(16,9,5,0.9)';
  g.strokeText('?', x + size * 0.45, y - size * 0.3);
  g.fillStyle = '#fff3d6';
  g.fillText('?', x + size * 0.45, y - size * 0.3);
}
