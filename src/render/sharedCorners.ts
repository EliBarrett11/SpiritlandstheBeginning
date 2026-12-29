import * as THREE from 'three/webgpu';

const done = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * The same shape with each corner kept once and named by number. A shape merged from pieces has every triangle bring
 * its own three corners, so the graphics card works out (and for people, poses) the same corner up to six times over.
 * Only corners equal to the last bit in every attribute are joined, and the triangles keep their order: it draws the
 * very same picture.
 */
export function sharedCorners(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.index) return g;
  const had = done.get(g);
  if (had) return had;
  // (What goes by person, not by corner, such as the tribe and the veil, is handed on as it is: read by corner it ran out,
  // and the shields and grips were drawn black.)
  const each = Object.keys(g.attributes).filter((k) => (g.attributes[k] as THREE.InstancedBufferAttribute).isInstancedBufferAttribute);
  const names = Object.keys(g.attributes).filter((k) => !each.includes(k));
  const attrs = names.map((k) => g.attributes[k] as THREE.BufferAttribute);
  if (attrs.some((a) => !a.isBufferAttribute || !(a.array instanceof Float32Array))) return g;
  const n = attrs[0].count;
  const bits = attrs.map((a) => new Uint32Array(a.array.buffer, a.array.byteOffset, a.array.length));
  const sizes = attrs.map((a) => a.itemSize);
  let slots = 1;
  while (slots < n * 2) slots *= 2;
  // (Each slot holds the number of a kept corner, plus one; first[k]: where kept corner k was found.)
  const table = new Uint32Array(slots), first = new Uint32Array(n), index = new Uint32Array(n);
  let kept = 0;
  for (let i = 0; i < n; i++) {
    let h = 0;
    for (let a = 0; a < bits.length; a++) {
      const b = bits[a], s = sizes[a];
      for (let c = i * s; c < i * s + s; c++) {
        h = Math.imul(h ^ b[c], 0x9e3779b1);
        h ^= h >>> 15;
      }
    }
    for (let at = h & (slots - 1); ; at = (at + 1) & (slots - 1)) {
      const k = table[at] - 1;
      if (k < 0) {
        first[kept] = i;
        index[i] = kept++;
        table[at] = kept;
        break;
      }
      const j = first[k];
      let same = true;
      for (let a = 0; same && a < bits.length; a++) {
        const b = bits[a], s = sizes[a];
        for (let c = 0; c < s; c++) if (b[i * s + c] !== b[j * s + c]) { same = false; break; }
      }
      if (same) {
        index[i] = k;
        break;
      }
    }
  }
  const out = new THREE.BufferGeometry();
  attrs.forEach((a, k) => {
    const s = a.itemSize, from = a.array as Float32Array, to = new Float32Array(kept * s);
    for (let v = 0; v < kept; v++) for (let c = 0; c < s; c++) to[v * s + c] = from[first[v] * s + c];
    out.setAttribute(names[k], new THREE.BufferAttribute(to, s, a.normalized));
  });
  for (const k of each) out.setAttribute(k, g.attributes[k]);
  out.setIndex(new THREE.BufferAttribute(kept > 65535 ? index : Uint16Array.from(index), 1));
  out.boundingSphere = g.boundingSphere;
  out.boundingBox = g.boundingBox;
  out.userData = g.userData;
  done.set(g, out);
  return out;
}
