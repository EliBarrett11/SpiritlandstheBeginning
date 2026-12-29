/**
 * The Spell Workshop (?spellshop=1): one spell at a time on a small stage next to the rival village, to review how it
 * looks and plays before it goes live. Pick a target (enemy followers, an enemy Hut, or your own followers: friendly
 * fire is on), and her Spiritcaller stands 25 m off and casts the spell at it. Replay (Enter) resets the stage (people
 * put back, the Hut mended) and casts again; a line says what the last cast did. No tuning here: changes are asked
 * for in words and made in code (looks in src/render/spellLooks.ts, rules in src/sim/spells.ts).
 *
 * Spirit Bolt (the quality template) through Earthshake so far; the other spells join one at a time (SHOP_SPELLS, TARGETS).
 *
 * Interface only: the stage is set through world.issue (spawnAt, warp, despawn, restore, setupVillage, cast).
 */
import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { ALIVE, CALLER, DEAD, DROWNED, FLYING, ORDER_ATTACK, ORDER_CAST, ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER } from '../sim/units';
import { COMING_SPELLS, LAND, LIVE_SPELLS, SPELL_HUNGER, SPELL_SICK, SPELL_BOLT, SPELL_BRIDGE, SPELL_CALL, SPELL_EMBERS, SPELL_FEVER, SPELL_GATHER, SPELL_HOST, SPELL_STEP, SPELL_LEVEL, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_DRAKE, SPELL_SPEAR, SPELL_SWARM, SPELL_TRANCE, SPELL_VEIL, SPELL_WARD, SPELL_WIND, SPELLS } from '../sim/spells';
import { T_FULL } from '../sim/wood';
import { pointIndex, SPHERE_UNITS } from '../sim/cube';
import { DESTROYED, HEALTH_FULL, HUT } from '../sim/buildings';
import { SPELL_DRAFTS, SPELL_LOOKS } from '../render/spellLooks';

type V3 = [number, number, number];

export interface SpellShopHooks {
  readonly world: World;
  /** Where her band stands and the rival village (unit directions), from the Spell Test Range. */
  readonly stand: V3;
  readonly rival: V3;
  setView(dir: V3, toward: V3, altitude: number): void;
  select(ids: number[]): void;
  setSpeed(n: number): void;
  openPageOf(spell: number): void;
}

/** What a spell can be cast at on the stage. */
type Target = 'foes' | 'shield' | 'caller' | 'hut' | 'tree' | 'own' | 'wnear' | 'wfar' | 'wmix' | 'row' | 'crowd' | 'shore' | 'wember' | 'wbolt' | 'wwind' | 'wsong' | 'village' | 'pair' | 'rough' | 'byhut' | 'islands' | 'uphill' | 'downhill' | 'mixed' | 'spread' | 'fight' | 'chase' | 'sneak' | 'ambush' | 'turn' | 'worst' | 'decoy' | 'band' | 'escape' | 'armies';
const TARGET_NAME: Record<Target, string> = { foes: 'Enemy followers', shield: 'Enemy Shieldbearer', caller: 'Enemy Spiritcaller', hut: 'Enemy Hut', tree: 'A tree', own: 'Your own followers', wnear: 'Wanderers, near', wfar: 'Wanderers, far', wmix: 'Wanderers among enemies', row: 'A row of enemy Huts', crowd: 'An enemy crowd', shore: 'Enemies by the sea', wember: 'Yours vs Emberthrowers', wbolt: 'Yours vs a Spirit Bolt', wwind: 'Yours vs a Whirlwind', wsong: 'Yours vs a Truthsinger', village: 'An enemy village', pair: 'Two close enemy Huts', rough: 'The roughest ground near her', byhut: 'Beside an enemy Hut', islands: 'Island to island', uphill: 'Up a slope', downhill: 'Down a slope', mixed: 'Enemies mixed with yours', spread: 'Spreading to a crowd', fight: 'A fight between bands', chase: 'Enemies off to one side', sneak: 'Slip past Emberthrowers', ambush: 'Ambush a band', turn: 'Turn a band on its own', worst: 'Yours losing a fight', decoy: 'Decoys before a band', band: 'Her and her band', escape: 'Out of a lost fight', armies: 'Two armies' };
const TARGET_NOTE: Record<Target, string> = {
  foes: 'An enemy squad (3 Shieldbearers, 3 Kin, 2 Emberthrowers).',
  shield: 'Aimed square at one Shieldbearer of an enemy squad (3 Shieldbearers, 3 Kin, 2 Emberthrowers).',
  caller: 'The rival Spiritcaller with 3 of her Kin; she is put on the spot and healed to full on Replay.',
  tree: 'The standing tree nearest the stage (a new one each Replay).',
  hut: 'The rival Hut nearest her (mended on Replay).',
  own: 'Your own band (4 Shieldbearers, 2 Emberthrowers): friendly fire is on.',
  wnear: 'Five grey Wanderers 25 m from her.',
  wfar: 'Five grey Wanderers 58 m from her, near the edge of her reach (60 m).',
  wmix: 'Three Wanderers among three enemy Kin, 40 m off: only the Wanderers should answer.',
  row: 'Cast in line with the rival Huts nearest her, so it runs through them (they are mended on Replay).',
  crowd: 'A packed enemy crowd (4 Shieldbearers, 6 Kin, 2 Emberthrowers).',
  shore: 'Enemy Kin and Shieldbearers on high ground near the sea, cast toward the water.',
  wember: 'Your band (5 Shieldbearers, 3 Kin) warded, then three enemy Emberthrowers 14 m off open fire on them.',
  wbolt: 'Your band warded, then the rival Spiritcaller, 24 m to the side, casts a Spirit Bolt into them.',
  wwind: 'Your band warded, then the rival Spiritcaller, 24 m to the side, sends a Whirlwind through them.',
  wsong: 'Your band warded, then two enemy Truthsingers 5 m off start to chant at them.',
  village: 'The middle of the rival village: its Huts (mended), 3 Shieldbearers, 5 Kin and 2 Emberthrowers among them. The ground is changed for good, so Replay reloads the page.',
  rough: 'The bumpiest dry ground 12-30 m from her stand. Aim it yourself too: with her selected press O and hover to see the ghost of the new land. The ground stays changed, so Replay reloads the page.',
  islands: 'From a shore across 40-58 m of sea to the land on the other side (the nearest such crossing). Aim it yourself too: with her selected press P and hover to see the ghost of the path. The land stays, so Replay reloads the page.',
  uphill: 'From low ground up to ground 4 m or more higher, 25-45 m off: a smooth ramp, cut and filled. Replay reloads the page.',
  downhill: 'From high ground down to ground 4 m or more lower, 25-45 m off: a smooth ramp, cut and filled. Replay reloads the page.',
  mixed: 'Four enemy Kin and two enemy Shieldbearers standing among four of your Shieldbearers: only the enemies are hit (never her own tribe).',
  fight: 'Four of your Shieldbearers fighting four enemy Shieldbearers and two enemy Kin: the enemies it passes through should break off and run, yours untouched.',
  chase: 'Cast on empty ground; an enemy squad (3 Shieldbearers, 3 Kin, 2 Emberthrowers) stands 12 m to one side: the swarm should fly to them and scatter them (it never goes more than 25 m from where it landed).',
  sneak: 'Your band (5 Shieldbearers, 3 Kin) veiled, then sent walking right past three enemy Emberthrowers: none should throw a fireball while the mist holds.',
  ambush: 'Your band (5 Shieldbearers) veiled, then sent to attack a band of 3 Shieldbearers and 3 Kin 16 m off, who do not see them coming: the mist tears as each strikes.',
  turn: 'An enemy band (4 Shieldbearers, 2 Kin) with 6 more Shieldbearers 11 m behind it: the band should sway, take your colours and turn on the others, then go back after 30 s.',
  armies: 'Each side gets 8 Shieldbearers, 4 Emberthrowers and a Truthsinger; then everybody on the planet is pulled in. The view goes to the ring.',
  band: 'Four of your Shieldbearers and two Emberthrowers stand round her; two Kin stand outside the ring and stay behind.',
  escape: 'The same band with eight enemy Shieldbearers closing in: they should strike at empty ground.',
  decoy: 'Raised on open ground; an enemy band (4 Shieldbearers, 2 Emberthrowers) stands 14 m beyond. Once up, the shadows are sent at them: the band should fight smoke.',
  worst: 'Three of your Shieldbearers against seven enemy Shieldbearers: those the song takes should change sides on the spot.',
  spread: 'Four enemy Kin in the cloud; 9 m off, a crowd of eight more. Once the cloud has thinned, the sick walk into the crowd: watch it spread, weaker each catch, and fade out.',
  byhut: 'Half on the plot of the rival Hut nearest her (mended): the Hut should ride up or down with the ground, unharmed. Replay reloads the page.',
  pair: 'Between the two rival Huts that stand closest together (mended), with 3 Shieldbearers, 5 Kin and 2 Emberthrowers round them. The rifts stay for good, so Replay reloads the page.',
};
/** The spells in the workshop so far, and the targets each is tried on. */
/** The live ones; with &coming=1 also those built but not in matches yet. */
const SHOP_SPELLS = [...LIVE_SPELLS, ...(typeof location !== 'undefined' && new URLSearchParams(location.search).get('coming') === '1' ? COMING_SPELLS : [])];
/** Her distance from the target (m). */
const CASTER_M = 25;
const TARGETS: Record<number, Target[]> = { [SPELL_BOLT]: ['foes', 'hut', 'own'], [SPELL_SPEAR]: ['shield', 'caller', 'hut', 'tree', 'own'], [SPELL_EMBERS]: ['foes', 'hut', 'tree', 'own'], [SPELL_CALL]: ['wnear', 'wfar', 'wmix'], [SPELL_WIND]: ['row', 'crowd', 'shore'], [SPELL_WARD]: ['wember', 'wbolt', 'wwind', 'wsong'], [SPELL_MOUNTAIN]: ['village'], [SPELL_QUAKE]: ['pair', 'village'], [SPELL_LEVEL]: ['rough', 'byhut'], [SPELL_BRIDGE]: ['islands', 'uphill', 'downhill'], [SPELL_SICK]: ['foes', 'mixed', 'spread', 'village', 'own'], [SPELL_HUNGER]: ['shore', 'hut', 'foes', 'village'], [SPELL_SWARM]: ['foes', 'chase', 'fight', 'mixed', 'crowd'], [SPELL_VEIL]: ['sneak', 'ambush', 'own'], [SPELL_TRANCE]: ['turn', 'worst', 'foes'], [SPELL_DRAKE]: ['foes', 'crowd', 'mixed', 'village'], [SPELL_FEVER]: ['fight', 'worst', 'wsong', 'own'], [SPELL_HOST]: ['decoy', 'foes'], [SPELL_STEP]: ['band', 'escape'], [SPELL_GATHER]: ['armies'] };
/** Her distance from the target for a target that sets its own (m). */
const CASTER_AT: Partial<Record<Target, number>> = { wfar: 58, wmix: 40, village: 28, pair: 28, rough: 20, byhut: 20 };
const toSphere = (d: readonly number[]): V3 => {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [Math.round((d[0] / l) * SPHERE_UNITS), Math.round((d[1] / l) * SPHERE_UNITS), Math.round((d[2] / l) * SPHERE_UNITS)];
};
const unit = (d: readonly number[]): THREE.Vector3 => new THREE.Vector3(d[0], d[1], d[2]).normalize();
/** From a toward b by m metres on the planet (radius rM), as a unit direction. */
const along = (a: THREE.Vector3, b: THREE.Vector3, m: number, rM: number): THREE.Vector3 => {
  const t = b.clone().sub(a.clone().multiplyScalar(a.dot(b))).normalize();
  return a.clone().multiplyScalar(Math.cos(m / rM)).addScaledVector(t, Math.sin(m / rM)).normalize();
};

export class SpellShop {
  readonly el: HTMLElement;
  private readonly side: HTMLElement;
  private spell = SPELL_BOLT;
  private aimAt: Target = 'foes';
  private stageIds: number[] = [];
  private hutId = -1;
  /** The rival Spiritcaller on the stage (-1 none) and the tree aimed at (-1 none). */
  private rivalId = -1;
  private treeId = -1;
  /** The play: the tick the stage was reset (-1 none), when the cast was issued and when it landed. */
  private t0 = -1;
  private castAt = -1;
  private landed = -1;
  private wasCasting = false;
  private target: V3 = [0, 0, 0];
  private casterSpot: V3 = [0, 0, 0];
  private maxIdBefore = 0;
  /** Health before the cast (people by id, the Hut), for the "last cast" line. */
  private before = new Map<number, number>();
  private hutBefore = -1;
  private result = '';
  private wide = false;
  private auto = false;
  private readonly rM: number;
  private stopAt = -1;
  private recastAt = -100;
  /** Step 30 (Spirit Ward): the rival Spiritcaller who strikes at the warded band (-1 none), where she stands, whether
   * the attack was sent, who of the band were thrown, and how many were warded. */
  private strikerId = -1;
  private strikerSpot: V3 = [0, 0, 0];
  private struck = false;
  private readonly thrown = new Set<number>();
  private wardedN = 0;
  private ownIds: number[] = [];
  /** Step 59, Wasting Fever: each stage person's strongest sickness seen (100: from the cloud), the crowd's spot, and
   *  whether the sick have been sent into it. */
  private readonly sickSeen = new Map<number, number>();
  private crowdSpot: V3 = [0, 0, 0];
  private sentIn = false;
  /** Step 61: everyone on the stage seen panicking while the swarm flies. */
  private readonly swarmFled = new Set<number>();
  /** Step 31 (Fire Mountain): the rival Huts round the target (ids), and whether a mountain was raised on this page
   * (it stays for good: the next Replay reloads the page, coming back to this spell and target). */
  private villageHuts: number[] = [];
  private raised = false;

  constructor(private readonly h: SpellShopHooks, planetRadiusM: number) {
    this.rM = planetRadiusM;
    // The workshop shows each spell's proposed look (the live game keeps its approved one).
    for (const [s, d] of Object.entries(SPELL_DRAFTS)) Object.assign(SPELL_LOOKS[Number(s)], d);
    this.el = document.createElement('div');
    this.el.className = 'spell-shop';
    this.side = document.createElement('div');
    this.side.className = 'hud hud-wood shop-list';
    this.el.append(this.side);
    document.body.appendChild(this.el);
    const q = new URLSearchParams(location.search);
    const qs = Number(q.get('spell') ?? NaN), qa = q.get('aim') as Target | null;
    if (SHOP_SPELLS.includes(qs)) {
      this.spell = qs;
      this.aimAt = qa && TARGETS[qs].includes(qa) ? qa : TARGETS[qs][0];
    }
    this.drawSide();
    // Tools (filming): the stage's world, to clear it and set people on it.
    (window as unknown as { __shop: unknown }).__shop = this;
    addEventListener('keydown', (e) => {
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        this.replay();
      }
    });
  }

  // ---------------------------------------------------------------- the stage
  private caller(v: number): { id: number; order: number } | undefined {
    const u = this.h.world.units.list.find((x) => x.type === CALLER && x.village === v && x.state === ALIVE && !x.phantomT);
    return u ? { id: u.id, order: u.order } : undefined;
  }

  /** The rival Hut nearest her stand (unit direction and id), or null. */
  private nearestHut(): { at: THREE.Vector3; id: number } | null {
    const W = this.h.world, g = W.units.graph, s = unit(this.h.stand);
    let best: { at: THREE.Vector3; id: number } | null = null, bd = Infinity;
    for (const b of W.buildings.list) {
      if (b.type !== HUT || b.state === DESTROYED || b.village !== 1) continue;
      const pt = g.idOf[b.face][pointIndex(b.i, b.j)];
      const d = new THREE.Vector3(g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]).normalize();
      const k = d.distanceTo(s);
      if (k < bd) {
        bd = k;
        best = { at: d, id: b.id };
      }
    }
    return best;
  }

  /** Step 29: the rival's standing Huts (unit directions and ids), nearest her stand first. */
  private rivalHuts(): { at: THREE.Vector3; id: number; d: number }[] {
    const W = this.h.world, g = W.units.graph, s = unit(this.h.stand);
    const out: { at: THREE.Vector3; id: number; d: number }[] = [];
    for (const b of W.buildings.list) {
      if (b.type !== HUT || b.village !== 1) continue;
      const pt = g.idOf[b.face][pointIndex(b.i, b.j)];
      const d = new THREE.Vector3(g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]).normalize();
      out.push({ at: d, id: b.id, d: d.distanceTo(s) });
    }
    return out.sort((a, b) => a.d - b.d);
  }

  /** Step 29: high ground near her stand with deep water 6-14 m off (the spot, and the water), or null. */
  private shoreSpot(): { at: THREE.Vector3; sea: THREE.Vector3 } | null {
    const W = this.h.world, g = W.units.graph, s = unit(this.h.stand);
    const H = (p: number): number => W.terrain.heights[g.face[p]][g.idx[p]];
    const land: { p: THREE.Vector3; d: number }[] = [], sea: THREE.Vector3[] = [];
    const n = g.pos.length / 3;
    for (let p = 0; p < n; p++) {
      const d = new THREE.Vector3(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).normalize();
      const k = d.distanceTo(s) * this.rM;
      if (k > 120) continue;
      const h = H(p);
      if (h <= -300) sea.push(d);
      else if (h >= 150 && k > 15) land.push({ p: d, d: k });
    }
    land.sort((a, b) => a.d - b.d);
    for (const l of land) {
      let best: THREE.Vector3 | null = null, bd = Infinity;
      for (const w of sea) {
        const k = w.distanceTo(l.p) * this.rM;
        if (k < bd) { bd = k; best = w; }
      }
      if (best && bd >= 6 && bd <= 14) return { at: l.p, sea: best };
    }
    return null;
  }

  /** Step 48: a Rising Path test within 110 m of her stand: where she stands and where she casts (unit directions). */
  private pathSpot(kind: Target): { from: THREE.Vector3; to: THREE.Vector3 } | null {
    const W = this.h.world, g = W.units.graph, s = unit(this.h.stand);
    const Hd = (d: THREE.Vector3): number => {
      const v = toSphere(d.toArray());
      const p = g.nearest(v, g.locate(v));
      return W.terrain.heights[g.face[p]][g.idx[p]];
    };
    const dists = kind === 'islands' ? [42, 48, 54] : [26, 34, 42];
    let best: { from: THREE.Vector3; to: THREE.Vector3 } | null = null, bd = Infinity;
    for (let p = 0; p < g.count; p += 3) {
      const A = new THREE.Vector3(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).normalize();
      const far = A.distanceTo(s) * this.rM;
      if (far > 110 || far >= bd) continue;
      const ha = W.terrain.heights[g.face[p]][g.idx[p]];
      if (ha < 100) continue;
      const e1 = new THREE.Vector3(0, 1, 0).cross(A).normalize(), e2 = A.clone().cross(e1);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const dir = A.clone().add(e1.clone().multiplyScalar(Math.cos(a) * 0.01)).add(e2.clone().multiplyScalar(Math.sin(a) * 0.01)).normalize();
        for (const m of dists) {
          const B = along(A, dir, m, this.rM);
          const hb = Hd(B);
          if (hb < 100) continue;
          const mids: number[] = [];
          for (let j = 1; j <= 9; j++) mids.push(Hd(along(A, dir, (m * j) / 10, this.rM)));
          const ok = kind === 'islands' ? mids.slice(2, 7).every((h) => h < -60)
            : mids.every((h) => h > 60) && (kind === 'uphill' ? hb - ha >= 400 : ha - hb >= 400);
          if (ok) {
            bd = far;
            best = { from: A, to: B };
            break;
          }
        }
        if (best && bd === far) break;
      }
    }
    return best;
  }

  private pathNote = '';
  /** Step 47: Level Ground's report: highest minus lowest point (cm) of the flat middle round `at`. */
  private levelBefore = -1;
  private spread(at: THREE.Vector3): number {
    const W = this.h.world, g = W.units.graph;
    let lo = Infinity, hi = -Infinity;
    for (let p = 0; p < g.count; p++) {
      const d = new THREE.Vector3(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).normalize();
      if (d.distanceTo(at) * this.rM * 100 > LAND.level.radiusCm - 50 || W.units.spells.riftMark[p]) continue;
      const h = W.terrain.heights[g.face[p]][g.idx[p]];
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return hi >= lo ? hi - lo : 0;
  }

  /** Step 47: the bumpiest dry spot 12-30 m from her stand (highest minus lowest point within 6 m), or null. */
  private roughSpot(): THREE.Vector3 | null {
    const W = this.h.world, g = W.units.graph, s = unit(this.h.stand);
    const H = (p: number): number => W.terrain.heights[g.face[p]][g.idx[p]];
    const near: { p: number; d: THREE.Vector3 }[] = [];
    for (let p = 0; p < g.count; p++) {
      const d = new THREE.Vector3(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).normalize();
      if (d.distanceTo(s) * this.rM < 38) near.push({ p, d });
    }
    let best: THREE.Vector3 | null = null, bs = -1;
    for (const c of near) {
      const m = c.d.distanceTo(s) * this.rM;
      if (m < 12 || m > 30 || H(c.p) < 60) continue;
      let lo = Infinity, hi = -Infinity, wet = false;
      for (const o of near) {
        if (o.d.distanceTo(c.d) * this.rM > 6) continue;
        const h = H(o.p);
        if (h < 20) wet = true;
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (!wet && hi - lo > bs) {
        bs = hi - lo;
        best = c.d;
      }
    }
    return best;
  }

  /** The standing tree nearest a spot (unit direction and id), or null. */
  private nearestTree(near: THREE.Vector3): { at: THREE.Vector3; id: number } | null {
    const Wd = this.h.world.units.woods;
    let best: { at: THREE.Vector3; id: number } | null = null, bd = Infinity;
    for (let t = 0; t < Wd.state.length; t++) {
      if (Wd.state[t] !== T_FULL || Wd.uprooted[t]) continue;
      const d = unit(Wd.pos(t));
      const k = d.distanceToSquared(near);
      if (k < bd) {
        bd = k;
        best = { at: d, id: t };
      }
    }
    return best;
  }

  /** Clears the stage and plays the chosen spell at the chosen target again. */
  replay(): void {
    const W = this.h.world;
    const me = this.caller(0);
    if (!me) return;
    if (this.raised) {
      const q = new URLSearchParams(location.search);
      q.set('spell', String(this.spell));
      q.set('aim', this.aimAt);
      location.search = q.toString();
      return;
    }
    const old = W.units.list.filter((u) => u.type !== CALLER && this.stageIds.includes(u.id)).map((u) => u.id);
    if (old.length) W.issue({ kind: 'despawn', ids: old });
    this.stageIds = [];
    this.hutId = -1;
    this.rivalId = -1;
    this.treeId = -1;
    this.strikerId = -1;
    this.struck = false;
    this.thrown.clear();
    this.wardedN = 0;
    this.sickSeen.clear();
    this.swarmFled.clear();
    this.sentIn = false;
    const stand = unit(this.h.stand), rival = unit(this.h.rival);
    // People targets stand 20 m on the far side of her stand from the rival village (clear of its Kin).
    let T = along(stand, rival, -20, this.rM);
    if (this.aimAt === 'hut') {
      const hut = this.nearestHut();
      if (hut) {
        T = hut.at;
        this.hutId = hut.id;
        W.issue({ kind: 'restore', id: hut.id });
      } else W.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 0, wood: 0 });
    }
    // Step 29, Whirlwind: in line with two rival Huts (it forms 6 m short of the first and runs on through them), or
    // on high ground by the sea, cast toward the water.
    let casterAt: THREE.Vector3 | null = null;
    if (this.aimAt === 'row') {
      const huts = this.rivalHuts();
      if (huts.length >= 2) {
        const a = huts[0].at, b = huts.slice(1).sort((x, y) => x.at.distanceTo(a) - y.at.distanceTo(a))[0].at;
        for (const hh of huts) if (hh.at.distanceTo(a) * this.rM < 45) W.issue({ kind: 'restore', id: hh.id });
        this.hutId = huts[0].id;
        T = along(a, b, -6, this.rM);
        casterAt = along(a, b, -6 - CASTER_M, this.rM);
      } else W.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 0, wood: 0 });
    }
    if (this.aimAt === 'shore') {
      const sh = this.shoreSpot();
      if (sh) {
        T = sh.at;
        casterAt = along(sh.at, sh.sea, -CASTER_M, this.rM);
      }
    }
    // Step 31, Fire Mountain: the middle of the rival village (its Huts mended; a fresh village if it has none).
    this.villageHuts = [];
    if (this.aimAt === 'village') {
      const huts = this.rivalHuts();
      if (huts.length) {
        const c = huts.reduce((m, x) => m.add(x.at), new THREE.Vector3()).normalize();
        const round = huts.filter((x) => x.at.distanceTo(c) * this.rM < 26);
        T = (round.length ? round.reduce((m, x) => m.add(x.at), new THREE.Vector3()) : c).normalize();
        for (const hh of huts) if (hh.at.distanceTo(T) * this.rM < 30) {
          W.issue({ kind: 'restore', id: hh.id });
          this.villageHuts.push(hh.id);
        }
      } else {
        W.issue({ kind: 'setupVillage', village: 1, huts: 6, kin: 0, wood: 0 });
        T = rival;
      }
    }
    // Step 47, Level Ground: the roughest ground near her, or half on the plot of the rival Hut nearest her.
    if (this.aimAt === 'rough') {
      const r = this.roughSpot();
      if (r) T = r;
    }
    if (this.aimAt === 'byhut') {
      const hut = this.nearestHut();
      if (hut) {
        T = along(hut.at, stand, 4, this.rM);
        this.hutId = hut.id;
        W.issue({ kind: 'restore', id: hut.id });
      } else W.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 0, wood: 0 });
    }
    this.levelBefore = this.spell === SPELL_LEVEL ? this.spread(T) : -1;
    // Step 48, Rising Path: she stands at one end, the target is the other.
    this.pathNote = '';
    if (this.aimAt === 'islands' || this.aimAt === 'uphill' || this.aimAt === 'downhill') {
      const ps = this.pathSpot(this.aimAt);
      if (ps) {
        T = ps.to;
        casterAt = ps.from;
        this.pathNote = `${Math.round(ps.from.distanceTo(ps.to) * this.rM)} m path`;
      } else this.pathNote = 'no such spot near her stand';
    }
    // Step 32, Earthshake: midway between the two rival Huts that stand closest together (both mended).
    if (this.aimAt === 'pair') {
      const huts = this.rivalHuts();
      let best: [THREE.Vector3, THREE.Vector3] | null = null, bd = Infinity;
      for (let i = 0; i < huts.length; i++) for (let j = i + 1; j < huts.length; j++) {
        const k = huts[i].at.distanceTo(huts[j].at);
        if (k < bd) {
          bd = k;
          best = [huts[i].at, huts[j].at];
        }
      }
      if (best) {
        T = best[0].clone().add(best[1]).normalize();
        for (const hh of huts) if (hh.at.distanceTo(T) * this.rM < 16) {
          W.issue({ kind: 'restore', id: hh.id });
          this.villageHuts.push(hh.id);
        }
      } else {
        W.issue({ kind: 'setupVillage', village: 1, huts: 6, kin: 0, wood: 0 });
        T = rival;
      }
    }
    if (this.aimAt === 'tree') {
      const tree = this.nearestTree(T);
      if (tree) {
        T = tree.at;
        this.treeId = tree.id;
      }
    }
    // 25 m off: within her reach (28 m) and out of the enemy Emberthrowers' (18 m, up to 22 m from high ground).
    const CM = CASTER_AT[this.aimAt] ?? CASTER_M;
    // (Far targets: she stands on the village side of them, so she is never put out past the stage's edge.)
    const C = casterAt ?? (this.aimAt === 'hut' || CASTER_AT[this.aimAt] ? along(T, stand, CM, this.rM) : along(T, stand, -CM, this.rM));
    this.target = toSphere(T.toArray());
    this.casterSpot = toSphere(C.toArray());
    W.issue({ kind: 'spellTest', village: 0, on: true });
    // Out of any fight and put at her spot (update() keeps her out of fights while the stage plays).
    W.issue({ kind: 'stop', ids: [me.id] });
    W.issue({ kind: 'warp', ids: [me.id], target: this.casterSpot });
    const spawn = (v: number, n: number, role: number): void => {
      W.issue({ kind: 'spawnAt', village: v, target: this.target, count: n, role });
    };
    if (this.aimAt === 'caller') {
      const her = this.caller(1);
      if (her) {
        this.rivalId = her.id;
        W.issue({ kind: 'stop', ids: [her.id] });
        W.issue({ kind: 'warp', ids: [her.id], target: this.target });
        W.issue({ kind: 'heal', ids: [her.id] });
        W.issue({ kind: 'holdGround', ids: [her.id], on: true });
      }
      spawn(1, 3, ROLE_KIN);
    }
    if (this.aimAt === 'foes' || this.aimAt === 'shield') {
      spawn(1, 3, ROLE_SHIELD);
      spawn(1, 3, ROLE_KIN);
      spawn(1, 2, ROLE_EMBER);
    } else if (this.aimAt === 'village' || this.aimAt === 'pair') {
      spawn(1, 3, ROLE_SHIELD);
      spawn(1, 5, ROLE_KIN);
      spawn(1, 2, ROLE_EMBER);
    } else if (this.aimAt === 'crowd') {
      spawn(1, 4, ROLE_SHIELD);
      spawn(1, 6, ROLE_KIN);
      spawn(1, 2, ROLE_EMBER);
    } else if (this.aimAt === 'shore') {
      spawn(1, 4, ROLE_KIN);
      spawn(1, 3, ROLE_SHIELD);
    } else if (this.aimAt === 'wnear' || this.aimAt === 'wfar') {
      spawn(1, 5, ROLE_WANDERER);
    } else if (this.aimAt === 'wmix') {
      spawn(1, 3, ROLE_WANDERER);
      spawn(1, 3, ROLE_KIN);
    } else if (this.aimAt === 'own') {
      spawn(0, 4, ROLE_SHIELD);
      spawn(0, 2, ROLE_EMBER);
    } else if (this.aimAt === 'mixed') {
      spawn(1, 4, ROLE_KIN);
      spawn(1, 2, ROLE_SHIELD);
      spawn(0, 4, ROLE_SHIELD);
    } else if (this.aimAt === 'fight') {
      spawn(0, 4, ROLE_SHIELD);
      spawn(1, 4, ROLE_SHIELD);
      spawn(1, 2, ROLE_KIN);
    } else if (this.aimAt === 'chase') {
      // The squad 12 m to one side of the target (across her line of sight).
      const toStand = stand.clone().sub(T.clone().multiplyScalar(T.dot(stand))).normalize();
      const perp = new THREE.Vector3().crossVectors(T, toStand).normalize();
      const at = toSphere(T.clone().multiplyScalar(Math.cos(12 / this.rM)).addScaledVector(perp, Math.sin(12 / this.rM)).normalize().toArray());
      for (const [n, role] of [[3, ROLE_SHIELD], [3, ROLE_KIN], [2, ROLE_EMBER]] as const) W.issue({ kind: 'spawnAt', village: 1, target: at, count: n, role });
    } else if (this.aimAt === 'turn') {
      spawn(1, 4, ROLE_SHIELD);
      spawn(1, 2, ROLE_KIN);
      W.issue({ kind: 'spawnAt', village: 1, target: toSphere(along(T, C, -11, this.rM).toArray()), count: 6, role: ROLE_SHIELD });
    } else if (this.aimAt === 'armies') {
      for (const [village, d] of [[0, 9], [1, 26]] as const) for (const [count, role] of [[8, ROLE_SHIELD], [4, ROLE_EMBER], [1, ROLE_SINGER]] as const)
        W.issue({ kind: 'spawnAt', village, target: toSphere(along(C, T, d, this.rM).toArray()), count, role });
    } else if (this.aimAt === 'band' || this.aimAt === 'escape') {
      const near = (d: number, village: number, count: number, role: number): void => { W.issue({ kind: 'spawnAt', village, target: toSphere(along(C, T, d, this.rM).toArray()), count, role }); };
      near(2.6, 0, 4, ROLE_SHIELD);
      near(-2.6, 0, 2, ROLE_EMBER);
      near(-10, 0, 2, ROLE_KIN);
      if (this.aimAt === 'escape') near(13, 1, 8, ROLE_SHIELD);
    } else if (this.aimAt === 'decoy') {
      this.crowdSpot = toSphere(along(T, C, -14, this.rM).toArray());
      W.issue({ kind: 'spawnAt', village: 1, target: this.crowdSpot, count: 4, role: ROLE_SHIELD });
      W.issue({ kind: 'spawnAt', village: 1, target: this.crowdSpot, count: 2, role: ROLE_EMBER });
    } else if (this.aimAt === 'worst') {
      spawn(1, 7, ROLE_SHIELD);
      spawn(0, 3, ROLE_SHIELD);
    } else if (this.aimAt === 'sneak' || this.aimAt === 'ambush') {
      // Mist Veil: the enemy stands beyond the band, away from her; the band sets off once veiled (update()).
      spawn(0, 5, ROLE_SHIELD);
      if (this.aimAt === 'sneak') spawn(0, 3, ROLE_KIN);
      const foeAt = toSphere(along(T, C, this.aimAt === 'sneak' ? -25 : -16, this.rM).toArray());
      this.crowdSpot = toSphere(along(T, C, this.aimAt === 'sneak' ? -42 : -16, this.rM).toArray());
      if (this.aimAt === 'sneak') W.issue({ kind: 'spawnAt', village: 1, target: foeAt, count: 3, role: ROLE_EMBER });
      else {
        W.issue({ kind: 'spawnAt', village: 1, target: foeAt, count: 3, role: ROLE_SHIELD });
        W.issue({ kind: 'spawnAt', village: 1, target: foeAt, count: 3, role: ROLE_KIN });
      }
    } else if (this.aimAt === 'spread') {
      // The crowd 9 m beyond the target, away from her.
      spawn(1, 4, ROLE_KIN);
      this.crowdSpot = toSphere(along(T, C, -9, this.rM).toArray());
      W.issue({ kind: 'spawnAt', village: 1, target: this.crowdSpot, count: 8, role: ROLE_KIN });
    } else if (this.aimAt === 'wember' || this.aimAt === 'wbolt' || this.aimAt === 'wwind' || this.aimAt === 'wsong') {
      // Spirit Ward: her band, warded; then the enemy strikes at them (update(), once the ward is on).
      spawn(0, 5, ROLE_SHIELD);
      spawn(0, 3, ROLE_KIN);
      const toStand = stand.clone().sub(T.clone().multiplyScalar(T.dot(stand))).normalize();
      const perp = new THREE.Vector3().crossVectors(T, toStand).normalize();
      const sideAt = T.clone().multiplyScalar(Math.cos(24 / this.rM)).addScaledVector(perp, Math.sin(24 / this.rM)).normalize();
      if (this.aimAt === 'wember') W.issue({ kind: 'spawnAt', village: 1, target: toSphere(along(T, stand, 14, this.rM).toArray()), count: 3, role: ROLE_EMBER });
      if (this.aimAt === 'wsong') W.issue({ kind: 'spawnAt', village: 1, target: toSphere(along(T, stand, 5, this.rM).toArray()), count: 2, role: ROLE_SINGER });
      if (this.aimAt === 'wbolt' || this.aimAt === 'wwind') {
        const her = this.caller(1);
        if (her) {
          this.strikerId = her.id;
          this.strikerSpot = toSphere(sideAt.toArray());
          W.issue({ kind: 'spellTest', village: 1, on: true });
          W.issue({ kind: 'stop', ids: [her.id] });
          W.issue({ kind: 'warp', ids: [her.id], target: this.strikerSpot });
          W.issue({ kind: 'heal', ids: [her.id] });
          W.issue({ kind: 'holdGround', ids: [her.id], on: true });
        }
      }
    }
    this.t0 = W.tick;
    this.castAt = -1;
    this.landed = -1;
    this.wasCasting = false;
    this.result = '';
    this.maxIdBefore = W.units.list.reduce((m, u) => Math.max(m, u.id), 0);
    this.h.select([me.id]);
    this.h.openPageOf(this.spell);
    this.camera();
    this.showResult();
  }

  private camera(): void {
    const C = unit(this.casterSpot), T = unit(this.target);
    const mid = C.clone().lerp(T, 0.5).normalize();
    const side = new THREE.Vector3().crossVectors(mid, T.clone().sub(C)).normalize();
    // Centred on the stage and side-on to the throw (looking along -side), back far enough to see her and the
    // target together; for Sky Spear centred nearer the target and farther back, to see the storm knot over it.
    const sky = this.spell === SPELL_SPEAR || this.spell === SPELL_EMBERS;
    const focus = this.spell === SPELL_STEP ? C.clone().lerp(T, 0.5).normalize() : this.spell === SPELL_DRAKE || this.spell === SPELL_FEVER || this.spell === SPELL_HOST ? C.clone().lerp(T, 0.8).normalize() : this.spell === SPELL_VEIL || this.spell === SPELL_TRANCE ? C.clone().lerp(T, 1.05).normalize() : this.spell === SPELL_SWARM ? C.clone().lerp(T, 0.7).normalize() : this.spell === SPELL_HUNGER ? C.clone().lerp(T, 0.75).normalize() : this.spell === SPELL_SICK ? C.clone().lerp(T, this.aimAt === 'spread' ? 0.85 : 0.65).normalize() : this.spell === SPELL_BRIDGE ? C.clone().lerp(T, 0.7).normalize() : this.spell === SPELL_LEVEL ? C.clone().lerp(T, 0.85).normalize() : this.spell === SPELL_QUAKE ? C.clone().lerp(T, 0.92).normalize() : this.spell === SPELL_MOUNTAIN ? C.clone().lerp(T, 0.7).normalize() : this.spell === SPELL_WARD ? C.clone().lerp(T, 0.8).normalize() : this.spell === SPELL_WIND ? C.clone().lerp(T, 1.5).normalize() : sky ? C.clone().lerp(T, 0.65).normalize() : this.spell === SPELL_CALL ? C.clone().lerp(T, 0.6).normalize() : mid;
    const alt = this.spell === SPELL_STEP ? (this.wide ? 95 : 60) : this.spell === SPELL_FEVER || this.spell === SPELL_HOST ? (this.wide ? 70 : 38) : this.spell === SPELL_DRAKE ? (this.wide ? 80 : 50) : this.spell === SPELL_VEIL || this.spell === SPELL_TRANCE ? (this.wide ? 75 : 45) : this.spell === SPELL_SWARM ? (this.wide ? 85 : 55) : this.spell === SPELL_HUNGER ? (this.wide ? 80 : 50) : this.spell === SPELL_SICK ? (this.wide ? 75 : this.aimAt === 'village' ? 55 : 42) : this.spell === SPELL_BRIDGE ? (this.wide ? 90 : 60) : this.spell === SPELL_LEVEL ? (this.wide ? 80 : 42) : this.spell === SPELL_QUAKE ? (this.wide ? 100 : 55) : this.spell === SPELL_MOUNTAIN ? (this.wide ? 135 : 80) : this.spell === SPELL_WARD ? (this.wide ? 70 : this.aimAt === 'wwind' || this.aimAt === 'wbolt' ? 46 : 36) : this.spell === SPELL_WIND ? (this.wide ? 110 : 70) : this.spell === SPELL_CALL ? (this.aimAt === 'wnear' ? (this.wide ? 55 : 34) : this.aimAt === 'wfar' ? (this.wide ? 110 : 75) : this.wide ? 85 : 55) : this.spell === SPELL_EMBERS ? (this.wide ? 95 : 62) : sky ? (this.wide ? 75 : 48) : this.wide ? 55 : 30;
    this.h.setView(focus.toArray() as V3, side.clone().negate().toArray() as V3, alt);
  }

  /** Per frame: collects the stage's people, casts when ready, reports what the cast did. */
  update(): void {
    const W = this.h.world;
    if (this.t0 < 0) {
      if (W.tick > 5 && this.caller(0)) this.replay();
      return;
    }
    const dt = W.tick - this.t0;
    if (dt >= 2 && !this.stageIds.length) {
      this.stageIds = W.units.list.filter((u) => u.id > this.maxIdBefore && u.type !== CALLER).map((u) => u.id);
      // They stand where they were put (no running at her before the bolt lands).
      if (this.stageIds.length) W.issue({ kind: 'holdGround', ids: this.stageIds, on: true });
      // Spirit Ward: her band closes up on the spot first (the ward takes the 10 nearest within 5 m).
      if (this.spell === SPELL_WARD) {
        const band = W.units.list.filter((u) => this.stageIds.includes(u.id) && u.village === 0).map((u) => u.id);
        if (band.length) W.issue({ kind: 'moveUnits', ids: band, target: this.target });
      }
    }
    if (dt >= (this.spell === SPELL_WARD ? 30 : 3) && this.castAt < 0) {
      // No Hut left to aim at: the village was restocked last time; take its nearest Hut now.
      if ((this.aimAt === 'hut') && this.hutId < 0) {
        const hut = this.nearestHut();
        if (hut) {
          this.hutId = hut.id;
          this.target = toSphere(hut.at.toArray());
        }
      }
      // People as the target: aim at the middle of where they stand now.
      // (Mist Veil: of her own band. Trance Song: of the enemies by the spot, not those further off.)
      const was = this.target;
      const ppl = W.units.list.filter((u) => this.stageIds.includes(u.id) && u.state === ALIVE && ((this.spell !== SPELL_VEIL && this.spell !== SPELL_FEVER) || u.village === 0) && (this.spell !== SPELL_TRANCE || (u.village === 1 && Math.hypot(u.p[0] - was[0], u.p[1] - was[1], u.p[2] - was[2]) * this.rM < 9 * SPHERE_UNITS)));
      if (this.aimAt !== 'hut' && this.aimAt !== 'tree' && this.aimAt !== 'row' && this.aimAt !== 'shore' && this.aimAt !== 'village' && this.aimAt !== 'pair' && this.aimAt !== 'decoy' && this.aimAt !== 'armies' && this.aimAt !== 'band' && this.aimAt !== 'escape' && ppl.length) this.target = toSphere(ppl.reduce((m, u) => [m[0] + u.p[0], m[1] + u.p[1], m[2] + u.p[2]], [0, 0, 0]));
      // Square on one Shieldbearer, or on the rival Spiritcaller.
      const shield = ppl.find((u) => u.role === ROLE_SHIELD);
      if (this.aimAt === 'shield' && shield) this.target = [shield.p[0], shield.p[1], shield.p[2]];
      const her = W.units.list.find((u) => u.id === this.rivalId && u.state === ALIVE);
      if (this.aimAt === 'caller' && her) this.target = [her.p[0], her.p[1], her.p[2]];
      const me = this.caller(0);
      if (me) {
        W.issue({ kind: 'stop', ids: [me.id] });
        W.issue({ kind: 'cast', id: me.id, spell: this.spell, target: this.target });
      }
      this.castAt = W.tick;
      if (this.spell === SPELL_MOUNTAIN || this.spell === SPELL_QUAKE || this.spell === SPELL_LEVEL || this.spell === SPELL_BRIDGE || this.spell === SPELL_HUNGER) this.raised = true;
      if ((this.aimAt === 'village' || this.aimAt === 'pair') && !this.villageHuts.length) this.villageHuts = this.rivalHuts().filter((x) => x.at.distanceTo(unit(this.target)) * this.rM < 30).map((x) => x.id);
      this.before = new Map(W.units.list.filter((u) => this.stageIds.includes(u.id) || u.id === this.rivalId).map((u) => [u.id, u.hp]));
      this.hutBefore = W.buildings.list.find((b) => b.id === this.hutId)?.health ?? -1;
      return;
    }
    if (this.castAt >= 0 && this.landed < 0) {
      const me = this.caller(0);
      const casting = !!me && me.order === ORDER_CAST;
      if (casting) this.wasCasting = true;
      // Pulled into a fight before her cast began (enemies close by): tell her again.
      // (At most every 8 ticks: commands land 2 ticks late, and a pile of them would cast it again and again.)
      else if (!this.wasCasting && me && W.tick - this.castAt < 40 && W.tick - this.castAt >= 4 && W.tick - this.recastAt >= 8) {
        this.recastAt = W.tick;
        W.issue({ kind: 'stop', ids: [me.id] });
        W.issue({ kind: 'cast', id: me.id, spell: this.spell, target: this.target });
      }
      // Landed: her cast is over (it can be over between two frames) and nothing of hers is still in the air.
      const over = !casting && W.tick - this.castAt >= SPELLS[this.spell].castTicks + 3;
      const flying = (!!me && W.units.bolts.some((b) => b.caster === me.id)) || W.units.spells.rains.length > 0 || W.units.spells.stones.length > 0 || W.units.spells.orbs.length > 0 || W.units.winds.length > 0 || W.units.spells.eruptions.length > 0 || W.units.spells.bombs.length > 0 || W.units.spells.quakes.some((q) => W.tick < q.until);
      if ((over && !flying) || W.tick - this.castAt > (this.spell === SPELL_MOUNTAIN || this.spell === SPELL_QUAKE ? 400 : 300)) this.landed = W.tick;
      return;
    }
    if (this.landed < 0) return;
    const since = W.tick - this.landed;
    if (this.spell === SPELL_WARD) this.wardPlay(since);
    // Last Gathering: off to the ring, and nothing more until it is decided.
    if (this.spell === SPELL_GATHER) {
      const G = W.units.gathering;
      if (G && !this.sentIn) {
        this.sentIn = true;
        const at = unit(G.at), up = along(at, unit([...W.units.villagePos(0)] as V3), 1, this.rM).sub(at).normalize();
        this.h.setView(at.toArray() as V3, up.toArray() as V3, G.ringCm / 100 * 3.4);
      }
      if (G && (G.winner === -1 || W.tick - G.ended < 60)) return;
    }
    if (this.spell === SPELL_SICK) {
      for (const u of W.units.list) if (this.stageIds.includes(u.id) && u.sickPow > (this.sickSeen.get(u.id) ?? 0)) this.sickSeen.set(u.id, u.sickPow);
      // Spreading: once the cloud has thinned, the sick walk into the crowd.
      if (this.aimAt === 'spread' && !this.sentIn && since >= LAND.sick.cloudTicks + 5) {
        this.sentIn = true;
        const ids = W.units.list.filter((u) => this.stageIds.includes(u.id) && u.sickT > W.tick && u.state === ALIVE).map((u) => u.id);
        if (ids.length) W.issue({ kind: 'moveUnits', ids, target: this.crowdSpot });
      }
    }
    if (this.spell === SPELL_HOST && this.aimAt === 'decoy' && !this.sentIn && since >= 12) {
      const ids = W.units.list.filter((u) => u.phantomT && u.village === 0 && u.state === ALIVE).map((u) => u.id);
      if (ids.length) {
        this.sentIn = true;
        W.issue({ kind: 'attackMove', ids, target: this.crowdSpot });
      }
    }
    if (this.spell === SPELL_VEIL) {
      const mine = W.units.list.filter((u) => this.stageIds.includes(u.id) && u.village === 0 && u.state === ALIVE);
      if (!this.wardedN) this.wardedN = mine.filter((u) => W.units.veiled(u)).length;
      if (!this.sentIn && since >= 12 && this.aimAt !== 'own' && mine.length) {
        this.sentIn = true;
        const ids = mine.map((u) => u.id);
        W.issue({ kind: 'holdGround', ids, on: false });
        W.issue({ kind: this.aimAt === 'ambush' ? 'attackMove' : 'moveUnits', ids, target: this.crowdSpot });
      }
    }
    if (this.spell === SPELL_SWARM) for (const u of W.units.list) if (this.stageIds.includes(u.id) && u.fearT > W.tick) this.swarmFled.add(u.id);
    // She stays where she is: no running off to fight the stage people after the cast.
    const me = this.caller(0);
    if (me && me.order === ORDER_ATTACK && W.tick - this.stopAt >= 5) {
      this.stopAt = W.tick;
      W.issue({ kind: 'stop', ids: [me.id] });
    }
    // The bolt flies on after her cast ends: report once it has hit and the thrown have come down.
    // (Wasting Fever: reported 20 s in, once it has had time to spread; the sickness itself runs 40 s.)
    // (Stinging Swarm: reported as the swarm thins, 25 s in.)
    const late = this.spell === SPELL_STEP ? 60 : this.spell === SPELL_WARD ? 120 : this.spell === SPELL_SICK ? 200 : this.spell === SPELL_SWARM ? 252 : this.spell === SPELL_VEIL || this.spell === SPELL_TRANCE ? 160 : this.spell === SPELL_DRAKE ? 240 : this.spell === SPELL_FEVER || this.spell === SPELL_HOST ? 150 : 40;
    if (since >= late && !this.result) this.report();
    if (this.auto && !this.raised && since >= (this.spell === SPELL_STEP ? 110 : this.spell === SPELL_WARD ? 340 : this.spell === SPELL_SICK ? 450 : this.spell === SPELL_SWARM ? 300 : this.spell === SPELL_VEIL ? 330 : this.spell === SPELL_TRANCE ? 360 : this.spell === SPELL_DRAKE ? 480 : this.spell === SPELL_FEVER || this.spell === SPELL_HOST ? 330 : 70)) this.replay();
  }

  /** Step 30: once her ward is on, the enemy strikes at her band (Emberthrowers open fire, the rival Spiritcaller casts
   * a Bolt or a Whirlwind into them, Truthsingers chant); who of the band is thrown is noted for the report. */
  private wardPlay(since: number): void {
    const W = this.h.world;
    const mine = W.units.list.filter((u) => this.stageIds.includes(u.id) && u.village === 0);
    for (const u of mine) if (u.state === FLYING) this.thrown.add(u.id);
    if (since < 3 || this.struck) return;
    this.struck = true;
    this.wardedN = mine.filter((u) => u.wardT > W.tick).length;
    this.ownIds = mine.map((u) => u.id);
    const alive = mine.filter((u) => u.state === ALIVE);
    const foes = W.units.list.filter((u) => this.stageIds.includes(u.id) && u.village === 1);
    if (this.aimAt === 'wember') foes.forEach((f, i) => alive.length && W.issue({ kind: 'attack', ids: [f.id], unit: alive[i % alive.length].id }));
    if (this.aimAt === 'wsong') W.issue({ kind: 'chant', ids: foes.map((f) => f.id) });
    if (this.strikerId >= 0 && alive.length) {
      const c: V3 = toSphere(alive.reduce((m, u) => [m[0] + u.p[0], m[1] + u.p[1], m[2] + u.p[2]], [0, 0, 0]));
      // The Whirlwind forms 6 m short of them and runs on through them, away from both casters.
      const at = this.aimAt === 'wwind' ? toSphere(along(unit(c), unit(this.strikerSpot), 6, this.rM).toArray()) : c;
      W.issue({ kind: 'stop', ids: [this.strikerId] });
      W.issue({ kind: 'cast', id: this.strikerId, spell: this.aimAt === 'wwind' ? SPELL_WIND : SPELL_BOLT, target: at });
    }
  }

  /** The last cast's result in words (hurt, killed, the Hut's health). */
  private report(): void {
    const W = this.h.world;
    let hurt = 0, killed = 0, dmg = 0;
    for (const [id, hp0] of this.before) {
      const u = W.units.list.find((x) => x.id === id);
      const gone = !u || u.state === DEAD || u.hp <= 0;
      const hp = gone ? 0 : u.hp;
      if (hp < hp0) {
        hurt++;
        dmg += hp0 - hp;
      }
      if (gone) killed++;
    }
    const parts = [`${hurt} of ${this.before.size} hurt`, `${killed} killed`, `${dmg} damage in all`];
    const her = W.units.list.find((u) => u.id === this.rivalId);
    if (her) parts.push(`the enemy Spiritcaller ${her.state === DEAD || her.hp <= 0 ? 'killed' : `left with ${her.hp} of ${this.before.get(her.id) ?? her.hp} health`}`);
    if (this.spell === SPELL_WIND) {
      const ids = [...this.before.keys()];
      const st = W.units.list.filter((u) => ids.includes(u.id));
      const drowned = st.filter((u) => u.state === DROWNED).length + (ids.length - st.length);
      parts.push(drowned ? `${drowned} drowned or gone` : '');
      if (this.aimAt === 'row') {
        const near = this.rivalHuts().filter((x) => x.d * this.rM < 45).map((x) => W.buildings.list.find((b) => b.id === x.id)!);
        parts.push(`Huts: ${near.map((b) => (b.state === DESTROYED ? 'wrecked' : `${Math.round((b.health * 100) / HEALTH_FULL)}%`)).join(', ')}`);
      }
    }
    if (this.spell === SPELL_WARD) {
      const mine = W.units.list.filter((u) => this.ownIds.includes(u.id) && u.village === 0);
      const lost = W.units.list.filter((u) => this.ownIds.includes(u.id) && u.village !== 0).length;
      let taken = 0;
      for (const u of mine) taken += Math.max(0, (this.before.get(u.id) ?? u.hp) - (u.state === DEAD ? 0 : u.hp));
      parts.length = 0;
      parts.push(`${this.wardedN} of ${this.ownIds.length} warded`, `${taken} damage taken (half from weapons)`, `${mine.filter((u) => u.state === DEAD).length} killed`);
      if (this.aimAt === 'wbolt' || this.aimAt === 'wwind') parts.push(this.thrown.size ? `${this.thrown.size} thrown` : 'none thrown');
      if (this.aimAt === 'wsong') parts.push(lost ? `${lost} won over` : `none won over (${mine.filter((u) => u.listen).length} sitting to listen)`);
    }
    if (this.spell === SPELL_CALL) {
      const ids = [...this.before.keys()];
      const st = W.units.list.filter((u) => ids.includes(u.id));
      const joined = st.filter((u) => u.village === 0).length, calling = st.filter((u) => u.callT).length;
      const wand = st.filter((u) => u.role === ROLE_WANDERER).length, foes = st.filter((u) => u.village === 1 && u.role !== ROLE_WANDERER).length;
      parts.length = 0;
      parts.push(`${joined} joined you`, calling ? `${calling} still kneeling` : '', wand ? `${wand} Wanderers left` : '', foes ? `${foes} enemy Kin untouched` : '');
    }
    if ((this.spell === SPELL_MOUNTAIN || this.spell === SPELL_QUAKE || this.spell === SPELL_HUNGER) && this.villageHuts.length) {
      const hs = this.villageHuts.map((id) => W.buildings.list.find((b) => b.id === id));
      const gone = hs.filter((b) => !b || b.state === DESTROYED).length, burning = hs.filter((b) => b && b.state !== DESTROYED && b.fire).length;
      const hurt = hs.filter((b) => b && b.state !== DESTROYED).map((b) => `${Math.round(((b?.health ?? 0) * 100) / HEALTH_FULL)}%`);
      parts.push(`Huts: ${gone} of ${hs.length} destroyed${burning ? `, ${burning} burning` : ''}${this.spell === SPELL_QUAKE && hurt.length ? ` (the rest at ${hurt.join(', ')})` : ''}`);
    }
    if (this.spell === SPELL_BRIDGE && this.pathNote) parts.push(this.pathNote);
    if (this.spell === SPELL_SICK) {
      const st = W.units.list.filter((u) => this.stageIds.includes(u.id));
      const theirs = st.filter((u) => u.village !== 0), mine = st.filter((u) => u.village === 0);
      const cloud = [...this.sickSeen.values()].filter((p) => p === 100).length, caught = [...this.sickSeen.values()].filter((p) => p < 100).length;
      const now = st.filter((u) => u.sickT > W.tick && u.state === ALIVE).length;
      const dead = theirs.filter((u) => u.state === DEAD || u.hp <= 0).length + (this.before.size - st.length);
      const pows = [...new Set([...this.sickSeen.values()])].sort((a, b) => b - a);
      parts.length = 0;
      parts.push(`${cloud} caught it in the cloud`, `${caught} caught it from the sick (strengths ${pows.join(', ')})`, `${now} still sick`, `${dead} died`);
      if (mine.length) parts.push(`yours sick: ${mine.filter((u) => this.sickSeen.has(u.id)).length} of ${mine.length}`);
    }
    if (this.spell === SPELL_VEIL) {
      const mine = W.units.list.filter((u) => this.stageIds.includes(u.id) && u.village === 0);
      parts.push(`${this.wardedN} veiled`, `${mine.filter((u) => W.units.veiled(u)).length} still hidden after 16 s`);
    }
    if (this.spell === SPELL_TRANCE) {
      const held = W.units.list.filter((u) => u.tranceT > W.tick);
      parts.push(`${held.length} held by the song`, `${held.filter((u) => u.foeU).length} of them fighting their own`);
    }
    if (this.spell === SPELL_SWARM) {
      const st = W.units.list.filter((u) => this.stageIds.includes(u.id));
      const mine = st.filter((u) => u.village === 0);
      parts.push(`${[...this.swarmFled].filter((id) => st.find((u) => u.id === id)?.village !== 0).length} ran in a panic`);
      if (mine.length) parts.push(`yours panicked: ${mine.filter((u) => this.swarmFled.has(u.id)).length} of ${mine.length}`);
    }
    if (this.spell === SPELL_LEVEL && this.levelBefore >= 0) {
      const after = this.spread(unit(this.target));
      parts.push(`the middle 11 m went from ${(this.levelBefore / 100).toFixed(1)} m between its lowest and highest point to ${(after / 100).toFixed(2)} m`);
    }
    if (this.treeId >= 0) parts.push(W.units.woods.uprooted[this.treeId] ? 'the tree struck, burning and falling' : 'the tree missed');
    if (this.hutId >= 0) {
      const b = W.buildings.list.find((x) => x.id === this.hutId);
      const hp = !b || b.state === DESTROYED ? 0 : b.health;
      parts.push(`Hut ${Math.round((this.hutBefore * 100) / HEALTH_FULL)}% to ${Math.round((hp * 100) / HEALTH_FULL)}%${b?.fire ? ', on fire' : ''}`);
    }
    this.result = 'Last cast: ' + parts.filter(Boolean).join(', ') + '.';
    this.showResult();
  }
  private showResult(): void {
    const r = this.side.querySelector('.shop-result');
    if (r) r.textContent = this.result || 'Last cast: (waiting for it to land)';
  }

  // ---------------------------------------------------------------- the panels
  private button(text: string, fn: () => void, cls = ''): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'hud-btn ' + cls;
    b.textContent = text;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    return b;
  }

  /** Left: the spell, its targets, Replay, speed and camera. */
  private drawSide(): void {
    const el = this.side;
    el.replaceChildren();
    const div = (cls: string, text: string): HTMLElement => {
      const x = document.createElement('div');
      x.className = cls;
      x.textContent = text;
      el.append(x);
      return x;
    };
    div('shop-title', 'Spell Workshop');
    div('shop-note', 'Watch a spell cast on its targets, then tell me how you want it to look or play.');
    div('shop-page', 'Spell');
    for (const s of SHOP_SPELLS) {
      const b = this.button(SPELLS[s].name, () => {
        this.spell = s;
        this.aimAt = TARGETS[s][0];
        this.drawSide();
        this.replay();
      }, 'shop-spell' + (s === this.spell ? ' hud-on' : ''));
      b.title = SPELLS[s].effect;
      el.append(b);
    }
    div('shop-note', 'More spells join one at a time.');
    div('shop-page', 'Cast it at');
    for (const t of TARGETS[this.spell]) {
      const b = this.button(TARGET_NAME[t], () => {
        this.aimAt = t;
        this.drawSide();
        this.replay();
      }, 'shop-spell' + (t === this.aimAt ? ' hud-on' : ''));
      b.title = TARGET_NOTE[t];
      el.append(b);
    }
    div('shop-note', TARGET_NOTE[this.aimAt]);
    div('shop-page', 'Play');
    const row1 = document.createElement('div');
    row1.className = 'shop-row';
    row1.append(
      this.button('Replay (Enter)', () => this.replay()),
      this.button(this.auto ? 'Repeat: on' : 'Repeat: off', () => { this.auto = !this.auto; this.drawSide(); }, this.auto ? 'hud-on' : ''),
      this.button(this.wide ? 'Wide view' : 'Close view', () => { this.wide = !this.wide; this.camera(); this.drawSide(); }),
    );
    const row2 = document.createElement('div');
    row2.className = 'shop-row';
    for (const [t, n] of [['Slow', 0.25], ['Normal', 1], ['Fast', 3]] as const) row2.append(this.button(t, () => this.h.setSpeed(n)));
    el.append(row1, row2);
    div('shop-page', 'What it does');
    div('shop-note', SPELLS[this.spell].effect);
    div('shop-note shop-result', '');
    this.showResult();
  }
}
