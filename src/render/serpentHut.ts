/**
 * Tribe identities proof: the Serpent Huts as in the approved picture (docs/reference/tribes/serpent_huts.jpg): thatch cut
 * like scales with a dyed cloth coiled round it, bent beams that end in a curl, walls of tied reeds under bent hoops on dark
 * boulders, and two carved snakes climbing the door posts to meet over the door. What every tribe's Huts share is in
 * tribeHut.ts. Pure geometry.
 */
import {
  add, cross, dot, DOOR_H, DOOR_W, gableOutline, KIND, KL, lashing, lerp3, mul, noise2, norm, pole, roofPoint, smooth, sub, surface, tube, wallPoint, wallTop,
  type Builder, type HutModel, type LodOpts, type RoofSpec, type V3, type WallSpec,
} from './hutKit';
import { boulderHeap, boulders } from './bisonHut';
import { SERPENT_ART } from './tribeArt';
import { art, buildTribeHuts, CORD, doorway, type Cover, type LodgeLook } from './tribeHut';

/** Bent wood, stripped of its bark. */
const BENT: V3 = [1.2, 1.08, 0.9];

/** Greyed straw, darker in patches. */
function reedTint(p: V3, t: V3, seed: number): V3 {
  const k = 0.66 + 0.2 * noise2(p[0] * 2.1 + p[1] * 1.7, p[2] * 2.1, seed) + 0.16 * noise2(p[0] * 8, p[2] * 8 + p[1] * 6, seed + 1);
  return [t[0] * k * 0.93, t[1] * k * 0.92, t[2] * k * 0.93];
}

/** A bent beam through these points, thinning to its tip. */
function beam(O: Builder, L: LodOpts, name: string, pts: V3[], r0: number, r1: number, tIn: number, seed: number, grounded = false): void {
  O.begin(name, { layer: KL.wood, kind: KIND.solid, tIn, tint: BENT, ...(grounded ? { grounded: true, sink: 0.2 } : {}) });
  tube(O, pts, pts.map((_, k) => r0 + ((r1 - r0) * k) / (pts.length - 1)), (r0 < 0.05 ? [6, 4, 3, 3] : [9, 6, 4, 3])[L.lod], pts[0], true, 1, 0.12, seed);
}

/** Reeds tied upright over the clay, cords round them, and bent hoops against them. */
function reedWall(O: Builder, L: LodOpts, W: WallSpec, at: (u: number) => number, seed: number, gabled?: RoofSpec): void {
  const n = [gabled ? 150 : 90, gabled ? 72 : 44, gabled ? 36 : 22, gabled ? 20 : 12][L.lod];
  let along = 0, last: V3 | null = null;
  const arc = Array.from({ length: n + 1 }, (_, k) => { const p = wallPoint(W, at(k / n), 0); if (last) along += Math.hypot(p[0] - last[0], p[2] - last[2]); last = p; return along; });
  O.begin('reed wall', { layer: KL.thatch, kind: KIND.solid, tIn: 0.76, grounded: true, sink: 0.1 });
  surface(O, 3, n + 1, false, (ri, c) => {
    const a = at(c / n), top = wallTop(W, a), y = [-0.1, top * 0.5, top][ri];
    // Bundle by bundle: a rib and a dark groove between.
    const rib = L.lod <= 1 ? c % 2 : 0.5, k = (0.72 + 0.34 * rib) * (0.86 + 0.28 * noise2(c * 0.9, 3, seed)) * (1 - 0.35 * smooth(0.4, 0, y)) * (1 - 0.3 * smooth(top - 0.35, top, y));
    return { p: wallPoint(W, a, y, -0.012 - 0.025 * rib), u: arc[c], v: y, tint: [k * 0.98, k * 0.9, k * 0.78] };
  }, (p) => [W.cx, p[1], W.cz], (_r, c) => wallPoint(W, at(c / n), 0));
  if (L.lod >= 3) return;
  const m = [40, 24, 14][L.lod] * (gabled ? 2 : 1);
  for (const y of [0.3, 0.38, W.h - 0.2]) {
    if (L.lod === 2 && y === 0.38) continue;
    O.begin('reed tie', { layer: KL.rope, kind: KIND.solid, tIn: 0.78, tint: CORD });
    const pts = Array.from({ length: m + 1 }, (_, k) => wallPoint(W, at(k / m), y + 0.02 * Math.sin(k * 1.9), -0.05));
    tube(O, pts, pts.map(() => 0.024), [5, 4, 3][L.lod], pts[0]);
  }
  // The hoops: a bent wand between two of the painted diamonds' edges.
  const [hoops, , high] = [gabled ? 13 : W.rx > 1.6 ? 6 : 4, 0, W.h - 0.26], q = [14, 8, 5][L.lod];
  for (let k = 0; k < hoops; k++) {
    const pts = Array.from({ length: q + 1 }, (_, i) => { const t = (i / q) * Math.PI; return wallPoint(W, at((k + 0.5 - 0.43 * Math.cos(t)) / hoops), -0.12 + (high + 0.12) * Math.sin(t) ** 0.6, -0.075); });
    beam(O, L, 'wall hoop', pts, 0.036, 0.034, 0.8, seed + k, true);
  }
  if (gabled) {
    // The same reeds up into the gable.
    const out = gableOutline({ ...gabled, gableZ: W.rz }, [16, 10, 6][L.lod], -0.1).filter((p) => p[0] > 0.02 && p[0] < W.rx * 0.98);
    const xs = [...out.map((p) => -p[0]), 0, ...out.map((p) => p[0]).reverse()], ys = [...out.map((p) => p[1]), gabled.top - 0.12, ...out.map((p) => p[1]).reverse()];
    O.begin('gable reeds', { layer: KL.thatch, kind: KIND.solid, tIn: 0.77 });
    surface(O, 2, xs.length, false, (ri, c) => {
      const f = Math.min(1, Math.abs(xs[c]) / W.rx), z = W.rz * (1 - f ** W.n) ** (1 / W.n), k = 0.7 + 0.3 * noise2(c * 1.3, 8, seed);
      return { p: [xs[c], ri ? Math.max(W.h - 0.1, ys[c] - 0.04) : W.h - 0.1, z + 0.04], u: xs[c], v: ys[c] * ri, tint: [k * 0.95, k * 0.87, k * 0.75] };
    }, (p) => add(p, [0, 0, -1]), (_r, c) => [xs[c], W.h, W.rz]);
  }
}

/** The dyed cloth wound down a dome from the smoke hole like a snake, a bent beam below it, and a hoop round the hole. */
function coil(O: Builder, C: Builder, L: LodOpts, R: RoofSpec, seed: number): void {
  wound(O, C, L, { cx: R.cx, cz: R.cz, pt: (s, a, out) => roofPoint(R, s, a, out) }, { slope: Math.hypot(R.ax - R.topX, R.top - R.ye) * 1.06, half: 0.27, n: 14, from: 0.86, to: 0.16, hoop: 0.93 }, seed);
}

/** The same on any round roof: slope m from eave to top; the cloth's half width, m, and its lengths; from which height (0..1) down to which. */
function wound(O: Builder, C: Builder, L: LodOpts, S: Pick<Cover, 'cx' | 'cz' | 'pt'>, o: { slope: number; half: number; n: number; from: number; to: number; hoop: number; lie?: number }, seed: number): void {
  const roofPoint = (R: typeof S, s: number, a: number, out?: number): V3 => R.pt(s, a, out), R = S;
  const a0 = Math.PI / 2 - 1.9, turns = 1.25, n = o.n, lay = (t: number): number => (o.lie ? o.lie + 0.09 * (1 - t) ** 2 : 0.265), // (over the locks, which stand up more near the top of a lodge)
    wide = o.half / o.slope;
  const mid = (t: number): number => o.from - (o.from - o.to) * t ** 1.15, ang = (t: number): number => a0 + turns * Math.PI * 2 * t;
  // (Even lengths of cloth: the lower turn is wider than the upper one.)
  const at: number[] = [0];
  for (let k = 1; k <= 200; k++) { const p = roofPoint(R, mid((k - 1) / 200), ang((k - 1) / 200)), q = roofPoint(R, mid(k / 200), ang(k / 200)); at.push(at[k - 1] + Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); }
  const even = (u: number): number => { const m = u * at[200]; let k = 1; while (k < 200 && at[k] < m) k++; return (k - 1 + (m - at[k - 1]) / (at[k] - at[k - 1])) / 200; };
  for (let k = 0; k < n; k++) art(C, 'coiled roof cloth', SERPENT_ART.skirt, 1.0, [8, 5, 3, 1][L.lod], [4, 3, 2, 1][L.lod], 0, (p) => [R.cx, Math.min(p[1] - 1, 1), R.cz], (x, y) => {
    const u = (k + 1 - x) / n, t = even(u), thin = 1 - 0.75 * smooth(0.9, 1, u);
    return roofPoint(R, Math.min(1, mid(t) + (y * 2 - 1) * wide * thin), ang(t), lay(t) + 0.03 * (1 - (2 * y - 1) ** 2));
  });
  if (L.lod >= 3) return;
  const m = [56, 30, 16][L.lod];
  // It follows the cloth's lower edge, then runs off over the eave and curls up.
  const line: V3[] = Array.from({ length: m + 1 }, (_, k) => { const t = even(0.12 + (0.88 * k) / m); return roofPoint(R, mid(t) - wide * 1.12, ang(t), lay(t)); });
  beam(O, L, 'coiled beam', line, 0.034, 0.055, 1.01, seed);
  const end = line[m], dir = norm(sub(line[m], line[m - 1])), out = norm([end[0] - R.cx, 0, end[2] - R.cz]);
  curl(O, L, end, norm(add(dir, mul(out, 0.5))), 0.42, 0.055, seed);
  const ring: V3[] = Array.from({ length: [25, 15, 9][L.lod] }, (_, k, ) => { const a = (k / ([24, 14, 8][L.lod])) * Math.PI * 2; return roofPoint(R, o.hoop, a, 0.2); });
  beam(O, L, 'smoke hole hoop', ring, 0.05, 0.05, 1.01, seed + 5);
}

/** A beam's end from p, running along dir and curling up and back on itself like a fern (size: its height). */
function curl(O: Builder, L: LodOpts, p: V3, dir: V3, size: number, r: number, seed: number, tIn = 1.01): void {
  const n = [18, 11, 7, 5][L.lod], pts: V3[] = [p];
  let a = 0.1, q = p;
  for (let k = 1; k <= n; k++) {
    const t = k / n, step = (size * 2.7 * (1 - 0.62 * t)) / n;
    a += (4.6 / n) * (0.55 + 0.9 * t);
    q = add(q, add(mul(dir, Math.cos(a) * step), [0, Math.sin(a) * step, 0]));
    pts.push(q);
  }
  beam(O, L, 'curled beam end', pts, r, r * 0.42, tIn, seed);
}

/** A carved snake's scaled skin along these points, r(t) thick at t 0..1, in lengths each one picture long. Gives the way it points at its end. */
function snakeSkin(C: Builder, L: LodOpts, pts: V3[], girth: number, r: (t: number) => number, foot: V3, tIn: number): V3 {
  const N = pts.length - 1, sides = [12, 8, 6, 4][L.lod];
  let e: V3 = [0, 1, 0];
  const frames = pts.map((p, i) => {
    const d = norm(sub(pts[Math.min(N, i + 1)], pts[Math.max(0, i - 1)]));
    e = norm(sub(e, mul(d, dot(e, d))));
    return { p, d, e1: e, e2: cross(d, e) };
  });
  const len = pts.slice(1).reduce((m, p, i) => m + Math.hypot(...sub(p, pts[i])), 0), parts = Math.min(Math.round(len / (girth * 5)), Math.floor(N / 2));
  for (let q = 0; q < parts; q++) {
    const i0 = Math.round((q * N) / parts), i1 = Math.round(((q + 1) * N) / parts);
    C.begin('carved snake', { layer: SERPENT_ART.post.id, kind: KIND.art, tIn });
    surface(C, i1 - i0 + 1, sides + 1, false, (ri, ci) => {
      const { p, e1, e2 } = frames[i0 + ri], t = (i0 + ri) / N, a = (ci / sides) * Math.PI * 2;
      const w = r(t);
      return { p: add(p, add(mul(e1, Math.cos(a) * w), mul(e2, Math.sin(a) * w))), u: ci / sides, v: ri / (i1 - i0) };
    }, (p) => { let best = pts[i0], bd = 1e9; for (let k = i0; k <= i1; k++) { const d = Math.hypot(...sub(p, pts[k])); if (d < bd) { bd = d; best = pts[k]; } } return best; }, () => foot);
  }
  return frames[N].d;
}

/** Its head: broad behind the eyes, a blunt snout, looking along fwd. */
function snakeHead(O: Builder, L: LodOpts, neck: V3, fwd: V3, k: number, foot: V3, tIn: number): void {
  const girth = 0.092 * k, wood = (dark: number): V3 => [0.6 * dark, 0.6 * dark, 0.7 * dark];
  const side = norm(cross(fwd, [0, 1, 0])), up = cross(side, fwd), h = 0.46 * k;
  const rows = [18, 10, 6, 3][L.lod], cols = [20, 12, 8, 5][L.lod];
  const prof = (t: number): [number, number] => [
    girth * (0.84 + 0.95 * Math.exp(-(((t - 0.36) / 0.2) ** 2))) * Math.sqrt(Math.max(0, 1 - smooth(0.62, 1.04, t) ** 2 * 0.98)),
    girth * (0.9 + 0.42 * Math.exp(-(((t - 0.34) / 0.2) ** 2)) - 0.2 * t) * Math.sqrt(Math.max(0, 1 - smooth(0.7, 1.03, t) ** 2 * 0.98)),
  ];
  const base = add(neck, mul(fwd, -0.02));
  O.begin('carved snake head', { layer: KL.daub, kind: KIND.solid, tIn });
  surface(O, rows + 1, cols, true, (ri, ci) => {
    const t = ri / rows, a = (ci / cols) * Math.PI * 2, [w, d] = prof(t), c = Math.cos(a), s = Math.sin(a);
    const eye = Math.hypot((t - 0.52) / 0.075, (s - 0.5) / 0.3), ball = smooth(1, 0.6, eye), rim = smooth(1.7, 1.15, eye) * (1 - ball);
    const brow = Math.exp(-(((t - 0.47) / 0.1) ** 2) - ((s - 0.86) / 0.14) ** 2);
    // (The mouth: a long groove from the snout back below the eye, lifting at its corner.)
    const slit = Math.exp(-(((s + 0.28 - 0.3 * smooth(0.45, 0.25, t)) / 0.12) ** 2)) * smooth(0.24, 0.34, t), nostril = smooth(1, 0.4, Math.hypot((t - 0.9) / 0.035, (s - 0.45) / 0.16));
    const g = 1 + 0.22 * brow + 0.05 * ball - 0.1 * rim - 0.2 * slit - 0.12 * nostril, tone = (1 - 0.78 * slit) * (1 - 0.72 * rim) * (1 - 0.6 * nostril) * (0.9 + 0.2 * noise2(t * 9, a * 3, 4));
    return { p: add(base, add(mul(fwd, t * h), add(mul(side, c * w * g), mul(up, s * d * g)))), u: a * 0.1, v: t * h, tint: ball > 0.5 ? [1.5, 1.5, 0.6] : wood(1.35 * tone) };
  }, (p) => add(base, mul(fwd, Math.min(h * 0.9, Math.max(0, dot(sub(p, base), fwd))))), () => foot);
}

/** A carved snake climbing the post at foot: coiled round it, then its neck arching in over the door. sgn: which side. */
function carvedSnake(O: Builder, C: Builder, L: LodOpts, foot: V3, sgn: number, postR: number, topY: number, k: number, tIn: number): void {
  const N = [116, 60, 30, 14][L.lod], turns = 2.25, girth = 0.092 * k;
  // Its middle line: the coils end on the post's inner side in front, and the neck goes on from there.
  const line = (t: number): V3 => {
    if (t < 0.74) {
      const q = t / 0.74, a = Math.PI / 2 - sgn * turns * Math.PI * 2 * (1 - q), r = postR + girth * 0.72;
      return add(foot, [Math.cos(a) * r, 0.14 + (topY - 0.1) * q, Math.sin(a) * r]);
    }
    const q = (t - 0.74) / 0.26, z = postR + girth * 0.72;
    // Up, over and in towards the middle.
    const b: V3[] = [[0, topY + 0.04, z], [sgn * 0.4 * k, topY + 0.36 * k, z + 0.06], [sgn * 0.3 * k, topY + 0.86 * k, z + 0.12], [-sgn * 0.09 * k, topY + 0.6 * k, z + 0.13]];
    const c = [(1 - q) ** 3, 3 * q * (1 - q) ** 2, 3 * q * q * (1 - q), q ** 3];
    return add(foot, b.reduce<V3>((s, p, i) => add(s, mul(p, c[i])), [0, 0, 0]));
  };
  const pts = Array.from({ length: N + 1 }, (_, i) => line(i / N));
  const end = snakeSkin(C, L, pts, girth, (t) => girth * (0.25 + 0.75 * smooth(0, 0.22, t)) * (1 - 0.16 * smooth(0.8, 1, t)), foot, tIn);
  // The head looks across the door and a little down.
  snakeHead(O, L, pts[N], norm(add(end, [-sgn * 0.9, -0.05, 0.12])), k, foot, tIn);
}

/** The front (facing +z): two posts with a snake climbing each, a bent beam over them, the painted door hanging. */
function porch(O: Builder, C: Builder, L: LodOpts, front: V3, large: boolean, seed: number): void {
  const k = large ? 1.5 : 1.25, postR = large ? 0.12 : 0.1, px = DOOR_W / 2 + postR + 0.13 * k, barY = DOOR_H + 0.16, ahead = 0.26; // (the posts stand clear of the eave)
  for (const sgn of [-1, 1]) {
    const foot = add(front, [sgn * px, 0, ahead]);
    O.begin(`door post ${sgn}`, { layer: KL.wood, kind: KIND.solid, tIn: sgn > 0 ? 0.16 : 0.12, grounded: true, sink: 0.25, tint: [0.72, 0.64, 0.54] });
    tube(O, [add(foot, [0, -0.25, 0]), add(foot, [0, 0.9, 0]), add(foot, [0, barY + 0.24, 0])], [postR * 1.12, postR, postR * 0.94], [12, 8, 5, 4][L.lod], foot, true, 1, 0.1, seed + sgn);
    carvedSnake(O, C, L, foot, sgn, postR, barY - 0.1, k, 0.45);
    O.begin('porch cheek', { layer: KL.thatch, kind: KIND.solid, tIn: 0.7, grounded: true, sink: 0.16, tint: [0.6, 0.55, 0.47] });
    surface(O, 2, 3, false, (ri, ci) => ({ p: [foot[0] + sgn * 0.05 * ci, front[1] + (ri === 0 ? -0.16 : barY), foot[2] - ci * 0.45], u: ci * 0.45, v: ri * barY }), (p) => add(p, [-sgn, 0, 0]), () => foot);
  }
  const bar = add(front, [0, barY, ahead]);
  O.begin('lintel', { layer: KL.wood, kind: KIND.solid, tIn: 0.19, tint: BENT });
  pole(O, add(bar, [-px - 0.2, 0, 0]), add(bar, [px + 0.2, 0, 0]), 0.075, 0.07, seed + 210, [10, 7, 5, 4][L.lod], 3, 0.02, true);
  if (L.lod <= 1) for (const sgn of [-1, 1]) {
    O.begin('lintel lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.46, tint: CORD });
    lashing(O, add(bar, [sgn * (px - 0.02), 0, 0]), [1, 0, 0], 0.09, 0.16, 9);
  }
  // Reeds between the lintel and the thatch, so nothing gapes behind the snakes.
  O.begin('porch reeds', { layer: KL.thatch, kind: KIND.solid, tIn: 0.77, tint: [0.62, 0.56, 0.47] });
  const hi = large ? 0.95 : 0.55;
  surface(O, 2, 9, false, (ri, ci) => { const x = (ci / 8 - 0.5) * 2 * (px + 0.12); return { p: add(bar, [x, ri ? hi * (1 - 0.5 * (ci / 4 - 1) ** 2) : -0.02, -0.06 - 0.12 * ri]), u: x, v: ri * hi }; }, (p) => add(p, [0, 0, -1]), () => bar);
  doorway(O, C, L, SERPENT, front, barY, seed);
}

/** On the longhouse: great bent beams down both edges of its open end, and a curled beam at each end of the ridge. */
function beams(O: Builder, L: LodOpts, R: RoofSpec, seed: number): void {
  const edge = gableOutline(R, [20, 11, 6][L.lod], 0.2);
  for (const sgn of [-1, 1]) {
    const pts = edge.map((p): V3 => [sgn * Math.abs(p[0]), p[1], R.gableZ! + 0.2]), low = pts[0], foot: V3 = [low[0] + sgn * 0.12, -0.2, low[2] + 0.12];
    beam(O, L, 'verge beam', [foot, lerp3(foot, low, 0.4), lerp3(foot, low, 0.75), ...pts], 0.12, 0.085, 1.0, seed + sgn, true);
    if (L.lod <= 1) for (const f of [0.0, 0.35, 0.7]) {
      const i = Math.min(pts.length - 2, Math.round(f * (pts.length - 1)));
      O.begin('verge beam lashing', { layer: KL.rope, kind: KIND.solid, tIn: 1.01, tint: CORD });
      lashing(O, pts[i], sub(pts[i + 1], pts[i]), 0.115, 0.13, 9);
    }
  }
  const y = R.top + 0.36;
  curl(O, L, [0, R.top + 0.24, R.gableZ! + 0.12], [0, 0, 1], 1.0, 0.14, seed + 3);
  curl(O, L, [0, y - 0.35, R.cz - R.topZ - 0.6], [0, 0, -1], 0.9, 0.13, seed + 4);
}

/** The snake that stands for the tribe over a gate, on a gable or a post: coiled flat like the one on its drums, its head rearing out of the middle. */
function coiledSnake(O: Builder, C: Builder, L: LodOpts, at: V3, k: number, tIn: number): void {
  const N = [120, 60, 28, 12][L.lod], girth = 0.094 * k, turns = 1.95;
  const flat = (u: number): V3 => { const a = 0.7 - turns * Math.PI * 2 * u, r = 0.62 - 0.43 * u; return [Math.cos(a) * r, Math.sin(a) * r, 0.02 + 0.06 * u]; };
  const line = (t: number): V3 => {
    if (t < 0.84) return add(at, mul(flat(t / 0.84), k));
    // Out of the coil, up and forward.
    const u = (t - 0.84) / 0.16, e = flat(1), d = norm(sub(e, flat(0.99))), b: V3[] = [e, add(e, mul(d, 0.2)), [0.02, 0.3, 0.2], [0, 0.2, 0.44]], c = [(1 - u) ** 3, 3 * u * (1 - u) ** 2, 3 * u * u * (1 - u), u ** 3];
    return add(at, mul(b.reduce<V3>((s, p, i) => add(s, mul(p, c[i])), [0, 0, 0]), k));
  };
  const pts = Array.from({ length: N + 1 }, (_, i) => line(i / N));
  snakeSkin(C, L, pts, girth, (t) => girth * (0.3 + 0.7 * smooth(0, 0.3, t)) * (1 - 0.1 * smooth(0.85, 1, t)), at, tIn);
  snakeHead(O, L, pts[N], norm([0, -0.22, 1]), k * 1.3, at, tIn);
}

export const SERPENT: LodgeLook = {
  art: SERPENT_ART,
  thatch: reedTint,
  footings: (O, W, L, n, at, seed, r, big) => boulders(O, W, L, n, at, seed, r, 0.86 * (big ?? 1)),
  footGap: 0.44,
  porch,
  band: [[6, 0.44, 0.62], [4, 0.4, 0.54], [13, 0.46, 0.76]],
  onWall: reedWall,
  bandOut: 0.05,
  dome: coil,
  domeReach: 0.92,
  loose: 0.3,
  lockSize: 1.15,
  reach: 0.66,
  clothUp: 0.05,
  onRoof: (O, L, R, _eave, seed) => beams(O, L, R, seed),
  front: (O, C, L, front, _o, seed) => porch(O, C, L, front, false, seed),
  emblem: (O, C, L, at, k, _deep, tIn) => coiledSnake(O, C, L, at, k, tIn),
  foot: boulderHeap,
  cap: (O, _C, L, at, r, tIn, seed) => { const a = seed * 2.4; curl(O, L, add(at, [0, -r * 0.6, 0]), [Math.cos(a), 0, Math.sin(a)], r * 4.2, r * 0.62, seed, tIn); },
  rock: [0.6, 0.62, 0.62],
  hide: [0.62, 0.66, 0.55],
  roundCloth: (O, C, L, S, s0, s1, seed) => {
    // (Its slope, measured down the back.)
    let slope = 0;
    for (let k = 0; k < 12; k++) slope += Math.hypot(...sub(S.pt(k / 12, -Math.PI / 2), S.pt((k + 1) / 12, -Math.PI / 2)));
    wound(O, C, L, S, { slope, half: 0.34, n: 20, from: s1 - 0.1, to: s0 - 0.22, hoop: s1 - 0.03, lie: 0.36 }, seed);
  },
  ridgeEnd: (O, L, at, dir, seed) => curl(O, L, add(at, mul(dir, -0.35)), dir, 0.8, 0.11, seed),
};

/** The Serpent Huts (small, annex, large) at every detail level. */
export function buildSerpentHuts(seed = 26): HutModel[][] {
  return buildTribeHuts(SERPENT, seed);
}
