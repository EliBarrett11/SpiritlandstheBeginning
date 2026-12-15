// Step 7c: the code-made parts of the Kin clips (tools/units.mjs), applied to baked frames before the loop seam and
// the ground pass. Model space: +z forward, +y up, +x the body's left. Every change turns whole subtrees rigidly
// (bone lengths kept). frames: [{ rot, pos }] per bone (rest-relative world rotation, joint position).
import { quat, v3 } from './unitlib.mjs';

const smooth = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const aa = (ax, a) => quat.axisAngle(ax, a);
const X = [1, 0, 0], Z = [0, 0, 1];

export function makeLayers(BONES, BI) {
  const parents = BONES.map(([, p]) => (p === null || p === undefined ? -1 : BI[p]));
  const kids = BONES.map(() => []);
  parents.forEach((p, i) => p >= 0 && kids[p].push(i));
  const sub = (b) => [b, ...kids[b].flatMap(sub)];
  const SUB = BONES.map((_, i) => sub(i));
  /** Turns bone's subtree by q about pivot (default: the bone's own joint). */
  const turn = (f, bone, q, pivot) => {
    const pv = [...(pivot ?? f.pos[BI[bone]])];
    for (const b of SUB[BI[bone]]) {
      f.rot[b] = quat.norm(quat.mul(q, f.rot[b]));
      f.pos[b] = v3.add(pv, quat.rotate(q, v3.sub(f.pos[b], pv)));
    }
  };
  /** Two-bone arm reach: the wrist to T, the elbow bending towards pole. */
  const reach = (f, s, T, pole) => {
    const sh = BI[`upperarm01.${s}`], el = BI[`lowerarm01.${s}`], wr = BI[`wrist.${s}`];
    const S = [...f.pos[sh]], E = f.pos[el], W = f.pos[wr];
    const a = v3.len(v3.sub(E, S)), b = v3.len(v3.sub(W, E));
    const D = v3.sub(T, S);
    const d = Math.min((a + b) * 0.98, Math.max(Math.abs(a - b) + 1e-3, v3.len(D)));
    const ax = v3.norm(D);
    const side = v3.norm(v3.sub(pole, v3.mul(ax, v3.dot(pole, ax))));
    const cosA = (a * a + d * d - b * b) / (2 * a * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const En = v3.add(S, v3.add(v3.mul(ax, a * cosA), v3.mul(side, a * sinA)));
    turn(f, `upperarm01.${s}`, quat.fromTo(v3.norm(v3.sub(E, S)), v3.norm(v3.sub(En, S))), S);
    const Wt = v3.add(S, v3.mul(ax, d));
    turn(f, `lowerarm01.${s}`, quat.fromTo(v3.norm(v3.sub(f.pos[wr], En)), v3.norm(v3.sub(Wt, En))), En);
  };
  const frame = (f, b) => ({ fwd: quat.rotate(f.rot[BI[b]], Z), up: quat.rotate(f.rot[BI[b]], [0, 1, 0]), left: quat.rotate(f.rot[BI[b]], X) });

  /** Each post: (frames, { fps, loopN }) in place. loopN: a loop's length in frames (frames has loopN + 1). */
  return {
    /** Kneeling prayer: hands together before the chest, head bowed, a slow sway forward and back. */
    pray(frames, { loopN }) {
      frames.forEach((f, k) => {
        const ph = (2 * Math.PI * k) / loopN;
        // The take leans forward (comforting someone): sit up straighter, then the slow sway.
        turn(f, 'spine04', aa(X, -0.3 + 0.04 * Math.sin(ph)));
        turn(f, 'neck02', aa(X, 0.32));
        const { fwd, up, left } = frame(f, 'spine01');
        const C = v3.add(f.pos[BI.spine01], v3.add(v3.mul(fwd, 0.25), v3.mul(up, -0.06)));
        for (const s of ['L', 'R']) {
          const out = s === 'L' ? 1 : -1;
          reach(f, s, v3.add(C, v3.mul(left, 0.03 * out)), v3.add(v3.mul(up, -0.6), v3.mul(left, out)));
        }
      });
    },
    /** Pointing: the right arm goes out ahead and a little up, holds, and comes back; the head looks along it. */
    point(frames, { fps }) {
      frames.forEach((f, k) => {
        const t = k / fps;
        const e = smooth(t < 0.35 ? t / 0.35 : 1 - (t - 1.05) / 0.45);
        const { fwd, up, left } = frame(f, 'spine01');
        const S = f.pos[BI['upperarm01.R']];
        const T = v3.add(S, v3.add(v3.mul(fwd, 0.58), v3.add(v3.mul(up, 0.12), v3.mul(left, -0.12))));
        reach(f, 'R', v3.lerp(f.pos[BI['wrist.R']], T, e), v3.add(v3.mul(up, -1), v3.mul(left, -0.5)));
        turn(f, 'neck02', aa([0, 1, 0], -0.15 * e));
      });
    },
    /** Hit from the front: the chest and head snap back, the arms come up, the knees give a little. */
    flinchFront(frames, { fps }) {
      frames.forEach((f, k) => {
        const t = k / fps;
        const e = smooth(t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.6);
        turn(f, 'spine03', aa(X, -0.3 * e));
        turn(f, 'neck02', aa(X, -0.25 * e));
        for (const s of ['L', 'R']) {
          turn(f, `upperarm01.${s}`, aa(X, -1.1 * e));
          turn(f, `lowerarm01.${s}`, aa(X, -1.0 * e));
          turn(f, `upperleg01.${s}`, aa(X, -0.22 * e));
          turn(f, `lowerleg01.${s}`, aa(X, 0.4 * e));
        }
        for (const p of f.pos) p[2] -= 0.07 * e;
      });
    },
    /** Hit from behind: the back arches, the head whips back, the arms fling back and out. */
    flinchBack(frames, { fps }) {
      frames.forEach((f, k) => {
        const t = k / fps;
        const e = smooth(t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.6);
        turn(f, 'root', aa(X, -0.12 * e), [0, 0, 0]);
        turn(f, 'spine04', aa(X, -0.4 * e));
        turn(f, 'neck02', aa(X, -0.45 * e));
        for (const s of ['L', 'R']) {
          turn(f, `upperarm01.${s}`, aa(Z, (s === 'L' ? 0.8 : -0.8) * e));
          turn(f, `upperarm01.${s}`, aa(X, 0.7 * e));
          turn(f, `lowerarm01.${s}`, aa(X, -0.6 * e));
        }
        for (const p of f.pos) p[2] += 0.14 * e;
      });
    },
    /** Knocked down forwards: the arms reach out, the body pitches over the toes onto the ground. */
    knockFront(frames, { fps }) {
      const P0 = v3.mul(v3.add(frames[0].pos[BI['toe.L']], frames[0].pos[BI['toe.R']]), 0.5);
      frames.forEach((f, k) => {
        const t = k / fps;
        const x = Math.min(1, t / 0.75);
        const s = x * x;
        const after = Math.max(0, t - 0.75);
        for (const sd of ['L', 'R']) {
          turn(f, `upperarm01.${sd}`, aa(X, -0.8 * smooth(t / 0.4)));
          turn(f, `upperleg01.${sd}`, aa(X, -0.3 * s));
          turn(f, `lowerleg01.${sd}`, aa(X, 0.35 * s));
        }
        turn(f, 'neck02', aa(X, -0.4 * s));
        turn(f, 'root', aa(X, 1.5 * s - 0.05 * Math.sin(Math.min(1, after / 0.3) * Math.PI)), [P0[0], 0, P0[2]]);
      });
    },
    /** A death: the knees buckle, the body slumps, then tips forward onto the face. */
    crumple(frames, { fps }) {
      frames.forEach((f, k) => {
        const t = k / fps;
        const s1 = smooth(t / 0.6), s2 = Math.min(1, Math.max(0, (t - 0.55) / 0.7)) ** 2;
        for (const sd of ['L', 'R']) {
          turn(f, `upperleg01.${sd}`, aa(X, -1.3 * s1));
          turn(f, `lowerleg01.${sd}`, aa(X, 2.2 * s1));
          turn(f, `upperarm01.${sd}`, aa(Z, (sd === 'L' ? 0.25 : -0.25) * s2));
        }
        turn(f, 'spine03', aa(X, 0.45 * s1));
        turn(f, 'neck02', aa(X, 0.4 * s1));
        // Tip over the knees.
        const K = v3.mul(v3.add(f.pos[BI['lowerleg01.L']], f.pos[BI['lowerleg01.R']]), 0.5);
        turn(f, 'root', aa(X, 1.25 * s2), K);
      });
    },
    /** Fleeing: the jog with both arms up by the head, the body bent forward. */
    panic(frames) {
      for (const f of frames) {
        turn(f, 'spine03', aa(X, 0.12));
        for (const s of ['L', 'R']) {
          turn(f, `upperarm01.${s}`, aa(X, -2.3));
          turn(f, `upperarm01.${s}`, aa(Z, s === 'L' ? 0.75 : -0.75));
          turn(f, `lowerarm01.${s}`, aa(X, -0.5));
        }
      }
    },
    /** Wading: each knee lifted high in its swing, the arms held out from the sides, the body leaning in. */
    wade(frames) {
      const low = ['L', 'R'].map((s) => Math.min(...frames.map((f) => f.pos[BI[`foot.${s}`]][1])));
      for (const f of frames) {
        const lift = ['L', 'R'].map((s, i) => smooth((f.pos[BI[`foot.${s}`]][1] - low[i]) / 0.12));
        turn(f, 'spine03', aa(X, 0.1));
        ['L', 'R'].forEach((s, i) => {
          turn(f, `upperleg01.${s}`, aa(X, -0.75 * lift[i]));
          turn(f, `lowerleg01.${s}`, aa(X, 0.85 * lift[i]));
          turn(f, `upperarm01.${s}`, aa(Z, s === 'L' ? 0.4 : -0.4));
          turn(f, `lowerarm01.${s}`, aa(X, -0.5));
        });
      }
    },
    /** Drowning: a 1 s struggle, the arms thrashing overhead, the head thrown back, the legs kicking. */
    drown(frames, { loopN }) {
      frames.forEach((f, k) => {
        const ph = (2 * Math.PI * k) / loopN;
        turn(f, 'spine03', aa(X, -0.15));
        turn(f, 'neck02', aa(X, -0.45));
        ['L', 'R'].forEach((s, i) => {
          const o = i * Math.PI;
          turn(f, `upperarm01.${s}`, aa(X, -2.3 - 0.5 * Math.sin(2 * ph + o)));
          turn(f, `upperarm01.${s}`, aa(Z, (s === 'L' ? 1 : -1) * (0.45 + 0.2 * Math.cos(2 * ph + o))));
          turn(f, `lowerarm01.${s}`, aa(X, -0.5 + 0.4 * Math.sin(2 * ph + o + 1)));
          turn(f, `upperleg01.${s}`, aa(X, -0.35 * Math.sin(2 * ph + o)));
        });
      });
    },
  };
}
