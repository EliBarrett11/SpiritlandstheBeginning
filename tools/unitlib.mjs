// Helpers for tools/units.mjs (offline, Node): MakeHuman file readers, small vector / quaternion maths, BVH reader.
import { readFileSync } from 'node:fs';

// ---------- vectors and quaternions (arrays; quaternions are [x, y, z, w]) ----------
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};

export const quat = {
  id: () => [0, 0, 0, 1],
  mul: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ],
  inv: (q) => [-q[0], -q[1], -q[2], q[3]],
  axisAngle: (ax, ang) => {
    const s = Math.sin(ang / 2);
    const n = v3.norm(ax);
    return [n[0] * s, n[1] * s, n[2] * s, Math.cos(ang / 2)];
  },
  rotate: (q, v) => {
    // v + 2 w (q x v) + 2 q x (q x v)
    const u = [q[0], q[1], q[2]];
    const t = v3.mul(v3.cross(u, v), 2);
    return v3.add(v3.add(v, v3.mul(t, q[3])), v3.cross(u, t));
  },
  norm: (q) => {
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  },
  /** Shortest rotation taking unit vector a to unit vector b. */
  fromTo: (a, b) => {
    const d = v3.dot(a, b);
    if (d < -0.999999) {
      let ax = v3.cross([1, 0, 0], a);
      if (v3.len(ax) < 1e-6) ax = v3.cross([0, 1, 0], a);
      return quat.axisAngle(ax, Math.PI);
    }
    const c = v3.cross(a, b);
    return quat.norm([c[0], c[1], c[2], 1 + d]);
  },
  slerp: (a, b, t) => {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    let bb = b;
    if (d < 0) {
      d = -d;
      bb = [-b[0], -b[1], -b[2], -b[3]];
    }
    if (d > 0.9995) return quat.norm(a.map((x, k) => x + (bb[k] - x) * t));
    const th = Math.acos(d);
    const s = Math.sin(th);
    const wa = Math.sin((1 - t) * th) / s;
    const wb = Math.sin(t * th) / s;
    return a.map((x, k) => x * wa + bb[k] * wb);
  },
  /** Euler rotation in degrees applied in channel order (intrinsic, as BVH: R = R1 * R2 * R3). */
  fromEulerOrder: (order, degs) => {
    let q = [0, 0, 0, 1];
    for (let k = 0; k < order.length; k++) {
      const ax = order[k] === 'X' ? [1, 0, 0] : order[k] === 'Y' ? [0, 1, 0] : [0, 0, 1];
      q = quat.mul(q, quat.axisAngle(ax, (degs[k] * Math.PI) / 180));
    }
    return q;
  },
  /** Keep q in the same hemisphere as ref (for smooth interpolation across frames). */
  align: (q, ref) => (q[0] * ref[0] + q[1] * ref[1] + q[2] * ref[2] + q[3] * ref[3] < 0 ? q.map((x) => -x) : q),
  /** Rotation about the y axis only (yaw) of q's forward (+z). */
  yaw: (q) => {
    const f = quat.rotate(q, [0, 0, 1]);
    return Math.atan2(f[0], f[2]);
  },
};

// ---------- MakeHuman ----------
/** base.obj: positions (dm), uvs, and faces per group: { v: [[x,y,z]], vt: [[u,v]], groups: { name: [[ [vi, ti], ... ]] } }. */
export function readObj(file) {
  const v = [];
  const vt = [];
  const groups = {};
  let g = 'default';
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('v ')) v.push(line.trim().split(/\s+/).slice(1, 4).map(Number));
    else if (line.startsWith('vt ')) vt.push(line.trim().split(/\s+/).slice(1, 3).map(Number));
    else if (line.startsWith('g ')) g = line.slice(2).trim();
    else if (line.startsWith('f ')) {
      const f = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((t) => {
          const [a, b] = t.split('/');
          return [Number(a) - 1, b ? Number(b) - 1 : -1];
        });
      (groups[g] ||= []).push(f);
    }
  }
  return { v, vt, groups };
}

/** A .target file: sparse vertex offsets [index, dx, dy, dz]. */
export function readTarget(file) {
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line || line[0] === '#') continue;
    const p = line.trim().split(/\s+/);
    if (p.length < 4) continue;
    out.push([Number(p[0]), Number(p[1]), Number(p[2]), Number(p[3])]);
  }
  return out;
}

// ---------- BVH ----------
/**
 * Reads a BVH file: joints [{ name, parent, offset, channels }], frames (array of number arrays), frameTime.
 * End sites become joints named `<parent>_end` with no channels.
 */
export function readBvh(file) {
  const text = readFileSync(file, 'utf8');
  const [head, motion] = text.split(/MOTION/);
  const tok = head.split(/\s+/).filter(Boolean);
  const joints = [];
  const stack = [];
  let k = 0;
  let current = -1;
  while (k < tok.length) {
    const t = tok[k++];
    if (t === 'ROOT' || t === 'JOINT') {
      joints.push({ name: tok[k++], parent: stack.length ? stack[stack.length - 1] : -1, offset: [0, 0, 0], channels: [] });
      current = joints.length - 1;
    } else if (t === 'End') {
      k++; // 'Site'
      joints.push({ name: `${joints[stack[stack.length - 1]].name}_end`, parent: stack[stack.length - 1], offset: [0, 0, 0], channels: [] });
      current = joints.length - 1;
    } else if (t === '{') stack.push(current);
    else if (t === '}') stack.pop();
    else if (t === 'OFFSET') joints[current].offset = [Number(tok[k++]), Number(tok[k++]), Number(tok[k++])];
    else if (t === 'CHANNELS') {
      const n = Number(tok[k++]);
      for (let c = 0; c < n; c++) joints[current].channels.push(tok[k++]);
    }
  }
  const lines = motion.split('\n').map((l) => l.trim()).filter(Boolean);
  const frameTime = Number(lines.find((l) => l.startsWith('Frame Time')).split(':')[1]);
  const frames = lines.filter((l) => /^[-\d.]/.test(l)).map((l) => l.split(/\s+/).map(Number));
  return { joints, frames, frameTime };
}

/** World rotation and position of every BVH joint for one frame (positions in BVH units). */
export function bvhPose(bvh, frame) {
  const vals = bvh.frames[frame];
  let c = 0;
  const rot = [];
  const pos = [];
  for (let j = 0; j < bvh.joints.length; j++) {
    const J = bvh.joints[j];
    let local = [0, 0, 0, 1];
    let tr = J.offset;
    if (J.channels.length) {
      const order = [];
      const degs = [];
      let p = [...J.offset];
      for (const ch of J.channels) {
        const v = vals[c++];
        if (ch.endsWith('position')) p['XYZ'.indexOf(ch[0])] = v;
        else {
          order.push(ch[0]);
          degs.push(v);
        }
      }
      local = quat.fromEulerOrder(order.join(''), degs);
      tr = J.channels.some((ch) => ch.endsWith('position')) ? p : J.offset;
    }
    if (J.parent < 0) {
      rot[j] = local;
      pos[j] = tr;
    } else {
      rot[j] = quat.mul(rot[J.parent], local);
      pos[j] = v3.add(pos[J.parent], quat.rotate(rot[J.parent], tr));
    }
  }
  return { rot, pos };
}
