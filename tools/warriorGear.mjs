// Step 7e: the warriors' and the Wanderer's gear, fitted to each Kin body (they keep the Kin's body, face and hair;
// their own clothes go over the Kin's). Vertex style 200 + 10 x role: shown only for that role (src/render/kin.ts).
//   1 Shieldbearer: boiled-hide and bone plate armour over the chest, a bison-fur mantle, a horned headband, a round
//     hide shield on a bent-wood frame on the left forearm (the tribe animal painted on it), a stone-tipped spear.
//   2 Emberthrower: a leather apron, a dyed head wrap, wrapped shins (soot on the arms is in the shader).
//   3 Truthsinger: a long fringed hide robe painted with spirals and a dyed band, a hand drum on the left forearm, a
//     bone rattle in the right hand.
//   4 Shade: a wolf-pelt hood and a short dark shoulder wrap, a wrist cord; nothing dyed.
//   5 Wanderer: a ragged fur shawl and a torn fur-and-hide skirt; nothing dyed.
// (The Shade's and the Wanderer's Kin sash is drawn undyed by the shader.)
import { BONES, BONE_INDEX, KIND, Piece, nearestFinder, sectionRadius, strip, tube } from './units.mjs';
import { v3 } from './unitlib.mjs';

export const ROLE_STYLE = (role) => 200 + 10 * role;
/** New kinds (after the Kin's 0..15). */
export const WKIND = { fur: 16, plate: 17, robe: 18, dark: 19, shield: 20, apron: 21, flame: 22 };

const one = (b) => ({ bi: [b, 0, 0, 0], bw: [1, 0, 0, 0] });
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/** A grid of quads: P(i, j) a point, attrs(i, j, p) its kind, ex, skin, spring and uv. */
function sheet(piece, nu, nv, P, attrs) {
  const pts = [];
  for (let j = 0; j <= nv; j++) { pts.push([]); for (let i = 0; i <= nu; i++) pts[j].push(P(i, j)); }
  const id = [];
  for (let j = 0; j <= nv; j++) {
    id.push([]);
    for (let i = 0; i <= nu; i++) {
      const p = pts[j][i];
      const a = pts[j][Math.min(nu, i + 1)], b = pts[j][Math.max(0, i - 1)], c = pts[Math.min(nv, j + 1)][i], d = pts[Math.max(0, j - 1)][i];
      const n = v3.norm(v3.cross(v3.sub(a, b), v3.sub(c, d)));
      const at = attrs(i, j, p);
      id[j].push(piece.add(p, n, at.uv ?? [i / nu, j / nv], at.kind, at.ex ?? [0, 0, 0], at.sk.bi, at.sk.bw, at.spring ?? 0));
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) piece.tri.push(id[j][i], id[j + 1][i], id[j][i + 1], id[j][i + 1], id[j + 1][i], id[j + 1][i + 1]);
}

/**
 * The gear for one body. detail 0 full, 1 lighter, 2 lightest (fewer rings and sides).
 * Rings are built round the body's vertical axis from its own sections, so every body gets its own fit.
 */
export function warriorGear(src, body, L, detail, piece = new Piece()) {
  const { obj } = src;
  const dom = (vi) => BONES[body.bi[vi * 4]][0];
  const allV = [...new Set(obj.groups.body.flatMap((f) => f.map(([vi]) => vi)))];
  const trunkV = allV.filter((vi) => /^(spine|neck|clavicle|root|pelvis)/.test(dom(vi)) || dom(vi) === 'root');
  const nearTrunk = nearestFinder(body, trunkV);
  // The body without its arms (the hands hang at belt height): the width every ring is fitted to.
  const armRe = /arm|wrist|finger|metacarpal|thumb|hand/;
  const torsoV = allV.filter((vi) => !armRe.test(dom(vi)) && !/head|neck|eye|jaw|tongue|ear/.test(dom(vi)) || /^neck/.test(dom(vi)));
  const headV = allV.filter((vi) => dom(vi) === 'head' || dom(vi).startsWith('neck'));
  const tightsV = [...new Set(obj.groups['helper-tights'].flatMap((f) => f.map(([vi]) => vi)))];
  const hipNear = nearestFinder(body, tightsV.filter((vi) => !/arm|wrist|clavicle|shoulder|finger|metacarpal/.test(dom(vi))));
  const res = [1, 0.6, 0.35][detail];
  const nA = (n) => Math.max(8, Math.round(n * res));
  const nR = (n) => Math.max(2, Math.round(n * Math.sqrt(res)));
  const sides = [7, 5, 4][detail];
  const sh = L.shoulderL[1];
  const legSk = (p) => {
    const share = 0.4 * (1 - smooth(L.knee, L.belt, p[1]));
    const tL = Math.min(1, Math.max(0, 0.5 + p[0] / 0.14));
    const bi = [BONE_INDEX.root, BONE_INDEX['upperleg01.L'], BONE_INDEX['upperleg01.R'], 0];
    const bw = [1 - share, share * tL, share * (1 - tL), 0];
    return { bi, bw };
  };
  const ringSk = (p) => (p[1] > L.belt ? nearTrunk(p) : legSk(p));
  /** A ring sheet round the trunk between heights y0 (top) and y1, radius from the body's sections (+ out). */
  const ringRads = (verts, ys, band = 0.03) => ys.map((y) => sectionRadius(body, verts, y, band, 48));
  const smoothR = (rad, a) => { let r = 0; for (let k = -3; k <= 3; k++) r = Math.max(r, rad(a + k * 0.09) * (1 - Math.abs(k) * 0.012)); return r; };
  const band = (kind, y0, y1, rows, cols, out0, flare, tone, verts, opts = {}) => {
    const ys = Array.from({ length: rows + 1 }, (_, j) => y0 - (y0 - y1) * (j / rows));
    const rads = ringRads(verts, ys);
    sheet(piece, cols, rows, (i, j) => {
      const a = (i / cols) * Math.PI * 2 + (opts.a0 ?? 0);
      const t = j / rows;
      const r = smoothR(rads[j], a) + out0 + flare * t * t + (opts.wob ?? 0) * Math.sin(a * 11 + j) * t;
      return [Math.sin(a) * r, ys[j], Math.cos(a) * r];
    }, (i, j, p) => ({ kind, ex: [(rows - j) / rows * (y0 - y1), tone, opts.ex2?.(i, j) ?? 0], sk: opts.sk ? opts.sk(p) : ringSk(p), spring: opts.spring ? opts.spring(j / rows) : 0, uv: [i / cols * (opts.u ?? 2), ys[j]] }));
  };
  const hood = (kind, tone, offset, frontOpen) => {
    // A shell over the head and neck (the Kin's own head vertices, pushed out), open at the face.
    const hc = L.head;
    const faces = obj.groups.body.filter((f) => f.every(([vi]) => {
      if (!headV.includes(vi)) return false;
      const p = body.P[vi];
      if (p[1] < L.neck[1] - 0.02) return false;
      const front = p[2] > hc[2] + 0.03 && Math.abs(p[0]) < frontOpen && p[1] < L.eyes[1] + 0.06 && p[1] > L.eyes[1] - 0.16;
      return !front;
    }));
    const N = body.P.map(() => [0, 0, 0]);
    for (const f of faces) for (let k = 1; k + 1 < f.length; k++) {
      const a = body.P[f[0][0]], b = body.P[f[k][0]], c = body.P[f[k + 1][0]];
      const n = v3.cross(v3.sub(b, a), v3.sub(c, a));
      for (const [vi] of [f[0], f[k], f[k + 1]]) N[vi] = v3.add(N[vi], n);
    }
    const map = new Map();
    const idx = (vi) => {
      if (map.has(vi)) return map.get(vi);
      const n = v3.norm(N[vi]);
      const p = v3.add(body.P[vi], v3.mul(n, offset * (body.P[vi][1] > L.eyes[1] + 0.05 ? 1.25 : 1)));
      const id = piece.add(p, n, [Math.atan2(p[0], p[2] - hc[2]) * 0.5, p[1]], kind, [1, tone, 0], ...Object.values(one(BONE_INDEX.head)), 0);
      map.set(vi, id);
      return id;
    };
    for (const f of faces) for (let k = 1; k + 1 < f.length; k++) piece.tri.push(idx(f[0][0]), idx(f[k][0]), idx(f[k + 1][0]));
  };
  // Hands: a grip in each wrist's rest frame (as the Kin's props: the handle runs across the palm, thumb forward).
  const wr = BONE_INDEX['wrist.R'], wl = BONE_INDEX['wrist.L'];
  const WR = body.head[wr];
  const handDirR = v3.norm(v3.sub(body.handTip[1], WR));
  const gripR = v3.add(WR, v3.mul(v3.sub(body.handTip[1], WR), 0.5));
  const perp = (ax, v) => v3.norm(v3.sub(v, v3.mul(ax, v3.dot(v, ax))));
  const thumbR = perp(handDirR, [0, 0, 1]);
  const skR = () => one(wr);
  // The left forearm: shield and drum sit on its outer side.
  const la = BONE_INDEX['lowerarm01.L'];
  const E = body.head[la], WL = body.head[wl];
  const armAx = v3.norm(v3.sub(WL, E));
  const outL = perp(armAx, [1, 0, 0]);
  const fwdL = v3.norm(v3.cross(outL, armAx));
  const midL = v3.lerp(E, WL, 0.55);
  const skL = () => one(la);
  const disc = (centre, nrm, up, radius, kind, rings, segs, ex) => {
    const right = v3.norm(v3.cross(nrm, up));
    const ids = [piece.add(centre, nrm, [0.5, 0.5], kind, ex(0, 0), ...Object.values(skL()), 0)];
    for (let r = 1; r <= rings; r++) for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2, rr = (r / rings) * radius;
      const bulge = -0.025 * (1 - (r / rings) ** 2);
      const p = v3.add(centre, v3.add(v3.add(v3.mul(up, Math.cos(a) * rr), v3.mul(right, Math.sin(a) * rr)), v3.mul(nrm, -bulge)));
      ids.push(piece.add(p, nrm, [0.5 + Math.sin(a) * r / rings * 0.5, 0.5 + Math.cos(a) * r / rings * 0.5], kind, ex(r / rings, a), ...Object.values(skL()), 0));
    }
    const at = (r, s) => ids[r === 0 ? 0 : 1 + (r - 1) * (segs + 1) + s];
    for (let s = 0; s < segs; s++) piece.tri.push(at(0, 0), at(1, s), at(1, s + 1));
    for (let r = 1; r < rings; r++) for (let s = 0; s < segs; s++) piece.tri.push(at(r, s), at(r + 1, s), at(r, s + 1), at(r, s + 1), at(r + 1, s), at(r + 1, s + 1));
    return right;
  };

  // ---------------- 1 Shieldbearer
  piece.curStyle = ROLE_STYLE(1);
  // Plate armour: overlapping rows of boiled hide and bone plates from the belt to under the arms.
  for (let k = 0; k < (detail === 2 ? 2 : 4); k++) {
    const y0 = sh - 0.1 - k * (detail === 2 ? 0.2 : 0.1), y1 = y0 - (detail === 2 ? 0.23 : 0.13);
    band(WKIND.plate, y0, y1, nR(2), nA(40), 0.018 + k * 0.003, 0.01, k % 2, torsoV, { u: 14 });
  }
  // The bison-fur mantle: over the shoulders and down the back to the shoulder blades.
  {
    const rads = ringRads(torsoV, [sh - 0.02]);
    const rows = nR(5), cols = nA(48);
    sheet(piece, cols, rows, (i, j) => {
      const a = (i / cols) * Math.PI * 2;
      const t = j / rows;
      const y = L.neck[1] + 0.01 - t * 0.3 * (0.75 + 0.25 * Math.abs(Math.cos(a)));
      const r = Math.max(0.1, rads[0](a) * (0.55 + 0.5 * smooth(0, 0.45, t))) + 0.05 + 0.03 * t + 0.012 * hash(i * 3 + j);
      return [Math.sin(a) * r, y, Math.cos(a) * r];
    }, (i, j, p) => ({ kind: WKIND.fur, ex: [(rows - j) / rows * 0.3, 0.2, 0], sk: nearTrunk(p), spring: (j / rows) * 0.25, uv: [i / cols * 2.5, p[1]] }));
  }
  // The horned headband: a hide band round the brow, two bison horns.
  {
    const rads = ringRads(headV, [L.eyes[1] + 0.06]);
    const cols = nA(36);
    sheet(piece, cols, 1, (i, j) => {
      const a = (i / cols) * Math.PI * 2;
      const r = rads[0](a) + 0.008;
      return [Math.sin(a) * r, L.eyes[1] + 0.075 - j * 0.028, Math.cos(a) * r];
    }, (i) => ({ kind: KIND.wrap, ex: [0, 0, 0], sk: one(BONE_INDEX.head), uv: [i / cols, 0] }));
    for (const sx of [1, -1]) {
      const r0 = rads[0](sx * 1.25) + 0.01;
      const root = [sx * Math.sin(1.25) * r0, L.eyes[1] + 0.07, Math.cos(1.25) * r0 + 0.01];
      const pts = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => v3.add(root, [sx * (0.11 * t - 0.02 * t * t), 0.1 * t * t + 0.02 * t, 0.05 * t * t]));
      tube(piece, pts, (k) => [0.026, 0.024, 0.02, 0.015, 0.009, 0.002][k], sides, KIND.bone, () => one(BONE_INDEX.head), (k) => [k / 5, 0, 0]);
    }
  }
  // The shield: a 0.62 m round of hide on a bent-wood hoop, strapped to the outer left forearm.
  {
    const centre = v3.add(midL, v3.mul(outL, 0.07));
    const segs = nA(28);
    disc(centre, outL, armAx, 0.31, WKIND.shield, nR(5), segs, (r, a) => [r, a, 0]);
    const hoop = Array.from({ length: segs + 1 }, (_, s) => { const a = (s / segs) * Math.PI * 2; const right = v3.norm(v3.cross(outL, armAx)); return v3.add(centre, v3.add(v3.mul(armAx, Math.cos(a) * 0.31), v3.mul(right, Math.sin(a) * 0.31))); });
    tube(piece, hoop, 0.012, sides - 1, KIND.wood, skL);
  }
  // The spear: a 2.1 m shaft through the right fist, a knapped stone head lashed on, a dyed strip below it.
  {
    const ax = thumbR;
    const a = v3.add(gripR, v3.mul(ax, -0.75)), h = v3.add(gripR, v3.mul(ax, 1.3));
    tube(piece, [0, 0.25, 0.5, 0.75, 1].map((t) => v3.lerp(a, h, t)), 0.016, sides - 1, KIND.wood, skR);
    const side = perp(ax, handDirR);
    tube(piece, [h, v3.add(h, v3.mul(ax, 0.06)), v3.add(h, v3.mul(ax, 0.16)), v3.add(h, v3.mul(ax, 0.22))], (k) => [0.02, 0.032, 0.022, 0.002][k], 4, KIND.stone, skR);
    tube(piece, [v3.add(h, v3.mul(ax, -0.02)), v3.add(h, v3.mul(ax, 0.04))], 0.02, 6, KIND.cord, skR);
    strip(piece, [0, 0.1, 0.2].map((t) => v3.add(v3.add(h, v3.mul(ax, -0.06)), v3.mul(side, t))), [0, 1, 2].map(() => v3.mul(ax, -0.03)), [0, 1, 2].map(() => perp(ax, [0, 0, 1])), KIND.sash, skR, (k) => k * 0.3);
  }

  // ---------------- 2 Emberthrower
  piece.curStyle = ROLE_STYLE(2);
  // The leather apron: a front panel from the chest to the knees, tied round the neck and waist.
  {
    const rads = ringRads(torsoV, Array.from({ length: 9 }, (_, j) => L.belt + 0.2 - (L.belt + 0.2 - (L.knee + 0.02)) * (j / 8)));
    const cols = nA(14), rows = 8;
    sheet(piece, cols, rows, (i, j) => {
      const a = (i / cols - 0.5) * (1.1 + 0.25 * (j / rows));
      const y = L.belt + 0.2 - (L.belt + 0.2 - (L.knee + 0.02)) * (j / rows);
      const r = smoothR(rads[j], a) + 0.03 + 0.05 * (j / rows) ** 2;
      return [Math.sin(a) * r, y, Math.cos(a) * r];
    }, (i, j, p) => ({ kind: WKIND.apron, ex: [(rows - j) / rows, Math.min(i, cols - i) / cols, 0], sk: ringSk(p), spring: (j / rows) ** 2 * 0.4, uv: [i / cols, p[1]] }));
  }
  // The head wrap (dyed): two bands round the head above the brow.
  {
    const rads = ringRads(headV, [L.eyes[1] + 0.05, L.eyes[1] + 0.08]);
    for (const [k, y] of [[0, L.eyes[1] + 0.045], [1, L.eyes[1] + 0.075]]) {
      const cols = nA(36);
      sheet(piece, cols, 1, (i, j) => { const a = (i / cols) * Math.PI * 2; const r = rads[k](a) + 0.014 + 0.004 * k; return [Math.sin(a) * r, y + 0.02 - j * 0.035, Math.cos(a) * r]; }, () => ({ kind: KIND.sash, ex: [0, 0, 0], sk: one(BONE_INDEX.head), uv: [0, 0] }));
    }
  }
  // Wrapped shins.
  for (const s of detail === 2 ? [] : ['L', 'R']) {
    const b = BONE_INDEX[`lowerleg01.${s}`];
    const kx = body.head[b][0], kz = body.head[b][2];
    const legV = allV.filter((vi) => dom(vi).startsWith('lowerleg') && Math.sign(body.P[vi][0]) === (s === 'L' ? 1 : -1));
    const near = nearestFinder(body, legV);
    for (let k = 0; k < 4; k++) {
      const y = L.knee - 0.08 - k * 0.075;
      const rad = sectionRadius(body, legV, y, 0.03, 24, kx, kz);
      const n = nA(20);
      const pts = Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI * 2; const r = rad(a) + 0.012; return [kx + Math.sin(a) * r, y - 0.02 * Math.sin(a * 0.5), kz + Math.cos(a) * r]; });
      strip(piece, pts, pts.map(() => [0, 0.03, 0]), pts.map((q) => v3.norm([q[0] - kx, 0, q[2] - kz])), KIND.wrap, (q) => near(q));
    }
  }

  // ---------------- 3 Truthsinger
  piece.curStyle = ROLE_STYLE(3);
  // The robe: from the shoulders to the ankles, closed, painted (spirals and a dyed band), a fringed hem.
  {
    const verts = torsoV;
    band(WKIND.robe, sh + 0.01, L.ankle + 0.1, nR(12), nA(56), 0.035, 0.22, 0, verts, { u: 3, wob: 0.012, spring: (t) => smooth(0.4, 1, t) * 0.5 });
  }
  // The drum: a 0.36 m round hide drum on a wooden hoop, on the outer left forearm.
  {
    const centre = v3.add(midL, v3.mul(outL, 0.1));
    const segs = nA(24);
    disc(centre, outL, armAx, 0.18, WKIND.shield, nR(3), segs, (r) => [r, 0, 1]);
    const right = v3.norm(v3.cross(outL, armAx));
    for (const d of [0, -0.07]) {
      const hoop = Array.from({ length: segs + 1 }, (_, s) => { const a = (s / segs) * Math.PI * 2; return v3.add(v3.add(centre, v3.mul(outL, d)), v3.add(v3.mul(armAx, Math.cos(a) * 0.18), v3.mul(right, Math.sin(a) * 0.18))); });
      tube(piece, hoop, 0.012, sides - 1, KIND.wood, skL);
    }
  }
  // The rattle: a short handle and a bone-and-hide gourd beyond the thumb, with bead strands.
  {
    const ax = thumbR;
    const a = v3.add(gripR, v3.mul(ax, -0.06)), h = v3.add(gripR, v3.mul(ax, 0.2));
    tube(piece, [a, v3.lerp(a, h, 0.5), h], 0.012, sides - 1, KIND.wood, skR);
    tube(piece, [h, v3.add(h, v3.mul(ax, 0.03)), v3.add(h, v3.mul(ax, 0.09)), v3.add(h, v3.mul(ax, 0.13))], (k) => [0.02, 0.045, 0.045, 0.005][k], sides, KIND.bone, skR);
  }

  // ---------------- 4 Shade
  piece.curStyle = ROLE_STYLE(4);
  if (detail < 2) hood(WKIND.fur, 0.85, 0.03, 0.075);
  else band(WKIND.fur, L.eyes[1] + 0.13, L.neck[1] - 0.01, 3, 12, 0.03, 0.02, 0.85, headV, { sk: () => one(BONE_INDEX.head) });
  // The snout and ears of the wolf pelt over the brow.
  {
    const top = [0, L.eyes[1] + 0.12, L.head[2] + 0.07];
    tube(piece, [top, v3.add(top, [0, 0.0, 0.05]), v3.add(top, [0, -0.02, 0.1])], (k) => [0.05, 0.04, 0.015][k], sides, WKIND.fur, () => one(BONE_INDEX.head), () => [1, 0.85, 0]);
    for (const sx of [1, -1]) tube(piece, [v3.add(top, [sx * 0.06, 0.03, -0.04]), v3.add(top, [sx * 0.075, 0.09, -0.05])], (k) => [0.025, 0.003][k], 4, WKIND.fur, () => one(BONE_INDEX.head), () => [1, 0.85, 0]);
  }
  // A short dark wrap over the shoulders and chest.
  band(WKIND.dark, L.neck[1] - 0.01, sh - 0.3, nR(4), nA(44), 0.04, 0.09, 0, torsoV, { u: 2, wob: 0.01, spring: (t) => t * 0.2 });
  // A cord at the right wrist.
  {
    const e = body.head[BONE_INDEX['lowerarm01.R']];
    const ax = v3.norm(v3.sub(WR, e));
    const c = v3.lerp(e, WR, 0.92);
    const u = perp(ax, [0, 1, 0]), w = v3.cross(ax, u);
    const loop = Array.from({ length: 13 }, (_, k) => { const a = (k / 12) * Math.PI * 2; return v3.add(c, v3.add(v3.mul(u, Math.cos(a) * 0.033), v3.mul(w, Math.sin(a) * 0.03))); });
    tube(piece, loop, 0.004, 4, KIND.cord, () => one(BONE_INDEX['lowerarm02.R'] ?? wr));
  }

  // ---------------- 5 Wanderer
  piece.curStyle = ROLE_STYLE(5);
  // A ragged fur shawl, lopsided, over the shoulders.
  band(WKIND.fur, L.neck[1] + 0.005, sh - 0.28, nR(5), nA(44), 0.045, 0.14, 0.6, torsoV, { u: 2.5, wob: 0.02, spring: (t) => t * 0.3 });
  // A torn skirt of fur and hide over the Kin's tunic.
  band(WKIND.fur, L.belt + 0.02, L.knee - 0.02, nR(6), nA(48), 0.045, 0.1, 0.35, torsoV, { u: 2.5, wob: 0.02, sk: (p) => (p[1] > L.belt ? hipNear(p) : legSk(p)), spring: (t) => t * t * 0.4 });

  piece.curStyle = 0;
  return piece;
}

/** One style's part of a piece (its own vertices and triangles), as a new piece. */
export function pieceOfStyle(src, style) {
  const out = new Piece();
  const map = new Map();
  const at = (i) => {
    if (map.has(i)) return map.get(i);
    out.curStyle = src.style[i];
    const j = out.add(src.pos.slice(i * 3, i * 3 + 3), src.nrm.slice(i * 3, i * 3 + 3), src.uv.slice(i * 2, i * 2 + 2), src.kind[i], src.ex.slice(i * 3, i * 3 + 3), src.bi.slice(i * 4, i * 4 + 4), src.bw.slice(i * 4, i * 4 + 4), src.spring[i]);
    map.set(i, j);
    return j;
  };
  for (let t = 0; t < src.tri.length; t += 3) {
    const a = src.tri[t], b = src.tri[t + 1], c = src.tri[t + 2];
    if (src.style[a] !== style) continue;
    out.tri.push(at(a), at(b), at(c));
  }
  out.curStyle = 0;
  return out;
}
