// Step 7d: the code-made parts of the Spiritcaller's clips (tools/caller.mjs), applied to baked frames after the bake
// (each subtree turned rigidly, so bone lengths are kept). Model space: +z forward, +y up, +x the body's left.
// The staff is rigid in the right hand: at rest it runs along the right fist's thumb axis (top end beyond the thumb),
// so holding it is "put the right wrist at the grip, then turn the hand so the thumb axis points along the staff".
import { quat, v3 } from './unitlib.mjs';

const smooth = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const aa = (ax, a) => quat.axisAngle(ax, a);
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

/**
 * thumb: the right fist's thumb axis at rest (the staff's direction at rest, towards its top).
 * gripOff: the grip point relative to the right wrist joint at rest.
 */
export function makeCallerLayers(BONES, BI, { thumb, gripOff }) {
  const parents = BONES.map(([, p]) => (p === null || p === undefined ? -1 : BI[p]));
  const kids = BONES.map(() => []);
  parents.forEach((p, i) => p >= 0 && kids[p].push(i));
  const sub = (b) => [b, ...kids[b].flatMap(sub)];
  const SUB = BONES.map((_, i) => sub(i));
  const turn = (f, bone, q, pivot) => {
    const pv = [...(pivot ?? f.pos[BI[bone]])];
    for (const b of SUB[BI[bone]]) {
      f.rot[b] = quat.norm(quat.mul(q, f.rot[b]));
      f.pos[b] = v3.add(pv, quat.rotate(q, v3.sub(f.pos[b], pv)));
    }
  };
  const reach = (f, s, T, pole) => {
    const sh = BI[`upperarm01.${s}`], el = BI[`lowerarm01.${s}`], wr = BI[`wrist.${s}`];
    const S = [...f.pos[sh]], E = f.pos[el], W = f.pos[wr];
    const a = v3.len(v3.sub(E, S)), b = v3.len(v3.sub(W, E));
    const D = v3.sub(T, S);
    const d = Math.min((a + b) * 0.985, Math.max(Math.abs(a - b) + 1e-3, v3.len(D)));
    const ax = v3.norm(D);
    const side = v3.norm(v3.sub(pole, v3.mul(ax, v3.dot(pole, ax))));
    const cosA = (a * a + d * d - b * b) / (2 * a * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const En = v3.add(S, v3.add(v3.mul(ax, a * cosA), v3.mul(side, a * sinA)));
    turn(f, `upperarm01.${s}`, quat.fromTo(v3.norm(v3.sub(E, S)), v3.norm(v3.sub(En, S))), S);
    const Wt = v3.add(S, v3.mul(ax, d));
    turn(f, `lowerarm01.${s}`, quat.fromTo(v3.norm(v3.sub(f.pos[wr], En)), v3.norm(v3.sub(Wt, En))), En);
  };
  const frame = (f, b) => ({ fwd: quat.rotate(f.rot[BI[b]], Z), up: quat.rotate(f.rot[BI[b]], Y), left: quat.rotate(f.rot[BI[b]], X) });
  const lerpTo = (f, s, T, pole, e) => reach(f, s, v3.lerp(f.pos[BI[`wrist.${s}`]], T, e), pole);
  /** Where the staff is: [grip point, direction to the top]. */
  const staffAt = (f) => {
    const q = f.rot[BI['wrist.R']];
    return [v3.add(f.pos[BI['wrist.R']], quat.rotate(q, gripOff)), quat.rotate(q, thumb)];
  };
  /** Turns the right hand so the staff points along dir (blended by e). */
  const aim = (f, dir, e = 1) => {
    const [, cur] = staffAt(f);
    const want = v3.norm(v3.lerp(cur, v3.norm(dir), e));
    turn(f, 'wrist.R', quat.fromTo(cur, want));
  };
  /** The right grip to T with the staff along dir (the wrist placed so the grip, not the wrist, lands on T). */
  const hold = (f, T, dir, e = 1, pole = [-1, -0.6, -0.4]) => {
    aim(f, dir, 1);
    for (let it = 0; it < 2; it++) {
      const [g] = staffAt(f);
      const W = f.pos[BI['wrist.R']];
      lerpTo(f, 'R', v3.add(W, v3.sub(T, g)), pole, e);
      aim(f, dir, 1);
    }
  };
  /** The left hand on the staff, a little below the right grip (or at t metres along it). */
  const leftOnStaff = (f, t, e = 1) => {
    const [g, d] = staffAt(f);
    const { left } = frame(f, 'spine01');
    const T = v3.add(v3.add(g, v3.mul(d, t)), v3.mul(left, 0.035));
    lerpTo(f, 'L', T, [1, -0.6, -0.4], e);
  };
  const upright = (f, a) => turn(f, 'spine04', aa(X, -a));
  /** Idle hold: the staff upright before her, right hand at the grip, left just below. */
  const idleHold = (f, e = 1) => {
    const { fwd, left } = frame(f, 'spine05');
    const r = f.pos[BI.root];
    const T = v3.add(r, v3.add(v3.mul(fwd, 0.3), v3.add(v3.mul(left, -0.08), [0, 1.08 - r[1] + 0.02, 0])));
    hold(f, T, [0, 1, 0], e);
    leftOnStaff(f, -0.13, e);
  };
  /** Walking: the staff upright at her right side, swinging a little with the step. */
  const sideHold = (f, swing = 0) => {
    const { fwd, left } = frame(f, 'spine05');
    const r = f.pos[BI.root];
    const T = v3.add(r, v3.add(v3.mul(fwd, 0.14 + swing), v3.add(v3.mul(left, -0.27), [0, 1.06 - r[1], 0])));
    hold(f, T, v3.add([0, 1, 0], v3.mul(fwd, -swing * 0.6)));
  };
  const loopPhase = (k, n) => (2 * Math.PI * k) / n;
  // Envelope: in over [0, a], out over [b, c] seconds.
  const env = (t, a, b, c) => (t < a ? smooth(t / a) : t < b ? 1 : 1 - smooth((t - b) / (c - b)));

  return {
    staffAt,
    /** Idle: upright, both hands on the staff before her, a slow look round (one turn left and right per loop). */
    idle(frames, { loopN }) {
      frames.forEach((f, k) => {
        upright(f, 0.04);
        idleHold(f);
        const ph = loopPhase(k, loopN);
        turn(f, 'neck02', aa(Y, 0.42 * Math.sin(ph)));
        turn(f, 'neck02', aa(X, 0.05 * Math.sin(2 * ph)));
      });
    },
    /** Walk: upright, the staff at her right side, planted forward and swung back once a cycle. */
    walk(frames, { loopN }) {
      frames.forEach((f, k) => {
        upright(f, 0.07);
        sideHold(f, 0.1 * Math.cos(loopPhase(k, loopN)));
      });
    },
    /** Run: the staff held across the body in both hands. */
    run(frames) {
      frames.forEach((f) => {
        upright(f, 0.03);
        const { fwd, up, left } = frame(f, 'spine01');
        const c = f.pos[BI.spine01];
        const T = v3.add(c, v3.add(v3.mul(fwd, 0.3), v3.add(v3.mul(left, -0.2), v3.mul(up, -0.32))));
        hold(f, T, v3.add(v3.add(v3.mul(left, 0.75), v3.mul(up, 0.6)), v3.mul(fwd, 0.15)), 1, v3.add(v3.mul(up, -1), v3.mul(left, -0.6)));
        leftOnStaff(f, 0.5);
      });
    },
    /** Turning on the spot: the staff upright at her side. */
    turn(frames) {
      frames.forEach((f) => { upright(f, 0.05); sideHold(f, 0); });
    },
    /** Cast small (2.4 s): the staff swept forward and up, the light pushed out at 0.8 s, back to the idle hold. */
    castSmall(frames, { fps }) {
      frames.forEach((f, k) => {
        const t = k / fps;
        const e = env(t, 0.5, 1.45, 2.3);
        const push = Math.exp(-(((t - 0.85) / 0.12) ** 2));
        upright(f, 0.05);
        idleHold(f);
        const { fwd, up, left } = frame(f, 'spine01');
        const S = f.pos[BI['upperarm01.R']];
        const T = v3.add(S, v3.add(v3.mul(fwd, 0.42 + 0.06 * push), v3.add(v3.mul(up, 0.0), v3.mul(left, 0.02))));
        const [g] = staffAt(f);
        hold(f, v3.lerp(g, T, e), v3.add(up, v3.mul(fwd, 0.55 * e)));
        // The left hand lets go and opens forward, low.
        const Sl = f.pos[BI['upperarm01.L']];
        lerpTo(f, 'L', v3.add(Sl, v3.add(v3.mul(fwd, 0.32), v3.add(v3.mul(up, -0.38), v3.mul(left, 0.12)))), v3.add(v3.mul(up, -1), v3.mul(left, 0.6)), e);
        turn(f, 'spine03', aa(X, 0.06 * e));
        turn(f, 'neck02', aa(X, 0.08 * e));
      });
    },
    /** Cast big (3.4 s): both arms up, the staff high overhead, chest open and head back; released at 1.6 s. */
    castBig(frames, { fps }) {
      frames.forEach((f, k) => {
        const t = k / fps;
        const e = env(t, 0.9, 2.2, 3.35);
        const pump = Math.exp(-(((t - 1.6) / 0.15) ** 2));
        upright(f, 0.05);
        idleHold(f);
        turn(f, 'spine03', aa(X, -0.16 * e));
        turn(f, 'neck02', aa(X, -0.3 * e));
        const { fwd, up, left } = frame(f, 'spine01');
        const S = f.pos[BI['upperarm01.R']];
        const T = v3.add(S, v3.add(v3.mul(up, 0.52 + 0.04 * pump), v3.add(v3.mul(fwd, 0.14), v3.mul(left, 0.04))));
        const [g] = staffAt(f);
        hold(f, v3.lerp(g, T, e), v3.add(up, v3.mul(fwd, 0.18 * e)), 1, v3.add(v3.mul(left, -1), v3.mul(fwd, -0.3)));
        const Sl = f.pos[BI['upperarm01.L']];
        lerpTo(f, 'L', v3.add(Sl, v3.add(v3.mul(up, 0.5 + 0.03 * pump), v3.add(v3.mul(left, 0.28), v3.mul(fwd, 0.12)))), v3.add(v3.mul(left, 1), v3.mul(fwd, -0.3)), e);
      });
    },
    /** Channel (loop): the staff forward and up, the left palm out, a slow sway. */
    channel(frames, { loopN }) {
      frames.forEach((f, k) => {
        const ph = loopPhase(k, loopN);
        upright(f, 0.05);
        turn(f, 'spine03', aa(Y, 0.05 * Math.sin(ph)));
        const { fwd, up, left } = frame(f, 'spine01');
        const S = f.pos[BI['upperarm01.R']];
        hold(f, v3.add(S, v3.add(v3.mul(fwd, 0.4), v3.mul(up, 0.06 + 0.03 * Math.sin(2 * ph)))), v3.add(up, v3.mul(fwd, 0.45)));
        const Sl = f.pos[BI['upperarm01.L']];
        reach(f, 'L', v3.add(Sl, v3.add(v3.mul(fwd, 0.45), v3.add(v3.mul(up, -0.12 + 0.03 * Math.sin(2 * ph + 1)), v3.mul(left, 0.1)))), v3.add(v3.mul(up, -1), v3.mul(left, 0.6)));
        turn(f, 'neck02', aa(X, 0.1));
      });
    },
    /** Hit: the mocap flinch, the staff kept upright in the right hand. */
    keepUp(frames) {
      frames.forEach((f) => aim(f, [0, 1, 0], 0.8));
    },
    /** Appear (rising from a crouch in the light): the staff upright, the left arm opening as she stands. */
    appear(frames, { fps }) {
      const n = frames.length;
      frames.forEach((f, k) => {
        const t = k / fps;
        const e = smooth((k / (n - 1) - 0.55) / 0.35);
        aim(f, [0, 1, 0]);
        const { fwd, up, left } = frame(f, 'spine01');
        const Sl = f.pos[BI['upperarm01.L']];
        lerpTo(f, 'L', v3.add(Sl, v3.add(v3.mul(left, 0.42), v3.add(v3.mul(up, -0.2), v3.mul(fwd, 0.18)))), v3.add(v3.mul(up, -1), v3.mul(fwd, -0.4)), e * (1 - smooth((t - (n / fps - 0.35)) / 0.35)));
      });
    },
    /** Guided prayer (loop): the staff raised a little forward, the left palm held out over the kneeling Kin, head bowed. */
    prayer(frames, { loopN }) {
      frames.forEach((f, k) => {
        const ph = loopPhase(k, loopN);
        upright(f, 0.04);
        const { fwd, up, left } = frame(f, 'spine01');
        const S = f.pos[BI['upperarm01.R']];
        hold(f, v3.add(S, v3.add(v3.mul(fwd, 0.3), v3.mul(up, -0.02 + 0.02 * Math.sin(ph)))), v3.add(up, v3.mul(fwd, 0.25)));
        const Sl = f.pos[BI['upperarm01.L']];
        reach(f, 'L', v3.add(Sl, v3.add(v3.mul(fwd, 0.5), v3.add(v3.mul(up, -0.1 + 0.025 * Math.sin(ph + 0.6)), v3.mul(left, 0.12)))), v3.add(v3.mul(up, -1), v3.mul(left, 0.7)));
        turn(f, 'neck02', aa(X, 0.3));
      });
    },
  };
}
