// npm run units:caller (step 7d): the Spiritcaller, baked offline like the Kin (tools/units.mjs): one tall woman's
// body from the MakeHuman base mesh (CC0), her clothing, the four tribal masks and her staff built in code, and her
// clips from the CMU motion-capture library with code layers (tools/callerLayers.mjs).
// Output: public/units/caller.bin + caller.json (the Kin's vertex and animation layout; see units.mjs writeAll).
//
// Clothing (from r4-2): a fur hood and a heavy shaggy fur cloak to the calves (open at the front, ragged hem), a
// shorter fur cape over it, a hide dress in three ragged layers (the lowest woven, with a dyed band), a woven back
// panel in the tribe dye with a fringe, a sash with a long hanging end and cloth strips, a bone and turquoise
// necklace and belt disc, wrapped wrists, wrapped boots with fur tops, and four braids with bone beads.
// Masks (from r5 and r1-7): Bison, Heron, Serpent, Owl, each a fitted carved shell (fitted to her own head, so it
// covers the face from every side) with its own relief, painted lines, turquoise inlays, cords and feathers. The
// vertex style is 1 + the mask (tribe); the shader shows only the tribe's own.
// Staff: twisted driftwood with cord wraps, dangles, dyed strips and a cluster of turquoise crystals, rigid in the
// right hand along the fist's thumb axis (callerLayers aims it).
import { writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { quat, v3 } from './unitlib.mjs';
import {
  BONES, BONE_INDEX, Piece, bakeClip, buildBody, facesToPiece, half, landmarks, loadSources, mirrorClip, nearestFinder,
  sectionRadius, simplifyPiece, strip, tube, vertexNormals, FPS,
} from './units.mjs';
import { makeCallerLayers } from './callerLayers.mjs';

const OUT = 'public/units';
export const CALLER_BODY = { name: 'spiritcaller', g: 0, age: 42, muscle: 0.5, weight: 0.42, height: 1.77 };
export const CK = {
  skin: 0, fur: 1, hide: 2, woven: 3, cord: 4, wrap: 5, bone: 6, turq: 7, drift: 8, mask: 9, crystal: 10, feather: 11,
  hair: 12, horn: 13, dark: 14, snake: 15,
};
export const MASKS = ['bison', 'heron', 'serpent', 'owl'];
const BI = BONE_INDEX;
const TORSO = new Set(['root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'pelvis.L', 'pelvis.R', 'clavicle.L', 'clavicle.R']);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const one = (b) => ({ bi: [b, 0, 0, 0], bw: [1, 0, 0, 0] });
/** Weights mixed from a list of [bone, weight]. */
const mixOf = (list) => {
  const m = new Map();
  for (const [b, w] of list) if (w > 1e-4) m.set(b, (m.get(b) ?? 0) + w);
  const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const s = top.reduce((a, [, w]) => a + w, 0) || 1;
  const bi = [0, 0, 0, 0], bw = [0, 0, 0, 0];
  top.forEach(([b, w], k) => { bi[k] = b; bw[k] = w / s; });
  return { bi, bw };
};
const blendSk = (a, b, t) => mixOf([...a.bi.map((x, k) => [x, a.bw[k] * (1 - t)]), ...b.bi.map((x, k) => [x, b.bw[k] * t])]);

/** A grid sheet: P(i, j) for i in 0..nu, j in 0..nv; attrs(i, j, p) -> { kind, ex, sk, spring, uv }. */
function sheet(piece, nu, nv, P, attrs, keep = () => true) {
  const id = [];
  const pts = [];
  for (let j = 0; j <= nv; j++) { pts.push([]); for (let i = 0; i <= nu; i++) pts[j].push(P(i, j)); }
  for (let j = 0; j <= nv; j++) {
    id.push([]);
    for (let i = 0; i <= nu; i++) {
      const p = pts[j][i];
      const a = pts[j][Math.min(nu, i + 1)], b = pts[j][Math.max(0, i - 1)], c = pts[Math.min(nv, j + 1)][i], d = pts[Math.max(0, j - 1)][i];
      const n = v3.norm(v3.cross(v3.sub(a, b), v3.sub(c, d)));
      const at = attrs(i, j, p);
      id[j].push(piece.add(p, at.n ?? n, at.uv ?? [i / nu, j / nv], at.kind, at.ex ?? [0, 0, 0], at.sk.bi, at.sk.bw, at.spring ?? 0));
    }
  }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) if (keep(i, j)) piece.tri.push(id[j][i], id[j + 1][i], id[j][i + 1], id[j][i + 1], id[j + 1][i], id[j + 1][i + 1]);
  return id;
}

/** A feather or fur card: root to tip along dir, bent along bend, uv u along (quill 0), v across. */
function card(piece, root, dir, side, len, width, kind, ex, sk, spring = (t) => t, bend = [0, 0, 0], segs = 4) {
  const n = v3.norm(v3.cross(side, dir));
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const c = v3.add(v3.add(root, v3.mul(dir, len * t)), v3.mul(bend, len * t * t));
    const w = width * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)));
    for (const k of [0, 1]) {
      const p = v3.add(c, v3.mul(side, (k - 0.5) * w));
      const skk = typeof sk === 'function' ? sk(t) : sk;
      piece.add(p, n, [t, k], kind, ex, skk.bi, skk.bw, spring(t));
    }
  }
  const b = piece.count - (segs + 1) * 2;
  for (let s = 0; s < segs; s++) {
    const a = b + s * 2;
    piece.tri.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
}

/** A flat-shaded prism (crystal): base centre, axis, radius, length, sides; pointed tip. */
function crystal(piece, c, ax, r, len, sides, sk, seed) {
  ax = v3.norm(ax);
  let a = v3.cross(ax, [0, 1, 0]); if (v3.len(a) < 0.1) a = v3.cross(ax, [1, 0, 0]); a = v3.norm(a);
  const b = v3.cross(ax, a);
  const ring = (h, rr, k) => { const ang = ((k + 0.3 * hash(seed + k)) / sides) * Math.PI * 2; return v3.add(v3.add(c, v3.mul(ax, h)), v3.add(v3.mul(a, Math.cos(ang) * rr), v3.mul(b, Math.sin(ang) * rr))); };
  const tip = v3.add(c, v3.mul(ax, len));
  const body = len * 0.72;
  const tri = (p0, p1, p2, t0, t1, t2) => {
    const n = v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p2, p0)));
    const i0 = piece.add(p0, n, [0, 0], CK.crystal, [t0, 0, 0], sk.bi, sk.bw, 0);
    const i1 = piece.add(p1, n, [1, 0], CK.crystal, [t1, 0, 0], sk.bi, sk.bw, 0);
    const i2 = piece.add(p2, n, [0, 1], CK.crystal, [t2, 0, 0], sk.bi, sk.bw, 0);
    piece.tri.push(i0, i1, i2);
  };
  for (let k = 0; k < sides; k++) {
    const p0 = ring(-0.01, r * 0.9, k), p1 = ring(-0.01, r * 0.9, k + 1), p2 = ring(body, r, k), p3 = ring(body, r, k + 1);
    tri(p0, p2, p1, 0, 0.75, 0); tri(p1, p2, p3, 0, 0.75, 0.75);
    tri(p2, tip, p3, 0.75, 1, 0.75);
  }
}

// ---------------------------------------------------------------- the body and her clothes
function bodyParts(src, B, L) {
  const { obj } = src;
  const out = new Piece();
  const dom = (vi) => BONES[B.bi[vi * 4]][0];
  const faces = obj.groups.body;
  const N = vertexNormals(B.P, faces);
  const allV = [...new Set(faces.flatMap((f) => f.map(([vi]) => vi)))];
  const isArm = (b) => /^(clavicle|shoulder01|upperarm|lowerarm|wrist)/.test(b);
  const trunkV = allV.filter((vi) => { const b = dom(vi); return TORSO.has(b) || b.startsWith('neck'); });
  const nearTrunk = nearestFinder(B, trunkV);
  const nearAll = nearestFinder(B, allV);
  const elbowY = B.head[BI['lowerarm01.L']][1];
  // ---- skin: forearms and hands only
  const isHand = (vi) => { const b = dom(vi); return /^(lowerarm02|wrist)/.test(b) || (b.startsWith('lowerarm01') && B.P[vi][1] < elbowY - 0.04); };
  const skinF = faces.filter((f) => f.every(([vi]) => isHand(vi)));
  out.append(facesToPiece(skinF, B.P, N, obj.vt, B, () => ({ kind: CK.skin, ex: [0, 0, 0] })));
  // ---- the dress top and sleeves (hide), a shell over torso, shoulders and upper arms to below the elbow
  const isTop = (vi) => {
    const b = dom(vi), p = B.P[vi];
    if (b.startsWith('neck') || b === 'head') return p[1] < L.neck[1] + 0.03;
    if (TORSO.has(b) || b.startsWith('shoulder01') || b.startsWith('upperarm')) return p[1] > L.belt - 0.08;
    if (b.startsWith('lowerarm01')) return p[1] > elbowY - 0.07;
    return false;
  };
  const topF = faces.filter((f) => f.every(([vi]) => isTop(vi)));
  out.append(facesToPiece(topF, B.P, N, obj.vt, B, (vi) => {
    const p = B.P[vi];
    const sleeveEnd = dom(vi).startsWith('lowerarm01') || dom(vi).startsWith('upperarm02') ? Math.max(0, p[1] - (elbowY - 0.07)) : 1;
    return { kind: CK.hide, ex: [sleeveEnd, 0.6, 0], offset: 0.012 };
  }));
  // A bodice over it: rings round the trunk from the belt to under the arms, the section smoothed round (no bust
  // shape or cleavage shows), smoked hide laced at the front.
  {
    const y0 = L.belt - 0.01, y1 = L.shoulderL[1] - 0.1, rows = 8, cols = 48;
    const rads = [];
    for (let j = 0; j <= rows; j++) rads.push(sectionRadius(B, trunkV, y1 - (y1 - y0) * (j / rows), 0.03, 48));
    sheet(out, cols, rows, (i, j) => {
      const a = (i / cols) * Math.PI * 2;
      const y = y1 - (y1 - y0) * (j / rows);
      let r = 0;
      for (let k = -3; k <= 3; k++) r = Math.max(r, rads[j](a + k * 0.09) * (1 - Math.abs(k) * 0.015));
      return [Math.sin(a) * (r + 0.016), y, Math.cos(a) * (r + 0.016)];
    }, (i, j, p) => ({ kind: CK.hide, ex: [1, 0.85, 0], sk: nearTrunk(p), uv: [i / cols * 2, p[1]] }));
  }
  // ---- boots: wrapped from the toes to mid-calf, fur tops
  const bootTop = L.knee - 0.14;
  const isBoot = (vi) => /^(lowerleg|foot|toe)/.test(dom(vi)) && B.P[vi][1] < bootTop + 0.01;
  const bootF = faces.filter((f) => f.every(([vi]) => isBoot(vi)));
  out.append(facesToPiece(bootF, B.P, N, obj.vt, B, (vi) => ({ kind: CK.wrap, ex: [0, 0, 0], offset: B.P[vi][1] < 0.03 ? 0.006 : 0.014 })));
  const legV = allV.filter((vi) => /^lowerleg/.test(dom(vi)));
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? 1 : -1;
    const kx = B.head[BI[`lowerleg01.${s}`]][0], kz = B.head[BI[`lowerleg01.${s}`]][2];
    const sideV = legV.filter((vi) => Math.sign(B.P[vi][0]) === sx);
    const rad = sectionRadius(B, sideV, bootTop, 0.03, 24, kx, kz);
    const near = nearestFinder(B, sideV);
    sheet(out, 24, 3, (i, j) => {
      const a = (i / 24) * Math.PI * 2;
      const y = bootTop + 0.035 - j * 0.035;
      const r = rad(a) + 0.03 + 0.012 * j + 0.012 * hash(i * 7 + j);
      return [kx + Math.sin(a) * r, y, kz + Math.cos(a) * r];
    }, (i, j, p) => ({ kind: CK.fur, ex: [(3 - j) * 0.035, 0.6, 0], sk: near(p), uv: [i / 24 * 0.6, j * 0.035] }));
  }
  // ---- the hood: a fur shell over the head and neck, its face opening under the mask
  const headV = allV.filter((vi) => dom(vi) === 'head' || dom(vi).startsWith('neck'));
  const hc = L.head;
  const isHood = (vi) => {
    const p = B.P[vi];
    if (p[1] < L.neck[1] - 0.02) return false;
    // The face: in front, below the brow, inside the cheeks (the mask covers it and overlaps the hood's edge).
    const front = p[2] > hc[2] + 0.035 && Math.abs(p[0]) < 0.052 - 0.25 * Math.max(0, L.eyes[1] - 0.05 - p[1]) && p[1] < L.eyes[1] + 0.055 && p[1] > L.eyes[1] - 0.15;
    return !front;
  };
  const headF = faces.filter((f) => f.every(([vi]) => isHood(vi) && headV.includes(vi)));
  out.append(facesToPiece(headF, B.P, N, obj.vt, B, (vi) => ({ kind: CK.fur, ex: [1, 0.15, 0], offset: B.P[vi][1] > L.eyes[1] + 0.06 ? 0.032 : 0.022, ...one(BI.head) })));
  // A fur throat wrap under the mask's chin (closes the hood round the jaw).
  {
    const y0 = L.eyes[1] - 0.115, y1 = L.neck[1] + 0.02, rows = 4, cols = 32;
    const rads = [];
    for (let j = 0; j <= rows; j++) rads.push(sectionRadius(B, headV, y0 - (y0 - y1) * (j / rows), 0.02, 32, 0, hc[2] - 0.01));
    sheet(out, cols, rows, (i, j) => {
      const a = (i / cols) * Math.PI * 2;
      const y = y0 - (y0 - y1) * (j / rows);
      const r = rads[j](a) * (j === 0 ? 0.92 : 1) + 0.03;
      return [Math.sin(a) * r, y, hc[2] - 0.01 + Math.cos(a) * r];
    }, (i, j, p) => ({ kind: CK.fur, ex: [1, 0.15, 0], sk: j < 2 ? one(BI.head) : nearTrunk(p), uv: [i / cols * 0.8, p[1]] }));
  }
  // A fur collar where hood and cloak meet.
  const neckV = allV.filter((vi) => dom(vi).startsWith('neck') || dom(vi) === 'spine01' || dom(vi).startsWith('clavicle'));
  {
    const y0 = L.neck[1] + 0.04;
    const rad = sectionRadius(B, neckV, L.neck[1], 0.03, 32);
    sheet(out, 32, 4, (i, j) => {
      const a = (i / 32) * Math.PI * 2;
      const y = y0 - j * 0.045;
      const r = rad(a) + 0.04 + j * 0.016 + 0.008 * hash(i * 3 + j);
      return [Math.sin(a) * r, y, Math.cos(a) * r - 0.005];
    }, (i, j, p) => ({ kind: CK.fur, ex: [1, 0.1, 0], sk: nearTrunk(p), uv: [i / 32 * 1.2, j * 0.045] }));
  }

  // ---- skirts and cloaks: rings round the body's axis. Weights: the trunk above the belt; below it the root, with a
  // share of the thigh on its side (the hem follows the stride a little); spring (sway and the casting lift) grows
  // towards the hem.
  const tightsV = [...new Set(obj.groups['helper-tights'].flatMap((f) => f.map(([vi]) => vi)))];
  const legSk = (p) => {
    const share = 0.42 * (1 - smooth(L.knee, L.belt, p[1]));
    const tL = clamp(0.5 + p[0] / 0.14, 0, 1);
    return mixOf([[BI.root, 1 - share], [BI['upperleg01.L'], share * tL], [BI['upperleg01.R'], share * (1 - tL)]]);
  };
  const ringSk = (p) => (p[1] > L.belt + 0.04 ? nearTrunk(p) : p[1] > L.belt - 0.04 ? blendSk(nearTrunk(p), legSk(p), (L.belt + 0.04 - p[1]) / 0.08) : legSk(p));
  const hipR = sectionRadius(B, tightsV, L.hip, 0.04, 48);
  const beltR = sectionRadius(B, tightsV, L.belt, 0.03, 48);
  const skirt = (kind, top, bottom, out0, flare, tone, rows, cols, extra = {}) => {
    sheet(out, cols, rows, (i, j) => {
      const a = (i / cols) * Math.PI * 2;
      const y = top - (top - bottom) * (j / rows);
      const t = j / rows;
      const base = y > L.hip ? beltR(a) + (hipR(a) - beltR(a)) * smooth(L.belt, L.hip, y) : hipR(a);
      const r = base + out0 + flare * t * t + 0.012 * Math.sin(a * 9 + j) * t;
      return [Math.sin(a) * r, y, Math.cos(a) * r];
    }, (i, j, p) => ({ kind, ex: [(rows - j) / rows * (top - bottom), tone, extra.band ? smooth(0.1, 0.0, Math.abs((rows - j) / rows * (top - bottom) - 0.12) - 0.05) : 0], sk: ringSk(p), spring: (j / rows) ** 1.5 * 0.5, uv: [i / cols * 2.2, p[1]] }));
  };
  // Dress layers, innermost (longest, woven with a dyed band) first.
  skirt(CK.woven, L.belt + 0.02, L.ankle + 0.16, 0.018, 0.16, 1, 10, 48, { band: true });
  skirt(CK.hide, L.belt + 0.01, L.knee - 0.2, 0.03, 0.15, 0.55, 9, 48);
  skirt(CK.hide, L.belt, L.knee + 0.05, 0.045, 0.12, 0.05, 8, 48);

  // ---- the cloak: from the shoulders to the calves, round the back and sides, open at the front.
  const shR = sectionRadius(B, trunkV.concat(allV.filter((vi) => dom(vi).startsWith('shoulder01'))), L.shoulderL[1] - 0.02, 0.05, 48);
  const cloak = (top, bottom, gap0, gap1, out0, flare, rows, cols, tone) => {
    sheet(out, cols, rows, (i, j) => {
      const t = j / rows;
      const gap = gap0 + (gap1 - gap0) * t;
      const a = -Math.PI + gap + (i / cols) * (2 * Math.PI - 2 * gap) + Math.PI; // from the front-left round the back
      const ang = a > Math.PI ? a - 2 * Math.PI : a;
      const y = top - (top - bottom) * t;
      // Over the shoulders: the shoulder line; down the back: wide enough for the hanging arms.
      const armW = 0.235 + 0.02 * Math.abs(Math.sin(ang));
      const below = Math.max(shR(ang) * Math.abs(Math.cos(ang)) * 0.85 + 0.06, armW * Math.abs(Math.sin(ang)) + 0.05, hipR(ang) + 0.08);
      const r0 = shR(ang) + 0.04 + (Math.max(shR(ang) + 0.04, below) - shR(ang) - 0.04) * smooth(L.shoulderL[1] - 0.04, L.shoulderL[1] - 0.3, y);
      const yy = y - 0.04 * smooth(0.5, 1, Math.abs(ang) / Math.PI) * 0; // keep straight
      const r = r0 + out0 + flare * t * t + 0.015 * Math.sin(ang * 11 + j * 1.7) * t;
      return [Math.sin(ang) * r, yy, Math.cos(ang) * r];
    }, (i, j, p) => {
      const edge = Math.min(i, cols - i) / cols * 1.4;
      const hem = (rows - j) / rows * (top - bottom);
      const sp = smooth(0.15, 1, j / rows) * 0.9;
      // Lift (casting): ex.z = how far out from the axis at rest (for the outward push); spring as the weight.
      return { kind: CK.fur, ex: [Math.min(hem, edge), tone, 0], sk: p[1] > L.belt ? nearTrunk(p) : blendSk(nearTrunk(p), legSk(p), smooth(L.belt, L.knee, p[1]) * 0 + (1 - smooth(L.knee, L.belt, p[1])) * 0.6), spring: sp, uv: [i / cols * 3, p[1]] };
    });
  };
  cloak(L.neck[1] - 0.005, L.knee - 0.22, 0.55, 0.85, 0.03, 0.2, 16, 64, 0.35);
  // The shorter, shaggier cape over it.
  cloak(L.neck[1] + 0.01, L.belt - 0.05, 0.62, 0.95, 0.065, 0.12, 9, 56, 0.0);

  // ---- the woven panel on her back (over the cloak), fringed
  {
    const y0 = L.shoulderL[1] - 0.1, y1 = L.belt - 0.22;
    const backAt = (y) => { const r = y > L.belt ? shR(Math.PI) * 0.85 + 0.06 : hipR(Math.PI) + 0.08; return r + 0.03 + 0.065 + 0.12 * ((y0 - y) / (y0 - y1)) ** 2 + 0.012; };
    sheet(out, 10, 10, (i, j) => {
      const y = y0 - (y0 - y1) * (j / 10);
      const w = 0.2 + 0.05 * (j / 10);
      const x = (i / 10 - 0.5) * 2 * w;
      const r = backAt(y);
      return [x, y, -Math.sqrt(Math.max(0, r * r - x * x))];
    }, (i, j, p) => ({ kind: CK.woven, ex: [(10 - j) / 10 * (y0 - y1), 2, 1], sk: p[1] > L.belt ? nearTrunk(p) : legSk(p), spring: (j / 10) ** 2 * 0.6, uv: [i / 10 * 0.45, p[1]] }));
  }
  // ---- the sash: a band at the waist, a long end at her right front, cloth strips at the left hip
  {
    const yS = L.belt + 0.02;
    sheet(out, 48, 2, (i, j) => {
      const a = (i / 48) * Math.PI * 2;
      const y = yS + 0.05 - j * 0.05;
      const r = beltR(a) + 0.075;
      return [Math.sin(a) * r, y, Math.cos(a) * r];
    }, (i, j, p) => ({ kind: CK.woven, ex: [1, 1.5, 0], sk: nearTrunk(p), uv: [i / 48 * 2.4, p[1]] }));
    const hang = (a, len, w, k0) => {
      const r = beltR(a) + 0.085;
      const root = [Math.sin(a) * r, yS - 0.02, Math.cos(a) * r];
      const out1 = [Math.sin(a), 0, Math.cos(a)];
      const pts = [], sides = [], nrm = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        pts.push(v3.add(root, v3.add([0, -len * t, 0], v3.mul(out1, 0.04 * t + 0.05 * t * t))));
        sides.push(v3.mul(v3.norm(v3.cross([0, 1, 0], out1)), w * (1 - 0.15 * t)));
        nrm.push(out1);
      }
      strip(out, pts, sides, nrm, CK.woven, (p) => (p[1] > L.belt - 0.04 ? nearTrunk(p) : legSk(p)), (k) => (k / 8) ** 1.3 * 0.8, (k) => [(8 - k) / 8 * len, 1.2 + k0, 0]);
    };
    hang(-0.55, 0.62, 0.065, 0);
    hang(-0.75, 0.5, 0.05, 0.3);
    hang(1.15, 0.38, 0.022, 0.1);
    hang(1.3, 0.44, 0.02, 0.2);
    hang(1.45, 0.33, 0.024, 0.3);
    // The belt disc: turquoise in a bone ring, at the front.
    const fr = beltR(0) + 0.088;
    tube(out, [[0, yS - 0.025, fr - 0.004], [0, yS - 0.025, fr + 0.008]], 0.038, 14, CK.bone, () => nearTrunk([0, yS, fr]));
    tube(out, [[0, yS - 0.025, fr + 0.006], [0, yS - 0.025, fr + 0.014]], 0.022, 12, CK.turq, () => nearTrunk([0, yS, fr]), () => [0.35, 0, 0]);
  }
  // ---- the necklace: bone teeth and turquoise beads in an arc on the chest
  {
    const chestV = allV.filter((vi) => TORSO.has(dom(vi)) && B.P[vi][1] > L.belt + 0.2);
    const chR = sectionRadius(B, chestV, L.neck[1] - 0.12, 0.03, 48);
    for (let k = 0; k < 15; k++) {
      const a = (k / 14 - 0.5) * 1.5;
      const y = L.neck[1] - 0.06 - 0.08 * Math.cos(a * 0.9) ** 0.5 * (1 - Math.abs(a) / 1.2) - 0.03;
      const r = chR(a) + 0.02;
      const p = [Math.sin(a) * r, y, Math.cos(a) * r];
      const sk = nearTrunk(p);
      if (k % 3 === 1) tube(out, [p, v3.add(p, [0, -0.012, 0.002])], 0.009, 8, CK.turq, () => sk, () => [0.25, 0, 0]);
      else tube(out, [p, v3.add(p, [0, -0.03, 0.006]), v3.add(p, [0, -0.045, 0.012])], (q) => [0.006, 0.005, 0.0015][q], 6, CK.bone, () => sk);
    }
  }
  // ---- wrist wraps and a bead bracelet on each forearm
  for (const s of ['L', 'R']) {
    const W = B.head[BI[`wrist.${s}`]], E = B.head[BI[`lowerarm01.${s}`]];
    const ax = v3.norm(v3.sub(W, E));
    const armV = allV.filter((vi) => /^lowerarm/.test(dom(vi)) && Math.sign(B.P[vi][0]) === (s === 'L' ? 1 : -1));
    const near = nearestFinder(B, armV);
    for (let k = 0; k < 6; k++) {
      const c = v3.add(W, v3.mul(ax, -0.03 - k * 0.022));
      const r = 0.031 + k * 0.0025;
      const sk = near(c);
      tube(out, [v3.add(c, v3.mul(ax, -0.009)), v3.add(c, v3.mul(ax, 0.009))], r, 12, k === 2 ? CK.turq : CK.wrap, () => sk, () => [0.15, 0, 0]);
    }
  }
  // ---- braids: two over the chest, two down the back, with bone and turquoise beads
  {
    const eyeY = L.eyes[1];
    const defs = [
      { x: 0.072, z: hc[2] + 0.03, y: eyeY - 0.05, len: 0.5, fwd: 1 },
      { x: -0.072, z: hc[2] + 0.03, y: eyeY - 0.05, len: 0.48, fwd: 1 },
      { x: 0.05, z: hc[2] - 0.1, y: eyeY - 0.02, len: 0.62, fwd: -1 },
      { x: -0.05, z: hc[2] - 0.1, y: eyeY - 0.02, len: 0.64, fwd: -1 },
    ];
    for (const [d, br] of defs.entries()) {
      const pts = [];
      const back = shR(Math.PI) * 0.85 + 0.11;
      for (let k = 0; k <= 16; k++) {
        const t = k / 16;
        const y = br.y - br.len * t;
        let z = br.fwd > 0 ? br.z + 0.07 * smooth(0, 0.35, t) : -Math.max(-br.z + 0.02, back * smooth(0, 0.3, t) + (-br.z) * (1 - smooth(0, 0.3, t)));
        if (br.fwd > 0 && y < L.neck[1]) z = Math.max(z, beltR(0) * 0 + 0.16 + 0.02 * Math.sin(t * 3));
        pts.push([br.x * (1 + 0.6 * smooth(0, 0.4, t)), y, z]);
      }
      const sk = (p, k) => blendSk(one(BI.head), nearTrunk(p), smooth(0.1, 0.35, k / 16));
      tube(out, pts, (k) => 0.013 - k * 0.0003, 7, CK.hair, sk, () => [d, 0, 0], (k) => smooth(0.3, 1, k / 16) * 0.6);
      for (const t of [0.35, 0.55, 0.75, 0.97]) {
        const k = Math.round(t * 16);
        const p = pts[Math.min(16, k)], q = pts[Math.min(16, k + 1)] ?? p;
        const dir = v3.norm(v3.sub(q, p));
        tube(out, [p, v3.add(p, v3.mul(dir, 0.03))], 0.017, 8, t === 0.55 ? CK.turq : CK.bone, () => sk(p, k), () => [0.15, 0, 0], () => smooth(0.3, 1, t) * 0.6);
      }
    }
  }
  void nearAll; void isArm;
  return out;
}

// ---------------------------------------------------------------- the masks
/**
 * The four masks, each a carved shell fitted to her head: a radial function R(angle, height) from her own head and
 * neck vertices, plus 2.6 cm, plus each mask's relief. Eye holes are cut and backed with a dark recess.
 */
/** Per mask: its eye holes (angle, height, radii), cut exactly in the shader. */
const MASK_EYES = [];
function masks(src, B, L) {
  const out = new Piece();
  const { obj } = src;
  const dom = (vi) => BONES[B.bi[vi * 4]][0];
  const headV = [...new Set(obj.groups.body.flatMap((f) => f.map(([vi]) => vi)))].filter((vi) => dom(vi) === 'head' || dom(vi).startsWith('neck'));
  const C = [0, L.eyes[1], L.head[2] - 0.01];
  const eyeY = L.eyes[1];
  // Radius of the head per (angle, height) bin, outward from the vertical axis through C.
  const NA = 72, NY = 60, Y0 = eyeY - 0.2, Y1 = eyeY + 0.16;
  const grid = new Float32Array(NA * NY);
  for (const vi of headV) {
    const p = B.P[vi];
    const a = Math.atan2(p[0] - C[0], p[2] - C[2]);
    const ia = Math.round(((a + Math.PI) / (2 * Math.PI)) * NA) % NA;
    const iy = Math.round(((p[1] - Y0) / (Y1 - Y0)) * (NY - 1));
    if (iy < 0 || iy >= NY) continue;
    const r = Math.hypot(p[0] - C[0], p[2] - C[2]);
    for (let da = -1; da <= 1; da++) for (let dy = -1; dy <= 1; dy++) {
      const j = ((ia + da + NA) % NA) + Math.min(NY - 1, Math.max(0, iy + dy)) * NA;
      grid[j] = Math.max(grid[j], r);
    }
  }
  for (let pass = 0; pass < 6; pass++)
    for (let iy = 0; iy < NY; iy++) for (let ia = 0; ia < NA; ia++) {
      const j = ia + iy * NA;
      if (!grid[j]) grid[j] = Math.max(grid[(ia + 1) % NA + iy * NA], grid[(ia + NA - 1) % NA + iy * NA], iy > 0 ? grid[j - NA] : 0, iy < NY - 1 ? grid[j + NA] : 0);
    }
  const headR = (a, y) => {
    const fa = (((a + Math.PI) / (2 * Math.PI)) * NA + NA) % NA, fy = clamp(((y - Y0) / (Y1 - Y0)) * (NY - 1), 0, NY - 1.001);
    const ia = Math.floor(fa), iy = Math.floor(fy), ta = fa - ia, ty = fy - iy;
    const g = (i, j) => grid[(i % NA) + j * NA];
    return (g(ia, iy) * (1 - ta) + g(ia + 1, iy) * ta) * (1 - ty) + (g(ia, iy + 1) * (1 - ta) + g(ia + 1, iy + 1) * ta) * ty;
  };
  // A light blur of the radius over the face (the mask is carved, not a cast of her nose).
  const faceR = (a, y) => {
    let s = 0, w = 0;
    for (const da of [-0.12, -0.06, 0, 0.06, 0.12]) for (const dy of [-0.025, 0, 0.025]) {
      const k = Math.exp(-(da * da) / 0.01 - (dy * dy) / 0.0008);
      s += Math.max(headR(a + da, y + dy), 0.06) * k; w += k;
    }
    return Math.max(s / w, headR(a, y));
  };
  const eyeA = Math.atan2(L.eyes[0], L.eyes[2] - C[2]);
  const eyes = [eyeA, -eyeA];
  const sk = one(BI.head);
  const g = (x, s) => Math.exp(-(x * x) / (2 * s * s));
  const defs = {
    bison: { top: eyeY + 0.13, bot: eyeY - 0.155, wA: 1.45, eyeR: [0.16, 0.017],
      relief: (a, y) => 0.05 * g(a, 0.42) * g(y - (eyeY - 0.085), 0.045) + 0.014 * g(y - (eyeY + 0.035), 0.012) * g(a, 0.9) + 0.01 * g(y - (eyeY - 0.03), 0.04) * g(a, 0.3)
        - 0.012 * (g(a - 0.17, 0.05) + g(a + 0.17, 0.05)) * g(y - (eyeY - 0.105), 0.012),
      paint: (a, y) => Math.max(g(y - (eyeY + 0.05), 0.005), g(y - (eyeY + 0.07), 0.004), g(Math.abs(a) * 0.12 - (y - (eyeY - 0.025)) * 0.6, 0.004) * g(a, 0.45) * (y > eyeY - 0.09 ? 1 : 0)) * g(a, 1.0) },
    heron: { top: eyeY + 0.14, bot: eyeY - 0.155, wA: 1.42, eyeR: [0.15, 0.016],
      relief: (a, y) => 0.018 * g(a, 0.12) * smooth(eyeY - 0.1, eyeY + 0.08, y) + 0.008 * g(y - (eyeY + 0.03), 0.015) - 0.008 * smooth(0.5, 1.2, Math.abs(a)) * smooth(eyeY - 0.02, eyeY - 0.12, y),
      paint: (a, y) => Math.max(...eyes.map((e) => g(Math.abs(a - e) * 0.09 - Math.max(0, (y - eyeY - 0.025)) * 0.0 - 0.0, 0.006) * 0 + g(y - (eyeY + 0.028 + 0.06 * (Math.abs(a) - 0.35)), 0.007) * smooth(0.12, 0.25, Math.abs(a)) * smooth(1.1, 0.8, Math.abs(a)))) },
    serpent: { top: eyeY + 0.14, bot: eyeY - 0.175, wA: 1.42, eyeR: [0.17, 0.015],
      relief: (a, y) => 0.016 * g(y - (eyeY + 0.03), 0.016) * g(a, 0.8) + 0.03 * g(a, 0.3) * g(y - (eyeY - 0.07), 0.05) + 0.012 * (g(a - 0.5, 0.15) + g(a + 0.5, 0.15)) * g(y - (eyeY - 0.045), 0.02)
        - 0.008 * smooth(0.35, 1.0, Math.abs(a)) * smooth(eyeY - 0.05, eyeY - 0.17, y),
      paint: (a, y) => Math.max(g(Math.abs(a) - 0.52, 0.035) * smooth(eyeY + 0.06, eyeY - 0.02, y), g(Math.abs(a) - 0.2, 0.03) * smooth(eyeY - 0.03, eyeY - 0.08, y)) },
    owl: { top: eyeY + 0.12, bot: eyeY - 0.13, wA: 1.5, eyeR: [0.19, 0.022],
      relief: (a, y) => { const flat = 0.13 / Math.cos(Math.min(1.2, Math.abs(a)) * 0.85) - 0.13; return -0.4 * flat * g(y - eyeY, 0.1) + 0.012 * g(Math.hypot(a * 0.11, y - eyeY + 0.005) - 0.118, 0.006); },
      paint: (a, y) => Math.max(...eyes.map((e) => { const d = Math.hypot((a - e) * 0.1, y - eyeY); return g(d - 0.04, 0.006); }), g(Math.hypot(a * 0.11, y - eyeY + 0.005) - 0.105, 0.008), g(a, 0.06) * smooth(eyeY + 0.03, eyeY + 0.09, y)) },
  };
  for (const [m, name] of MASKS.entries()) {
    const D = defs[name];
    out.curStyle = m + 1;
    const NU = 56, NV = 52;
    const A = (i) => (i / NU - 0.5) * 2 * D.wA * 0.5 * 1.0;
    const Y = (j) => D.top - (D.top - D.bot) * (j / NV);
    // Shape outline: the cheeks round in towards the chin (rounded at the top too).
    const half = (y) => { const t = (D.top - y) / (D.top - D.bot); return D.wA * 0.5 * 1.3 * (name === 'owl' ? Math.sqrt(Math.max(0.05, 1 - (2 * t - 1) ** 2)) * 1.05 : (0.78 + 0.22 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5)) * (1 - 0.32 * smooth(0.55, 1, t))); };
    const inEye = (a, y) => eyes.some((e) => ((a - e) / D.eyeR[0]) ** 2 + ((y - eyeY) / D.eyeR[1]) ** 2 < 1);
    const P = (i, j, inset = 0) => {
      const y = Y(j), hw = half(y);
      const a = (i / NU - 0.5) * 2 * hw;
      const r = faceR(a, y) + 0.026 + D.relief(a, y) - inset;
      return [C[0] + Math.sin(a) * r, y, C[2] + Math.cos(a) * r];
    };
    const at = (i, j) => { const y = Y(j); const hw = half(y); return [(i / NU - 0.5) * 2 * hw, y]; };
    // The eye holes are cut in the shader along the exact ellipse (the grid would step them); the recess behind
    // reaches 1.08 and 1.3 radii.
    MASK_EYES[m] = [eyeA, eyeY, D.eyeR[0], D.eyeR[1]].map((x) => Math.round(x * 1e5) / 1e5);
    const keep = () => true;
    void inEye;
    const attrs = (i, j) => { const [a, y] = at(i, j); return { kind: CK.mask, ex: [clamp(D.paint(a, y), 0, 1), m, 0], sk, uv: [a * 0.12, y] }; };
    sheet(out, NU, NV, (i, j) => P(i, j), attrs, keep);
    // The back of the shell, 1.4 cm in, and its rim.
    const back = sheet(out, NU, NV, (i, j) => P(i, j, 0.014), (i, j) => ({ ...attrs(i, j), ex: [0, m, 1] }), () => false);
    void back;
    const rim = (pts) => {
      for (let k = 0; k + 1 < pts.length; k++) {
        const [i0, j0] = pts[k], [i1, j1] = pts[k + 1];
        const a0 = P(i0, j0), a1 = P(i1, j1), b0 = P(i0, j0, 0.014), b1 = P(i1, j1, 0.014);
        const n = v3.norm(v3.cross(v3.sub(a1, a0), v3.sub(b0, a0)));
        const ids = [a0, a1, b0, b1].map((p) => out.add(p, n, [0, 0], CK.mask, [0, m, 1], sk.bi, sk.bw, 0));
        out.tri.push(ids[0], ids[2], ids[1], ids[1], ids[2], ids[3]);
      }
    };
    const edge = [];
    for (let i = 0; i <= NU; i++) edge.push([i, 0]);
    for (let j = 1; j <= NV; j++) edge.push([NU, j]);
    for (let i = NU - 1; i >= 0; i--) edge.push([i, NV]);
    for (let j = NV - 1; j >= 0; j--) edge.push([0, j]);
    rim(edge);
    // Eye holes: a dark recess behind each, and the hole's own carved wall.
    for (const e of eyes) {
      const ring = [];
      for (let k = 0; k <= 24; k++) {
        const t = (k / 24) * Math.PI * 2;
        ring.push([e + Math.cos(t) * D.eyeR[0] * 1.08, eyeY + Math.sin(t) * D.eyeR[1] * 1.3]);
      }
      const pR = (a, y, inset) => { const r = faceR(a, y) + 0.026 + D.relief(a, y) - inset; return [C[0] + Math.sin(a) * r, y, C[2] + Math.cos(a) * r]; };
      for (let k = 0; k < 24; k++) {
        const [a0, y0] = ring[k], [a1, y1] = ring[k + 1];
        const q = [pR(a0, y0, -0.001), pR(a1, y1, -0.001), pR(a0, y0, 0.022), pR(a1, y1, 0.022)];
        const n = v3.norm(v3.cross(v3.sub(q[1], q[0]), v3.sub(q[2], q[0])));
        const ids = q.map((p, w) => out.add(p, n, [0, 0], w < 2 ? CK.mask : CK.dark, [0, m, 1], sk.bi, sk.bw, 0));
        out.tri.push(ids[0], ids[2], ids[1], ids[1], ids[2], ids[3]);
      }
      const ctr = pR(e, eyeY, 0.022);
      const nC = v3.norm(v3.sub(ctr, C));
      const ci = out.add(ctr, nC, [0, 0], CK.dark, [0, m, 0], sk.bi, sk.bw, 0);
      const rr = ring.map(([a, y]) => out.add(pR(a, y, 0.022), nC, [0, 0], CK.dark, [0, m, 0], sk.bi, sk.bw, 0));
      for (let k = 0; k < 24; k++) out.tri.push(ci, rr[k + 1], rr[k]);
    }
    const onMask = (a, y, lift = 0) => { const r = faceR(a, y) + 0.026 + D.relief(a, y) + lift; return [C[0] + Math.sin(a) * r, y, C[2] + Math.cos(a) * r]; };
    const outAt = (a) => [Math.sin(a), 0, Math.cos(a)];
    const inlay = (a, y, r, len = 0) => {
      const p = onMask(a, y, -0.002), n = outAt(a);
      tube(out, [p, v3.add(p, v3.mul(n, 0.007))], r, 12, CK.turq, () => sk, () => [1, 0, 0]);
      if (len) tube(out, [v3.add(p, [0, -r * 0.6, 0]), v3.add(p, [0, -r * 0.6 - len, 0.004])], r * 0.55, 8, CK.turq, () => sk, () => [1, 0, 0]);
    };
    // Cords with bone beads hanging from the mask's sides.
    const dangle = (a, y, len, beads) => {
      const p = onMask(a, y, 0.006);
      const pts = [0, 0.25, 0.5, 0.75, 1].map((t) => v3.add(p, [0, -len * t, 0.004 * t]));
      tube(out, pts, 0.004, 5, CK.cord, () => sk, () => [0, 0, 0], (k) => k / 4 * 0.5);
      for (const [t, kd] of beads) {
        const q = v3.add(p, [0, -len * t, 0.004 * t]);
        tube(out, [q, v3.add(q, [0, -0.028, 0])], kd === CK.turq ? 0.007 : 0.006, 7, kd, () => sk, () => [0.4, 0, 0], () => t * 0.5);
      }
    };
    if (name === 'bison') {
      inlay(0, eyeY + 0.055, 0.012, 0.012);
      inlay(0.13, eyeY + 0.05, 0.007); inlay(-0.13, eyeY + 0.05, 0.007);
      inlay(0, eyeY + 0.02, 0.006);
      // Horns: out from the temples, sweeping up and in; cord-wrapped bases.
      for (const s of [1, -1]) {
        const base = onMask(s * 0.62, eyeY + 0.085, -0.01);
        const pts = [];
        for (let k = 0; k <= 14; k++) {
          const t = k / 14;
          pts.push(v3.add(base, [s * (0.09 * Math.sin(t * 1.9) + 0.02 * t), 0.02 * t + 0.11 * t * t, -0.03 * t]));
        }
        tube(out, pts, (k) => 0.026 * (1 - k / 14) ** 0.8 + 0.002, 12, CK.horn, () => sk, (k) => [k / 14, 0, 0]);
        const wr = [];
        for (let k = 0; k <= 30; k++) { const t = k / 30; const c = v3.lerp(pts[0], pts[2], t); const ang = t * Math.PI * 10; wr.push(v3.add(c, [0, Math.cos(ang) * 0.029, Math.sin(ang) * 0.029])); }
        tube(out, wr, 0.0045, 5, CK.cord, () => sk);
        dangle(s * 0.68, eyeY - 0.02, 0.13, [[0.45, CK.bone], [0.7, CK.bone], [0.95, CK.bone]]);
      }
      // A fur fringe: shaggy cards round the edge and a beard below the muzzle.
      for (let k = 0; k < 46; k++) {
        const t = k / 45;
        const a = (t - 0.5) * 2 * 0.95;
        const y = D.top - 0.01 - 0.25 * (Math.abs(a) > 0.55 ? (Math.abs(a) - 0.55) / 0.4 : 0) * 0.9;
        const root = onMask(a, Math.min(y, D.top - 0.005), -0.004);
        const dir = v3.norm(v3.add(outAt(a), [0, 0.6 - Math.abs(a) * 0.8, 0]));
        card(out, root, dir, v3.norm(v3.cross([0, 1, 0], outAt(a))), 0.07 + 0.04 * hash(k), 0.05, CK.fur, [0.02, 0.6, 1], sk, (q) => q * 0.4);
      }
      for (let k = 0; k < 22; k++) {
        const a = (k / 21 - 0.5) * 1.6;
        const root = onMask(a, D.bot + 0.03 + 0.04 * Math.abs(a), -0.006);
        card(out, root, v3.norm([Math.sin(a) * 0.3, -1, 0.25]), v3.norm(v3.cross([0, 1, 0], outAt(a))), 0.08 + 0.05 * hash(k + 9), 0.045, CK.fur, [0.02, 0.6, 1], sk, (q) => q * 0.6);
      }
    } else if (name === 'heron') {
      inlay(0, eyeY + 0.05, 0.011, 0.014);
      inlay(0.75, eyeY - 0.05, 0.006); inlay(-0.75, eyeY - 0.05, 0.006);
      // The long beak, from between the eyes forward and down.
      const b0 = onMask(0, eyeY - 0.03, -0.01);
      const pts = [];
      for (let k = 0; k <= 12; k++) { const t = k / 12; pts.push(v3.add(b0, [0, -0.06 * t - 0.12 * t * t, 0.07 * t + 0.03 * t * t])); }
      tube(out, pts, (k) => 0.04 * (1 - k / 12) ** 0.9 + 0.002, 14, CK.mask, () => sk, (k) => [k > 2 ? 0.0 : 0, m, 0]);
      // A fan of grey feathers over the crown and long ones down the sides.
      for (let k = 0; k < 17; k++) {
        const t = k / 16;
        const a = (t - 0.5) * 1.5;
        const root = onMask(a * 0.6, D.top - 0.015, -0.012);
        const dir = v3.norm([Math.sin(a) * 0.8, 1, -0.35 + 0.1 * Math.cos(a)]);
        card(out, root, dir, v3.norm(v3.cross(dir, [0, 0, 1])), 0.16 + 0.07 * Math.cos(a * 1.8) + 0.02 * hash(k), 0.05, CK.feather, [k % 3 === 1 ? 5 : 6, 0, 0], sk, (q) => q * 0.5, [0, 0, -0.06]);
      }
      for (const s of [1, -1]) for (let k = 0; k < 5; k++) {
        const root = onMask(s * (0.72 + 0.04 * k), eyeY + 0.03 - k * 0.03, -0.004);
        card(out, root, v3.norm([s * 0.25, -1, -0.05]), [0, 0, 1], 0.2 + 0.03 * k, 0.045, CK.feather, [k % 2 ? 5 : 6, 0, 0], sk, (q) => q * 0.7);
        if (k === 1) dangle(s * 0.66, eyeY - 0.06, 0.12, [[0.5, CK.turq], [0.85, CK.bone]]);
      }
    } else if (name === 'serpent') {
      inlay(0.5, eyeY - 0.03, 0.006); inlay(-0.5, eyeY - 0.03, 0.006);
      inlay(0.3, eyeY + 0.06, 0.005); inlay(-0.3, eyeY + 0.06, 0.005);
      // The coiled snake over the brow: a body looping across the forehead, its head down at the centre.
      const pts = [];
      for (let k = 0; k <= 60; k++) {
        const t = k / 60;
        const a = (t - 0.5) * 1.9 * (1 - 0.15 * Math.sin(t * Math.PI));
        const y = eyeY + 0.07 + 0.04 * Math.sin(t * Math.PI * 3) + 0.03 * Math.sin(t * Math.PI);
        pts.push(onMask(a, y, 0.012 + 0.006 * Math.sin(t * Math.PI * 3 + 1)));
      }
      const hd = onMask(0, eyeY + 0.035, 0.02);
      pts.push(v3.lerp(pts[60], hd, 0.5), hd);
      tube(out, pts, (k) => (k >= 61 ? 0.016 : 0.012 * Math.min(1, (k + 3) / 12)), 10, CK.snake, () => sk, (k) => [k / 62, m, 0]);
      inlay(0.03, eyeY + 0.042, 0.0035); inlay(-0.03, eyeY + 0.042, 0.0035);
      // Fangs under the mouth slit.
      for (const s of [1, -1]) {
        const p = onMask(s * 0.09, eyeY - 0.118, 0.004);
        tube(out, [p, v3.add(p, [0, -0.025, 0.004]), v3.add(p, [0, -0.04, 0.006])], (k) => [0.007, 0.005, 0.0008][k], 8, CK.bone, () => sk);
      }
      // Braided cords down the sides.
      for (const s of [1, -1]) {
        const p = onMask(s * 0.6, eyeY + 0.02, 0.004);
        for (const off of [0, 1]) {
          const pts2 = [];
          for (let k = 0; k <= 20; k++) { const t = k / 20; const ang = t * Math.PI * 8 + off * Math.PI; pts2.push(v3.add(p, [Math.cos(ang) * 0.005, -0.2 * t, Math.sin(ang) * 0.005 + 0.01 * t])); }
          tube(out, pts2, 0.0045, 5, CK.cord, () => sk, () => [0, 0, 0], (k) => k / 20 * 0.5);
        }
        const q = v3.add(p, [0, -0.205, 0.01]);
        tube(out, [q, v3.add(q, [0, -0.025, 0])], 0.008, 8, CK.turq, () => sk, () => [0.5, 0, 0], () => 0.5);
      }
    } else {
      inlay(0, eyeY + 0.07, 0.009, 0.012);
      for (const e of eyes) inlay(e * 1.75, eyeY - 0.005, 0.0055);
      // The hooked beak between the eyes.
      const b0 = onMask(0, eyeY - 0.005, -0.004);
      const pts = [];
      for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(v3.add(b0, [0, -0.075 * t, 0.028 * Math.sin(t * Math.PI * 0.8)])); }
      tube(out, pts, (k) => 0.018 * (1 - k / 10) ** 0.7 + 0.002, 12, CK.horn, () => sk, (k) => [k / 10, 0, 0]);
      // A mane of barred feathers round the disc, longer below.
      for (let k = 0; k < 40; k++) {
        const t = k / 40;
        const ang = t * Math.PI * 2;
        const a = Math.sin(ang) * 0.82, y = eyeY - 0.005 + Math.cos(ang) * 0.125;
        const root = onMask(a, y, -0.012);
        const radial = v3.norm(v3.add(v3.mul([Math.sin(ang), Math.cos(ang), 0], 1), v3.mul(outAt(a), -0.35)));
        const len = 0.1 + 0.08 * smooth(-0.2, 1, -Math.cos(ang)) + 0.03 * hash(k);
        card(out, root, radial, v3.norm(v3.cross(radial, outAt(a))), len, 0.045, CK.feather, [k % 4 === 0 ? 7 : 4, 0, 0], sk, (q) => q * 0.5, [0, -0.08, 0]);
      }
      for (const s of [1, -1]) dangle(s * 0.95, eyeY - 0.07, 0.14, [[0.5, CK.bone], [0.8, CK.turq]]);
    }
  }
  out.curStyle = 0;
  return out;
}

// ---------------------------------------------------------------- the staff
function staff(B) {
  const out = new Piece();
  const wr = BI['wrist.R'];
  const W = B.head[wr];
  const handDir = v3.norm(v3.sub(B.handTip[1], W));
  const perp = (ax, v) => v3.norm(v3.sub(v, v3.mul(ax, v3.dot(v, ax))));
  const thumb = perp(handDir, [0, 0, 1]);
  const gripOff = v3.mul(v3.sub(B.handTip[1], W), 0.5);
  const grip = v3.add(W, gripOff);
  const sk = one(wr);
  const side = v3.norm(v3.cross(thumb, handDir));
  const along = (t, wob = 1) => v3.add(v3.add(grip, v3.mul(thumb, t)), v3.add(v3.mul(handDir, wob * (0.018 * Math.sin(t * 5.3) + 0.008 * Math.sin(t * 13.1))), v3.mul(side, wob * 0.014 * Math.sin(t * 3.7 + 1))));
  // The shaft: 1.05 m below the grip to 0.78 m above it, twisted and knotted.
  const ts = [];
  for (let k = 0; k <= 40; k++) ts.push(-1.05 + (1.83 * k) / 40);
  tube(out, ts.map((t) => along(t)), (k) => 0.019 + 0.003 * Math.sin(k * 1.9) + (k > 37 ? -0.004 : 0) + 0.004 * Math.exp(-(((k - 9) / 1.2) ** 2)) + 0.003 * Math.exp(-(((k - 27) / 1.0) ** 2)) - (k < 2 ? 0.005 : 0), 10, CK.drift, () => sk, (k) => [ts[k], 0, 0]);
  // Three tines from the top curling round the crystals.
  const top = along(0.78);
  const cc = v3.add(grip, v3.mul(thumb, 0.9));
  for (let s = 0; s < 3; s++) {
    const ang = (s / 3) * Math.PI * 2 + 0.4;
    const out1 = v3.add(v3.mul(handDir, Math.cos(ang)), v3.mul(side, Math.sin(ang)));
    const pts = [];
    for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(v3.add(v3.add(top, v3.mul(thumb, 0.2 * t)), v3.mul(out1, 0.045 * Math.sin(t * Math.PI * 0.85) + 0.012 * t))); }
    tube(out, pts, (k) => 0.012 * (1 - k / 10) + 0.003, 6, CK.drift, () => sk, (k) => [0.78 + k * 0.02, 0, 0]);
  }
  // The crystal cluster.
  const cr = [[0, 0, 0, 0.018, 0.13], [0.6, 0.35, 1, 0.013, 0.09], [-0.5, 0.4, 2, 0.012, 0.08], [0.2, -0.55, 3, 0.011, 0.075], [-0.3, -0.4, 4, 0.01, 0.06], [0.45, -0.1, 5, 0.009, 0.055]];
  for (const [u, w, seed, r, len] of cr) {
    const ax = v3.norm(v3.add(thumb, v3.add(v3.mul(handDir, u * 0.7), v3.mul(side, w * 0.7))));
    crystal(out, v3.add(cc, v3.add(v3.mul(handDir, u * 0.012), v3.mul(side, w * 0.012))), ax, r, len, 6, sk, seed * 13);
  }
  // Cord wraps (helices): at the grip and below the head.
  const helix = (t0, t1, turns, r) => {
    const pts = [];
    for (let k = 0; k <= turns * 10; k++) { const t = k / (turns * 10); const ang = t * turns * Math.PI * 2; const c = along(t0 + (t1 - t0) * t); pts.push(v3.add(c, v3.add(v3.mul(handDir, Math.cos(ang) * r), v3.mul(side, Math.sin(ang) * r)))); }
    tube(out, pts, 0.0042, 5, CK.cord, () => sk);
  };
  helix(-0.07, 0.07, 6, 0.022);
  helix(0.6, 0.7, 4, 0.021);
  helix(-0.5, -0.44, 3, 0.022);
  // Dangles and dyed strips, hanging from below the head (along the staff, towards its foot).
  const hangFrom = (t, off) => v3.add(along(t), v3.add(v3.mul(handDir, Math.cos(off) * 0.024), v3.mul(side, Math.sin(off) * 0.024)));
  for (const [k, off] of [[0, 0.5], [1, 2.4], [2, 4.2]]) {
    const p = hangFrom(0.66, off);
    const len = 0.12 + 0.05 * k;
    const outv = v3.add(v3.mul(handDir, Math.cos(off)), v3.mul(side, Math.sin(off)));
    const pts = [0, 0.33, 0.66, 1].map((t) => v3.add(v3.add(p, v3.mul(thumb, -len * t)), v3.mul(outv, 0.01 * t)));
    tube(out, pts, 0.0035, 5, CK.cord, () => sk, () => [0, 0, 0], (q) => q / 3 * 0.7);
    const end = pts[3];
    tube(out, [end, v3.add(end, v3.mul(thumb, -0.03))], k === 1 ? 0.008 : 0.006, 7, k === 1 ? CK.turq : CK.bone, () => sk, () => [0.5, 0, 0], () => 0.7);
    const mid = pts[1];
    tube(out, [mid, v3.add(mid, v3.mul(thumb, -0.012))], 0.006, 7, CK.bone, () => sk, () => [0, 0, 0], () => 0.3);
  }
  for (const [k, off] of [[0, 1.4], [1, 3.4]]) {
    const p = hangFrom(0.64, off);
    const outv = v3.add(v3.mul(handDir, Math.cos(off)), v3.mul(side, Math.sin(off)));
    const len = 0.3 + 0.08 * k;
    const pts = [], sides = [], nrm = [];
    for (let q = 0; q <= 6; q++) { const t = q / 6; pts.push(v3.add(v3.add(p, v3.mul(thumb, -len * t)), v3.mul(outv, 0.02 * t))); sides.push(v3.mul(v3.norm(v3.cross(thumb, outv)), 0.018)); nrm.push(outv); }
    strip(out, pts, sides, nrm, CK.woven, () => sk, (q) => (q / 6) * 0.9, (q) => [(6 - q) / 6 * len, 1.2, 0]);
  }
  return { piece: out, thumb, gripOff, crystal: cc, top: v3.add(grip, v3.mul(thumb, 1.02)), foot: v3.add(grip, v3.mul(thumb, -1.05)) };
}

// ---------------------------------------------------------------- clips
export const CALLER_CLIPS = [
  { name: 'idle', file: '77_02', kind: 'loop', period: [3.5, 5], from: 1, to: 7.5, layer: 'idle' },
  { name: 'walk', file: '35_01', kind: 'loop', period: [0.9, 1.5], from: 0.4, to: 2.9, gait: true, layer: 'walk' },
  { name: 'run', file: '35_18', kind: 'loop', period: [0.55, 0.9], from: 0.15, to: 1.4, gait: true, layer: 'run' },
  { name: 'turn-left', file: '69_16', kind: 'turn', len: 1.6, layer: 'turn' },
  { name: 'cast-small', file: '77_02', kind: 'once', from: 1.0, to: 3.4, layer: 'castSmall' },
  { name: 'cast-big', file: '77_02', kind: 'once', from: 1.0, to: 4.4, layer: 'castBig' },
  { name: 'channel', file: '77_02', kind: 'loop', period: [2.8, 3.6], from: 1, to: 7.5, layer: 'channel' },
  { name: 'strike', file: '02_07', kind: 'once', from: 0.0, to: 1.9 },
  { name: 'flinch', file: '77_02', kind: 'once', from: 1.0, to: 1.8, post: 'flinchFront', layer: 'keepUp' },
  { name: 'knock-back', file: '90_18', kind: 'once', from: 0.5, to: 1.7, anchor: 'start' },
  { name: 'get-up-back', file: '140_08', kind: 'once', from: 1.8, to: 5.6, anchor: 'end', faceAt: 'end' },
  { name: 'die', file: '90_18', kind: 'once', from: 0.5, to: 2.6, anchor: 'start' },
  { name: 'appear', file: '23_03', kind: 'once', from: 4.1, to: 6.4, layer: 'appear' },
  { name: 'prayer', file: '77_02', kind: 'loop', period: [3.5, 5], from: 1, to: 7.5, layer: 'prayer' },
];
/** Seconds into each play-once clip where the light is released (the renderer's cue). */
export const CALLER_CUES = { 'cast-small': 0.85, 'cast-big': 1.6, appear: 0.0, strike: 0.85 };

export function bakeCaller(src) {
  const B = buildBody(src, CALLER_BODY);
  const L = landmarks(B);
  let eyes = [0, 0, 0], k = 0;
  for (const f of src.obj.groups['helper-l-eye']) for (const [vi] of f) { eyes = v3.add(eyes, B.P[vi]); k++; }
  L.eyes = v3.mul(eyes, 1 / k);
  const st = staff(B);
  const layers = makeCallerLayers(BONES, BI, { thumb: st.thumb, gripOff: st.gripOff });
  const cache = {};
  const clips = [];
  for (const c of CALLER_CLIPS) {
    const baked = bakeClip(c, B, cache);
    if (c.layer) layers[c.layer](baked.frames, { fps: FPS, loopN: baked.frames.length });
    clips.push(baked);
    if (c.name === 'turn-left') {
      const raw = bakeClip({ ...c }, B, cache);
      const m = mirrorClip(raw, 'turn-right');
      layers.turn(m.frames, { fps: FPS, loopN: m.frames.length });
      clips.push(m);
    }
  }
  const body = bodyParts(src, B, L);
  const mk = masks(src, B, L);
  const full = new Piece();
  full.append(body);
  full.append(mk);
  full.append(st.piece);
  const far = simplifyPiece(full, 3000);
  return { B, L, clips, levels: [full, far], staff: st, layers };
}

function write(r) {
  const F = 14;
  const vf = [], vb = [], ix = [];
  const lods = [];
  let vOff = 0, iOff = 0;
  for (const piece of r.levels) {
    for (let i = 0; i < piece.count; i++) {
      vf.push(...piece.pos.slice(i * 3, i * 3 + 3), ...piece.nrm.slice(i * 3, i * 3 + 3), ...piece.uv.slice(i * 2, i * 2 + 2), piece.kind[i], ...piece.ex.slice(i * 3, i * 3 + 3), piece.spring[i], piece.style[i]);
      const w = piece.bw.slice(i * 4, i * 4 + 4);
      const wq = w.map((x) => Math.round(x * 255));
      wq[0] += 255 - wq.reduce((a, x) => a + x, 0);
      vb.push(...piece.bi.slice(i * 4, i * 4 + 4), ...wq);
    }
    for (const t of piece.tri) ix.push(t);
    lods.push({ vOff, vCount: piece.count, iOff, iCount: piece.tri.length });
    vOff += piece.count; iOff += piece.tri.length;
  }
  const { B } = r;
  const clips = r.clips.map((c) => ({ name: c.name, kind: c.kind, loop: c.loop, frames: c.frames.length, rows: c.frames.length + (c.loop ? 1 : 0), speed: +c.speed.toFixed(3), source: c.source, cue: CALLER_CUES[c.name] ?? null }));
  let start = 0;
  for (const c of clips) { c.start = start; start += c.rows; }
  const anim = new Uint16Array(start * BONES.length * 8);
  let o = 0;
  for (const c of r.clips)
    for (const f of c.loop ? [...c.frames, c.frames[0]] : c.frames)
      for (let b = 0; b < BONES.length; b++) {
        const q = f.rot[b];
        const t = v3.sub(f.pos[b], quat.rotate(q, B.head[b]));
        for (const x of [...q, ...t, 0]) anim[o++] = half(x);
      }
  const vfA = new Float32Array(vf), vbA = new Uint8Array(vb), ixA = new Uint32Array(ix);
  const parts = [];
  const layout = {};
  let off = 0;
  for (const [name, arr] of [['vertices', vfA], ['bones', vbA], ['indices', ixA], ['anim', anim]]) {
    layout[name] = { offset: off, bytes: arr.byteLength };
    parts.push(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
    const padded = (arr.byteLength + 3) & ~3;
    if (padded > arr.byteLength) parts.push(Buffer.alloc(padded - arr.byteLength));
    off += padded;
  }
  writeFileSync(`${OUT}/caller.bin`, Buffer.concat(parts));
  const r4 = (a) => a.map((x) => +x.toFixed(4));
  const manifest = {
    note: 'Step 7d: the Spiritcaller (MakeHuman CC0 body, CMU motion capture, clothing, masks and staff built in code). See docs/LICENSES.md.',
    floatsPerVertex: F, vertexLayout: 'pos3 nrm3 uv2 kind1 ex3 spring1 style1 | bones: bi4 bw4 (u8)', indexType: 'u32',
    kinds: CK, masks: MASKS, maskEyes: MASK_EYES, bones: BONES.map(([n, p]) => ({ name: n, parent: p === null ? -1 : BONE_INDEX[p] })),
    fps: FPS, framesPerBody: start, clips, height: B.body.height, head: B.head.map(r4),
    staff: { crystal: r4(r.staff.crystal), top: r4(r.staff.top), foot: r4(r.staff.foot), bone: BI['wrist.R'] },
    eyes: r4(r.L.eyes), lods, layout,
  };
  writeFileSync(`${OUT}/caller.json`, JSON.stringify(manifest));
  return { bytes: off, verts: vfA.length / F, tris: lods.map((l) => l.iCount / 3) };
}

if (process.argv[1] && process.argv[1].endsWith('caller.mjs')) {
  await MeshoptSimplifier.ready;
  const t0 = Date.now();
  const r = bakeCaller(loadSources());
  for (const c of r.clips) console.log(`  clip ${c.name.padEnd(12)} ${c.source.padEnd(17)} ${String(c.frames.length).padStart(4)} frames`);
  const w = write(r);
  console.log(`Saved ${OUT}/caller.bin (${(w.bytes / 1e6).toFixed(2)} MB, ${w.verts} vertices, triangles ${w.tris.join(' / ')}) and caller.json in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
