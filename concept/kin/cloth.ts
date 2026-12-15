// Cloth for the Kin concept: the tunic skirt and the sash tail, simulated on the CPU every frame (position-based
// dynamics). Each particle also has a skinned "target" (where the baked clothes would be): the top of the skirt is
// held by the belt, the rest swings freely within a tether and keeps a faint memory of its sewn shape.
type V = [number, number, number];
type Q = [number, number, number, number];

const qrot = (q: Q, v: V): V => {
  const tx = 2 * (q[1] * v[2] - q[2] * v[1]), ty = 2 * (q[2] * v[0] - q[0] * v[2]), tz = 2 * (q[0] * v[1] - q[1] * v[0]);
  return [v[0] + q[3] * tx + (q[1] * tz - q[2] * ty), v[1] + q[3] * ty + (q[2] * tx - q[0] * tz), v[2] + q[3] * tz + (q[0] * ty - q[1] * tx)];
};

export interface BodyData {
  V: Float32Array; // 14 floats per vertex
  J: Uint8Array; W: Float32Array; I: Uint32Array; n: number;
  head: V[]; boneIndex: Record<string, number>; kinds: Record<string, number>; hemY: number;
}

export interface ClothMesh {
  rest: Float32Array; restN: Float32Array; kA: Float32Array; kS: Float32Array; uv: Float32Array; index: Uint32Array;
  sim: Float32Array; simN: Float32Array; // live positions and normals (model space)
  step(dt: number, W: Q[], P: V[], frameAcc: V, wind: V): void;
  reset(W: Q[], P: V[]): void;
}

export function buildCloth(d: BodyData): ClothMesh {
  const { V, J, W, I, n, head, boneIndex: BI, kinds: K, hemY } = d;
  const at = (i: number): V => [V[i * 14], V[i * 14 + 1], V[i * 14 + 2]];
  const style = (i: number) => V[i * 14 + 13];
  const skirtV: number[] = [], sashV: number[] = [];
  for (let i = 0; i < n; i++) { if (style(i) === 90) skirtV.push(i); else if (style(i) === 91) sashV.push(i); }

  // ---------------- the skirt: a fine ring grid shaped like the baked skirt ----------------
  let ymin = 9, ymax = -9, zmin = 9, zmax = -9;
  for (const i of skirtV) { const p = at(i); ymin = Math.min(ymin, p[1]); ymax = Math.max(ymax, p[1]); zmin = Math.min(zmin, p[2]); zmax = Math.max(zmax, p[2]); }
  const cz = (zmin + zmax) / 2;
  const NA = 72, NR = 20;
  const top = ymax - 0.01, bot = hemY - 0.012;
  const prof: number[][] = [];
  for (let r = 0; r < NR; r++) {
    const y = top - (r / (NR - 1)) * (top - bot);
    const row = new Array(NA).fill(0);
    for (const i of skirtV) {
      const p = at(i);
      if (Math.abs(p[1] - y) > 0.045) continue;
      const a = Math.atan2(p[0], p[2] - cz);
      const k = ((Math.round((a / (Math.PI * 2)) * NA) % NA) + NA) % NA;
      const rr = Math.hypot(p[0], p[2] - cz);
      for (const kk of [k - 1, k, k + 1]) { const q = (kk + NA) % NA; row[q] = Math.max(row[q], rr); }
    }
    for (let pass = 0; pass < NA; pass++) for (let k = 0; k < NA; k++) if (!row[k]) row[k] = Math.max(row[(k + 1) % NA], row[(k + NA - 1) % NA]);
    // Smooth round the ring.
    const sm = row.map((_, k) => (row[(k + NA - 1) % NA] + 2 * row[k] + row[(k + 1) % NA]) / 4);
    prof.push(sm);
  }
  // Rows must flare monotonically (a skirt hangs, it doesn't pinch in under the hips).
  for (let r = 1; r < NR; r++) for (let k = 0; k < NA; k++) prof[r][k] = Math.max(prof[r][k], prof[r - 1][k] * 0.995);

  // Nearest baked skirt vertex for weights and the seam/ex values.
  const nearest = (p: V, list: number[]) => {
    let best = list[0], bd = 1e9;
    for (const i of list) { const q = at(i); const dd = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (dd < bd) { bd = dd; best = i; } }
    return best;
  };

  const skirtN = NA * NR;
  const sashPairs = sashV.length / 2;
  const total = skirtN + sashV.length;
  const rest = new Float32Array(total * 3), restN = new Float32Array(total * 3), kA = new Float32Array(total * 4), kS = new Float32Array(total * 2), uv = new Float32Array(total * 2);
  const bJ = new Uint8Array(total * 4), bW = new Float32Array(total * 4);
  const pin = new Float32Array(total), tether = new Float32Array(total), pull = new Float32Array(total);
  for (let r = 0; r < NR; r++) {
    const t = r / (NR - 1);
    const y = top - t * (top - bot);
    for (let k = 0; k < NA; k++) {
      const a = (k / NA) * Math.PI * 2;
      // Sewn folds: deeper towards the hem, wandering a little so they don't look combed.
      const fold = Math.sin(a * 11 + 1.7 * Math.sin(a * 3)) * (0.002 + 0.014 * t * t) + Math.sin(a * 23 + 0.6) * 0.002 * t;
      const rr = prof[r][k] + 0.004 + fold;
      const i = r * NA + k;
      const p: V = [Math.sin(a) * rr, y, cz + Math.cos(a) * rr];
      rest.set(p, i * 3);
      const nb = nearest(p, skirtV);
      for (let c = 0; c < 4; c++) { bJ[i * 4 + c] = J[nb * 4 + c]; bW[i * 4 + c] = W[nb * 4 + c]; }
      kA.set([K.tunic, V[nb * 14 + 9], Math.max(0, y - bot), 0.55], i * 4);
      kS.set([0, 0], i * 2);
      uv.set([k / NA, t], i * 2);
      pin[i] = 1 - smooth(0.0, 0.32, t);
      tether[i] = 0.004 + 0.15 * t * t;
      pull[i] = 0.004 + 0.05 * (1 - t);
    }
  }
  // ---------------- the sash tail: the baked ribbon, its two edges ride a chain ----------------
  // Pair the tail's verts by height (top to bottom), left/right by the side vector.
  const sorted = sashV.slice().sort((a, b) => V[b * 14 + 1] - V[a * 14 + 1]);
  const remap = new Map<number, number>();
  for (let j = 0; j < sorted.length; j++) {
    const vi = sorted[j], i = skirtN + j;
    remap.set(vi, i);
    const p = at(vi);
    rest.set(p, i * 3);
    restN.set([V[vi * 14 + 3], V[vi * 14 + 4], V[vi * 14 + 5]], i * 3);
    for (let c = 0; c < 4; c++) { bJ[i * 4 + c] = J[vi * 4 + c]; bW[i * 4 + c] = W[vi * 4 + c]; }
    kA.set([V[vi * 14 + 8], V[vi * 14 + 9], V[vi * 14 + 10], V[vi * 14 + 11]], i * 4);
    kS.set([0, 0], i * 2);
    uv.set([V[vi * 14 + 6], V[vi * 14 + 7]], i * 2);
    const t = Math.floor(j / 2) / Math.max(1, sashPairs - 1);
    pin[i] = t < 0.05 ? 1 : 0;
    tether[i] = 0.01 + 0.3 * t;
    pull[i] = 0.002 + 0.01 * (1 - t);
  }

  // ---------------- triangles ----------------
  const tris: number[] = [];
  for (let r = 0; r < NR - 1; r++) for (let k = 0; k < NA; k++) {
    const a = r * NA + k, b = r * NA + ((k + 1) % NA), c = (r + 1) * NA + k, e = (r + 1) * NA + ((k + 1) % NA);
    tris.push(a, c, b, b, c, e);
  }
  for (let f = 0; f < I.length; f += 3) {
    if (remap.has(I[f]) && remap.has(I[f + 1]) && remap.has(I[f + 2])) tris.push(remap.get(I[f])!, remap.get(I[f + 1])!, remap.get(I[f + 2])!);
  }
  const index = new Uint32Array(tris);

  // ---------------- constraints ----------------
  const E: number[] = [], EL: number[] = [], EK: number[] = [], EC: number[] = [];
  const restAt = (i: number): V => [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]];
  const edge = (i: number, j: number, k: number, comp: number) => {
    const a = restAt(i), b = restAt(j);
    E.push(i, j); EL.push(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); EK.push(k); EC.push(comp);
  };
  for (let r = 0; r < NR; r++) for (let k = 0; k < NA; k++) {
    const i = r * NA + k;
    edge(i, r * NA + ((k + 1) % NA), 1, 1); // hoop
    edge(i, r * NA + ((k + 2) % NA), 0.25, 0.25); // hoop bend
    if (r < NR - 1) {
      edge(i, (r + 1) * NA + k, 1, 0.35); // down (buckles a little when pushed up)
      edge(i, (r + 1) * NA + ((k + 1) % NA), 0.5, 0.2); // shear
      edge(r * NA + ((k + 1) % NA), (r + 1) * NA + k, 0.5, 0.2);
    }
    if (r < NR - 2) edge(i, (r + 2) * NA + k, 0.2, 0.05); // vertical bend: soft, so the hem can fold
  }
  // Sash: each edge to its partner, down each side, crosswise and two-down for a little stiffness.
  for (let p = 0; p < sashPairs; p++) {
    const a = skirtN + p * 2, b = a + 1;
    edge(a, b, 1, 1);
    if (p < sashPairs - 1) { edge(a, a + 2, 1, 0.5); edge(b, b + 2, 1, 0.5); edge(a, b + 2, 0.6, 0.3); edge(b, a + 2, 0.6, 0.3); }
    if (p < sashPairs - 2) { edge(a, a + 4, 0.15, 0.05); edge(b, b + 4, 0.15, 0.05); }
  }
  const Ei = new Int32Array(E), ELf = new Float32Array(EL), EKf = new Float32Array(EK), ECf = new Float32Array(EC);

  // ---------------- leg capsules (radius from the leggings around each bone) ----------------
  const segs = [['upperleg01.L', 'lowerleg01.L'], ['lowerleg01.L', 'foot.L'], ['upperleg01.R', 'lowerleg01.R'], ['lowerleg01.R', 'foot.R']];
  // Tapered: a radius near each end (the thigh is thick at the hip, thin at the knee), and the thigh starts a little
  // below the hip joint so it doesn't puff the skirt out at the belt.
  const caps = segs.map(([a, b], si) => {
    const A0 = head[BI[a]], B = head[BI[b]];
    const start = si % 2 === 0 ? 0.12 : 0;
    const A: V = [A0[0] + (B[0] - A0[0]) * start, A0[1] + (B[1] - A0[1]) * start, A0[2] + (B[2] - A0[2]) * start];
    const ab: V = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    const near: number[] = [], far: number[] = [];
    for (let i = 0; i < n; i++) {
      if (Math.round(V[i * 14 + 8]) !== K.leggings) continue;
      const p = at(i);
      const s = ((p[0] - A[0]) * ab[0] + (p[1] - A[1]) * ab[1] + (p[2] - A[2]) * ab[2]) / l2;
      if (s < 0.05 || s > 0.95) continue;
      const q: V = [A[0] + ab[0] * s - p[0], A[1] + ab[1] * s - p[1], A[2] + ab[2] * s - p[2]];
      const dd = Math.hypot(...q);
      if (dd > 0.2) continue;
      (s < 0.35 ? near : s > 0.65 ? far : []).push(dd);
    }
    const pct = (ds: number[], d: number) => { ds.sort((x, y) => x - y); return ds.length ? ds[Math.floor(ds.length * 0.5)] : d; };
    return { a: BI[a], b: BI[b], start, rA: pct(near, 0.07) + 0.012, rB: pct(far, 0.05) + 0.012 };
  });

  // ---------------- state ----------------
  const x = new Float32Array(total * 3), xp = new Float32Array(total * 3), T = new Float32Array(total * 3), Tp = new Float32Array(total * 3);
  const sim = new Float32Array(total * 3), simN = new Float32Array(total * 3);
  const restHeadArr = head;

  function skin(Wq: Q[], P: V[]) {
    const tb: V[] = Wq.map((q, b) => { const r = qrot(q, restHeadArr[b]); return [P[b][0] - r[0], P[b][1] - r[1], P[b][2] - r[2]]; });
    for (let i = 0; i < total; i++) {
      const p = restAt(i);
      let ox = 0, oy = 0, oz = 0;
      for (let c = 0; c < 4; c++) {
        const w = bW[i * 4 + c];
        if (w <= 0) continue;
        const b = bJ[i * 4 + c];
        const r = qrot(Wq[b], p);
        ox += (r[0] + tb[b][0]) * w; oy += (r[1] + tb[b][1]) * w; oz += (r[2] + tb[b][2]) * w;
      }
      T[i * 3] = ox; T[i * 3 + 1] = oy; T[i * 3 + 2] = oz;
    }
  }

  function normals() {
    simN.fill(0);
    for (let f = 0; f < index.length; f += 3) {
      const a = index[f] * 3, b = index[f + 1] * 3, c = index[f + 2] * 3;
      const e1x = x[b] - x[a], e1y = x[b + 1] - x[a + 1], e1z = x[b + 2] - x[a + 2];
      const e2x = x[c] - x[a], e2y = x[c + 1] - x[a + 1], e2z = x[c + 2] - x[a + 2];
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      for (const o of [a, b, c]) { simN[o] += nx; simN[o + 1] += ny; simN[o + 2] += nz; }
    }
    for (let i = 0; i < total; i++) {
      const l = Math.hypot(simN[i * 3], simN[i * 3 + 1], simN[i * 3 + 2]) || 1;
      simN[i * 3] /= l; simN[i * 3 + 1] /= l; simN[i * 3 + 2] /= l;
    }
    sim.set(x);
  }

  // Rest normals for the skirt grid (outward) from the rest shape.
  {
    x.set(rest);
    normals();
    for (let i = 0; i < skirtN; i++) {
      const o = i * 3;
      const out = [rest[o], 0, rest[o + 2] - cz];
      const s = simN[o] * out[0] + simN[o + 2] * out[2] < 0 ? -1 : 1;
      restN[o] = simN[o] * s; restN[o + 1] = simN[o + 1] * s; restN[o + 2] = simN[o + 2] * s;
    }
  }
  // Which way the triangles wind (normals must point out for lighting): flip the grid's if needed.
  let flipSkirt = false;
  {
    const o = Math.floor(NR / 2) * NA * 3;
    const out = [rest[o], 0, rest[o + 2] - cz];
    if (simN[o] * out[0] + simN[o + 2] * out[2] < 0) flipSkirt = true;
  }

  function reset(Wq: Q[], P: V[]) {
    skin(Wq, P);
    x.set(T); xp.set(T); Tp.set(T);
    normals();
    if (flipSkirt) for (let i = 0; i < skirtN * 3; i++) simN[i] = -simN[i];
  }

  const G = -9.81;
  function step(dt: number, Wq: Q[], P: V[], frameAcc: V, wind: V) {
    if (dt <= 0) return;
    dt = Math.min(dt, 1 / 30);
    Tp.set(T);
    skin(Wq, P);
    const SUB = 3, ITER = 5;
    const h = dt / SUB;
    const drag = 0.8, keep = 0.99;
    // Capsules in posed space.
    const pc = caps.map((c) => { const A0 = P[c.a], B = P[c.b]; return { A: [A0[0] + (B[0] - A0[0]) * c.start, A0[1] + (B[1] - A0[1]) * c.start, A0[2] + (B[2] - A0[2]) * c.start] as V, B, rA: c.rA, rB: c.rB }; });
    for (let s = 0; s < SUB; s++) {
      const f = (s + 1) / SUB;
      for (let i = 0; i < total; i++) {
        const o = i * 3;
        const tx = Tp[o] + (T[o] - Tp[o]) * f, ty = Tp[o + 1] + (T[o + 1] - Tp[o + 1]) * f, tz = Tp[o + 2] + (T[o + 2] - Tp[o + 2]) * f;
        const pn = pin[i];
        if (pn >= 0.999) { xp[o] = x[o]; xp[o + 1] = x[o + 1]; xp[o + 2] = x[o + 2]; x[o] = tx; x[o + 1] = ty; x[o + 2] = tz; continue; }
        const vx = (x[o] - xp[o]) / h, vy = (x[o + 1] - xp[o + 1]) / h, vz = (x[o + 2] - xp[o + 2]) / h;
        const ax = -frameAcc[0] - drag * (vx + wind[0]);
        const ay = G - frameAcc[1] - drag * (vy + wind[1]);
        const az = -frameAcc[2] - drag * (vz + wind[2]);
        xp[o] = x[o]; xp[o + 1] = x[o + 1]; xp[o + 2] = x[o + 2];
        x[o] += vx * h * keep + ax * h * h; x[o + 1] += vy * h * keep + ay * h * h; x[o + 2] += vz * h * keep + az * h * h;
        // Belt hold and shape memory.
        const k = pn + (1 - pn) * pull[i];
        x[o] += (tx - x[o]) * k; x[o + 1] += (ty - x[o + 1]) * k; x[o + 2] += (tz - x[o + 2]) * k;
      }
      for (let it = 0; it < ITER; it++) {
        for (let e = 0; e < ELf.length; e++) {
          const i = Ei[e * 2], j = Ei[e * 2 + 1];
          const wi = 1 - pin[i], wj = 1 - pin[j], ws = wi + wj;
          if (ws < 1e-4) continue;
          const oi = i * 3, oj = j * 3;
          const dx = x[oj] - x[oi], dy = x[oj + 1] - x[oi + 1], dz = x[oj + 2] - x[oi + 2];
          const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
          const diff = len - ELf[e];
          const k = diff > 0 ? EKf[e] : ECf[e];
          const c = (diff / len) * k / ws;
          x[oi] += dx * c * wi; x[oi + 1] += dy * c * wi; x[oi + 2] += dz * c * wi;
          x[oj] -= dx * c * wj; x[oj + 1] -= dy * c * wj; x[oj + 2] -= dz * c * wj;
        }
        // Tethers and legs.
        for (let i = 0; i < total; i++) {
          if (pin[i] >= 0.999) continue;
          const o = i * 3;
          const tx = Tp[o] + (T[o] - Tp[o]) * f, ty = Tp[o + 1] + (T[o + 1] - Tp[o + 1]) * f, tz = Tp[o + 2] + (T[o + 2] - Tp[o + 2]) * f;
          let dx = x[o] - tx, dy = x[o + 1] - ty, dz = x[o + 2] - tz;
          const dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dl > tether[i]) { const sc = tether[i] / dl; dx *= sc; dy *= sc; dz *= sc; x[o] = tx + dx; x[o + 1] = ty + dy; x[o + 2] = tz + dz; }
          if (x[o + 1] < 0.012) x[o + 1] = 0.012; // the ground (kneeling)
          for (const c of pc) {
            const abx = c.B[0] - c.A[0], aby = c.B[1] - c.A[1], abz = c.B[2] - c.A[2];
            const apx = x[o] - c.A[0], apy = x[o + 1] - c.A[1], apz = x[o + 2] - c.A[2];
            let sp = (apx * abx + apy * aby + apz * abz) / (abx * abx + aby * aby + abz * abz);
            sp = sp < 0 ? 0 : sp > 1 ? 1 : sp;
            const qx = apx - abx * sp, qy = apy - aby * sp, qz = apz - abz * sp;
            const ql = Math.sqrt(qx * qx + qy * qy + qz * qz);
            const cr = c.rA + (c.rB - c.rA) * sp;
            if (ql < cr && ql > 1e-6) { const m = (cr - ql) / ql; x[o] += qx * m; x[o + 1] += qy * m; x[o + 2] += qz * m; }
          }
        }
      }
    }
    normals();
    if (flipSkirt) for (let i = 0; i < skirtN * 3; i++) simN[i] = -simN[i];
  }

  (globalThis as any).__clothCaps = caps;
  return { rest, restN, kA, kS, uv, index, sim, simN, step, reset };
}

function smooth(a: number, b: number, x: number) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
