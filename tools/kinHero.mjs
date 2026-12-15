// npm run units (step 7b): the Kin's bodies, clothing and motion, baked offline from the MakeHuman base mesh (CC0) and the
// CMU motion-capture library (BVH conversion by B. Hahne). Sources live in art/src (never shipped); output goes to
// public/units/. See docs/LICENSES.md.
//
// Body (Part 1)
//  - base.obj (decimetres, y up, faces +z, the character's left is +x): keep the body, the eyes and the teeth; drop the
//    helper geometry. The tights and skirt helpers are not drawn but give the clothing its shape (Part 2).
//  - 8 bodies (4 men, 4 women) from MakeHuman's macro targets (gender, age, muscle, weight, height; the three race
//    targets at 1/3 each as MakeHuman does), then scaled to an exact height in metres, soles at y = 0.
//  - A 38-bone game skeleton from MakeHuman's 163: face, tongue and eye bones fold into the head, fingers into the
//    wrist, toes into one toe bone. Rest frames are world-aligned (a bone's rest rotation is the identity), so a pose
//    is a world rotation and position per bone and a vertex moves by q_b (v - restHead_b) + pos_b.
//  - Each body is reduced with meshoptimizer to ~7k / 2.5k / 800 triangles of what shows (skin under the Kin's
//    clothes is removed first, so the triangles go to the face, arms and hands).
// Motion (Part 1)
//  - Each clip is retargeted by world-space rotation changes from the BVH T-pose (frame 1 of every file in this
//    conversion): q_b(t) = Q_bvh(t) Q_bvh(T)^-1 A_b, where A_b turns the bone's rest direction onto the matching BVH
//    bone in its T-pose. Bones with no BVH partner follow their parent.
//  - Resampled to 30 fps, made to face +z, the root's travel taken out (in place), loops closed by blending the last
//    frames into the first, foot contacts marked, and each cycle's natural ground speed measured.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readObj, readTarget, readBvh, bvhPose, v3, quat } from './unitlib.mjs';
import { makeLayers } from './kinLayers.mjs';
const WKIND = { fur: 16, plate: 17, robe: 18, dark: 19, shield: 20, apron: 21, flame: 22 };

const MH = 'art/src/makehuman';
const CMU = 'art/src/cmu';
const OUT = '/home/user/concept/data';
export const DM = 0.1; // MakeHuman units are decimetres

// ---------------- skeleton ----------------
const SIDE_BONES = (s) => [
  [`clavicle.${s}`, 'spine01'],
  [`shoulder01.${s}`, `clavicle.${s}`],
  [`upperarm01.${s}`, `shoulder01.${s}`],
  [`upperarm02.${s}`, `upperarm01.${s}`],
  [`lowerarm01.${s}`, `upperarm02.${s}`],
  [`lowerarm02.${s}`, `lowerarm01.${s}`],
  [`wrist.${s}`, `lowerarm02.${s}`],
  [`pelvis.${s}`, 'root'],
  [`upperleg01.${s}`, `pelvis.${s}`],
  [`upperleg02.${s}`, `upperleg01.${s}`],
  [`lowerleg01.${s}`, `upperleg02.${s}`],
  [`lowerleg02.${s}`, `lowerleg01.${s}`],
  [`foot.${s}`, `lowerleg02.${s}`],
  [`toe.${s}`, `foot.${s}`],
];

const HERO_EXTRA = [
  ...['L', 'R'].flatMap((s) => [1, 2, 3, 4, 5].flatMap((f) => [1, 2, 3].map((k) => [`finger${f}-${k}.${s}`, k === 1 ? `wrist.${s}` : `finger${f}-${k - 1}.${s}`]))),
  ['jaw', 'head'], ['eye.L', 'head'], ['eye.R', 'head'],
  ['orbicularis03.L', 'head'], ['orbicularis03.R', 'head'], ['orbicularis04.L', 'head'], ['orbicularis04.R', 'head'],
];
export const IS_EXTRA = (n) => /^(finger|jaw|eye\.|orbicularis)/.test(n);
/** The game skeleton: [name, parent]. Parents come first. */
export const BONES = [
  ['root', null],
  ['spine05', 'root'],
  ['spine04', 'spine05'],
  ['spine03', 'spine04'],
  ['spine02', 'spine03'],
  ['spine01', 'spine02'],
  ['neck01', 'spine01'],
  ['neck02', 'neck01'],
  ['neck03', 'neck02'],
  ['head', 'neck03'],
  ...SIDE_BONES('L'),
  ...SIDE_BONES('R'),
  ...HERO_EXTRA,
];
export const BONE_INDEX = Object.fromEntries(BONES.map(([n], i) => [n, i]));

/** Which game bone a MakeHuman bone folds into. */
function foldBone(mhBone, mhBones) {
  if (BONE_INDEX[mhBone] !== undefined) return mhBone;
  const toe = /^toe\d-\d\.(L|R)$/.exec(mhBone);
  if (toe) return `toe.${toe[1]}`;
  let b = mhBone;
  while (b && BONE_INDEX[b] === undefined) b = mhBones[b].parent;
  return b ?? 'root';
}

// ---------------- bodies ----------------
/**
 * The 8 bodies. g: 1 man, 0 woman; age in years (MakeHuman's young target is 25, old is 90; 18-25 use the young
 * target alone, as its child blend looks adolescent); muscle and weight 0..1 (0.5 average; muscle kept at or under
 * 0.62 so nobody looks like a bodybuilder); height in metres.
 */
export const BODIES = [
  { name: 'man-a', g: 1, age: 26, muscle: 0.6, weight: 0.5, height: 1.78 },
  { name: 'man-b', g: 1, age: 38, muscle: 0.55, weight: 0.66, height: 1.7 },
  { name: 'man-c', g: 1, age: 53, muscle: 0.45, weight: 0.42, height: 1.74 },
  { name: 'man-d', g: 1, age: 20, muscle: 0.5, weight: 0.38, height: 1.84 },
  { name: 'woman-a', g: 0, age: 24, muscle: 0.52, weight: 0.48, height: 1.65 },
  { name: 'woman-b', g: 0, age: 36, muscle: 0.55, weight: 0.64, height: 1.6 },
  { name: 'woman-c', g: 0, age: 49, muscle: 0.45, weight: 0.44, height: 1.68 },
  { name: 'woman-d', g: 0, age: 19, muscle: 0.5, weight: 0.4, height: 1.72 },
];

const targetCache = new Map();
function target(path) {
  if (!targetCache.has(path)) targetCache.set(path, existsSync(path) ? readTarget(path) : []);
  return targetCache.get(path);
}
const tri = (x) => (x < 0.5 ? { min: (0.5 - x) / 0.5, average: x / 0.5, max: 0 } : { min: 0, average: (1 - x) / 0.5, max: (x - 0.5) / 0.5 });

/** Morphs the base positions (all vertices, helpers included) for one body. Returns new positions (dm). */
function morph(base, body) {
  const pos = base.map((p) => [...p]);
  const add = (t, w) => {
    if (w < 1e-4) return;
    for (const [i, dx, dy, dz] of t) {
      pos[i][0] += dx * w;
      pos[i][1] += dy * w;
      pos[i][2] += dz * w;
    }
  };
  const ageV = Math.min(1, Math.max(0.5, 0.5 + (body.age - 25) / 130));
  const ages = { young: (1 - ageV) / 0.5, old: (ageV - 0.5) / 0.5 };
  const genders = { female: 1 - body.g, male: body.g };
  const mus = tri(body.muscle);
  const wei = tri(body.weight);
  const M = `${MH}/targets/macrodetails`;
  for (const [gn, gw] of Object.entries(genders)) {
    for (const [an, aw] of Object.entries(ages)) {
      for (const race of ['african', 'asian', 'caucasian']) add(target(`${M}/${race}-${gn}-${an}.target`), gw * aw / 3);
      for (const [mn, mw] of Object.entries(mus))
        for (const [wn, ww] of Object.entries(wei)) add(target(`${M}/universal-${gn}-${an}-${mn}muscle-${wn}weight.target`), gw * aw * mw * ww);
      // Height: the average-muscle, average-weight height targets, towards the wanted height (final scale fixes the rest).
      const h = Math.min(1, Math.max(0, 0.5 + (body.height - (body.g ? 1.76 : 1.64)) / 0.5));
      const hw = tri(h);
      add(target(`${M}/height/${gn}-${an}-averagemuscle-averageweight-minheight.target`), gw * aw * hw.min);
      add(target(`${M}/height/${gn}-${an}-averagemuscle-averageweight-maxheight.target`), gw * aw * hw.max);
    }
  }
  return pos;
}

// ---------------- load the sources ----------------
export function loadSources() {
  const obj = readObj(`${MH}/base.obj`);
  const skel = JSON.parse(readFileSync8(`${MH}/default.mhskel`));
  const weights = JSON.parse(readFileSync8(`${MH}/default_weights.mhw`)).weights;
  return { obj, skel, weights };
}
import { readFileSync } from 'node:fs';
const readFileSync8 = (f) => readFileSync(f, 'utf8');

/** Joint position (mean of its helper vertices). */
const jointPos = (skel, pos, name) => {
  const vs = skel.joints[name];
  let s = [0, 0, 0];
  for (const i of vs) s = v3.add(s, pos[i]);
  return v3.mul(s, 1 / vs.length);
};

/**
 * Step 7b2: relaxed hands. MakeHuman's rest fingers are straight and the game skeleton folds them into the wrist, so
 * the hands looked stiff. Each finger (not the thumb) is bent towards the palm at its three joints in the rest mesh,
 * skinned by MakeHuman's own finger weights; the little finger curls a little more than the index, as a hand at rest.
 */
const CURL_DEG = [10, 20, 12];
function curlFingers(skel, weights, P) {
  for (const side of ['L', 'R']) {
    const J = (n) => jointPos(skel, P, skel.bones[`${n}.${side}`].head);
    const wrist = J('wrist');
    const knuckles = v3.sub(J('finger2-1'), J('finger5-1'));
    for (let f = 2; f <= 5; f++) {
      const heads = [1, 2, 3].map((k) => J(`finger${f}-${k}`));
      const d = v3.norm(v3.sub(heads[2], heads[0]));
      // The palm faces the body's middle (the arms hang in the rest pose).
      let n = v3.norm(v3.cross(d, knuckles));
      if (n[0] * -wrist[0] < 0) n = v3.mul(n, -1);
      const axis = v3.norm(v3.cross(d, n));
      const extra = (f - 2) * 3;
      // Transform of segment s (1..3): rotations at joints s..1, the outermost applied first.
      const xf = (v, s) => {
        let p = v;
        for (let k = s; k >= 1; k--) {
          const q = quat.axisAngle(axis, ((CURL_DEG[k - 1] + extra) * Math.PI) / 180);
          p = v3.add(heads[k - 1], quat.rotate(q, v3.sub(p, heads[k - 1])));
        }
        return p;
      };
      const moved = new Map();
      for (let s = 1; s <= 3; s++) {
        for (const [vi, w] of weights[`finger${f}-${s}.${side}`] ?? []) {
          const m = moved.get(vi) ?? { acc: [0, 0, 0], w: 0 };
          m.acc = v3.add(m.acc, v3.mul(v3.sub(xf(P[vi], s), P[vi]), w));
          m.w += w;
          moved.set(vi, m);
        }
      }
      for (const [vi, m] of moved) P[vi] = v3.add(P[vi], m.acc);
    }
  }
}

/**
 * Builds one body: morph, scale to metres and exact height (soles at y = 0, pelvis over the origin), rest heads of the
 * 38 bones, and per-vertex top-4 bone weights (whole mesh).
 */
export function buildBody(src, body) {
  const { obj, skel, weights } = src;
  const pos = morph(obj.v, body);
  // Extent of the body group.
  let lo = Infinity, hi = -Infinity;
  const bodyVerts = new Set();
  for (const f of obj.groups.body) for (const [vi] of f) bodyVerts.add(vi);
  for (const i of bodyVerts) {
    lo = Math.min(lo, pos[i][1]);
    hi = Math.max(hi, pos[i][1]);
  }
  const s = body.height / (hi - lo);
  const rootJ = jointPos(skel, pos, skel.bones.root.head);
  const P = pos.map((p) => [(p[0] - rootJ[0]) * s, (p[1] - lo) * s, (p[2] - rootJ[2]) * s]);
  curlFingers(skel, weights, P);
  // Rest heads (metres).
  const head = BONES.map(([n]) => {
    if (n.startsWith('toe.')) {
      const side = n.slice(4);
      let a = [0, 0, 0];
      for (let t = 1; t <= 5; t++) a = v3.add(a, jointPos(skel, P, skel.bones[`toe${t}-1.${side}`].head));
      return v3.mul(a, 1 / 5);
    }
    return jointPos(skel, P, skel.bones[n].head);
  });
  // Head top, for hair (the head bone's tail is the crown in MakeHuman).
  const headTail = jointPos(skel, P, skel.bones.head.tail);
  // Weights: fold MakeHuman bones into game bones, keep the 4 strongest.
  const acc = Array.from({ length: P.length }, () => new Map());
  for (const [mhBone, list] of Object.entries(weights)) {
    if (!skel.bones[mhBone]) continue;
    const gb = BONE_INDEX[foldBone(mhBone, skel.bones)];
    for (const [vi, w] of list) acc[vi].set(gb, (acc[vi].get(gb) ?? 0) + w);
  }
  const bi = new Uint8Array(P.length * 4);
  const bw = new Float32Array(P.length * 4);
  // Step 7c: on the arms, no two influences more than 3 bones apart (the weaker one goes). MakeHuman weights some upper-arm
  // vertices to spine01/02 as well; when the arm lifts, they are pulled between chest and arm and the skin stretches.
  const parentOf = BONES.map(([, pa]) => (pa === null ? -1 : BONE_INDEX[pa]));
  const chain = (b) => { const c = []; for (let x = b; x >= 0; x = parentOf[x]) c.push(x); return c; };
  const apart = (a, b) => { const ca = chain(a), cb = chain(b); const j = ca.find((x) => cb.includes(x)); return ca.indexOf(j) + cb.indexOf(j); };
  const armBone = (b) => /^(clavicle|shoulder01|upperarm|lowerarm|wrist)/.test(BONES[b][0]);
  let dropped = 0;
  for (let i = 0; i < P.length; i++) {
    let top = [...acc[i].entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (top.length > 1 && top.some(([b]) => armBone(b))) {
      const n0 = top.length;
      const kept = [];
      for (const e of top) if (kept.every(([k]) => apart(k, e[0]) <= 3)) kept.push(e);
      top = kept;
      if (top.length < n0) dropped++;
    }
    const sum = top.reduce((a, [, w]) => a + w, 0) || 1;
    if (!top.length) top.push([0, 1]);
    top.forEach(([b, w], k) => {
      bi[i * 4 + k] = b;
      bw[i * 4 + k] = w / sum;
    });
  }
  if (dropped) console.log(`  arm weights: far influences dropped on ${dropped} vertices`);
  // Middle-finger knuckles (the hand's direction, for the retarget check and test).
  const handTip = ['L', 'R'].map((sd) => jointPos(skel, P, skel.bones[`finger3-1.${sd}`].head));
  return { body, P, head, headTail, handTip, bi, bw, scale: s * DM };
}

// ---------------- meshes ----------------
/** Vertex kinds (the shader's material switch). */
export const KIND = {
  skin: 0, eye: 1, tunic: 2, leggings: 3, shoe: 4, cord: 5, sash: 6, bone: 7, turquoise: 8, wood: 9, stone: 10,
  wrap: 11, pouch: 12, hair: 13, beard: 14, logs: 15,
};

/** A growing mesh: per vertex position, normal, uv, kind, extra (3: see each kind), 4 bones + weights, spring weight. */
export class Piece {
  constructor() {
    this.pos = []; this.nrm = []; this.uv = []; this.kind = []; this.ex = []; this.bi = []; this.bw = []; this.spring = []; this.style = []; this.tri = [];
    /** Style of the vertices added next (hair and beard styles; 0 = always shown). */
    this.curStyle = 0;
  }
  get count() { return this.pos.length / 3; }
  add(p, n, uv, kind, ex, bi, bw, spring = 0) {
    this.pos.push(...p); this.nrm.push(...n); this.uv.push(...uv); this.kind.push(kind); this.ex.push(...ex);
    this.bi.push(...bi); this.bw.push(...bw); this.spring.push(spring); this.style.push(this.curStyle);
    return this.count - 1;
  }
  append(o) {
    const base = this.count;
    for (const k of ['pos', 'nrm', 'uv', 'kind', 'ex', 'bi', 'bw', 'spring', 'style']) for (const x of o[k]) this[k].push(x);
    for (const t of o.tri) this.tri.push(t + base);
  }
}

/** Area-weighted vertex normals over the original (unsplit) vertices of the given faces. */
export function vertexNormals(P, faces) {
  const N = P.map(() => [0, 0, 0]);
  for (const f of faces) {
    for (let k = 1; k + 1 < f.length; k++) {
      const a = P[f[0][0]], b = P[f[k][0]], c = P[f[k + 1][0]];
      const n = v3.cross(v3.sub(b, a), v3.sub(c, a));
      for (const [vi] of [f[0], f[k], f[k + 1]]) N[vi] = v3.add(N[vi], n);
    }
  }
  return N.map((n) => v3.norm(n));
}

/**
 * Turns MakeHuman faces into a Piece: one vertex per (position, uv) pair, triangles from quads.
 * attrs(vi) -> { kind, ex, spring, offset } per original vertex; P positions; N normals.
 */
export function facesToPiece(faces, P, N, vt, body, attrs) {
  const out = new Piece();
  const map = new Map();
  const vert = (vi, ti) => {
    const key = vi * 100000 + (ti < 0 ? 99999 : ti);
    let i = map.get(key);
    if (i === undefined) {
      const a = attrs(vi);
      const p = a.offset ? v3.add(P[vi], v3.mul(N[vi], a.offset)) : P[vi];
      const uv = ti >= 0 ? vt[ti] : [0, 0];
      i = out.add(p, N[vi], uv, a.kind, a.ex ?? [0, 0, 0], a.bi ?? [...body.bi.subarray(vi * 4, vi * 4 + 4)], a.bw ?? [...body.bw.subarray(vi * 4, vi * 4 + 4)], a.spring ?? 0);
      map.set(key, i);
    }
    return i;
  };
  for (const f of faces) {
    const ids = f.map(([vi, ti]) => vert(vi, ti));
    for (let k = 1; k + 1 < ids.length; k++) out.tri.push(ids[0], ids[k], ids[k + 1]);
  }
  return out;
}

/** The dominant game bone of a vertex. */
const domBone = (body, vi) => BONES[body.bi[vi * 4]][0];
const TORSO = new Set(['root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'pelvis.L', 'pelvis.R', 'clavicle.L', 'clavicle.R']);
const LEG = /^(upperleg|lowerleg|foot|toe)/;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Landmarks of a body for the clothing and face paint (metres): neck base, belt height, knee, ankle, eye centres.
 */
export function landmarks(body) {
  const H = (n) => body.head[BONE_INDEX[n]];
  return {
    neck: H('neck01'),
    head: H('head'),
    belt: (H('spine04')[1] + H('spine05')[1]) / 2 + 0.03,
    hip: H('upperleg01.L')[1],
    knee: H('lowerleg01.L')[1],
    ankle: H('foot.L')[1],
    shoulderL: H('shoulder01.L'),
    wristL: H('wrist.L'),
    wristR: H('wrist.R'),
  };
}

/**
 * Is the skin of vertex vi under the Kin's clothes? Torso and legs are (the sleeveless tunic, leggings, shoes),
 * except a V at the throat; arms, neck and head are bare.
 */
function kinCovers(body, vi, L) {
  const b = domBone(body, vi);
  const p = body.P[vi];
  if (TORSO.has(b) || LEG.test(b)) {
    if (p[1] > L.neck[1] - 0.02) return false; // neck
    // The V of the neckline at the front.
    const vTop = L.neck[1] - 0.015;
    const depth = 0.17;
    if (p[2] > 0.02 && p[1] > vTop - depth && Math.abs(p[0]) < (p[1] - (vTop - depth)) * 0.55 + 0.01) return false;
    // Shoulder caps: the tunic stops at the shoulder edge.
    if (Math.abs(p[0]) > Math.abs(L.shoulderL[0]) + 0.03 && p[1] > L.belt + 0.15) return false;
    return true;
  }
  return false;
}

/** Face paint per skin vertex: [brow, ochre cheek mark, lips] weights. */
function facePaint(body, vi, L) {
  const p = body.P[vi];
  if (p[1] < L.neck[1] + 0.05 || p[2] < L.head[2] + 0.03) return [0, 0, 0];
  const eyeY = L.eyes[1];
  const ax = Math.abs(p[0]);
  const front = smooth(L.head[2] + 0.05, L.head[2] + 0.09, p[2]);
  // Brows: a band just above each eye, thinning outwards.
  const brow = smooth(0.012, 0.0, Math.abs(p[1] - (eyeY + 0.026 - ax * 0.05))) * smooth(0.005, 0.015, ax) * smooth(0.058, 0.045, ax) * front;
  // Ochre: two short strokes down each cheekbone.
  const ch = Math.abs(p[1] - (eyeY - 0.035)) < 0.022 && ax > 0.03 && ax < 0.06 ? 1 : 0;
  const ochre = ch * smooth(0.035, 0.045, Math.abs(p[1] - (eyeY - 0.035)) < 0.012 ? 0.04 : 0.03) * front;
  // Lips.
  const lipY = eyeY - 0.075;
  const lips = smooth(0.01, 0.0, Math.abs(p[1] - lipY)) * smooth(0.028, 0.02, ax) * smooth(L.head[2] + 0.09, L.head[2] + 0.1, p[2]);
  return [brow, ochre, lips];
}

/** The body piece of what shows (Kin outfit), and the eyes. */
function bodyPiece(src, body, L) {
  const { obj } = src;
  const covered = new Uint8Array(body.P.length);
  for (let i = 0; i < body.P.length; i++) covered[i] = kinCovers(body, i, L) ? 1 : 0;
  // Erode: keep a ring of skin under every clothing edge so no gap can open.
  const faces = obj.groups.body;
  const keep = new Uint8Array(body.P.length);
  for (const f of faces) if (f.some(([vi]) => !covered[vi])) for (const [vi] of f) keep[vi] = 1;
  const keep2 = new Uint8Array(keep);
  for (const f of faces) if (f.some(([vi]) => keep[vi])) for (const [vi] of f) keep2[vi] = 1;
  const shown = faces.filter((f) => f.some(([vi]) => keep2[vi]));
  const N = vertexNormals(body.P, faces);
  const piece = facesToPiece(shown, body.P, N, obj.vt, body, (vi) => ({ kind: KIND.skin, ex: facePaint(body, vi, L) }));
  // Eyes: iris weight from the angle to the eye's forward direction.
  for (const g of ['helper-l-eye', 'helper-r-eye']) {
    const ef = obj.groups[g];
    const vs = [...new Set(ef.flatMap((f) => f.map(([vi]) => vi)))];
    let c = [0, 0, 0];
    for (const vi of vs) c = v3.add(c, body.P[vi]);
    c = v3.mul(c, 1 / vs.length);
    const NE = vertexNormals(body.P, ef);
    piece.append(facesToPiece(ef, body.P, NE, obj.vt, body, (vi) => {
      const d = v3.norm(v3.sub(body.P[vi], c));
      return { kind: KIND.eye, ex: [smooth(0.86, 0.93, d[2]), smooth(0.975, 0.99, d[2]), 0] };
    }));
  }
  return piece;
}

// ---------------- clothing (Part 2) ----------------
/** Mixes a share of a vertex's weights into one bone (keeps 4, renormalises). */
export function mixWeights(bi, bw, bone, share) {
  const m = new Map();
  for (let k = 0; k < 4; k++) if (bw[k] > 0) m.set(bi[k], (m.get(bi[k]) ?? 0) + bw[k] * (1 - share));
  m.set(bone, (m.get(bone) ?? 0) + share);
  const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((a, [, w]) => a + w, 0);
  const obi = [0, 0, 0, 0], obw = [0, 0, 0, 0];
  top.forEach(([b, w], k) => { obi[k] = b; obw[k] = w / sum; });
  return [obi, obw];
}

/** Nearest-vertex lookup over a set of source vertices (for skinning generated geometry). */
export function nearestFinder(body, verts) {
  return (p) => {
    let best = verts[0], bd = Infinity;
    for (const vi of verts) {
      const q = body.P[vi];
      const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
      if (d < bd) { bd = d; best = vi; }
    }
    return { bi: [...body.bi.subarray(best * 4, best * 4 + 4)], bw: [...body.bw.subarray(best * 4, best * 4 + 4)] };
  };
}

/** Seeded value noise in 1D (0..1). */
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const noise1 = (x, seed) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i + seed * 17.3) * (1 - u) + hash(i + 1 + seed * 17.3) * u; };

/**
 * A strip of quads swept along a polyline: pts (centre line), side vectors (half width each side), normal per point.
 * uv: u across 0..1, v along in metres. skin(p) gives bones; spring(k) a 0..1 sway weight along the strip.
 */
export function strip(piece, pts, sides, normals, kind, skin, spring = () => 0, ex = () => [0, 0, 0]) {
  let v = 0;
  const ids = [];
  for (let k = 0; k < pts.length; k++) {
    if (k) v += v3.len(v3.sub(pts[k], pts[k - 1]));
    const row = [];
    for (const side of [-1, 1]) {
      const q = v3.add(pts[k], v3.mul(sides[k], side));
      const sk = skin(q, k);
      row.push(piece.add(q, normals[k], [side < 0 ? 0 : 1, v], kind, ex(k, side), sk.bi, sk.bw, spring(k)));
    }
    ids.push(row);
  }
  for (let k = 0; k + 1 < ids.length; k++) {
    const [a, b] = ids[k], [c, d] = ids[k + 1];
    piece.tri.push(a, c, b, b, c, d);
    // Back faces too (thin cloth seen from both sides is drawn two-sided by the material; keep winding consistent).
  }
}

/** A tube along a polyline (cords, wraps, handles). */
export function tube(piece, pts, radius, sides, kind, skin, exf = () => [0, 0, 0], spring = () => 0) {
  const rings = [];
  let v = 0;
  for (let k = 0; k < pts.length; k++) {
    const t = v3.norm(v3.sub(pts[Math.min(pts.length - 1, k + 1)], pts[Math.max(0, k - 1)]));
    let a = v3.cross(t, [0, 1, 0]);
    if (v3.len(a) < 0.1) a = v3.cross(t, [1, 0, 0]);
    a = v3.norm(a);
    const b = v3.cross(t, a);
    if (k) v += v3.len(v3.sub(pts[k], pts[k - 1]));
    const r = typeof radius === 'function' ? radius(k) : radius;
    const sk = skin(pts[k], k);
    const ring = [];
    for (let s = 0; s <= sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const n = v3.add(v3.mul(a, Math.cos(ang)), v3.mul(b, Math.sin(ang)));
      // uv in metres: round the tube, along it.
      ring.push(piece.add(v3.add(pts[k], v3.mul(n, r)), n, [(s / sides) * 2 * Math.PI * r, v], kind, exf(k), sk.bi, sk.bw, spring(k)));
    }
    rings.push(ring);
  }
  for (let k = 0; k + 1 < rings.length; k++)
    for (let s = 0; s < sides; s++) piece.tri.push(rings[k][s], rings[k + 1][s], rings[k][s + 1], rings[k][s + 1], rings[k + 1][s], rings[k + 1][s + 1]);
}

/** Radius of the clothing round the body's vertical axis at height y, per angle bin (from the tights). */
export function sectionRadius(body, verts, y, band, bins = 32, cx = 0, cz = 0) {
  const r = new Array(bins).fill(0);
  for (const vi of verts) {
    const p = body.P[vi];
    if (Math.abs(p[1] - y) > band) continue;
    const a = Math.atan2(p[0] - cx, p[2] - cz);
    const k = ((Math.round((a / (2 * Math.PI)) * bins) % bins) + bins) % bins;
    r[k] = Math.max(r[k], Math.hypot(p[0] - cx, p[2] - cz));
  }
  // Fill empty bins from neighbours.
  for (let pass = 0; pass < 4; pass++) for (let k = 0; k < bins; k++) if (!r[k]) r[k] = Math.max(r[(k + 1) % bins], r[(k + bins - 1) % bins]);
  return (ang) => {
    const f = (((ang / (2 * Math.PI)) * bins) % bins + bins) % bins;
    const i = Math.floor(f), t = f - i;
    return r[i] * (1 - t) + r[(i + 1) % bins] * t;
  };
}

/**
 * The Kin's clothes and gear for one body (Part 2), from the R4 Kin sheets: sleeveless hide tunic with a ragged hem
 * and stitched seams, hide leggings, wrapped shoes with cord bindings, cord belt with a pouch, the tribe sash knotted
 * at the hip with hanging ends, bone and turquoise necklaces, a stone axe in the belt, wrist wraps.
 * detail: 0 full, 1 lighter (no shin cords, no beads), 2 lightest (sash, no small gear).
 * ex channels: tunic/leggings/shoe [seam weight, hem distance (m), dirt]; sash [end weight, 0, 0].
 */
function kinClothes(src, body, L, detail) {
  const { obj } = src;
  const out = new Piece();
  const tightsF = obj.groups['helper-tights'];
  const skirtF = obj.groups['helper-skirt'];
  const NT = vertexNormals(body.P, tightsF);
  const NS = vertexNormals(body.P, skirtF);
  const tightsV = [...new Set(tightsF.flatMap((f) => f.map(([vi]) => vi)))];
  // Belt, sash, pouch and axe follow the torso and legs only (the hands hang beside the hips in the rest pose).
  // Torso and legs only: in the rest pose (A-pose) the hands hang beside the hips, at belt height.
  const trunkV = tightsV.filter((vi) => !/arm|wrist|clavicle|shoulder|finger|metacarpal/.test(domBone(body, vi)));
  const near = nearestFinder(body, trunkV);
  const ROOT = BONE_INDEX.root;
  // ---- tunic top: torso of the tights, neck V and arm holes cut, a little out from the skin ----
  // The neck, V and arm-hole edges are a smooth field (metres inside the edge, negative outside): faces are kept
  // a little past the edge and the shader cuts at 0 (with a slight fray), so the edge doesn't follow the mesh's quads.
  const topEdge = (pp) => {
    const vTop = L.neck[1] - 0.01, y0 = vTop - 0.16;
    const sNeck = L.neck[1] + 0.01 - pp[1];
    const sV = pp[2] > 0.03 ? Math.max((Math.abs(pp[0]) - (pp[1] - y0) * 0.5) / 1.118, y0 - pp[1]) : 1;
    const sArm = Math.abs(L.shoulderL[0]) + 0.045 - Math.abs(pp[0]);
    return Math.min(sNeck, sV, sArm);
  };
  const isTop = (vi) => {
    const pp = body.P[vi];
    const b = domBone(body, vi);
    if (!(TORSO.has(b) || b.startsWith('shoulder01') || b.startsWith('neck'))) return false;
    if (pp[1] < L.belt - 0.06) return false;
    return topEdge(pp) > -0.025;
  };
  // Seams: a diagonal across the front (left shoulder to right hip) and the side seams, as in R4.
  const seam = (pp) => {
    const d = Math.abs(pp[0] * 0.7 + (pp[1] - L.belt - 0.2) * 0.7) ;
    const side = Math.abs(Math.abs(Math.atan2(pp[0], pp[2])) - Math.PI / 2);
    return Math.max(smooth(0.012, 0.0, d) * (pp[2] > 0 ? 1 : 0), smooth(0.08, 0.0, side));
  };
  const top = facesToPiece(tightsF.filter((f) => f.every(([vi]) => isTop(vi))), body.P, NT, obj.vt, body, (vi) => ({
    kind: KIND.tunic, offset: 0.015, ex: [seam(body.P[vi]), Math.max(-0.05, Math.min(1, topEdge(body.P[vi]))), 0.3],
  }));
  out.append(top);
  // ---- tunic skirt: the skirt helper from the belt to just above the knee, hem cut ragged (pointed tongues) ----
  const hemY = L.knee + 0.09;
  const skirtKeep = skirtF.filter((f) => f.every(([vi]) => body.P[vi][1] > hemY - 0.12 && body.P[vi][1] < L.belt + 0.04));
  const skirt = facesToPiece(skirtKeep, body.P, NS, obj.vt, body, (vi) => {
    const pp = body.P[vi];
    const [bi, bw] = mixWeights([...body.bi.subarray(vi * 4, vi * 4 + 4)], [...body.bw.subarray(vi * 4, vi * 4 + 4)], ROOT, 0.0);
    return { kind: KIND.tunic, offset: 0.018, ex: [seam(pp), Math.max(0, pp[1] - hemY), 0.55], bi, bw, spring: smooth(L.belt - 0.15, hemY, pp[1]) };
  });
  // Hero concept: the skirt is drawn by the page's cloth simulation (style 90 hides the baked one); its shape goes along.
  skirt.style = skirt.style.map(() => 90);
  {
    const NA = 48, NY = 10;
    const prof = [];
    for (let j = 0; j < NY; j++) {
      const y = L.belt + 0.02 - (j / (NY - 1)) * (L.belt + 0.02 - (hemY - 0.1));
      const row = new Array(NA).fill(0);
      for (let i = 0; i < skirt.count; i++) {
        const x = skirt.pos[i * 3], yy = skirt.pos[i * 3 + 1], z = skirt.pos[i * 3 + 2];
        if (Math.abs(yy - y) > 0.06) continue;
        const a = Math.atan2(x, z);
        const k = ((Math.round((a / (Math.PI * 2)) * NA) % NA) + NA) % NA;
        row[k] = Math.max(row[k], Math.hypot(x, z));
      }
      for (let k = 0; k < NA; k++) if (!row[k]) row[k] = Math.max(row[(k + 1) % NA], row[(k + NA - 1) % NA]);
      prof.push({ y, r: row.map((r) => +r.toFixed(4)) });
    }
    body.clothInfo = { belt: L.belt, hemY, knee: L.knee, hip: L.hip, profile: prof };
  }
  out.append(skirt);
  // ---- leggings: legs of the tights, hip to ankle ----
  const isLeg = (vi) => {
    const pp = body.P[vi];
    const b = domBone(body, vi);
    return (b.startsWith('upperleg') || b.startsWith('lowerleg') || b.startsWith('pelvis') || b === 'root' || b === 'spine05') && pp[1] < L.hip + 0.04 && pp[1] > L.ankle + 0.02;
  };
  out.append(facesToPiece(tightsF.filter((f) => f.every(([vi]) => isLeg(vi))), body.P, NT, obj.vt, body, (vi) => ({ kind: KIND.leggings, offset: 0.006, ex: [0, 1, smooth(L.knee, L.ankle, body.P[vi][1])] })));
  // ---- shoes: the feet of the tights, ankle wrap included ----
  const isShoe = (vi) => {
    const pp = body.P[vi];
    const b = domBone(body, vi);
    return (b.startsWith('foot') || b.startsWith('toe') || b.startsWith('lowerleg02')) && pp[1] < L.ankle + 0.075;
  };
  out.append(facesToPiece(tightsF.filter((f) => f.every(([vi]) => isShoe(vi))), body.P, NT, obj.vt, body, (vi) => ({ kind: KIND.shoe, offset: 0.013, ex: [0, 1, 0.8] })));
  // ---- sash, belt, knot and hanging ends ----
  const rTop = sectionRadius(body, trunkV.filter((vi) => body.P[vi][1] > L.belt - 0.12), L.belt, 0.035);
  const ring = (y, extra, n = 40) => Array.from({ length: n + 1 }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    const r = rTop(a) + extra + 0.004 * Math.sin(a * 9);
    return [Math.sin(a) * r, y, Math.cos(a) * r];
  });
  // Sash band: 10 cm wide, wrapped twice (two slightly offset bands), with folds.
  for (const [dy, ex] of [[0.0, 0.026], [-0.03, 0.034]]) {
    const pts = ring(L.belt + dy, ex, detail >= 2 ? 16 : 40);
    const sides = pts.map(() => [0, 0.045, 0]);
    const nrms = pts.map((q) => v3.norm([q[0], 0, q[2]]));
    strip(out, pts, sides, nrms, KIND.sash, (q) => near(q), () => 0, () => [0, 0, 0]);
  }
  // Belt cord under the sash's lower edge.
  if (detail < 2) tube(out, ring(L.belt - 0.075, 0.03, 32), 0.007, 5, KIND.cord, (q) => near(q));
  // Knot at the left front hip, and two hanging ends down the thigh (R4: they reach below the hem).
  const ka = 0.55; // angle (radians from front towards the character's left)
  const kr = rTop(ka) + 0.045;
  const knot = [Math.sin(ka) * kr, L.belt - 0.01, Math.cos(ka) * kr];
  if (detail < 2) tube(out, [v3.add(knot, [0, 0.03, 0]), v3.add(knot, [0.005, -0.005, 0.012]), v3.add(knot, [0, -0.04, 0])], (k) => [0.025, 0.035, 0.025][k], 7, KIND.sash, (q) => near(q));
  const outward = v3.norm([Math.sin(ka), 0, Math.cos(ka)]);
  // Step 7f: one long tail (the T6 sash tail), moved by the close springs.
  body.clothInfo.knot = knot; body.clothInfo.outward = outward;
  out.curStyle = 91;
  for (const [len, off, w] of [[0.5, 0, 0.04]]) {
    const n = detail >= 2 ? 4 : 12;
    const side = v3.norm(v3.cross([0, 1, 0], outward));
    const pts = [], sides = [], nrms = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const q = v3.add(knot, v3.add(v3.mul(side, off), [0, -0.02 - t * len, 0]));
      // Follow the thigh's outer surface a little: lean out by the tights radius at that height.
      const lean = 0.012 + 0.02 * t;
      pts.push(v3.add(q, v3.mul(outward, lean)));
      sides.push(v3.mul(side, w * (1 - 0.35 * t) + 0.004 * Math.sin(t * 9 + off * 50)));
      nrms.push(outward);
    }
    const upL = BONE_INDEX['upperleg01.L'];
    strip(out, pts, sides, nrms, KIND.sash, (q, k) => {
      const t = k / n;
      const base = near(knot);
      const [bi, bw] = mixWeights(base.bi, base.bw, upL, 0.35 * t);
      return { bi, bw };
    }, (k) => (k / n) ** 1.3, (k) => [k / n, 0, 0]);
  }
  out.curStyle = 0;
  if (detail < 2) {
    // ---- pouch on the right hip ----
    const pa = -1.2, pr = rTop(pa) + 0.05;
    const pc = [Math.sin(pa) * pr, L.belt - 0.12, Math.cos(pa) * pr];
    const pts = [v3.add(pc, [0, 0.055, 0]), v3.add(pc, [0, 0.02, 0]), v3.add(pc, [0, -0.04, 0]), v3.add(pc, [0, -0.06, 0])];
    out.curStyle = ACC_STYLES.pouch;
    tube(out, pts, (k) => [0.03, 0.05, 0.048, 0.02][k], 7, KIND.pouch, (q) => near(q));
    // Its flap and tie.
    tube(out, [v3.add(pc, [0, 0.058, 0.0]), v3.add(pc, [0, 0.03, 0.05])], (k) => [0.035, 0.03][k], 6, KIND.pouch, (q) => near(q));
    tube(out, [v3.add(pc, [0, 0.06, 0]), v3.add(pc, [0, 0.1, 0])], 0.004, 4, KIND.cord, (q) => near(q));
    out.curStyle = 0;
    // ---- the stone axe, tucked in the sash at the front left: handle down past the hip, head up by the belly ----
    const aa = 0.95, ar = rTop(aa) + 0.06;
    const hTop = [Math.sin(aa) * ar - 0.02, L.belt + 0.11, Math.cos(aa) * ar];
    const hBot = [Math.sin(aa + 0.25) * (ar + 0.02) + 0.03, L.belt - 0.3, Math.cos(aa + 0.25) * (ar + 0.02)];
    const handle = [0, 0.25, 0.5, 0.75, 1].map((t) => v3.lerp(hTop, hBot, t));
    // Rigid with the hip it hangs on (all of it takes the skin weights at the top of the handle).
    const axeSkin = near(hTop);
    const rootSkin = () => axeSkin;
    out.curStyle = PROP_STYLES.beltAxe;
    tube(out, handle, (k) => (k === 4 ? 0.012 : 0.016), 6, KIND.wood, rootSkin);
    // Head: a flint wedge lashed across the top, edge pointing forward-out.
    const dir = v3.norm(v3.add(outward, [0, 0, 0.3]));
    const headPts = [v3.sub(hTop, v3.mul(dir, 0.035)), hTop, v3.add(hTop, v3.mul(dir, 0.06)), v3.add(hTop, v3.mul(dir, 0.1))];
    tube(out, headPts, (k) => [0.025, 0.034, 0.03, 0.006][k], 6, KIND.stone, rootSkin);
    if (detail === 0) tube(out, [v3.add(hTop, [0, 0.025, 0]), v3.add(hTop, [0, -0.025, 0])], 0.02, 6, KIND.cord, rootSkin);
    out.curStyle = 0;
    // ---- wrist wraps ----
    for (const sd of ['L', 'R']) {
      const w = body.head[BONE_INDEX[`wrist.${sd}`]];
      const e = body.head[BONE_INDEX[`lowerarm01.${sd}`]];
      const ax = v3.norm(v3.sub(w, e));
      const armV = [...new Set(obj.groups.body.flatMap((f) => f.map(([vi]) => vi)))].filter((vi) => v3.len(v3.sub(body.P[vi], w)) < 0.09);
      let r = 0;
      for (const vi of armV) {
        const d = v3.sub(body.P[vi], w);
        const along = v3.dot(d, ax);
        if (along > -0.07 && along < -0.01) r = Math.max(r, v3.len(v3.sub(d, v3.mul(ax, along))));
      }
      const pts = [-0.075, -0.05, -0.025, -0.008].map((a) => v3.add(w, v3.mul(ax, a)));
      const bone = BONE_INDEX[`lowerarm02.${sd}`];
      tube(out, pts, (k) => r * [0.92, 1.0, 1.0, 0.9][k] + 0.007, detail === 0 ? 9 : 6, KIND.wrap, () => ({ bi: [bone, 0, 0, 0], bw: [1, 0, 0, 0] }));
    }
    // ---- necklaces: a cord loop from the back of the neck to a turquoise pendant at the sternum, with bone teeth ----
    const nb = L.neck;
    const chest = (a) => {
      const r = 0.075 + 0.02 * Math.cos(a);
      return [Math.sin(a) * r * 1.15, nb[1] - 0.02 - 0.09 * smooth(-1, 1, Math.cos(a)), nb[2] - 0.005 + Math.cos(a) * r];
    };
    const loop = Array.from({ length: 25 }, (_, k) => chest((k / 24) * Math.PI * 2));
    const nskin = () => { const s2 = near(v3.add(nb, [0, -0.06, 0.06])); return s2; };
    out.curStyle = ACC_STYLES.necklace;
    tube(out, loop, 0.0035, 4, KIND.cord, () => nskin());
    if (detail === 0) {
      for (let k = -5; k <= 5; k++) {
        if (k === 0) continue;
        const a = k * 0.17;
        const c = chest(a);
        tube(out, [c, v3.add(c, [0, -0.028 + Math.abs(k) * 0.002, 0.006])], (j) => (j ? 0.002 : 0.006), 4, KIND.bone, () => nskin());
      }
    }
    const pend = chest(0);
    tube(out, [v3.add(pend, [0, 0.005, 0.004]), v3.add(pend, [0, -0.02, 0.012]), v3.add(pend, [0, -0.045, 0.012])], (k) => [0.004, 0.014, 0.003][k], 6, KIND.turquoise, () => nskin());
    out.curStyle = 0;
    // ---- step 7f: a fur shoulder piece over the left shoulder (a pelt, the body's own skin weights) ----
    if (detail < 2) {
      out.curStyle = ACC_STYLES.fur;
      const S = L.shoulderL;
      const NB = vertexNormals(body.P, obj.groups.body);
      const inPatch = (vi) => {
        const q = body.P[vi];
        const b = domBone(body, vi);
        if (/finger|wrist|lowerarm|head|eye|jaw|neck0[2-9]/.test(b)) return false;
        if (q[0] < 0.03) return false;
        const dz = Math.abs(q[2] - S[2]);
        // From the neck's side over the shoulder cap, down to the upper arm; deeper at the back.
        const bottom = S[1] - 0.06 - (q[2] < S[2] ? 0.08 : 0.03) - 0.06 * Math.max(0, (q[0] - S[0]) / 0.1);
        return q[1] > bottom && dz < 0.17 && q[0] < S[0] + 0.13;
      };
      const faces = obj.groups.body.filter((f) => f.every(([vi]) => inPatch(vi)));
      const map = new Map();
      const idx = (vi) => {
        if (map.has(vi)) return map.get(vi);
        const q = body.P[vi], nn = NB[vi];
        const pp = v3.add(q, v3.mul(nn, 0.028));
        const bottom = S[1] - 0.06 - (q[2] < S[2] ? 0.08 : 0.03) - 0.06 * Math.max(0, (q[0] - S[0]) / 0.1);
        const j = out.add(pp, nn, [pp[0] * 3, pp[2] * 3], WKIND.fur, [Math.min(0.98, q[1] - bottom, 0.17 - Math.abs(q[2] - S[2])), 0.15, 0], [...body.bi.subarray(vi * 4, vi * 4 + 4)], [...body.bw.subarray(vi * 4, vi * 4 + 4)], 0);
        map.set(vi, j);
        return j;
      };
      for (const f of faces) for (let k = 1; k + 1 < f.length; k++) out.tri.push(idx(f[0][0]), idx(f[k][0]), idx(f[k + 1][0]));
      out.curStyle = 0;
    }
    // ---- shin cords: two crossing spirals over the leggings, ankle to below the knee ----
    if (detail === 0) {
      for (const sd of ['L', 'R']) {
        const k0 = body.head[BONE_INDEX[`lowerleg01.${sd}`]], a0 = body.head[BONE_INDEX[`foot.${sd}`]];
        const legV = tightsV.filter((vi) => { const b = domBone(body, vi); return b.startsWith('lowerleg') && b.endsWith(sd); });
        for (const dirn of [1, -1]) {
          const pts = [];
          const turns = 3.2, n = 60;
          for (let k = 0; k <= n; k++) {
            const t = k / n;
            const c = v3.lerp(a0, k0, 0.06 + t * 0.78);
            const ang = dirn * t * turns * Math.PI * 2 + (sd === 'L' ? 0 : 1.3);
            // Radius of the leg at this height in this direction.
            let r = 0.04;
            for (const vi of legV) {
              const q = body.P[vi];
              if (Math.abs(q[1] - c[1]) > 0.02) continue;
              const qa = Math.atan2(q[0] - c[0], q[2] - c[2]);
              const da = Math.abs(Math.atan2(Math.sin(qa - ang), Math.cos(qa - ang)));
              if (da < 0.35) r = Math.max(r, Math.hypot(q[0] - c[0], q[2] - c[2]));
            }
            pts.push([c[0] + Math.sin(ang) * (r + 0.009), c[1], c[2] + Math.cos(ang) * (r + 0.009)]);
          }
          tube(out, pts, 0.0035, 4, KIND.cord, (q) => near(q));
        }
      }
    }
  }
  return out;
}

// ---------------- hair and beards (Part 2) ----------------
/** Hair styles (vertex style 1..6; the cap, style 0, is under every style). Card layers: unitcards.json order. */
export const HAIR_STYLES = ['braids', 'tied-back', 'loose', 'cord-tails', 'short', 'top-knot'];
export const BEARD_STYLES = ['short', 'full'];
/** Vertex style ids: 1..6 hair styles, BEARD_BASE + 1..2 beards, CARRY_STYLE the log bundle (shown while carrying). */
export const BEARD_BASE = 10;
export const CARRY_STYLE = 100;
/** Step 7c: props in the right hand (axe, club, digging stick), and the belt axe (hidden while the axe is in hand). */
export const PROP_STYLES = { axe: 101, club: 102, stick: 103, beltAxe: 104 };
/** Step 7f: accessories some Kin wear (per Kin: about 1 in 2 a pouch, 1 in 3 a necklace, 1 in 5 a fur shoulder piece). */
export const ACC_STYLES = { pouch: 105, necklace: 106, fur: 107 };

/**
 * Carrying (Part 4): logs on the right shoulder, steadied by the right hand. The pose of the right arm, in the rest
 * frame (the upper torso, spine01, unturned): a two-bone reach to a hand-hold at the front of the bundle.
 */
function carrySetup(body) {
  const H = (n) => body.head[BONE_INDEX[n]];
  const S = H('upperarm01.R'), E = H('lowerarm01.R'), W = H('wrist.R');
  const a = v3.len(v3.sub(E, S)), b = v3.len(v3.sub(W, E));
  const top = H('shoulder01.R');
  // The bundle lies front to back on the shoulder, a little in from its edge.
  const centre = [top[0] * 0.75, top[1] + 0.085, top[2] + 0.02];
  const T = [S[0] - 0.01, centre[1] + 0.02, centre[2] + 0.22];
  const pole = [S[0] - 0.3, S[1] - 0.15, S[2] + 0.15];
  const d = Math.min(a + b - 0.005, v3.len(v3.sub(T, S)));
  const axis = v3.norm(v3.sub(T, S));
  const cosA = (a * a + d * d - b * b) / (2 * a * d);
  const pp = v3.sub(pole, S);
  const side = v3.norm(v3.sub(pp, v3.mul(axis, v3.dot(pp, axis))));
  const En = v3.add(S, v3.add(v3.mul(axis, a * cosA), v3.mul(side, a * Math.sqrt(Math.max(0, 1 - cosA * cosA)))));
  const Tn = v3.add(S, v3.mul(axis, d));
  const qU = quat.fromTo(v3.norm(v3.sub(E, S)), v3.norm(v3.sub(En, S)));
  const qL = quat.fromTo(v3.norm(v3.sub(W, E)), v3.norm(v3.sub(Tn, En)));
  const rot = {}, pos = {};
  for (const n of ['upperarm01.R', 'upperarm02.R']) { rot[n] = qU; pos[n] = v3.add(S, quat.rotate(qU, v3.sub(H(n), S))); }
  for (const n of ['lowerarm01.R', 'lowerarm02.R', 'wrist.R']) { rot[n] = qL; pos[n] = v3.add(En, quat.rotate(qL, v3.sub(H(n), E))); }
  return { rot, pos, centre };
}

/** The clip with the right arm in the carry pose, following the upper torso of each frame. */
function carryClip(c, body, setup) {
  const sp = BONE_INDEX.spine01;
  const rest = body.head[sp];
  return {
    ...c,
    frames: c.frames.map((f) => {
      const rot = f.rot.slice(), pos = f.pos.slice();
      for (const [n, q] of Object.entries(setup.rot)) {
        const b = BONE_INDEX[n];
        rot[b] = quat.norm(quat.mul(f.rot[sp], q));
        pos[b] = v3.add(f.pos[sp], quat.rotate(f.rot[sp], v3.sub(setup.pos[n], rest)));
      }
      return { rot, pos };
    }),
  };
}

/**
 * Step 7c: the props held in the right hand, rigid with the wrist bone. The grip comes from the clips that use them:
 * the handle runs from the right hand towards the left (both hands on it), averaged over the frames where the hands
 * are close, in the wrist's rest frame; the head sits beyond the right hand. The digging stick's point goes on the
 * end that is lower while digging.
 */
function propPieces(B, clips, detail) {
  const out = new Piece();
  out.tips = {};
  const wr = BONE_INDEX['wrist.R'], wl = BONE_INDEX['wrist.L'];
  const W = B.head[wr];
  const handDir = v3.norm(v3.sub(B.handTip[1], W));
  const grip = v3.add(W, v3.mul(v3.sub(B.handTip[1], W), 0.5));
  const skin = () => ({ bi: [wr, 0, 0, 0], bw: [1, 0, 0, 0] });
  const perp = (ax, v) => v3.norm(v3.sub(v, v3.mul(ax, v3.dot(v, ax))));
  // A fist round a handle: the handle runs across the palm, out past the thumb (the head end) and the little finger.
  // At rest the palms face down, so the thumb side is forward. (The line between the hands is no guide: in the chop
  // mocap the hands grip side by side.)
  const thumb = perp(handDir, [0, 0, 1]);
  const sides = detail === 0 ? 7 : detail === 1 ? 5 : 4;
  {
    // Stone axe: a 0.6 m handle, the flint head beyond the right hand, edge out along the forearm line.
    const ax = v3.mul(thumb, -1);
    out.curStyle = PROP_STYLES.axe;
    const a = v3.add(grip, v3.mul(ax, 0.12)), h = v3.add(grip, v3.mul(ax, -0.48));
    out.tips.axe = v3.add(h, v3.mul(perp(ax, handDir), 0.1));
    tube(out, [0, 0.25, 0.5, 0.75, 1].map((t) => v3.lerp(a, h, t)), (k) => (k === 0 ? 0.014 : 0.017), sides, KIND.wood, skin);
    const edge = perp(ax, handDir);
    tube(out, [v3.sub(h, v3.mul(edge, 0.04)), h, v3.add(h, v3.mul(edge, 0.07)), v3.add(h, v3.mul(edge, 0.12))], (k) => [0.028, 0.038, 0.032, 0.006][k], sides, KIND.stone, skin);
    if (detail === 0) tube(out, [v3.add(h, v3.mul(ax, 0.03)), v3.add(h, v3.mul(ax, -0.03))], 0.024, 6, KIND.cord, skin);
  }
  {
    // Club: hardwood, 0.7 m, swelling to a knob beyond the right hand.
    const ax = v3.mul(thumb, -1);
    out.curStyle = PROP_STYLES.club;
    const a = v3.add(grip, v3.mul(ax, 0.16)), h = v3.add(grip, v3.mul(ax, -0.54));
    tube(out, [0, 0.2, 0.45, 0.7, 0.88, 1].map((t) => v3.lerp(a, h, t)), (k) => [0.018, 0.019, 0.024, 0.034, 0.045, 0.03][k], sides, KIND.wood, skin);
  }
  {
    // Digging stick: a 1.4 m pole, fire-hardened point on the lower end.
    // Held near the top, the fire-hardened point well out past the thumb (in the dig mocap the fists turn thumb-down).
    const ax = thumb;
    out.curStyle = PROP_STYLES.stick;
    const pt = 1;
    const a = v3.add(grip, v3.mul(ax, -0.45 * pt)), h = v3.add(grip, v3.mul(ax, 0.95 * pt));
    out.tips.stick = h;
    tube(out, [0, 0.3, 0.6, 0.9, 0.97, 1].map((t) => v3.lerp(a, h, t)), (k) => [0.017, 0.018, 0.018, 0.016, 0.009, 0.002][k], sides, KIND.wood, skin);
  }
  out.curStyle = 0;
  return out;
}

/** The log bundle: three logs and two bindings on the right shoulder, riding with the upper torso. */
function logBundle(setup, detail) {
  const out = new Piece();
  out.curStyle = CARRY_STYLE;
  const sp = BONE_INDEX.spine01;
  const skin = () => ({ bi: [sp, 0, 0, 0], bw: [1, 0, 0, 0] });
  const c = setup.centre;
  for (const [dx, dy, r, len, k] of [[-0.035, 0, 0.042, 1.2, 0], [0.04, 0.005, 0.038, 1.05, 1], [0.002, 0.065, 0.036, 1.15, 2]]) {
    const pts = [-0.5, -0.25, 0, 0.25, 0.5].map((t) => [c[0] + dx, c[1] + dy + Math.sin(t * 5 + k) * 0.004, c[2] - 0.15 + t * len]);
    tube(out, pts, (j) => r * (1 - 0.06 * Math.abs(j - 2)), detail === 0 ? 9 : 6, KIND.logs, skin, () => [k, 0, 0]);
  }
  if (detail < 2) for (const z of [-0.2, 0.25]) {
    const ring = Array.from({ length: 13 }, (_, k) => {
      const a = (k / 12) * Math.PI * 2;
      return [c[0] + Math.sin(a) * 0.085, c[1] + 0.025 + Math.cos(a) * 0.07, c[2] - 0.15 + z];
    });
    tube(out, ring, 0.006, 4, KIND.cord, skin);
  }
  return out;
}
const CARD = { straight: 0, braid: 1, wavy: 2, tangled: 3 };

/**
 * The hair and beards of one body: a cap (the scalp, lifted off the head and textured with straight hair running
 * down from the crown) under every style, then per style its strand cards: locks that start on the cap and hang
 * round the head, neck and shoulders (each card's path is pushed out of the body), tied with cord where the style
 * has ties. Rigid on the head at the root, blending onto the upper back further down; tips sway (spring) at close
 * range. Beards (men): a lifted jaw cap, and chin cards for the full beard.
 * ex: [card layer, 1 on caps (drawn opaque), 0]. detail 0..2 thins the cards and the cap.
 */
function hairPieces(src, body, L, detail, man) {
  const { obj } = src;
  const out = new Piece();
  const P = body.P;
  const headB = BONE_INDEX.head, upperB = BONE_INDEX.spine01, neckB = BONE_INDEX.neck02;
  const crown = body.headTail;
  const eyesY = L.eyes[1];
  const C = [0, (eyesY + crown[1]) / 2 + 0.005, L.head[2] + 0.015]; // middle of the skull
  const faces = obj.groups.body;
  const NB = vertexNormals(P, faces);
  // Points of the body (and its outfit) near a height, for pushing locks out of the head, neck and shoulders.
  const upper = [...new Set(faces.flatMap((f) => f.map(([vi]) => vi)))].filter((vi) => P[vi][1] > L.belt + 0.1);
  const axisZ = (y) => C[2] + (L.neck[2] - C[2]) * smooth(C[1], L.neck[1] - 0.05, y);
  const surfaceR = (y, ang) => {
    let r = 0;
    const cz = axisZ(y);
    for (const vi of upper) {
      const q = P[vi];
      if (Math.abs(q[1] - y) > 0.018) continue;
      const a = Math.atan2(q[0], q[2] - cz);
      const da = Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang)));
      if (da < 0.22) r = Math.max(r, Math.hypot(q[0], q[2] - cz));
    }
    return r;
  };
  const headSkin = (y) => {
    // Head at the root; further down the lock follows the neck and then the upper back.
    const t = smooth(L.head[1] + 0.02, L.neck[1] - 0.12, y);
    const tn = smooth(L.head[1] + 0.05, L.head[1] - 0.04, y) * (1 - t);
    const w = [1 - t - tn, tn, t];
    return { bi: [headB, neckB, upperB, 0], bw: [w[0], w[1], w[2], 0] };
  };
  // ---- the cap: scalp faces above the hairline (high at the forehead, down to the nape at the back)
  const hairline = (q) => {
    const ang = Math.abs(Math.atan2(q[0], q[2] - C[2]));
    return eyesY + 0.06 - (eyesY + 0.06 - (L.head[1] + 0.005)) * smooth(0.7, 2.5, ang);
  };
  // Edge field (metres inside the hairline; the ears are cut out): faces go a little past it, the shader cuts at 0.
  const scalpEdge = (q) => {
    const ear = Math.max(0.075 - Math.abs(q[0]), q[1] - (eyesY + 0.03), q[2] - (C[2] + 0.02), C[2] - 0.05 - q[2]);
    return Math.min(q[1] - hairline(q), ear);
  };
  const isScalp = (vi) => domBone(body, vi) === 'head' && scalpEdge(P[vi]) > -0.02;
  /** ex.z for caps: 0.5 + edge field (so 0 still means "a card, no edge"). */
  const edgeZ = (s) => 0.5 + Math.max(-0.3, Math.min(0.3, s));
  const lift = [0.007, 0.009, 0.013][detail];
  const capFaces = faces.filter((f) => f.every(([vi]) => isScalp(vi)));
  const cap = facesToPiece(capFaces, P, NB, obj.vt, body, (vi) => ({ kind: KIND.hair, offset: lift, ex: [CARD.straight, 1, edgeZ(scalpEdge(P[vi]))], ...headSkin(P[vi][1]) }));
  // Cap uv: around the head (u) and from the crown down (v), so strands run down from the crown.
  for (let i = 0; i < cap.count; i++) {
    const q = cap.pos.slice(i * 3, i * 3 + 3);
    const ang = Math.atan2(q[0], q[2] - C[2]);
    cap.uv[i * 2] = 0.35 + 0.3 * (((ang / (2 * Math.PI)) * 7 + 70) % 1);
    cap.uv[i * 2 + 1] = 0.05 + Math.min(0.9, Math.hypot(q[0], q[2] - (C[2] - 0.02), (q[1] - crown[1]) * 1.2) * 2.2);
  }
  out.append(simplifyPiece(cap, [900, 300, 90][detail]));
  // ---- locks
  const lock = (style, ang, y0, length, width, layer, opts = {}) => {
    out.curStyle = style;
    const n = Math.max(3, Math.round([10, 6, 3][detail] * Math.min(1, length / 0.25 + 0.3)));
    const pts = [], sides = [], nrms = [];
    let r = Math.max(surfaceR(y0, ang), 0.05) + lift;
    let a = ang;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const y = y0 - length * t + (opts.lift ?? 0) * t * (1 - t);
      a = ang + (opts.swing ?? 0) * t;
      const sr = surfaceR(y, a);
      r = Math.max(r * (opts.hug ? 0.97 : 1), sr + 0.012 + 0.01 * t) + (opts.flare ?? 0) * t / n;
      const cz = axisZ(y);
      const wave = opts.wave ? Math.sin(t * 9 + ang * 3) * opts.wave : 0;
      const out_ = [Math.sin(a), 0, Math.cos(a)];
      const across = [Math.cos(a), 0, -Math.sin(a)];
      pts.push([Math.sin(a) * r + across[0] * wave, y, cz + Math.cos(a) * r + across[2] * wave]);
      const w = width * (1 - 0.55 * t * t) * (opts.taper === false ? 1.6 - 0.6 * (1 - t) : 1);
      sides.push(v3.mul(across, w / 2));
      nrms.push(out_);
    }
    strip(out, pts, sides, nrms, KIND.hair, (q) => headSkin(q[1]), (k) => (k / n) ** 1.5, () => [layer, 0, 0]);
    out.curStyle = 0;
    return pts;
  };
  const cordWrap = (style, pts, at, r) => {
    out.curStyle = style;
    const k = Math.min(pts.length - 2, Math.max(0, Math.round(at * (pts.length - 1))));
    const a = pts[k], b = v3.lerp(pts[k], pts[k + 1], 0.6);
    // Step 7f: a real wrap at the closest levels, a spiral of thin cord, three turns over a snug base.
    tube(out, [v3.add(a, [0, 0.008, 0]), v3.add(b, [0, -0.008, 0])], r * (detail === 0 ? 0.82 : 1), detail === 0 ? 6 : 4, KIND.cord, (q) => headSkin(q[1]));
    if (detail === 0) {
      const ax = v3.norm(v3.sub(b, a));
      const u = v3.norm(v3.cross(ax, Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), w = v3.cross(ax, u);
      const n = 36, len = v3.len(v3.sub(b, a)) + 0.012;
      const spiral = Array.from({ length: n + 1 }, (_, j) => {
        const t = j / n, ang = t * Math.PI * 2 * 3;
        return v3.add(v3.add(a, v3.mul(ax, -0.006 + t * len)), v3.add(v3.mul(u, Math.cos(ang) * r * 0.95), v3.mul(w, Math.sin(ang) * r * 0.95)));
      });
      tube(out, spiral, 0.0028, 4, KIND.cord, (q) => headSkin(q[1]));
    }
    out.curStyle = 0;
  };
  const S = (name) => HAIR_STYLES.indexOf(name) + 1;
  const thin = [1, 3, 4][detail]; // (step 7f: the middle level keeps 7e's card count; the denser hair is the closest level's)
  // 1 braids: two braids from behind the ears down the back of the shoulders, cord at the ends.
  for (const sd of [-1, 1]) {
    const pts = lock(S('braids'), sd * 2.0, eyesY + 0.01, 0.42, 0.068, CARD.braid, { swing: sd * 0.25, taper: false });
    cordWrap(S('braids'), pts, 0.82, 0.021);
    // Step 7f: the hair swept back into each braid from the temple, so the braid grows out of the hair.
    for (let j = 0; j < 3; j += Math.min(thin, 3)) lock(S('braids'), sd * (1.45 + j * 0.3), eyesY + 0.06, 0.1, 0.06, CARD.straight, { hug: true });
  }
  // 2 tied back: one tail from the back of the head, tied at the nape.
  {
    const pts = lock(S('tied-back'), Math.PI, C[1] - 0.03, 0.34, 0.075, CARD.straight, {});
    cordWrap(S('tied-back'), pts, 0.18, 0.02);
    for (let k = 0; k < 10; k += thin) lock(S('tied-back'), Math.PI + (k - 4.5) * 0.22, C[1] + 0.02, 0.06, 0.05, CARD.straight, { hug: true });
  }
  // 3 loose, shoulder length: cards all round the back and sides, two framing the face.
  for (let k = 0; k < 24; k += thin) {
    const a = Math.PI + (k - 11.5) * 0.16;
    lock(S('loose'), a, C[1] + 0.03 - Math.abs(k - 11.5) * 0.0027, 0.3 - Math.abs(k - 11.5) * 0.0053, 0.075, k % 2 ? CARD.wavy : CARD.straight, { wave: 0.006 });
  }
  for (const sd of [-1, 1]) lock(S('loose'), sd * 1.05, eyesY + 0.05, 0.22, 0.06, CARD.straight, { wave: 0.004 });
  // 4 cord-wrapped tails: two tails behind the ears, wrapped twice each.
  for (const sd of [-1, 1]) {
    const pts = lock(S('cord-tails'), sd * 2.45, eyesY + 0.02, 0.36, 0.055, CARD.straight, { swing: sd * 0.12 });
    cordWrap(S('cord-tails'), pts, 0.15, 0.017);
    cordWrap(S('cord-tails'), pts, 0.55, 0.014);
  }
  // 5 short: short tufts over the crown and sides (tangled lock).
  for (let k = 0; k < 20; k += thin) {
    const a = (k / 20) * Math.PI * 2;
    lock(S('short'), a, crown[1] - 0.01 - (Math.abs(Math.cos(a)) < 0.5 ? 0.03 : 0), 0.07, 0.07, CARD.tangled, { hug: true });
  }
  // 6 top knot: hair gathered to a knot on the crown, tied with cord.
  {
    out.curStyle = S('top-knot');
    const top = v3.add(crown, [0, -0.005, -0.03]);
    const knot = [0, 0.25, 0.5, 0.75, 1].map((t) => v3.add(top, [0, t * 0.07, -t * 0.015]));
    tube(out, knot, (k) => [0.03, 0.042, 0.04, 0.028, 0.008][k], detail === 0 ? 10 : 6, KIND.hair, () => ({ bi: [headB, 0, 0, 0], bw: [1, 0, 0, 0] }), () => [CARD.straight, 1, 0]);
    tube(out, [v3.add(top, [0, 0.008, 0]), v3.add(top, [0, 0.022, -0.004])], 0.033, detail === 0 ? 8 : 5, KIND.cord, () => ({ bi: [headB, 0, 0, 0], bw: [1, 0, 0, 0] }));
    out.curStyle = 0;
  }
  // ---- beards (men): style 1 short (a close cap), 2 full (a thicker cap and chin cards)
  if (man) {
    const lipY = eyesY - 0.075;
    const jawEdge = (q) => Math.min(
      q[2] - (C[2] - 0.01),
      eyesY - 0.04 + Math.abs(q[0]) * 0.25 - q[1],
      q[1] - (L.head[1] - 0.045),
      Math.max(Math.abs(q[0]) - 0.03, Math.abs(q[1] - lipY) - 0.015),
      0.07 - Math.abs(q[0]),
    );
    const isJaw = (vi) => domBone(body, vi) === 'head' && jawEdge(P[vi]) > -0.015;
    const jaw = faces.filter((f) => f.every(([vi]) => isJaw(vi)));
    for (const [style, off] of [[BEARD_BASE + 1, 0.003], [BEARD_BASE + 2, 0.009]]) {
      out.curStyle = style;
      const bc = facesToPiece(jaw, P, NB, obj.vt, body, (vi) => ({ kind: KIND.beard, offset: off + lift * 0.3, ex: [CARD.tangled, 1, edgeZ(jawEdge(P[vi]))], bi: [headB, 0, 0, 0], bw: [1, 0, 0, 0] }));
      for (let i = 0; i < bc.count; i++) {
        bc.uv[i * 2] = 0.3 + bc.pos[i * 3] * 4;
        bc.uv[i * 2 + 1] = 0.3 + (eyesY - bc.pos[i * 3 + 1]) * 5;
      }
      bc.curStyle = style;
      for (let i = 0; i < bc.count; i++) bc.style[i] = style;
      out.append(simplifyPiece(bc, [300, 110, 40][detail]));
    }
    out.curStyle = BEARD_BASE + 2;
    if (detail < 2) {
      for (let k = 0; k < 5; k++) {
        const x = (k - 2) * 0.018;
        const chin = jaw.flatMap((f) => f.map(([vi]) => P[vi])).reduce((best, q) => (Math.abs(q[0] - x) < 0.012 && q[1] < best[1] ? q : best), [x, 9, 0]);
        const p0 = v3.add(chin, [0, 0.015, 0.012]);
        const pts = [0, 0.5, 1].map((t) => v3.add(p0, [0, -0.06 * t, 0.012 * t]));
        const sides = pts.map((_, j) => [0.012 * (1 - j * 0.3), 0, 0]);
        strip(out, pts, sides, pts.map(() => [0, 0, 1]), KIND.beard, () => ({ bi: [headB, 0, 0, 0], bw: [1, 0, 0, 0] }), (j) => j / 2, () => [CARD.tangled, 0, 0]);
      }
    }
    out.curStyle = 0;
  }
  return out;
}

/** Simplifies a piece to about `targetTris` triangles (attribute- and seam-aware); returns a new piece. */
export function simplifyPiece(piece, targetTris, lockKinds = null) {
  const n = piece.count;
  const pos = new Float32Array(piece.pos);
  const attr = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) {
    attr.set([piece.nrm[i * 3], piece.nrm[i * 3 + 1], piece.nrm[i * 3 + 2], piece.uv[i * 2], piece.uv[i * 2 + 1], piece.kind[i], piece.ex[i * 3 + 1], piece.ex[i * 3 + 2]], i * 8);
  }
  const lock = lockKinds ? new Uint8Array(n).map((_, i) => (lockKinds.has(piece.kind[i]) ? 1 : 0)) : null;
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(piece.tri), pos, 3, attr, 8, [0.5, 0.5, 0.5, 0.2, 0.2, 10, 1, 20], lock, Math.min(piece.tri.length, targetTris * 3), 0.05, ['Regularize']);
  // Compact.
  const out = new Piece();
  const map = new Map();
  for (const i of idx) {
    let j = map.get(i);
    if (j === undefined) {
      out.curStyle = piece.style[i];
      j = out.add(piece.pos.slice(i * 3, i * 3 + 3), piece.nrm.slice(i * 3, i * 3 + 3), piece.uv.slice(i * 2, i * 2 + 2), piece.kind[i], piece.ex.slice(i * 3, i * 3 + 3), piece.bi.slice(i * 4, i * 4 + 4), piece.bw.slice(i * 4, i * 4 + 4), piece.spring[i]);
      map.set(i, j);
    }
    out.tri.push(j);
  }
  return out;
}

// ---------------- motion ----------------
/** Game bone -> BVH joint (the CMU skeleton as named in this conversion). */
const BVH_OF = {
  root: 'Hips', spine05: 'LowerBack', spine04: 'LowerBack', spine03: 'Spine', spine02: 'Spine', spine01: 'Spine1',
  neck01: 'Neck', neck02: 'Neck', neck03: 'Neck1', head: 'Head',
  ...Object.fromEntries(['L', 'R'].flatMap((s) => {
    const S = s === 'L' ? 'Left' : 'Right';
    return [
      [`clavicle.${s}`, `${S}Shoulder`], [`shoulder01.${s}`, `${S}Shoulder`], [`upperarm01.${s}`, `${S}Arm`], [`upperarm02.${s}`, `${S}Arm`],
      [`lowerarm01.${s}`, `${S}ForeArm`], [`lowerarm02.${s}`, `${S}ForeArm`], [`wrist.${s}`, `${S}FingerBase`],
      [`pelvis.${s}`, `${s}HipJoint`], [`upperleg01.${s}`, `${S}UpLeg`], [`upperleg02.${s}`, `${S}UpLeg`],
      [`lowerleg01.${s}`, `${S}Leg`], [`lowerleg02.${s}`, `${S}Leg`], [`foot.${s}`, `${S}Foot`], [`toe.${s}`, `${S}ToeBase`],
    ];
  })),
};

// Hero concept v2: 100STYLE (CC BY 4.0, Mason, Starke and Komura 2022) joint names. One performer, 60 fps, cm, rest = T-pose.
const STYLE_OF = {
  root: 'Hips', spine05: 'Chest', spine04: 'Chest', spine03: 'Chest2', spine02: 'Chest3', spine01: 'Chest4',
  neck01: 'Neck', neck02: 'Neck', neck03: 'Neck', head: 'Head',
  ...Object.fromEntries(['L', 'R'].flatMap((s) => {
    const S = s === 'L' ? 'Left' : 'Right';
    return [
      [`clavicle.${s}`, `${S}Collar`], [`shoulder01.${s}`, `${S}Collar`], [`upperarm01.${s}`, `${S}Shoulder`], [`upperarm02.${s}`, `${S}Shoulder`],
      [`lowerarm01.${s}`, `${S}Elbow`], [`lowerarm02.${s}`, `${S}Elbow`], [`wrist.${s}`, `${S}Wrist`],
      [`upperleg01.${s}`, `${S}Hip`], [`upperleg02.${s}`, `${S}Hip`],
      [`lowerleg01.${s}`, `${S}Knee`], [`lowerleg02.${s}`, `${S}Knee`], [`foot.${s}`, `${S}Ankle`], [`toe.${s}`, `${S}Toe`],
    ];
  })),
};
const S100 = '/home/user/s100/100STYLE';
const STYLE_CLIPS = {
  'idle-a': { name: 'idle-a', dir: `${S100}/Neutral`, file: 'Neutral_ID', kind: 'loop', period: [3.5, 5], from: 8, to: 26, style: true },
  walk: { name: 'walk', dir: `${S100}/Neutral`, file: 'Neutral_FW', kind: 'loop', period: [0.9, 1.5], from: 8.4, to: 11.2, gait: true, style: true },
  run: { name: 'run', dir: `${S100}/Neutral`, file: 'Neutral_FR', kind: 'loop', period: [0.55, 0.9], from: 7.6, to: 9.4, gait: true, style: true },
};

/**
 * The clips. kind: loop (a whole number of gait or idle cycles), once (start, stop, turn). period: the search range
 * for a loop's length, seconds (one full gait cycle = two steps). from / to: where to look, seconds into the file.
 */
export const CLIPS = [
  { name: 'idle-a', file: '77_02', kind: 'loop', period: [3.5, 5], from: 1, to: 7.5 },
  // (Step 7b2: 111_28 had the arms folded across the chest, and blends into and out of it read as chicken wings.)
  { name: 'idle-b', file: '82_08', kind: 'loop', period: [3.5, 5], from: 0.5, to: 7 },
  { name: 'idle-c', file: '113_21', kind: 'loop', period: [3.5, 5], from: 1, to: 11 },
  // Step 7b2: the idle stroll and the task jog come from one subject (35), so the styles match; both are even (each
  // stance's own speed within 5 % of the other's). The 7b walk (08_05) was a long striding walk.
  { name: 'walk', file: '35_01', kind: 'loop', period: [0.9, 1.5], from: 0.4, to: 2.9, gait: true },
  { name: 'run', file: '35_18', kind: 'loop', period: [0.55, 0.9], from: 0.15, to: 1.4, gait: true },
  { name: 'walk-up', file: '74_18', kind: 'loop', period: [0.9, 1.6], from: 0.8, to: 3.8, gait: true },
  // (Start and stop windows cut from 131_01 "start walk stop" were squats and arm waving, not a start or a stop: the
  // game blends idle into the walk cycle and back instead.)
  { name: 'turn-left', file: '69_16', kind: 'turn', len: 1.6 },
  // Step 7b2, talking: speakers gesture (two takes and one mirrored), listeners stand and shift (three takes).
  { name: 'talk-a', file: '18_08', kind: 'loop', period: [3.5, 5], from: 9.5, to: 14.8 },
  { name: 'talk-b', file: '19_08', kind: 'loop', period: [3.5, 5], from: 11, to: 16.8 },
  { name: 'listen-a', file: '18_08', kind: 'loop', period: [3.5, 5], from: 1.5, to: 9.5 },
  { name: 'listen-b', file: '140_06', kind: 'loop', period: [3.5, 5], from: 10, to: 18 },
  { name: 'listen-c', file: '137_28', kind: 'loop', period: [3.5, 5], from: 17.5, to: 23.5 },
  // ---- Step 7c. Work (mocap): chop (two-handed overhead swings), pick up and put down (bend, lift / lower), hammer
  // (bent over, low strokes), lift (bend and raise to the chest), tie a lashing (hands busy at the chest), dig.
  { name: 'chop', file: '80_71', kind: 'loop', period: [0.9, 1.3], from: 1.0, to: 8.2, prop: 'axe' },
  { name: 'pick-up', file: '26_10', kind: 'once', from: 0.9, to: 3.6 },
  { name: 'put-down', file: '26_09', kind: 'once', from: 0.8, to: 3.4 },
  { name: 'hammer', file: '62_10', kind: 'loop', period: [0.6, 1.6], from: 2.4, to: 15.0, prop: 'axe' },
  { name: 'lift', file: '111_17', kind: 'once', from: 0.5, to: 3.0 },
  { name: 'tie', file: '62_21', kind: 'loop', period: [2.0, 4.0], from: 4.0, to: 26.0 },
  { name: 'dig', file: '79_04', kind: 'loop', period: [1.2, 2.2], from: 1.2, to: 7.0, prop: 'stick' },
  // Worship: kneel on one knee (mocap), pray (the held kneel with code: hands together at the chest, head bowed, a
  // slow sway), rise (mocap).
  { name: 'kneel', file: '23_03', kind: 'once', from: 0.3, to: 1.6 },
  { name: 'pray', file: '23_03', kind: 'loop', period: [2.4, 2.8], from: 1.5, to: 4.3, post: 'pray' },
  { name: 'rise', file: '23_03', kind: 'once', from: 4.2, to: 5.6 },
  // Campfire dance: three windows of a bent-knee stamping dance (mocap).
  { name: 'dance-a', file: '94_01', kind: 'loop', period: [1.6, 3.4], from: 0.5, to: 12 },
  { name: 'dance-b', file: '94_02', kind: 'loop', period: [1.6, 3.4], from: 0.5, to: 10 },
  { name: 'dance-c', file: '94_05', kind: 'loop', period: [1.6, 3.4], from: 26, to: 40 },
  // Social: wave and celebrate (mocap); point (code over a standing frame: 13_27 was an arm raise, not a point).
  { name: 'point', file: '77_02', kind: 'once', from: 1.0, to: 2.7, post: 'point' },
  { name: 'wave', file: '111_37', kind: 'once', from: 0.0, to: 2.6 },
  { name: 'celebrate', file: '79_69', kind: 'once', from: 0.8, to: 4.4 },
  // Fight (mocap, a sword-play take with a club in the hand): the ready stance, two swings, a high block. Flinches
  // are code over a standing frame.
  { name: 'club-ready', file: '02_08', kind: 'loop', period: [1.0, 1.5], from: 10.8, to: 12.4, prop: 'club' },
  { name: 'club-swing-a', file: '02_07', kind: 'once', from: 0.0, to: 1.9, prop: 'club' },
  { name: 'club-swing-b', file: '02_08', kind: 'once', from: 6.6, to: 8.25, prop: 'club' },
  { name: 'block', file: '02_08', kind: 'once', from: 1.6, to: 3.0, prop: 'club' },
  { name: 'flinch-front', file: '77_02', kind: 'once', from: 1.0, to: 1.8, post: 'flinchFront' },
  { name: 'flinch-back', file: '77_02', kind: 'once', from: 1.0, to: 1.8, post: 'flinchBack' },
  // Flee: the jog with the arms up (code; the renderer turns the head to look back).
  { name: 'panic-run', file: '35_18', kind: 'loop', period: [0.55, 0.9], from: 0.15, to: 1.4, gait: true, post: 'panic' },
  // Falls: knocked down backwards (mocap) and forwards (code), getting up from each (mocap), two deaths (mocap and
  // code). These start or end where the body lies: the root keeps its travel from the first (falls) or to the last
  // (get-ups) frame. The ragdoll (renderer) is not a clip.
  { name: 'knock-back', file: '90_18', kind: 'once', from: 0.5, to: 1.7, anchor: 'start' },
  { name: 'knock-front', file: '77_02', kind: 'once', from: 1.0, to: 2.4, anchor: 'start', post: 'knockFront' },
  { name: 'get-up-front', file: '140_01', kind: 'once', from: 1.2, to: 5.2, anchor: 'end', faceAt: 'end' },
  { name: 'get-up-back', file: '140_08', kind: 'once', from: 1.8, to: 5.6, anchor: 'end', faceAt: 'end' },
  { name: 'die-a', file: '90_18', kind: 'once', from: 0.5, to: 2.6, anchor: 'start' },
  { name: 'die-b', file: '77_02', kind: 'once', from: 1.0, to: 3.0, anchor: 'start', post: 'crumple' },
  // Water: wading (code over the walk: knees lifted, arms out) and drowning (code: a struggle, 1 s loop).
  { name: 'wade', file: '35_01', kind: 'loop', period: [0.9, 1.5], from: 0.4, to: 2.9, gait: true, post: 'wade' },
  { name: 'drown', file: '77_02', kind: 'loop', period: [1.0, 1.0], from: 1.0, to: 5.0, post: 'drown', noGround: true },
];
export const FPS = 60;
const LAYERS = makeLayers(BONES, BONE_INDEX);
/** The clips that get a log-carrying copy (step 7c's work, fights and falls have none). */
const CARRY_CLIPS = new Set(['idle-a', 'idle-b', 'idle-c', 'walk', 'run', 'walk-up', 'turn-left', 'talk-a', 'talk-b', 'listen-a', 'listen-b', 'listen-c', 'turn-right', 'talk-c']);
export const bvhFile = (clip) => `${clip.dir ?? CMU}/${clip.file}.bvh`;

/**
 * Matching bone pairs for the retarget check and test: [game bone, game bone (or 'hand'), BVH joint, BVH joint]. A
 * pair compares the world direction from the first to the second (for 'hand': the wrist to the middle knuckle).
 */
export const segmentPairs = [
  ['root', 'spine01', 'Hips', 'Spine1'],
  ['neck01', 'head', 'Neck', 'Head'],
  ...['L', 'R'].flatMap((s) => {
    const S = s === 'L' ? 'Left' : 'Right';
    return [
      [`clavicle.${s}`, `upperarm01.${s}`, `${S}Shoulder`, `${S}Arm`],
      [`upperarm01.${s}`, `lowerarm01.${s}`, `${S}Arm`, `${S}ForeArm`],
      [`lowerarm01.${s}`, `wrist.${s}`, `${S}ForeArm`, `${S}Hand`],
      [`wrist.${s}`, 'hand', `${S}Hand`, `${S}HandIndex1`],
      [`upperleg01.${s}`, `lowerleg01.${s}`, `${S}UpLeg`, `${S}Leg`],
      [`lowerleg01.${s}`, `foot.${s}`, `${S}Leg`, `${S}Foot`],
      [`foot.${s}`, `toe.${s}`, `${S}Foot`, `${S}ToeBase`],
    ];
  }),
];

/**
 * The source pose behind baked frame k, as it would stand in our clip: BVH joint world positions (metres, the clip's
 * yaw, turned about y so the hips face as ours do), for comparing directions.
 */
export function sourceJoints(bvh, map, baked, k) {
  const { t0, n, yaw, k0 } = baked.window;
  const t = t0 + (baked.loop ? (baked.window.warp ? baked.window.warp[(k + k0) % n] : (k + k0) % n) : k) / FPS;
  const f = Math.min(bvh.frames.length - 1, Math.max(1, Math.round(1 + t / bvh.frameTime)));
  const P = bvhPose(bvh, f);
  const yq = quat.axisAngle([0, 1, 0], yaw);
  const srcRoot = quat.mul(yq, quat.mul(P.rot[map.hips], map.tInv[map.hips]));
  const turn = quat.axisAngle([0, 1, 0], quat.yaw(baked.frames[k].rot[0]) - quat.yaw(srcRoot));
  const q = quat.mul(turn, yq);
  return { pos: P.pos.map((p) => quat.rotate(q, v3.mul(p, map.scale))) };
}

/** Retargets one BVH frame (any fractional frame, nearest) onto a body: world rotations and positions of the 38 bones. */
function retargetFrame(bvh, frame, map, body, scale, yaw) {
  const P = bvhPose(bvh, frame);
  const rot = [];
  const pos = [];
  const yq = quat.axisAngle([0, 1, 0], yaw);
  for (let b = 0; b < BONES.length; b++) {
    const j = map.joint[b];
    const parent = BONES[b][1] === null ? -1 : BONE_INDEX[BONES[b][1]];
    // Bones without a BVH joint copy their parent's (already turned) rotation.
    const q = j >= 0 ? quat.mul(yq, quat.mul(quat.mul(P.rot[j], map.tInv[j]), map.A[b])) : parent >= 0 ? rot[parent] : yq;
    rot[b] = quat.norm(q);
    if (parent < 0) {
      const h = P.pos[map.hips];
      pos[b] = quat.rotate(yq, [h[0] * scale, h[1] * scale, h[2] * scale]);
    } else pos[b] = v3.add(pos[parent], quat.rotate(rot[parent], v3.sub(body.head[b], body.head[parent])));
  }
  return { rot, pos };
}

/** The per-body mapping: BVH joint per bone, inverse T-pose rotations, and A_b (rest direction onto the T-pose bone). */
export function makeMap(bvh, body) {
  const T = bvhPose(bvh, 0);
  const J = (n) => bvh.joints.findIndex((x) => x.name === n);
  const firstChildFar = (j) => {
    // The bone's direction: towards the first descendant (along first children) that is not at the same place.
    let c = j;
    for (let k = 0; k < 6; k++) {
      const kids = bvh.joints.map((x, i) => (x.parent === c ? i : -1)).filter((i) => i >= 0);
      if (!kids.length) return null;
      c = kids[0];
      if (v3.len(v3.sub(T.pos[c], T.pos[j])) > 0.2) return v3.norm(v3.sub(T.pos[c], T.pos[j]));
    }
    return null;
  };
  // The pelvis bones are rigid with the hips (the BVH hip joints point a different way from MakeHuman's pelvis
  // bones, which turned the skin round the hips by ~50 degrees): they take the root's turn.
  const OF = bvh.joints.some((x) => x.name === 'Chest4') ? STYLE_OF : BVH_OF;
  const joint = BONES.map(([n]) => (OF[n] && !n.startsWith('pelvis') ? J(OF[n]) : -1));
  const tInv = T.rot.map((q) => quat.inv(q));
  const A = [];
  BONES.forEach(([n, parentName], b) => {
    const j = joint[b];
    const parentA = parentName ? A[BONE_INDEX[parentName]] : quat.id();
    // The spine, neck and head take the BVH's turns as they are (no shape matching): the subject's T-pose spine
    // curve differs from MakeHuman's by 10-30 degrees a bone, which bent the body backwards and the head up.
    // (Step 7b2: the neck now matches the source's direction like the limbs; only the head keeps the plain turns, and its
    // average tilt is taken out in bakeClip.)
    // Step 7b2: the clavicles too. The CMU shoulder segment runs from the neck's base out and ~22 degrees up, and
    // matching MakeHuman's clavicle to it shrugged every Kin's shoulders 9 cm up (a large part of the chicken-wing
    // look): they keep the rest shape and take the source's shoulder motion only.
    if (j < 0 || n === 'root' || /^(spine|head|clavicle|shoulder01)/.test(n)) { A[b] = quat.id(); return; }
    // Rest direction of the game bone: to its MakeHuman tail (or the next game bone).
    const child = BONES.findIndex(([c, p]) => p === n && !IS_EXTRA(c));
    // The hand (no child bone): towards the middle knuckle, so it points along the source's hand (step 7b2; it was up to
    // 54 degrees off, bent back at the wrist).
    const restDir = child >= 0 ? v3.norm(v3.sub(body.head[child], body.head[b])) : n.startsWith('wrist') ? v3.norm(v3.sub(body.handTip[n.endsWith('L') ? 0 : 1], body.head[b])) : null;
    const tDir = firstChildFar(j);
    // End bones (wrist, toe, head) have no direction to match: they keep their parent's alignment, so they stay
    // in line with it instead of bending by the parent's rest-to-T turn.
    A[b] = !restDir || !tDir ? parentA : quat.fromTo(restDir, tDir);
  });
  const hips = J('Hips');
  const legLen = T.pos[hips][1] - T.pos[J(OF['foot.L'])][1];
  const restLeg = body.head[BONE_INDEX['upperleg01.L']][1] - body.head[BONE_INDEX['foot.L']][1];
  return { joint, tInv, A, hips, scale: restLeg / legLen };
}

/** Pose distance for loop matching: bone positions relative to the root, plus their velocities. */
function poseFeature(fr, prev) {
  const r = fr.pos[0];
  const out = [];
  for (let b = 1; b < BONES.length; b++) out.push(...v3.sub(fr.pos[b], r));
  if (prev) for (let b = 1; b < BONES.length; b++) out.push(...v3.mul(v3.sub(v3.sub(fr.pos[b], r), v3.sub(prev.pos[b], prev.pos[0])), 0.3));
  return out;
}
const dist2 = (a, b) => a.reduce((s, x, k) => s + (x - b[k]) ** 2, 0);

/**
 * Cuts, cleans and bakes one clip for one body. Returns { frames: [{rot, pos}], speed (m/s, gait loops),
 * contacts: [[L, R] per frame], loop }.
 */
export function bakeClip(clip, body, cache, fixed = null) {
  const bvh = cache[clip.file] ??= (() => {
    const b = readBvh(bvhFile(clip));
    // 100STYLE has no T-pose frame: the rest (all channels zero) is one, so put it in front as frame 0.
    if (clip.style) b.frames.unshift(b.frames[0].map(() => 0));
    return b;
  })();
  const map = makeMap(bvh, body);
  const step = 1 / FPS / bvh.frameTime; // source frames per output frame
  const at = (t) => Math.min(bvh.frames.length - 1, Math.max(1, Math.round(1 + t / bvh.frameTime)));
  const sample = (t, yaw = 0) => retargetFrame(bvh, at(t), map, body, map.scale, yaw);
  const hipsXZ = (t) => {
    const h = bvhPose(bvh, at(t)).pos[map.hips];
    return [h[0] * map.scale, h[2] * map.scale];
  };
  const facing = (t) => quat.yaw(bvhPose(bvh, at(t)).rot[map.hips]);
  const dur = (bvh.frames.length - 1) * bvh.frameTime;
  let t0, n, yaw;
  // Bodies after the first reuse the first body's window (same frame count and phase for every body: the manifest's
  // rows are shared).
  if (fixed) ({ t0, n, yaw } = fixed);
  else if (clip.kind === 'once') {
    // Step 7c: an explicit window, facing +z at its start (or its end: the get-ups end standing).
    t0 = clip.from;
    n = Math.round((Math.min(clip.to, dur) - clip.from) * FPS);
    yaw = -facing(clip.faceAt === 'end' ? t0 + n / FPS : t0);
  } else if (clip.kind === 'loop') {
    // Best loop: start s and length P (whole output frames) with the closest pose and velocity at both ends.
    let best = { d: Infinity };
    const from = clip.from, to = Math.min(clip.to, dur);
    for (let P = Math.round(clip.period[0] * FPS); P <= Math.round(clip.period[1] * FPS); P++) {
      for (let s = from; s + P / FPS <= to; s += 1 / FPS) {
        const a = sample(s), a0 = sample(s - 1 / FPS), b = sample(s + P / FPS), b0 = sample(s + (P - 1) / FPS);
        const d = dist2(poseFeature(a, a0), poseFeature(b, b0));
        if (d < best.d) best = { d, s, P };
      }
    }
    t0 = best.s;
    n = best.P;
    // Face the travel (gait) or the average facing (idle) along +z.
    if (clip.gait) {
      const a = hipsXZ(t0), b = hipsXZ(t0 + n / FPS);
      yaw = -Math.atan2(b[0] - a[0], b[1] - a[1]);
    } else yaw = -facing(t0 + n / FPS / 2);
  } else {
    // start / stop / turn: find the window by the hips' speed (start, stop) or turning (turn).
    const len = Math.round(clip.len * FPS);
    let bestT = 1, bestV = clip.kind === 'stop' ? Infinity : -Infinity;
    for (let t = 0.5; t + clip.len < dur - 0.2; t += 1 / FPS) {
      const a = hipsXZ(t), m = hipsXZ(t + clip.len / 2), b = hipsXZ(t + clip.len);
      const v1 = Math.hypot(m[0] - a[0], m[1] - a[1]), v2 = Math.hypot(b[0] - m[0], b[1] - m[1]);
      let score;
      if (clip.kind === 'start') score = v2 - 3 * v1; // still, then moving
      else if (clip.kind === 'stop') score = v2 * 3 - v1; // moving, then still (lowest wins)
      else {
        let dy = facing(t + clip.len) - facing(t);
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        score = dy - 2 * (v1 + v2); // a left turn on the spot
      }
      if (clip.kind === 'stop' ? score < bestV : score > bestV) {
        bestV = score;
        bestT = t;
      }
    }
    t0 = bestT;
    n = len;
    if (clip.kind === 'turn') yaw = -facing(t0);
    else {
      const a = hipsXZ(t0), b = hipsXZ(t0 + clip.len);
      yaw = -Math.atan2(b[0] - a[0], b[1] - a[1]);
    }
  }
  // Sample, with travel taken out (in place) for loops: the root moves only by the loop's average velocity removed.
  const frames = [];
  for (let k = 0; k <= n; k++) frames.push(sample(t0 + k / FPS, yaw));
  const travel = v3.sub(frames[n].pos[0], frames[0].pos[0]);
  travel[1] = 0;
  const loopLen = n / FPS;
  let speed = clip.kind === 'loop' && clip.gait ? v3.len(travel) / loopLen : 0;
  // Start, stop and turn play in place too (the rules move and turn the body): the root is held over the origin,
  // and for the turn the hips' turning is taken out (the feet step, the rules turn the heading).
  const origin = [...frames[0].pos[0]];
  // Step 7c, explicit windows: held still over the feet of the anchor frame (the first; the last for get-ups), so the
  // feet stay planted and a fall keeps its travel.
  const fa = frames[clip.anchor === 'end' ? n : 0];
  const feet0 = v3.mul(v3.add(fa.pos[BONE_INDEX['toe.L']], fa.pos[BONE_INDEX['toe.R']]), 0.5);
  for (let k = 0; k <= n; k++) {
    const off = clip.kind === 'once' ? [feet0[0], 0, feet0[2]] : clip.kind === 'loop' ? v3.add([origin[0], 0, origin[2]], v3.mul(travel, k / n)) : [frames[k].pos[0][0], 0, frames[k].pos[0][2]];
    for (let b = 0; b < BONES.length; b++) frames[k].pos[b] = v3.sub(frames[k].pos[b], off);
    if (clip.kind === 'turn') {
      const back = quat.axisAngle([0, 1, 0], -(quat.yaw(frames[k].rot[0]) - quat.yaw(frames[0].rot[0])));
      for (let b = 0; b < BONES.length; b++) {
        frames[k].rot[b] = quat.norm(quat.mul(back, frames[k].rot[b]));
        frames[k].pos[b] = quat.rotate(back, frames[k].pos[b]);
      }
    }
  }
  // Neck and head: each CMU subject's T-pose has its own head angle (up to 20 degrees off), which left some clips
  // looking at the ground or with the head on one side. Keep the clip's head motion relative to the chest, but take
  // out its average, so on average the head sits as in the MakeHuman rest pose.
  {
    const chest = BONE_INDEX.spine01;
    for (const nm of ['head']) {
      const b = BONE_INDEX[nm];
      const rel = frames.map((f) => quat.mul(quat.inv(f.rot[chest]), f.rot[b]));
      const sum = [0, 0, 0, 0];
      for (const r of rel) { const a2 = quat.align(r, rel[0]); for (let i = 0; i < 4; i++) sum[i] += a2[i]; }
      const meanInv = quat.inv(quat.norm(sum));
      // Step 7f: no head tilt in the idles: the head's own motion there is kept to 30 % (small looks, no lean).
      const still = /^idle-/.test(clip.name) ? 0.3 : 1;
      // Hero: the face bones (jaw, eyes, lids) ride on the head, so they take the same correction (they were left with the
      // uncorrected head turn, which opened the jaw and dropped the lids by the correction angle).
      const kids = BONES.map((x, i) => i).filter((i) => BONES[i][1] === 'head');
      frames.forEach((f, k) => {
        const old = f.rot[b];
        f.rot[b] = quat.norm(quat.mul(f.rot[chest], quat.slerp([0, 0, 0, 1], quat.mul(rel[k], meanInv), still)));
        const d = quat.mul(f.rot[b], quat.inv(old));
        for (const c of kids) f.rot[c] = quat.norm(quat.mul(d, f.rot[c]));
      });
    }
    for (const f of frames)
      for (const nm of ['neck02', 'neck03', 'head']) {
        const b = BONE_INDEX[nm], pa = BONE_INDEX[BONES[b][1]];
        f.pos[b] = v3.add(f.pos[pa], quat.rotate(f.rot[pa], v3.sub(body.head[b], body.head[pa])));
      }
  }
  // Step 7c: code layers (tools/kinLayers.mjs).
  if (clip.post) LAYERS[clip.post](frames, { fps: FPS, loopN: n });
  // Loops: blend the last quarter second towards the first frame so the seam is invisible, then drop the copy of frame 0.
  if (clip.kind === 'loop') {
    const B = Math.min(Math.round(0.25 * FPS), n >> 1);
    const end = frames[n];
    for (let k = n - B; k <= n; k++) {
      const w = (k - (n - B)) / B;
      const s = w * w * (3 - 2 * w);
      for (let b = 0; b < BONES.length; b++) {
        // Move by the end-to-start difference, faded in.
        const dq = quat.mul(frames[0].rot[b], quat.inv(end.rot[b]));
        frames[k].rot[b] = quat.norm(quat.mul(quat.slerp(quat.id(), quat.align(dq, quat.id()), s), frames[k].rot[b]));
        frames[k].pos[b] = v3.add(frames[k].pos[b], v3.mul(v3.sub(frames[0].pos[b], end.pos[b]), s));
      }
    }
    frames.pop();
  }
  // Ground: the lower foot's sole on y = 0 (per frame for walking and standing; a constant for the run, which flies).
  const ankleRest = [body.head[BONE_INDEX['foot.L']][1], body.head[BONE_INDEX['foot.R']][1]];
  const toeRest = [body.head[BONE_INDEX['toe.L']][1], body.head[BONE_INDEX['toe.R']][1]];
  const low = frames.map((f) => Math.min(
    f.pos[BONE_INDEX['foot.L']][1] - ankleRest[0], f.pos[BONE_INDEX['toe.L']][1] - toeRest[0],
    f.pos[BONE_INDEX['foot.R']][1] - ankleRest[1], f.pos[BONE_INDEX['toe.R']][1] - toeRest[1]));
  // Step 7c: kneeling and lying clips rest on whatever is lowest (joints inside the body by a rough radius).
  if (clip.kind === 'once')
    frames.forEach((f, k) => {
      for (let b = 0; b < BONES.length; b++) {
        const nm = BONES[b][0];
        const r = /^(root|spine|neck|head|pelvis)/.test(nm) ? 0.11 : /^(upperleg|upperarm)/.test(nm) ? 0.07 : 0.045;
        if (!/^(foot|toe)/.test(nm)) low[k] = Math.min(low[k], f.pos[b][1] - r);
      }
    });
  const sorted = [...low].sort((a, b) => a - b);
  const flies = clip.name === 'run' || clip.name === 'run-cmu' || clip.name === 'panic-run';
  const L = low.length, at2 = (k) => (clip.kind === 'loop' ? low[(k + L) % L] : low[Math.min(L - 1, Math.max(0, k))]);
  for (let k = 0; k < frames.length; k++) {
    if (clip.noGround) break;
    let d = flies ? sorted[Math.floor(sorted.length * 0.1)] : (at2(k - 1) + 2 * low[k] + at2(k + 1)) / 4;
    for (let b = 0; b < BONES.length; b++) frames[k].pos[b][1] -= d;
  }
  // Foot contacts: sole within 4 cm of the ground and moving (in the world) slower than 0.4 m/s.
  const N = frames.length;
  // Height of each foot's sole over its own lowest point in the clip (a run's feet never come right down to the rest
  // height everywhere, and its flight phase lowers the whole body).
  const soleH = (f, s, i) => Math.min(f.pos[BONE_INDEX[`foot.${s}`]][1] - ankleRest[i], f.pos[BONE_INDEX[`toe.${s}`]][1] - toeRest[i]);
  const minH = ['L', 'R'].map((s, i) => Math.min(...frames.map((f) => soleH(f, s, i))));
  const contactsAt = () => frames.map((f, k) => ['L', 'R'].map((s, i) => {
    const tb = BONE_INDEX[`toe.${s}`];
    const h = soleH(f, s, i) - minH[i];
    const nx = frames[(k + 1) % N], pv = frames[(k - 1 + N) % N];
    const vz = ((nx.pos[tb][2] - pv.pos[tb][2]) * FPS) / 2 + speed;
    const vx = ((nx.pos[tb][0] - pv.pos[tb][0]) * FPS) / 2;
    return h < 0.04 && Math.hypot(vx, vz) < 0.4 ? 1 : 0;
  }));
  let contacts = contactsAt();
  // A gait's ground speed is how fast a planted foot moves back under the body, not the hips' travel: the retargeted
  // legs have MakeHuman's proportions and stride about 10 % further than the scaled hips go, which slid the planted
  // foot ~17 cm/s. Median over the planted frames of both toes, then the contacts again with that speed.
  if (clip.gait) {
    const vs = [];
    for (let k = 0; k < N; k++)
      ['L', 'R'].forEach((s, i) => {
        if (!contacts[k][i]) return;
        const tb = BONE_INDEX[`toe.${s}`];
        vs.push(-((frames[(k + 1) % N].pos[tb][2] - frames[(k - 1 + N) % N].pos[tb][2]) * FPS) / 2);
      });
    vs.sort((a, b) => a - b);
    if (vs.length) speed = vs[vs.length >> 1];
    contacts = contactsAt();
  }
  // Step 7b2: per-stance time-warp. In a real capture the left and right stances move back under the body at slightly
  // different speeds (the 7b run: 3.9 and 4.2 m/s), so no one cycle speed plants both feet. Each stance is slowed or
  // sped up so its planted toe moves back at one ground speed v; the swing frames take up the rest of the cycle, which
  // keeps the frame count (every body shares the rows' layout). warp[m] = the source frame (fractional) of output frame m.
  let warp = null;
  if (clip.gait) {
    const own = new Array(N).fill(0), cnt = new Array(N).fill(0);
    ['L', 'R'].forEach((s, i) => {
      const tb = BONE_INDEX[`toe.${s}`];
      const on = (j) => contacts[((j % N) + N) % N][i];
      for (let k = 0; k < N; k++) {
        if (!on(k) || on(k - 1)) continue;
        let e = k;
        while (on(e + 1) && e - k < N) e++;
        if (e - k < 3) continue;
        const z = (r) => frames[((r % N) + N) % N].pos[tb][2];
        const sp = -(z(e - 1) - z(k + 1)) / ((e - k - 2) / FPS);
        if (!(sp > 0.2)) continue;
        for (let r = k; r <= e; r++) { own[r % N] += sp; cnt[r % N]++; }
      }
    });
    const sbar = own.map((x, k) => (cnt[k] ? x / cnt[k] : 0));
    const free = sbar.filter((x) => !x).length;
    if (free < N && sbar.some(Boolean)) {
      const v = sbar.reduce((a, x) => a + x, 0) / (N - free);
      // Output frames spent on each source frame (stance: own / v; swing: 1), clamped, then scaled back to N in all.
      let dt = sbar.map((x) => (x ? Math.min(1.35, Math.max(0.75, x / v)) : 1));
      const sum = dt.reduce((a, x) => a + x, 0);
      dt = dt.map((x) => (x * N) / sum);
      const T = [0];
      for (let k = 0; k < N; k++) T.push(T[k] + dt[k]);
      warp = [];
      const src = frames.map((f) => ({ rot: f.rot.map((q) => [...q]), pos: f.pos.map((p) => [...p]) }));
      for (let m = 0, k = 0; m < N; m++) {
        while (T[k + 1] <= m) k++;
        const u = k + (m - T[k]) / dt[k];
        warp.push(u);
        const a = src[Math.floor(u) % N], b = src[(Math.floor(u) + 1) % N], f = u - Math.floor(u);
        for (let bb = 0; bb < BONES.length; bb++) {
          frames[m].rot[bb] = quat.norm(quat.slerp(a.rot[bb], quat.align(b.rot[bb], a.rot[bb]), f));
          frames[m].pos[bb] = v3.lerp(a.pos[bb], b.pos[bb], f);
        }
      }
      // The ground speed after the warp: the stances' mean (scaled as the swing frames were).
      speed = (v * sum) / N;
      contacts = contactsAt();
    }
  }
  // Gait loops start where the left foot comes down, so walk and run share their phase (the game blends them).
  let k0 = 0;
  if (clip.gait) {
    k0 = fixed ? fixed.k0 : contacts.findIndex((c, k) => c[0] && !contacts[(k - 1 + N) % N][0]);
    if (k0 > 0) {
      frames.push(...frames.splice(0, k0));
      contacts.push(...contacts.splice(0, k0));
    }
  }
  return { name: clip.name, file: clip.file, kind: clip.kind, prop: clip.prop ?? null, frames, speed, contacts, loop: clip.kind === 'loop', source: `${clip.file} @ ${t0.toFixed(2)} s`, window: { t0, n, yaw, k0, warp } };
}

/** Mirrors a baked clip left to right (bones swapped, x flipped): the right turn from the left one. */
export function mirrorClip(c, name) {
  const swap = BONES.map(([nm]) => BONE_INDEX[nm.endsWith('.L') ? nm.slice(0, -1) + 'R' : nm.endsWith('.R') ? nm.slice(0, -1) + 'L' : nm]);
  const frames = c.frames.map((f) => ({
    rot: BONES.map((_, b) => { const q = f.rot[swap[b]]; return [q[0], -q[1], -q[2], q[3]]; }),
    pos: BONES.map((_, b) => { const t = f.pos[swap[b]]; return [-t[0], t[1], t[2]]; }),
  }));
  return { ...c, name, frames, mirrored: true, contacts: c.contacts.map(([l, r]) => [r, l]), source: c.source + ' mirrored' };
}

// ---------------- export ----------------
/** Triangle budget per detail level (body, clothes): about 7k / 2.5k / 800 for the whole Kin. */
export const LOD_TRIS = [[4600, 2500], [1550, 950], [480, 320]];

export function half(f) {
  // IEEE 754 binary16 from a float (round to nearest).
  const b = new Float32Array([f]);
  const i = new Uint32Array(b.buffer)[0];
  const sgn = (i >>> 16) & 0x8000;
  let e = ((i >>> 23) & 0xff) - 127 + 15;
  let m = i & 0x7fffff;
  if (e <= 0) return sgn;
  if (e >= 31) return sgn | 0x7c00;
  m += 0x1000;
  if (m & 0x800000) { m = 0; e++; if (e >= 31) return sgn | 0x7c00; }
  return sgn | (e << 10) | (m >>> 13);
}

/** Writes public/units/kin.bin + kin.json. */
function writeAll(bodies, clipsPerBody) {
  const F = 14; // floats per vertex
  const vf = [];
  const vb = [];
  const ix = [];
  const manifestBodies = [];
  let vOff = 0, iOff = 0;
  for (const { B, levels, eyes, tips } of bodies) {
    const lods = [];
    for (const piece of levels) {
      for (let i = 0; i < piece.count; i++) {
        vf.push(...piece.pos.slice(i * 3, i * 3 + 3), ...piece.nrm.slice(i * 3, i * 3 + 3), ...piece.uv.slice(i * 2, i * 2 + 2), piece.kind[i], ...piece.ex.slice(i * 3, i * 3 + 3), piece.spring[i], piece.style[i]);
        const w = piece.bw.slice(i * 4, i * 4 + 4);
        const wq = w.map((x) => Math.round(x * 255));
        wq[0] += 255 - wq.reduce((a, x) => a + x, 0);
        vb.push(...piece.bi.slice(i * 4, i * 4 + 4), ...wq);
      }
      for (const t of piece.tri) ix.push(t);
      lods.push({ vOff, vCount: piece.count, iOff, iCount: piece.tri.length });
      vOff += piece.count;
      iOff += piece.tri.length;
    }
    manifestBodies.push({
      name: B.body.name, man: B.body.g === 1, height: B.body.height, age: B.body.age,
      head: B.head.map((h) => h.map((x) => +x.toFixed(4))),
      crown: B.headTail.map((x) => +x.toFixed(4)),
      handTip: B.handTip.map((h) => h.map((x) => +x.toFixed(4))),
      eyes: eyes.map((x) => +x.toFixed(4)),
      tips: Object.fromEntries(Object.entries(tips).map(([k, h]) => [k, h.map((x) => +x.toFixed(4))])),
      lods,
    });
  }
  // Animation rows: body-major, then every clip's frames. Each row: per bone, q (xyzw) and t (xyz, 0) as half floats.
  const clips = clipsPerBody[0].map((c, i) => ({ name: c.name, kind: c.kind, loop: c.loop, frames: c.frames.length, rows: c.frames.length + (c.loop ? 1 : 0), speed: +c.speed.toFixed(3), speeds: clipsPerBody.map((cs) => +cs[i].speed.toFixed(3)), source: c.source, prop: c.prop ?? null, post: CLIPS.find((x) => x.name === c.name)?.post ?? null, contacts: c.contacts.map(([l, r]) => l + 2 * r).join(''),
    // Step 7b2, for the retarget test: the source window (shared) and each body's stance time-warp (gait clips).
    file: c.file, mirrored: !!c.mirrored, window: c.window ? { t0: c.window.t0, n: c.window.n, yaw: c.window.yaw, k0: c.window.k0 } : null,
    warps: c.window?.warp ? clipsPerBody.map((cs) => cs[i].window.warp.map((u) => +u.toFixed(4))) : null }));
  let start = 0;
  for (const c of clips) { c.start = start; start += c.rows; }
  for (const cs of clipsPerBody) cs.forEach((c, i) => { if (c.frames.length !== clips[i].frames) throw new Error(`${c.name}: ${c.frames.length} frames, body 0 has ${clips[i].frames}`); });
  const framesPerBody = start;
  const anim = new Uint16Array(bodies.length * framesPerBody * BONES.length * 8);
  let o = 0;
  bodies.forEach(({ B }, bi) => {
    for (const c of clipsPerBody[bi]) {
      for (const f of c.loop ? [...c.frames, c.frames[0]] : c.frames) {
        for (let b = 0; b < BONES.length; b++) {
          const q = f.rot[b];
          const t = v3.sub(f.pos[b], quat.rotate(q, B.head[b]));
          for (const x of [...q, ...t, 0]) anim[o++] = half(x);
        }
      }
    }
  });
  const vfA = new Float32Array(vf), vbA = new Uint8Array(vb), ixA = new Uint16Array(ix);
  const pad4 = (n) => (n + 3) & ~3;
  const parts = [];
  const layout = {};
  let off = 0;
  for (const [name, arr] of [['vertices', vfA], ['bones', vbA], ['indices', ixA], ['anim', anim]]) {
    layout[name] = { offset: off, bytes: arr.byteLength };
    parts.push(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
    const padded = pad4(arr.byteLength);
    if (padded > arr.byteLength) parts.push(Buffer.alloc(padded - arr.byteLength));
    off += padded;
  }
  writeFileSync(`${OUT}/kin.bin`, Buffer.concat(parts));
  const manifest = {
    note: 'Step 7b Kin: bodies from the MakeHuman base mesh (CC0), motion from the CMU motion-capture library. See docs/LICENSES.md.',
    floatsPerVertex: F, vertexLayout: 'pos3 nrm3 uv2 kind1 ex3 spring1 style1 | bones: bi4 bw4 (u8)', hairStyles: HAIR_STYLES, beardStyles: BEARD_STYLES, beardBase: BEARD_BASE, carryStyle: CARRY_STYLE, propStyles: PROP_STYLES,
    kinds: { ...KIND, ...WKIND }, accStyles: ACC_STYLES, bones: BONES.map(([n, p]) => ({ name: n, parent: p === null ? -1 : BONE_INDEX[p] })),
    fps: FPS, framesPerBody, animRowTexels: BONES.length * 2, clips, bodies: manifestBodies, layout,
  };
  writeFileSync(`${OUT}/kin.json`, JSON.stringify(manifest));
  return { bytes: off, framesPerBody, verts: vfA.length / F, tris: ixA.length / 3 };
}

// ---------------- hero bake (concept only) ----------------
const HERO_CLIPS = ['idle-a', 'idle-c', 'walk', 'run', 'chop', 'talk-a', 'listen-a', 'wave', 'celebrate', 'dance-a', 'kneel', 'pray', 'rise', 'pick-up', 'turn-left'];
if (process.argv[1] && process.argv[1].endsWith('kinHero.mjs')) {
  await MeshoptSimplifier.ready;
  const src = loadSources();
  mkdirSync(OUT, { recursive: true });
  const cache = {};
  let first = null;
  const outBodies = [];
  const bufs = [];
  let off = 0;
  const push = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); const o = off; bufs.push(b); off += b.length; const pad = (4 - (off % 4)) % 4; if (pad) { bufs.push(Buffer.alloc(pad)); off += pad; } return { offset: o, bytes: b.length }; };
  for (const bi of [0, 4]) {
    const b = BODIES[bi];
    const B = buildBody(src, b);
    const Lm = landmarks(B);
    let eyes = [0, 0, 0], k = 0;
    for (const f of src.obj.groups['helper-l-eye']) for (const [vi] of f) { eyes = v3.add(eyes, B.P[vi]); k++; }
    Lm.eyes = v3.mul(eyes, 1 / k);
    const defs = CLIPS.filter((c) => HERO_CLIPS.includes(c.name)).map((c) => (process.env.CMU_ONLY ? c : STYLE_CLIPS[c.name] ?? c));
    // The game's current clips too, for the page's before/after switch.
    defs.push(...['idle-a', 'walk', 'run'].map((n) => ({ ...CLIPS.find((c) => c.name === n), name: `${n}-cmu` })));
    const clips = defs.map((c, i) => bakeClip(c, B, cache, first?.[i].window ?? null));
    first ??= clips;
    const piece = bodyPiece(src, B, Lm);
    piece.append(kinClothes(src, B, Lm, 0));
    piece.append(hairPieces(src, B, Lm, 0, b.g === 1));
    const pp = propPieces(B, clips, 0);
    piece.append(pp);
    const n = piece.count;
    const V = new Float32Array(n * 14);
    const J = new Uint8Array(n * 4), W = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      V.set([...piece.pos.slice(i * 3, i * 3 + 3), ...piece.nrm.slice(i * 3, i * 3 + 3), ...piece.uv.slice(i * 2, i * 2 + 2), piece.kind[i], ...piece.ex.slice(i * 3, i * 3 + 3), piece.spring[i], piece.style[i]], i * 14);
      J.set(piece.bi.slice(i * 4, i * 4 + 4), i * 4);
      W.set(piece.bw.slice(i * 4, i * 4 + 4), i * 4);
    }
    const I = new Uint32Array(piece.tri);
    // Clips: per frame per bone world q (xyzw) and joint position, int16 (q * 32767, pos in 0.1 mm / 1e4 m range +-3.2 m).
    const cl = [];
    for (const c of clips) {
      const fr = c.frames;
      const A = new Int16Array(fr.length * BONES.length * 7);
      let o = 0;
      for (const f of fr) for (let bb = 0; bb < BONES.length; bb++) {
        for (const x of f.rot[bb]) A[o++] = Math.round(x * 32767);
        for (const x of f.pos[bb]) A[o++] = Math.max(-32767, Math.min(32767, Math.round(x * 5000)));
      }
      cl.push({ name: c.name, loop: !!c.loop, frames: fr.length, speed: +c.speed.toFixed(3), prop: c.prop ?? null, contacts: c.contacts.map(([l, r]) => l + 2 * r).join(''), data: push(A) });
    }
    outBodies.push({ cloth: B.clothInfo, name: b.name, man: b.g === 1, height: b.height, age: b.age, head: B.head, crown: B.headTail, handTip: B.handTip, eyes: Lm.eyes, tips: pp.tips,
      verts: n, tris: I.length / 3, V: push(V), J: push(J), W: push(W), I: push(I), clips: cl });
    console.log(`${b.name}: ${n} verts, ${I.length / 3} tris, ${clips.length} clips`);
  }
  writeFileSync(`${OUT}/hero.bin`, Buffer.concat(bufs));
  writeFileSync(`${OUT}/hero.json`, JSON.stringify({ fps: FPS, kinds: { ...KIND, ...WKIND }, hairStyles: HAIR_STYLES, propStyles: PROP_STYLES, accStyles: ACC_STYLES, bones: BONES.map(([n, p]) => ({ name: n, parent: p === null ? -1 : BONE_INDEX[p] })), bodies: outBodies }));
  console.log(`hero.bin ${(off / 1e6).toFixed(2)} MB`);
}
