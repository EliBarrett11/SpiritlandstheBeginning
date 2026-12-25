/**
 * Terrain types update, step P2 (game step 78): the wildlife's behaviour. Look only: animals never touch the game's
 * rules, so this lives with the drawing (src/render) and may use any random numbers. No Three.js here (it is tested
 * on its own); src/render/wildlife.ts draws the animals.
 *
 * Only animals near the camera exist. Groups appear out of sight at the edge of the area round the camera's focus and
 * are dropped once they are well outside it. Each terrain type has its own species (WILDLIFE_BY_TERRAIN); Greenwood
 * has red deer, rabbits, crows and butterflies. They graze, wander, fly, and run or fly off when people come near.
 */

export type Species = 'deer' | 'rabbit' | 'crow' | 'butterfly' | 'antelope' | 'hare' | 'vulture' | 'lizard' | 'monkey' | 'frog' | 'parrot' | 'morpho' | 'firefly' | 'zebra' | 'ostrich' | 'starling' | 'caribou' | 'snowhare' | 'raven' | 'ptarmigan' | 'heron' | 'marshfrog' | 'dragonfly' | 'midge' | 'ashmoth' | 'blacklizard' | 'squirrel' | 'goose' | 'goat' | 'eagle' | 'marmot' | 'crab' | 'gull' | 'turtle' | 'dolphin';
export const SPECIES: readonly Species[] = ['deer', 'rabbit', 'crow', 'butterfly', 'antelope', 'hare', 'vulture', 'lizard', 'monkey', 'frog', 'parrot', 'morpho', 'firefly', 'zebra', 'ostrich', 'starling', 'caribou', 'snowhare', 'raven', 'ptarmigan', 'heron', 'marshfrog', 'dragonfly', 'midge', 'ashmoth', 'blacklizard', 'squirrel', 'goose', 'goat', 'eagle', 'marmot', 'crab', 'gull', 'turtle', 'dolphin'];
/** Step 83: birds that forage on the ground and take off together (crows; the jungle's parrots). */
export const isBird = (sp: Species): boolean => sp === 'crow' || sp === 'parrot' || sp === 'starling' || sp === 'raven' || sp === 'ptarmigan' || sp === 'heron' || sp === 'goose' || sp === 'gull';
/** Step 86: the deer and the animals on its bones (antelope, zebra, caribou). */
export const isDeerLike = (sp: Species): boolean => sp === 'deer' || sp === 'antelope' || sp === 'zebra' || sp === 'caribou' || sp === 'goat';
/** Step 96: birds that only circle high on the wind (vultures, eagles). */
export const isSoarer = (sp: Species): boolean => sp === 'vulture' || sp === 'eagle';
/** Fluttering flyers: butterflies, the jungle's big blue morphos, and fireflies by night. */
export const isFlutter = (sp: Species): boolean => sp === 'butterfly' || sp === 'morpho' || sp === 'firefly' || sp === 'dragonfly' || sp === 'midge' || sp === 'ashmoth';

/** Behaviour states. */
export const GRAZE = 0, WALK = 1, ALERT = 2, FLEE = 3, FLY = 4, LAND = 5, FLUTTER = 6, PASS = 7, HIDE = 8;

export interface SpeciesRule {
  /** Groups wanted round the camera (scaled by the size of the area), members per group. */
  readonly groups: number;
  readonly size: readonly [number, number];
  /** Most alive at once (also the drawing's instance count). */
  readonly max: number;
  /** Metres: a person this close makes it look up / run. Safe again beyond safe. */
  readonly alertM: number;
  readonly fleeM: number;
  readonly safeM: number;
  /** Metres per second: walking (or hopping about), running or flying. */
  readonly walk: number;
  readonly run: number;
  /** Only shown when the camera is lower than this (metres): smaller animals vanish into the land further out. */
  readonly maxAltitude: number;
  /** Groups only appear this far from the focus at most (butterflies stay close). */
  readonly nearM?: number;
  readonly dayOnly?: boolean;
  readonly nightOnly?: boolean;
}

export const WILDLIFE_RULES: Readonly<Record<Species, SpeciesRule>> = {
  deer: { groups: 2, size: [3, 6], max: 16, alertM: 40, fleeM: 27, safeM: 70, walk: 1.1, run: 9, maxAltitude: 170 },
  rabbit: { groups: 4, size: [1, 2], max: 10, alertM: 17, fleeM: 11, safeM: 30, walk: 1.2, run: 6.5, maxAltitude: 90 },
  crow: { groups: 2, size: [3, 7], max: 18, alertM: 18, fleeM: 15, safeM: 30, walk: 0.35, run: 7.5, maxAltitude: 170 },
  butterfly: { groups: 4, size: [2, 4], max: 20, alertM: 3, fleeM: 2.5, safeM: 5, walk: 1.3, run: 2.5, maxAltitude: 50, nearM: 34, dayOnly: true },
  // Step 81, the Sunscar: long-horned antelope in small herds (wary, fast), desert hares, vultures circling high on
  // the heat (never startled, never landing) and lizards basking on the warm ground (by day, close to the camera).
  antelope: { groups: 1.5, size: [3, 6], max: 12, alertM: 48, fleeM: 32, safeM: 80, walk: 1.0, run: 10, maxAltitude: 170 },
  hare: { groups: 3, size: [1, 2], max: 8, alertM: 20, fleeM: 13, safeM: 34, walk: 1.3, run: 8, maxAltitude: 90 },
  vulture: { groups: 1, size: [2, 4], max: 8, alertM: 0, fleeM: 0, safeM: 0, walk: 0, run: 6.5, maxAltitude: 260 },
  lizard: { groups: 5, size: [1, 1], max: 10, alertM: 6, fleeM: 3.5, safeM: 9, walk: 2.2, run: 4.5, maxAltitude: 45, nearM: 30, dayOnly: true },
  // Step 83, the Greenwild: troops of monkeys foraging on the forest floor, frogs by day and night, flocks of bright
  // parrots, big blue morpho butterflies, and fireflies drifting low after dark.
  monkey: { groups: 1.5, size: [3, 6], max: 12, alertM: 22, fleeM: 14, safeM: 36, walk: 1.0, run: 6, maxAltitude: 110 },
  frog: { groups: 4, size: [1, 1], max: 10, alertM: 4, fleeM: 2.5, safeM: 7, walk: 1.6, run: 3.5, maxAltitude: 40, nearM: 26 },
  parrot: { groups: 2, size: [3, 8], max: 18, alertM: 20, fleeM: 15, safeM: 30, walk: 0.35, run: 8, maxAltitude: 170 },
  morpho: { groups: 3, size: [1, 3], max: 12, alertM: 3, fleeM: 2.5, safeM: 5, walk: 1.5, run: 2.8, maxAltitude: 50, nearM: 34, dayOnly: true },
  // Step 85, the Goldgrass: herds of striped zebra (wary), ostriches striding in twos and threes (very fast when
  // startled), flocks of glossy starlings, and the vultures and hares the savanna shares with the desert.
  zebra: { groups: 1.5, size: [4, 8], max: 14, alertM: 42, fleeM: 28, safeM: 75, walk: 1.1, run: 10, maxAltitude: 170 },
  ostrich: { groups: 1, size: [1, 3], max: 6, alertM: 45, fleeM: 30, safeM: 80, walk: 1.2, run: 12, maxAltitude: 170 },
  starling: { groups: 2, size: [4, 9], max: 18, alertM: 16, fleeM: 12, safeM: 26, walk: 0.4, run: 8, maxAltitude: 140 },
  // Step 86, the Frostmoor: caribou herds (grey-brown, pale-maned, both sexes antlered), white snow hares, ravens in
  // pairs and small parties, and flocks of white ptarmigan that sit tight on the ground till the last moment.
  caribou: { groups: 1.5, size: [4, 9], max: 16, alertM: 38, fleeM: 25, safeM: 70, walk: 1.0, run: 9, maxAltitude: 170 },
  snowhare: { groups: 3, size: [1, 2], max: 8, alertM: 15, fleeM: 9, safeM: 30, walk: 1.2, run: 8, maxAltitude: 90 },
  raven: { groups: 1.5, size: [2, 4], max: 10, alertM: 20, fleeM: 16, safeM: 32, walk: 0.35, run: 8, maxAltitude: 170 },
  ptarmigan: { groups: 2, size: [4, 8], max: 16, alertM: 7, fleeM: 5, safeM: 24, walk: 0.3, run: 7.5, maxAltitude: 110 },
  // Step 90, the Mirefen: grey herons standing alone or in pairs (wary; they flap off slow and heavy), brown marsh frogs
  // in the wet, dragonflies darting and hovering low by day, and clouds of midges dancing in one spot.
  heron: { groups: 1.5, size: [1, 2], max: 5, alertM: 30, fleeM: 22, safeM: 48, walk: 0.25, run: 5.5, maxAltitude: 170 },
  marshfrog: { groups: 4, size: [1, 2], max: 10, alertM: 4, fleeM: 2.5, safeM: 7, walk: 1.5, run: 3.5, maxAltitude: 40, nearM: 26 },
  dragonfly: { groups: 4, size: [1, 3], max: 14, alertM: 3, fleeM: 2.5, safeM: 6, walk: 3, run: 6, maxAltitude: 50, nearM: 32, dayOnly: true },
  midge: { groups: 2, size: [10, 16], max: 36, alertM: 0, fleeM: 0, safeM: 0, walk: 0.7, run: 0.7, maxAltitude: 35, nearM: 24 },
  // Step 92, the Ashlands: ravens (shared with the tundra), grey ash moths fluttering low over the ash and round the
  // vents at any hour, and small black lizards basking on the warm rock (quick to dart off).
  ashmoth: { groups: 4, size: [2, 5], max: 20, alertM: 2.5, fleeM: 2, safeM: 5, walk: 1.0, run: 2.2, maxAltitude: 50, nearM: 32 },
  blacklizard: { groups: 5, size: [1, 2], max: 12, alertM: 5, fleeM: 3, safeM: 8, walk: 2.4, run: 5, maxAltitude: 45, nearM: 28 },
  // Step 94, Emberleaf: red squirrels foraging in the leaves (quick, and gone the moment someone comes near), and grey
  // geese: small flocks grazing the meadows, and skeins crossing high overhead in a V. (Its deer are the Greenwood's.)
  squirrel: { groups: 4, size: [1, 3], max: 12, alertM: 16, fleeM: 10, safeM: 28, walk: 1.5, run: 6, maxAltitude: 90 },
  goose: { groups: 1, size: [4, 7], max: 20, alertM: 24, fleeM: 17, safeM: 40, walk: 0.4, run: 8.5, maxAltitude: 200 },
  // Step 96, Stonecrown: shaggy white mountain goats (with their kids) that let people come fairly close, golden eagles
  // circling alone or in pairs over the heights, and colonies of marmots that sit up to look and bolt for cover.
  goat: { groups: 2, size: [3, 6], max: 14, alertM: 26, fleeM: 16, safeM: 50, walk: 0.9, run: 7.5, maxAltitude: 170 },
  eagle: { groups: 1, size: [1, 2], max: 4, alertM: 0, fleeM: 0, safeM: 0, walk: 0, run: 8, maxAltitude: 260 },
  marmot: { groups: 4, size: [2, 4], max: 14, alertM: 22, fleeM: 12, safeM: 30, walk: 0.7, run: 4, maxAltitude: 90 },
  // Step 98, Saltshore: crabs that scuttle sideways and drop into their holes when anyone comes near, flocks of gulls
  // wheeling over the surf and landing on the sand, turtles hauling themselves up the beach and back (they mind nobody),
  // and dolphins leaping offshore.
  crab: { groups: 5, size: [2, 4], max: 18, alertM: 7, fleeM: 4.5, safeM: 9, walk: 0.7, run: 2.4, maxAltitude: 45, nearM: 28 },
  gull: { groups: 2, size: [4, 8], max: 20, alertM: 15, fleeM: 10, safeM: 26, walk: 0.35, run: 7.5, maxAltitude: 200 },
  turtle: { groups: 1.2, size: [1, 3], max: 5, alertM: 0, fleeM: 0, safeM: 0, walk: 0.32, run: 0.32, maxAltitude: 130 },
  dolphin: { groups: 1, size: [3, 5], max: 6, alertM: 0, fleeM: 0, safeM: 0, walk: 4.2, run: 4.2, maxAltitude: 260 },
  firefly: { groups: 5, size: [4, 7], max: 30, alertM: 0, fleeM: 0, safeM: 0, walk: 0.6, run: 0.6, maxAltitude: 60, nearM: 36, nightOnly: true },
};

/** Species per terrain type (planetSettings.ts TERRAINS order). The other terrains add theirs in their own steps. */
export const WILDLIFE_BY_TERRAIN: readonly (readonly Species[])[] = [['deer', 'rabbit', 'crow', 'butterfly'], ['antelope', 'hare', 'vulture', 'lizard'], ['monkey', 'frog', 'parrot', 'morpho', 'firefly'], ['zebra', 'ostrich', 'starling', 'vulture', 'hare'], ['caribou', 'snowhare', 'raven', 'ptarmigan'], ['heron', 'marshfrog', 'dragonfly', 'midge'], ['raven', 'ashmoth', 'blacklizard'], ['deer', 'squirrel', 'goose'], ['goat', 'eagle', 'marmot'], ['crab', 'gull', 'turtle', 'dolphin']];
/** Saltshore's place in that list. */
const SHORE_KIND = 9;

/** Step 109: who hides from a front. (Frogs like rain, and snow hares and ptarmigan are used to snow.) */
export const SHELTERS: ReadonlySet<Species> = new Set<Species>(['rabbit', 'hare', 'squirrel', 'marmot', 'lizard', 'blacklizard', 'butterfly', 'morpho', 'firefly', 'dragonfly', 'midge', 'ashmoth']);

/** Step 98: a dolphin's leap: how long (s) and how high (m). */
export const LEAP_S = 1.25, LEAP_M = 1.9;

/** At most this many animals at once (all species). */
export const WILDLIFE_MAX = 80;

export interface Animal {
  readonly id: number;
  readonly sp: Species;
  readonly group: number;
  /** Unit direction of where it stands (or flies over). */
  readonly p: [number, number, number];
  /** Heading: unit tangent at p. */
  readonly h: [number, number, number];
  state: number;
  /** Seconds left in the state (or until the next small decision). */
  t: number;
  /** Seconds until it next looks round for people. */
  scan: number;
  /** Speed now and the speed it eases to (m/s). */
  speed: number;
  goal: number;
  /** Gait cycles walked (legs, hops, wing beats) and the head's grazing amount 0 (up) .. 1 (down at the grass). */
  gait: number;
  head: number;
  /** Height above the ground (birds, butterflies) and the height it eases to, metres. */
  alt: number;
  altGoal: number;
  /** Turn rate when circling (rad/s) and the latest turn (for banking). */
  circle: number;
  turn: number;
  /** A stag (antlers) or a hind; the drawn size and a small colour shift. */
  readonly stag: boolean;
  readonly scale: number;
  readonly tint: number;
  /** Where it is afraid of (unit direction) while alert or running; home: a butterfly's patch, a crow's landing spot. */
  readonly from: [number, number, number];
  readonly home: [number, number, number];
  /** 0 .. 1 while it appears (drawn growing in, out of sight anyway). */
  grow: number;
  /** Body pitch on slopes, eased (radians, nose up positive). */
  pitch: number;
  /** Step 96: the ground height an eagle rides over, eased (m), so it never jumps where a cliff falls away below. */
  under?: number;
  /** Step 98: a dolphin's leap, 0 .. 1 (0: swimming); a turtle: 1 going up the beach, -1 going back to the sea. */
  leap?: number;
}

export interface WildEnv {
  /** Ground height above the planet's radius at a direction, metres. */
  ground(x: number, y: number, z: number): number;
  /** Open land an animal may stand or walk on: dry, not too steep, no tree trunk, away from the villages. */
  open(x: number, y: number, z: number): boolean;
  /** Step 98: open sea deep enough for a dolphin. */
  deep?(x: number, y: number, z: number): boolean;
  /** Terrain type id at a direction. */
  kind(x: number, y: number, z: number): number;
  /** True if the camera would see this spot now (new animals appear out of sight when they can). */
  seen?(x: number, y: number, z: number): boolean;
}

export interface WildFrame {
  /** The camera's focus (unit direction) and how far round it animals live, metres (0: none). */
  readonly focus: readonly [number, number, number];
  readonly radiusM: number;
  readonly altitude: number;
  /** People as unit directions, xyz packed, n of them. */
  readonly people: Float32Array;
  readonly peopleN: number;
  readonly night: boolean;
}

/** The animals near the camera and what they do (R: planet radius in metres). */
export class WildlifeBrain {
  readonly animals: Animal[] = [];
  private nextId = 1;
  private nextGroup = 1;
  private readonly lastFocus: [number, number, number] = [0, 0, 0];
  private hadFocus = false;
  private readonly spawnWait: Record<Species, number> = { deer: 0, rabbit: 0, crow: 0, butterfly: 0, antelope: 0, hare: 0, vulture: 0, lizard: 0, monkey: 0, frog: 0, parrot: 0, morpho: 0, firefly: 0, zebra: 0, ostrich: 0, starling: 0, caribou: 0, snowhare: 0, raven: 0, ptarmigan: 0, heron: 0, marshfrog: 0, dragonfly: 0, midge: 0, ashmoth: 0, blacklizard: 0, squirrel: 0, goose: 0, goat: 0, eagle: 0, marmot: 0, crab: 0, gull: 0, turtle: 0, dolphin: 0 };
  private passWait = 8;
  private readonly tmp: [number, number, number] = [0, 0, 0];
  private readonly tmp2: [number, number, number] = [0, 0, 0];
  private readonly te: [number, number, number] = [0, 0, 0];
  private readonly tw: [number, number, number] = [0, 0, 0];

  constructor(
    private readonly env: WildEnv,
    private readonly R: number,
    private readonly rand: () => number = Math.random,
  ) {}

  count(sp: Species): number {
    let n = 0;
    for (const a of this.animals) if (a.sp === sp) n++;
    return n;
  }

  /** Puts a group down at a spot (tools and tests). Returns how many fitted. */
  place(sp: Species, at: readonly number[], n: number, state = -1): number {
    // (Room is made by dropping the ones furthest away.)
    const cap = Math.min(WILDLIFE_RULES[sp].max, WILDLIFE_MAX);
    while (this.count(sp) + n > cap || this.animals.length + n > WILDLIFE_MAX) {
      let far = -1, farD = -1;
      this.animals.forEach((a, i) => {
        const d = this.dist(a.p, at);
        if ((a.sp === sp || this.count(sp) + n <= cap) && d > farD) [far, farD] = [i, d];
      });
      if (far < 0) break;
      this.animals.splice(far, 1);
    }
    const g = this.nextGroup++;
    let c = 0;
    for (let i = 0; i < n * 6 && c < n; i++) {
      const p = this.around(at, i === 0 ? 0 : sp === 'midge' ? 0.2 + this.rand() * 1.2 : 1.5 + this.rand() * (isDeerLike(sp) ? 7 : isSoarer(sp) ? 14 : 4), this.tmp2);
      if (sp === 'dolphin' ? !this.env.deep?.(p[0], p[1], p[2]) : !isFlutter(sp) && !isSoarer(sp) && !this.env.open(p[0], p[1], p[2])) continue;
      if (this.add(sp, g, p, state, at)) c++;
    }
    return c;
  }

  /** Startles every animal within m metres of q as if a person had come right up, or only makes it look up (tools). */
  scareAt(q: readonly number[], m: number, run = true): void {
    const at: [number, number, number] = [q[0], q[1], q[2]];
    for (const a of this.animals) if (this.dist(a.p, at) < m) this.scare(a, at, run);
  }

  /**
   * Step 109: how bad the weather is at a place (0..1; null: no weather). Birds land, soaring birds climb away, and
   * small animals and insects hide and stay hidden until it has passed.
   */
  storm: ((p: readonly number[]) => number) | null = null;
  private hiding(sp: Species, p: readonly number[]): boolean {
    return !!this.storm && (SHELTERS.has(sp) || isSoarer(sp)) && this.storm(p) > 0.4;
  }

  /** Lowest graphics: fewer deer and antelope (each is a full skinned body). */
  lite = false;
  /** Step 146: the rules have herds of their own (herdView.ts), so none of the look-only ones that nobody could hunt. */
  herds = false;
  /** Tools: hold every animal still (for close-up shots). */
  frozen = false;

  update(dt: number, fr: WildFrame): void {
    if (this.frozen) return;
    dt = Math.min(dt, 0.1);
    const f = fr.focus;
    // A jump (minimap, a hotkey) or the first frame: fill the whole area at once; otherwise new groups come in from
    // the edge, out of sight.
    const moved = this.hadFocus ? this.dist(f, this.lastFocus) : Infinity;
    const jump = moved > Math.max(30, fr.radiusM * 0.6);
    this.lastFocus[0] = f[0];
    this.lastFocus[1] = f[1];
    this.lastFocus[2] = f[2];
    this.hadFocus = true;

    // Drop what is far outside the area (or every animal when the camera is high above the planet).
    for (let i = this.animals.length - 1; i >= 0; i--) {
      const a = this.animals[i];
      const r = WILDLIFE_RULES[a.sp];
      const limit = Math.min(fr.radiusM, r.nearM ?? Infinity) * 1.6 + (a.state === PASS ? 40 : 0);
      if (fr.radiusM <= 0 || fr.altitude > r.maxAltitude * 1.15 || (r.dayOnly && fr.night) || (r.nightOnly && !fr.night) || this.dist(a.p, f) > limit || a.grow < 0) this.animals.splice(i, 1);
    }
    if (fr.radiusM > 0) {
      const here = this.env.kind(f[0], f[1], f[2]);
      const list = this.beside(here, f);
      for (const sp of SPECIES) {
        const r = WILDLIFE_RULES[sp];
        if (this.herds && isDeerLike(sp)) continue;
        if (fr.altitude > r.maxAltitude || (r.dayOnly && fr.night) || (r.nightOnly && !fr.night)) continue;
        // (The area round a high camera is bigger: more groups, up to the species' cap.)
        const area = Math.min(2.2, Math.max(0.6, (fr.radiusM / 80) ** 2));
        const want = Math.min(this.lite && isDeerLike(sp) ? 6 : r.max, Math.round(r.groups * area * ((r.size[0] + r.size[1]) / 2)));
        if (jump) this.spawnWait[sp] = 0;
        let tries = jump ? 8 : 1;
        while (tries-- > 0 && this.count(sp) < want && this.animals.length < WILDLIFE_MAX) {
          if (!jump && (this.spawnWait[sp] -= dt) > 0) break;
          this.spawnWait[sp] = 0.3;
          this.spawnGroup(sp, list, fr, jump);
        }
      }
      // Now and then a few crows cross high over the camera.
      const passer = list.includes('crow') ? 'crow' : list.includes('parrot') ? 'parrot' : list.includes('raven') ? 'raven' : list.includes('goose') ? 'goose' : null;
      if (passer && fr.altitude <= WILDLIFE_RULES[passer].maxAltitude && (this.passWait -= dt) <= 0) {
        this.passWait = 14 + this.rand() * 20;
        if ((!fr.night || passer !== 'parrot') && !(this.storm && this.storm(f) > 0.4)) this.spawnPass(fr, passer);
      }
    }

    for (const a of this.animals) this.think(a, dt, fr);
  }

  // ------------------------------------------------------------------ spawning

  /** Step 97: the middle of Eagle's Perch (unit direction), where the planet has one. */
  perch: readonly number[] | null = null;

  private readonly near: number[] = [];
  /**
   * The species that may appear round the focus: its terrain's own. Step 98: Saltshore is only a strip, so within 30 m of
   * one its animals and the ones of the land behind it are both about (each still keeps to its own ground).
   */
  private beside(here: number, f: readonly number[]): readonly Species[] {
    const own = WILDLIFE_BY_TERRAIN[here] ?? WILDLIFE_BY_TERRAIN[0];
    const e = this.te, near = this.near;
    this.tangent(f, e);
    const s = 30 / this.R;
    const g = [f[1] * e[2] - f[2] * e[1], f[2] * e[0] - f[0] * e[2], f[0] * e[1] - f[1] * e[0]];
    near.length = 0;
    near.push(here);
    for (const [a, b] of [[s, 0], [-s, 0], [0, s], [0, -s]]) {
      const k = this.env.kind(f[0] + e[0] * a + g[0] * b, f[1] + e[1] * a + g[1] * b, f[2] + e[2] * a + g[2] * b);
      if (!near.includes(k)) near.push(k);
    }
    if (near.length < 2 || !near.includes(SHORE_KIND)) return own;
    return near.flatMap((k) => WILDLIFE_BY_TERRAIN[k] ?? WILDLIFE_BY_TERRAIN[0]);
  }

  private spawnGroup(sp: Species, list: readonly Species[], fr: WildFrame, jump: boolean): void {
    const r = WILDLIFE_RULES[sp];
    if (!list.includes(sp)) return;
    const far = Math.min(fr.radiusM, r.nearM ?? Infinity);
    for (let i = 0; i < 10; i++) {
      // Anywhere in the area after a jump; at its edge otherwise (they walk or fly in).
      const d = jump || r.nearM ? far * Math.sqrt(this.rand()) : far * (0.7 + 0.3 * this.rand());
      const p = this.around(fr.focus, d, this.tmp);
      // Step 97: eagles circle over Eagle's Perch whenever it is in the area.
      if (sp === 'eagle' && this.perch && this.dist(this.perch, fr.focus) < far) {
        p[0] = this.perch[0];
        p[1] = this.perch[1];
        p[2] = this.perch[2];
      }
      if (sp === 'dolphin') {
        if (!this.env.deep?.(p[0], p[1], p[2])) continue;
      } else if (!(WILDLIFE_BY_TERRAIN[this.env.kind(p[0], p[1], p[2])] ?? WILDLIFE_BY_TERRAIN[0]).includes(sp)) continue;
      // (Crabs and turtles keep to the open beach, below the dunes.)
      if ((sp === 'crab' || sp === 'turtle') && this.env.ground(p[0], p[1], p[2]) > 1.5) continue;
      if (sp !== 'dolphin' && !isSoarer(sp) && !this.env.open(p[0], p[1], p[2])) continue;
      if (this.hiding(sp, p)) continue;
      if (this.nearestPerson(p, fr) < r.alertM * 1.3) continue;
      if (!jump && !r.nearM && this.env.seen?.(p[0], p[1], p[2])) continue;
      const n = r.size[0] + Math.floor(this.rand() * (r.size[1] - r.size[0] + 1));
      this.place(sp, [p[0], p[1], p[2]], Math.min(n, r.max - this.count(sp)), sp === 'gull' && this.rand() < 0.5 ? FLY : -1);
      return;
    }
  }

  /** Crows crossing high over the camera, out of sight on one side to out of sight on the other. */
  private spawnPass(fr: WildFrame, sp: 'crow' | 'parrot' | 'raven' | 'goose' = 'crow'): void {
    const r = WILDLIFE_RULES[sp];
    if (sp === 'goose') {
      this.skein(this.around(fr.focus, fr.radiusM * 1.2, this.tmp), fr.focus, 7 + 2 * Math.floor(this.rand() * 2), 20 + this.rand() * 8);
      return;
    }
    const n = 2 + Math.floor(this.rand() * 3);
    if (this.count(sp) + n > r.max) return;
    const start = this.around(fr.focus, fr.radiusM * 1.2, this.tmp);
    const g = this.nextGroup++;
    for (let i = 0; i < n; i++) {
      const p = this.around(start, 2 + this.rand() * 6, this.tmp2);
      const a = this.add(sp, g, p, PASS, fr.focus);
      if (!a) continue;
      // Heading: across the focus (a little off it).
      this.headTo(a, fr.focus);
      this.rotate(a.h, a.p, (this.rand() - 0.5) * 0.5);
      a.alt = a.altGoal = 16 + this.rand() * 8;
      a.speed = a.goal = r.run;
    }
  }

  /** Step 94: geese crossing in a V: a leader, the rest trailing back on both sides, all on one heading (also for tools). */
  skein(from: readonly number[], over: readonly number[], n: number, alt: number): number {
    if (this.count('goose') + n > WILDLIFE_RULES.goose.max) return 0;
    const g = this.nextGroup++;
    const lead = this.add('goose', g, from, PASS, over);
    if (!lead) return 0;
    this.headTo(lead, over);
    const p = lead.p, h = lead.h;
    const side = [p[1] * h[2] - p[2] * h[1], p[2] * h[0] - p[0] * h[2], p[0] * h[1] - p[1] * h[0]];
    let c = 1;
    for (let i = 0; i < n; i++) {
      const a = i === 0 ? lead : this.add('goose', g, p, PASS, over);
      if (!a) break;
      if (i > 0) {
        c++;
        // Rows back along each arm, never quite even.
        const row = Math.ceil(i / 2), s = i % 2 ? 1 : -1;
        const back = (row * 1.9 + (this.rand() - 0.5) * 0.5) / this.R, out = (s * (row * 1.75 + (this.rand() - 0.5) * 0.4)) / this.R;
        for (let k = 0; k < 3; k++) a.p[k] = p[k] - h[k] * back + side[k] * out;
        const l = Math.hypot(a.p[0], a.p[1], a.p[2]);
        for (let k = 0; k < 3; k++) a.p[k] /= l;
        const d = h[0] * a.p[0] + h[1] * a.p[1] + h[2] * a.p[2];
        for (let k = 0; k < 3; k++) a.h[k] = h[k] - a.p[k] * d;
        const m = Math.hypot(a.h[0], a.h[1], a.h[2]);
        for (let k = 0; k < 3; k++) a.h[k] /= m;
      }
      a.alt = a.altGoal = alt + (i === 0 ? 0 : (this.rand() - 0.5) * 0.8);
      a.speed = a.goal = WILDLIFE_RULES.goose.run;
    }
    return c;
  }

  private add(sp: Species, group: number, p: readonly number[], state: number, home: readonly number[]): Animal | null {
    if (this.animals.length >= WILDLIFE_MAX || this.count(sp) >= WILDLIFE_RULES[sp].max) return null;
    const a: Animal = {
      id: this.nextId++,
      sp,
      group,
      p: [p[0], p[1], p[2]],
      h: [0, 0, 0],
      state: state >= 0 ? state : isFlutter(sp) ? FLUTTER : isSoarer(sp) ? FLY : GRAZE,
      t: 1 + this.rand() * 4,
      scan: this.rand() * 0.3,
      speed: 0,
      goal: 0,
      gait: this.rand() * 10,
      head: isDeerLike(sp) || sp === 'rabbit' || sp === 'ostrich' || sp === 'hare' || sp === 'snowhare' || sp === 'monkey' || sp === 'squirrel' || sp === 'marmot' ? 0.6 + 0.4 * this.rand() : 0,
      alt: isFlutter(sp) ? 0.5 + this.rand() : isSoarer(sp) ? 22 + this.rand() * 16 : 0,
      altGoal: 0,
      circle: 0,
      turn: 0,
      stag: sp === 'deer' && this.rand() < 0.3,
      // (Step 96: about one goat in four is a kid.)
      scale: sp === 'dolphin' || sp === 'turtle' ? 0.88 + 0.24 * this.rand() : sp === 'goat' ? (this.rand() < 0.25 ? 0.42 + 0.1 * this.rand() : 0.74 + 0.12 * this.rand()) : sp === 'eagle' ? 0.95 + 0.15 * this.rand() : sp === 'zebra' ? 1.2 + 0.14 * this.rand() : sp === 'caribou' ? 1.08 + 0.14 * this.rand() : sp === 'deer' || sp === 'antelope' || isSoarer(sp) || sp === 'ostrich' ? 0.92 + 0.16 * this.rand() : isBird(sp) ? 0.9 + 0.2 * this.rand() : 0.85 + 0.3 * this.rand(),
      tint: this.rand(),
      from: [p[0], p[1], p[2]],
      // (Step 98: each crab has its own hole, where it starts.)
      home: sp === 'crab' ? [p[0], p[1], p[2]] : [home[0], home[1], home[2]],
      grow: 0,
      pitch: 0,
    };
    a.altGoal = a.alt;
    if (isSoarer(sp)) {
      // Riding the heat: a wide slow circle, each bird its own size of ring.
      a.circle = (group % 2 ? 1 : -1) * (0.16 + 0.1 * this.rand());
      a.speed = a.goal = WILDLIFE_RULES[sp].run * (0.85 + 0.3 * this.rand());
    }
    if (sp === 'gull' && state === FLY) {
      a.alt = a.altGoal = 7 + this.rand() * 7;
      a.speed = a.goal = WILDLIFE_RULES.gull.run;
      a.circle = (group % 2 ? 1 : -1) * (0.3 + 0.2 * this.rand());
      a.t = 6 + this.rand() * 14;
    }
    if (sp === 'turtle') a.leap = this.rand() < 0.65 ? 1 : -1;
    // A random heading.
    this.tangent(a.p, a.h);
    this.rotate(a.h, a.p, this.rand() * Math.PI * 2);
    if (sp === 'dolphin') {
      // A school swims together, and its leaps follow one another.
      const lead = this.animals.find((b) => b.sp === sp && b.group === group);
      if (lead) for (let k = 0; k < 3; k++) a.h[k] = lead.h[k];
      a.leap = 0;
      a.speed = a.goal = WILDLIFE_RULES.dolphin.walk;
      a.t = 0.5 + this.rand() * 3;
    }
    this.animals.push(a);
    return a;
  }

  // ------------------------------------------------------------------ behaviour

  private think(a: Animal, dt: number, fr: WildFrame): void {
    const r = WILDLIFE_RULES[a.sp];
    // (Step 109: hiding from the weather: it slips away; a soaring bird more slowly, climbing.)
    if (this.hiding(a.sp, a.p)) {
      a.grow -= dt * (isSoarer(a.sp) ? 0.15 : 1.2);
      if (isSoarer(a.sp)) a.altGoal = 70;
    } else a.grow = Math.min(1, a.grow + dt * 2);
    if (this.storm && a.state === FLY && isBird(a.sp) && a.t > 1.5 && this.storm(a.p) > 0.4) a.t = 1.5;
    a.t -= dt;
    // Looking round for people (staggered: about five times a second).
    if ((a.scan -= dt) <= 0 && a.state !== PASS && !isSoarer(a.sp)) {
      a.scan = 0.2;
      const d = this.nearestPerson(a.p, fr, this.tmp2);
      if (d < r.fleeM && a.state !== FLEE && a.state !== FLY) this.scare(a, this.tmp2, true);
      else if (d < r.alertM && (a.state === GRAZE || a.state === WALK)) this.scare(a, this.tmp2, false);
      else if ((a.state === FLEE || a.state === ALERT) && d < r.safeM) {
        a.from[0] = this.tmp2[0];
        a.from[1] = this.tmp2[1];
        a.from[2] = this.tmp2[2];
        if (a.state === FLEE) a.t = Math.max(a.t, 1);
        if (a.state === ALERT && d < r.fleeM * 1.3) this.scare(a, this.tmp2, true);
      }
    }
    switch (a.sp) {
      case 'deer':
      case 'rabbit':
      case 'antelope':
      case 'hare':
      case 'monkey':
      case 'zebra':
      case 'ostrich':
      case 'caribou':
      case 'snowhare':
      case 'squirrel':
      case 'goat':
      case 'marmot':
        this.walker(a, r, dt);
        break;
      case 'lizard':
      case 'blacklizard':
      case 'frog':
      case 'marshfrog':
        this.lizard(a, r, dt);
        break;
      case 'crab':
        this.crab(a, r, dt);
        break;
      case 'turtle':
        this.turtle(a, r, dt);
        break;
      case 'dolphin':
        this.dolphin(a, r, dt);
        break;
      case 'vulture':
      case 'eagle':
        this.vulture(a, dt);
        break;
      case 'crow':
      case 'parrot':
      case 'starling':
      case 'raven':
      case 'ptarmigan':
      case 'heron':
      case 'goose':
      case 'gull':
        this.crow(a, r, dt, fr);
        break;
      case 'butterfly':
      case 'morpho':
      case 'firefly':
      case 'dragonfly':
      case 'midge':
      case 'ashmoth':
        this.butterfly(a, r, dt);
        break;
    }
    // Ease speed and height; walk the gait on.
    a.speed += (a.goal - a.speed) * Math.min(1, dt * (a.goal > a.speed ? 3 : 2));
    a.alt += (a.altGoal - a.alt) * Math.min(1, dt * (isBird(a.sp) ? 1.2 : isSoarer(a.sp) ? 0.3 : 2));
    const stride = a.sp === 'deer' ? (a.speed > 3 ? 3.4 : 1.5) : a.sp === 'antelope' ? (a.speed > 3 ? 3.8 : 1.6) : a.sp === 'zebra' ? (a.speed > 3 ? 4.2 : 1.8) : a.sp === 'caribou' ? (a.speed > 3 ? 3.9 : 1.6) : a.sp === 'goat' ? (a.speed > 3 ? 2.6 : 1.1) * (a.scale / 0.8) : a.sp === 'marmot' ? (a.speed > 2 ? 0.6 : 0.35) : a.sp === 'snowhare' ? (a.speed > 2 ? 1.5 : 0.55) : a.sp === 'squirrel' ? (a.speed > 2 ? 0.9 : 0.4) : a.sp === 'ostrich' ? (a.speed > 3 ? 4.5 : 1.4) : a.sp === 'rabbit' ? (a.speed > 2 ? 1.1 : 0.45) : a.sp === 'hare' ? (a.speed > 2 ? 1.5 : 0.55) : a.sp === 'lizard' || a.sp === 'blacklizard' ? 0.16 : a.sp === 'monkey' ? (a.speed > 2 ? 1.2 : 0.6) : a.sp === 'frog' || a.sp === 'marshfrog' ? 0.3 : a.sp === 'crab' ? 0.14 : a.sp === 'turtle' ? 0.42 : a.sp === 'dolphin' ? 3.2 : 1;
    if (!isBird(a.sp) && !isFlutter(a.sp) && !isSoarer(a.sp)) a.gait += (a.speed / stride) * dt;
    if (a.speed > 0.01) this.step(a, a.speed * dt);
  }

  /** Something has seen a person at q: look up (run = false) or run, and so does the rest of its group. */
  private scare(a: Animal, q: readonly number[], run: boolean): void {
    for (const b of this.animals) {
      if (b.group !== a.group) continue;
      if (b.state === FLEE || b.state === FLY || b.state === PASS || b.state === HIDE || isSoarer(b.sp)) continue;
      b.from[0] = q[0];
      b.from[1] = q[1];
      b.from[2] = q[2];
      if (run) {
        if (isBird(b.sp)) {
          b.state = FLY;
          b.t = 5 + this.rand() * 5;
          b.altGoal = 9 + this.rand() * 6;
          b.goal = WILDLIFE_RULES[b.sp].run;
          b.circle = (b.group % 2 ? 1 : -1) * (0.35 + 0.15 * this.rand());
          this.headAway(b, q);
        } else {
          b.state = FLEE;
          b.t = 3 + this.rand() * 2;
          // (The others go a beat later.)
          if (b !== a) b.t += this.rand() * 0.4;
          this.headAway(b, q);
          b.goal = WILDLIFE_RULES[b.sp].run * (0.9 + 0.2 * this.rand());
        }
      } else if (b.state === GRAZE || b.state === WALK) {
        b.state = ALERT;
        b.t = 1.5 + this.rand() * 2;
        b.goal = 0;
      }
    }
  }

  /** Deer and rabbits: graze, take a few steps, look up, run. */
  private walker(a: Animal, r: SpeciesRule, dt: number): void {
    const deer = isDeerLike(a.sp);
    switch (a.state) {
      case GRAZE:
        a.head += (1 - a.head) * Math.min(1, dt * 1.5);
        a.goal = 0;
        if (a.t <= 0) {
          // A few slow steps, back towards the group if it has drifted off.
          a.state = WALK;
          a.t = deer ? 1.5 + this.rand() * 3 : 0.4 + this.rand() * 0.8;
          a.goal = r.walk * (deer ? 0.7 + 0.3 * this.rand() : 1);
          const c = this.groupCentre(a, this.tmp);
          if (c && this.dist(c, a.p) > (deer ? 7 : 3)) this.headTo(a, c);
          else this.rotate(a.h, a.p, (this.rand() - 0.5) * 2.4);
        }
        break;
      case WALK:
        a.head += ((deer ? 0.25 : 0.5) - a.head) * Math.min(1, dt * 2);
        this.avoid(a);
        if (a.t <= 0) {
          a.state = GRAZE;
          a.t = deer ? 3 + this.rand() * 8 : 2 + this.rand() * 5;
        }
        break;
      case ALERT:
        a.head += (-0.25 - a.head) * Math.min(1, dt * 4);
        a.goal = 0;
        // (Turns to watch, slowly.)
        this.turnTo(a, a.from, dt * 1.2, false);
        if (a.t <= 0) {
          a.state = GRAZE;
          a.t = 2 + this.rand() * 4;
        }
        break;
      case FLEE: {
        a.head += (0 - a.head) * Math.min(1, dt * 4);
        this.turnTo(a, a.from, dt * 2.5, true);
        this.avoid(a);
        if (a.t <= 0) {
          a.state = ALERT;
          a.t = 1.5 + this.rand() * 2;
          a.goal = 0;
        }
        break;
      }
    }
  }

  private crow(a: Animal, r: SpeciesRule, dt: number, fr: WildFrame): void {
    switch (a.state) {
      case GRAZE:
      case WALK:
      case ALERT:
        a.altGoal = 0;
        a.goal = a.state === WALK ? r.walk : 0;
        a.head = a.state === GRAZE ? 0.5 + 0.5 * Math.sin(a.t * 9 + a.id) : 0;
        if (a.state === WALK) this.avoid(a);
        if (a.t <= 0) {
          a.state = a.state === WALK ? GRAZE : WALK;
          a.t = a.state === WALK ? 0.6 + this.rand() : 1.5 + this.rand() * 4;
          if (a.state === WALK) this.rotate(a.h, a.p, (this.rand() - 0.5) * 3);
        }
        break;
      case FLY:
        // Circles up and round, then picks somewhere quiet to land.
        a.turn = a.circle;
        this.rotate(a.h, a.p, a.circle * dt);
        if (a.t <= 0) {
          const spot = this.landingSpot(a, fr);
          if (spot) {
            a.home[0] = spot[0];
            a.home[1] = spot[1];
            a.home[2] = spot[2];
            a.state = LAND;
            a.t = 25;
          } else a.t = 2;
        }
        break;
      case LAND: {
        const d = this.dist(a.p, a.home);
        a.turn = this.turnTo(a, a.home, dt * 1.6, false);
        a.goal = d < 10 ? Math.max(1.2, r.run * (d / 10)) : r.run;
        a.altGoal = d < 14 ? 0 : 8;
        if (d < 0.8 || a.t <= 0) {
          a.state = GRAZE;
          a.t = 2 + this.rand() * 3;
          a.goal = 0;
          a.altGoal = 0;
          a.turn = 0;
        }
        break;
      }
      case PASS:
        a.turn = 0;
        break;
    }
  }

  private butterfly(a: Animal, r: SpeciesRule, dt: number): void {
    // Step 90: a midge dances in a tight column over its swarm's spot, never resting.
    if (a.sp === 'midge') {
      if (a.t <= 0) {
        a.t = 0.08 + this.rand() * 0.25;
        a.circle = (this.rand() - 0.5) * 16;
        a.altGoal = 1.0 + this.rand() * 1.6;
        a.goal = r.walk * (0.4 + this.rand());
        if (this.dist(a.p, a.home) > 0.9) this.headTo(a, a.home);
      }
      this.rotate(a.h, a.p, a.circle * dt);
      return;
    }
    // Step 90: a dragonfly hovers still, then darts off fast in a straight line, low over the ground and water.
    if (a.sp === 'dragonfly' && a.state !== FLEE) {
      if (a.t <= 0) {
        const hover = this.rand() < 0.45;
        a.t = hover ? 0.6 + this.rand() * 1.6 : 0.25 + this.rand() * 0.5;
        a.goal = hover ? 0 : r.walk * (0.7 + 0.8 * this.rand());
        a.speed = Math.min(a.speed, a.goal + 0.2);
        a.altGoal = 0.4 + this.rand() * 1.4;
        if (!hover) this.rotate(a.h, a.p, (this.rand() - 0.5) * 4);
        if (this.dist(a.p, a.home) > 12) this.headTo(a, a.home);
      }
      return;
    }
    // Wandering flight near its patch, up and down; shies from people.
    if (a.t <= 0) {
      a.t = 0.3 + this.rand() * 1.2;
      a.circle = (this.rand() - 0.5) * 5;
      a.altGoal = a.sp === 'firefly' ? 0.4 + this.rand() * 2.6 : a.sp === 'morpho' ? 0.6 + this.rand() * 2.2 : 0.25 + this.rand() * 1.5;
      a.goal = r.walk * (0.5 + this.rand());
      if (this.dist(a.p, a.home) > 9) this.headTo(a, a.home);
    }
    if (a.state === FLEE) {
      this.turnTo(a, a.from, dt * 5, true);
      a.goal = r.run;
      a.altGoal = 2.2;
      if (a.t <= 0) a.state = FLUTTER;
    } else this.rotate(a.h, a.p, a.circle * dt);
  }

  /** Lizards: bask still (a push-up now and then), dart a short way, freeze when a person comes near, then bolt. */
  private lizard(a: Animal, r: SpeciesRule, dt: number): void {
    switch (a.state) {
      case GRAZE:
        a.goal = 0;
        // Push-ups: the head bobs (head 0 .. 1).
        a.head = a.t < 0.6 ? Math.abs(Math.sin(a.t * 10)) : 0;
        if (a.t <= 0) {
          a.state = WALK;
          a.t = 0.25 + this.rand() * 0.45;
          a.goal = r.walk * (0.7 + 0.6 * this.rand());
          a.speed = a.goal;
          this.rotate(a.h, a.p, (this.rand() - 0.5) * 3);
        }
        break;
      case WALK:
        this.avoid(a);
        if (a.t <= 0) {
          a.state = GRAZE;
          a.t = 1.5 + this.rand() * 5;
          a.goal = a.speed = 0;
        }
        break;
      case ALERT:
        a.goal = a.speed = 0;
        a.head = 0;
        if (a.t <= 0) {
          a.state = GRAZE;
          a.t = 1 + this.rand() * 3;
        }
        break;
      case FLEE:
        this.turnTo(a, a.from, dt * 6, true);
        this.avoid(a);
        a.speed = Math.max(a.speed, r.run * 0.8);
        if (a.t <= 0) {
          a.state = ALERT;
          a.t = 1 + this.rand() * 2;
        }
        break;
    }
  }

  /** Step 98: crabs: pick about near their holes in short sideways runs; startled, they race home and drop in. */
  private crab(a: Animal, r: SpeciesRule, dt: number): void {
    const home = this.dist(a.p, a.home);
    switch (a.state) {
      case HIDE:
        // Down the hole (head: 1 = gone), out again once it has been quiet for a while.
        a.goal = a.speed = 0;
        a.head += ((a.t > 0 ? 1 : 0) - a.head) * Math.min(1, dt * (a.t > 0 ? 7 : 1.6));
        if (a.t <= 0 && a.head < 0.05) {
          a.head = 0;
          a.state = GRAZE;
          a.t = 1 + this.rand() * 2;
        }
        return;
      case FLEE:
        a.goal = r.run;
        a.speed = Math.max(a.speed, r.run * 0.8);
        if (home < Math.max(0.12, a.speed * dt)) {
          for (let k = 0; k < 3; k++) a.p[k] = a.home[k];
          a.goal = a.speed = 0;
          a.state = HIDE;
          a.t = 4 + this.rand() * 6;
          return;
        }
        this.headTo(a, a.home);
        return;
      default:
        this.lizard(a, r, dt);
        // (Never far from its hole.)
        if (a.state === WALK && home > 1.8) this.turnTo(a, a.home, dt * 8, false);
    }
  }

  /** Step 98: turtles: heave themselves up the sand to the foot of the dunes, rest there, and go back to the sea. */
  private turtle(a: Animal, r: SpeciesRule, dt: number): void {
    const h = this.env.ground(a.p[0], a.p[1], a.p[2]);
    if (a.state === GRAZE) {
      a.goal = 0;
      if (a.t <= 0) {
        a.state = WALK;
        a.t = 5 + this.rand() * 8;
      }
      return;
    }
    a.state = WALK;
    // The way up the beach (or down it), from the ground's slope.
    const e = this.tmp, up = this.tmp2, s = 2.5 / this.R;
    this.tangent(a.p, e);
    const f = [a.p[1] * e[2] - a.p[2] * e[1], a.p[2] * e[0] - a.p[0] * e[2], a.p[0] * e[1] - a.p[1] * e[0]];
    const at = (u: number, v: number): number => this.env.ground(a.p[0] + e[0] * u + f[0] * v, a.p[1] + e[1] * u + f[1] * v, a.p[2] + e[2] * u + f[2] * v);
    const gu = at(s, 0) - at(-s, 0), gv = at(0, s) - at(0, -s), dir = a.leap ?? 1;
    if (Math.hypot(gu, gv) > 0.02) {
      for (let k = 0; k < 3; k++) up[k] = a.p[k] + (e[k] * gu + f[k] * gv) * dir * 0.1;
      this.turnTo(a, up, dt * 0.35, false);
    }
    // It moves in heaves: forward on each stroke of the flippers, still between them.
    const stroke = a.gait % 1;
    a.goal = r.walk * (0.35 + 1.1 * Math.max(0, Math.sin(stroke * Math.PI * 2)));
    if (dir > 0 && (h > 1.35 || !this.clearAhead(a, 1.2))) {
      a.leap = -1;
      a.state = GRAZE;
      a.t = 8 + this.rand() * 14;
    } else if (dir < 0 && h < -0.35) {
      a.leap = 1;
      a.state = GRAZE;
      a.t = 3 + this.rand() * 5;
    } else if (a.t <= 0) {
      a.state = GRAZE;
      a.t = 1.5 + this.rand() * 3;
    }
  }

  /** Step 98: dolphins: swim along in deep water just under the surface and leap clear of it every few seconds. */
  private dolphin(a: Animal, r: SpeciesRule, dt: number): void {
    a.goal = r.walk;
    if (a.leap) {
      a.leap += dt / LEAP_S;
      if (a.leap >= 1) {
        a.leap = 0;
        a.t = 1.6 + this.rand() * 4;
      }
      return;
    }
    const deep = (turn: number, m: number): boolean => {
      const h = this.tmp;
      for (let k = 0; k < 3; k++) h[k] = a.h[k];
      if (turn) this.rotate(h, a.p, turn);
      const s = m / this.R;
      return !!this.env.deep?.(a.p[0] + h[0] * s, a.p[1] + h[1] * s, a.p[2] + h[2] * s);
    };
    if (deep(0, 9)) {
      // Keeping together, wandering a little.
      const c = this.groupCentre(a, this.tmp2);
      if (c && this.dist(c, a.p) > 5) this.turnTo(a, c, dt * 0.5, false);
      else this.rotate(a.h, a.p, 0.12 * Math.sin(a.gait * 0.3 + a.group) * dt);
      if (a.t <= 0 && deep(0, 6)) a.leap = 0.001;
    } else {
      const side = [0.5, -0.5, 1, -1, 1.7, -1.7, 2.6].find((t) => deep(t, 9)) ?? 3;
      this.rotate(a.h, a.p, Math.sign(side) * dt * 1.6);
    }
  }

  /** Vultures: circle high and slow on the heat over their spot, drifting back if they wander off it. */
  private vulture(a: Animal, dt: number): void {
    a.state = FLY;
    let turn = a.circle;
    if (this.dist(a.p, a.home) > 45) {
      turn = this.turnTo(a, a.home, dt * 0.5, false) / Math.max(dt, 1e-3);
    } else this.rotate(a.h, a.p, a.circle * dt);
    a.turn = turn;
    // Slowly up and down a few metres as the air lifts them.
    if (a.t <= 0) {
      a.t = 6 + this.rand() * 8;
      a.altGoal = 22 + this.rand() * 18;
    }
  }

  // ------------------------------------------------------------------ helpers

  /** Steers a walker round what it may not stand on (water, trees, steep ground, the villages). */
  private avoid(a: Animal): void {
    const look = a.speed > 3 ? 3 : 1.5;
    if (this.clearAhead(a, look)) return;
    const h0 = [a.h[0], a.h[1], a.h[2]];
    for (const turn of [0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.5, -2.5]) {
      a.h[0] = h0[0];
      a.h[1] = h0[1];
      a.h[2] = h0[2];
      this.rotate(a.h, a.p, turn);
      if (this.clearAhead(a, look)) return;
    }
    // Boxed in: stop here.
    a.h[0] = h0[0];
    a.h[1] = h0[1];
    a.h[2] = h0[2];
    a.goal = 0;
    a.speed = Math.min(a.speed, 0.2);
  }

  private clearAhead(a: Animal, m: number): boolean {
    const s = m / this.R;
    const x = a.p[0] + a.h[0] * s, y = a.p[1] + a.h[1] * s, z = a.p[2] + a.h[2] * s;
    return this.env.open(x, y, z);
  }

  private step(a: Animal, m: number): void {
    const s = m / this.R;
    a.p[0] += a.h[0] * s;
    a.p[1] += a.h[1] * s;
    a.p[2] += a.h[2] * s;
    norm(a.p);
    // Keep the heading a tangent.
    const d = a.h[0] * a.p[0] + a.h[1] * a.p[1] + a.h[2] * a.p[2];
    a.h[0] -= d * a.p[0];
    a.h[1] -= d * a.p[1];
    a.h[2] -= d * a.p[2];
    norm(a.h);
  }

  /** Turns the heading towards q (away from it if away) by at most maxTurn radians. Returns the turn rate's sign. */
  private turnTo(a: Animal, q: readonly number[], maxTurn: number, away: boolean): number {
    const want = this.tw;
    want[0] = q[0] - a.p[0];
    want[1] = q[1] - a.p[1];
    want[2] = q[2] - a.p[2];
    if (away) {
      want[0] = -want[0];
      want[1] = -want[1];
      want[2] = -want[2];
    }
    const d = want[0] * a.p[0] + want[1] * a.p[1] + want[2] * a.p[2];
    want[0] -= d * a.p[0];
    want[1] -= d * a.p[1];
    want[2] -= d * a.p[2];
    if (!norm(want)) return 0;
    // Signed angle from h to want about p.
    const cx = a.h[1] * want[2] - a.h[2] * want[1], cy = a.h[2] * want[0] - a.h[0] * want[2], cz = a.h[0] * want[1] - a.h[1] * want[0];
    const sin = cx * a.p[0] + cy * a.p[1] + cz * a.p[2];
    const cos = a.h[0] * want[0] + a.h[1] * want[1] + a.h[2] * want[2];
    const ang = Math.atan2(sin, cos);
    const t = Math.max(-maxTurn, Math.min(maxTurn, ang));
    this.rotate(a.h, a.p, t);
    return Math.sign(ang);
  }

  private headTo(a: Animal, q: readonly number[]): void {
    this.turnTo(a, q, Math.PI, false);
  }

  private headAway(a: Animal, q: readonly number[]): void {
    this.turnTo(a, q, Math.PI, true);
  }

  private groupCentre(a: Animal, out: [number, number, number]): [number, number, number] | null {
    let n = 0;
    out[0] = out[1] = out[2] = 0;
    for (const b of this.animals)
      if (b.group === a.group) {
        out[0] += b.p[0];
        out[1] += b.p[1];
        out[2] += b.p[2];
        n++;
      }
    if (n < 2) return null;
    norm(out);
    return out;
  }

  private landingSpot(a: Animal, fr: WildFrame): [number, number, number] | null {
    for (let i = 0; i < 8; i++) {
      const p = this.around(a.p, 25 + this.rand() * 35, this.tmp2);
      if (!this.env.open(p[0], p[1], p[2])) continue;
      if (this.nearestPerson(p, fr) < 28) continue;
      if (fr.radiusM > 0 && this.dist(p, fr.focus) > fr.radiusM * 1.3) continue;
      return [p[0], p[1], p[2]];
    }
    return null;
  }

  /** Metres to the nearest person (and their direction into out). */
  private nearestPerson(p: readonly number[], fr: WildFrame, out?: [number, number, number]): number {
    let best = Infinity;
    const P = fr.people;
    for (let i = 0; i < fr.peopleN; i++) {
      const dx = P[i * 3] - p[0], dy = P[i * 3 + 1] - p[1], dz = P[i * 3 + 2] - p[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < best) {
        best = d2;
        if (out) {
          out[0] = P[i * 3];
          out[1] = P[i * 3 + 1];
          out[2] = P[i * 3 + 2];
        }
      }
    }
    return Math.sqrt(best) * this.R;
  }

  /** Metres between two unit directions (chord; close enough over the short distances here). */
  dist(a: readonly number[], b: readonly number[]): number {
    const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz) * this.R;
  }

  /** A direction d metres from c on a random bearing. */
  private around(c: readonly number[], d: number, out: [number, number, number]): [number, number, number] {
    const e = this.te;
    this.tangent(c, e);
    const b = this.rand() * Math.PI * 2;
    // e2 = c x e
    const fx = c[1] * e[2] - c[2] * e[1], fy = c[2] * e[0] - c[0] * e[2], fz = c[0] * e[1] - c[1] * e[0];
    const cb = Math.cos(b), sb = Math.sin(b), ang = d / this.R, ca = Math.cos(ang), sa = Math.sin(ang);
    out[0] = c[0] * ca + (e[0] * cb + fx * sb) * sa;
    out[1] = c[1] * ca + (e[1] * cb + fy * sb) * sa;
    out[2] = c[2] * ca + (e[2] * cb + fz * sb) * sa;
    norm(out);
    return out;
  }

  /** Some unit tangent at p. */
  private tangent(p: readonly number[], out: [number, number, number]): void {
    // out = p x (axis least like p)
    const ax = Math.abs(p[0]), ay = Math.abs(p[1]), az = Math.abs(p[2]);
    const k = ax <= ay && ax <= az ? 0 : ay <= az ? 1 : 2;
    const u = [0, 0, 0];
    u[k] = 1;
    out[0] = p[1] * u[2] - p[2] * u[1];
    out[1] = p[2] * u[0] - p[0] * u[2];
    out[2] = p[0] * u[1] - p[1] * u[0];
    norm(out);
  }

  /** Rotates the tangent h about the up direction p by ang radians (positive turns towards p x h). */
  private rotate(h: [number, number, number], p: readonly number[], ang: number): void {
    const c = Math.cos(ang), s = Math.sin(ang);
    const x = p[1] * h[2] - p[2] * h[1], y = p[2] * h[0] - p[0] * h[2], z = p[0] * h[1] - p[1] * h[0];
    h[0] = h[0] * c + x * s;
    h[1] = h[1] * c + y * s;
    h[2] = h[2] * c + z * s;
    norm(h);
  }
}

function norm(v: [number, number, number]): boolean {
  const l = Math.hypot(v[0], v[1], v[2]);
  if (l < 1e-12) return false;
  v[0] /= l;
  v[1] /= l;
  v[2] /= l;
  return true;
}
