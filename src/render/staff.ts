// The Spiritcaller's spirit staff as one real 3D object (no flat cards): a gnarled driftwood shaft, a vine twisting up it,
// seven carved wooden claws cradling a rough turquoise stone, woven red bands and cord wraps, red tassels on bead
// strings and a carved bone pendant. Textures are small crops of Elliott's staff painting (u7_staff.png).
// Frame: metres, +Y along the shaft, the grip (hand centre) at y = 0. Art pixel py maps to Y(py).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// Step 13b: ported from the people repo's page/staff.ts (makeStaff unchanged); SpiritStaffs below draws it in the game.

const PX = 1.85 / (1513 - 24); // metres per art pixel
const GRIP = 24 + 0.37 * (1513 - 24);
const Y = (py: number) => (GRIP - py) * PX;

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// a tube along a list of points with a radius per point; u around (repeats ur), v along by arc length (one tile per vt metres)
function tube(pts: THREE.Vector3[], rad: number[], seg: number, ur: number, vt: number, rough = 0, cap = true) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let len = 0; const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) len += pts[i].distanceTo(pts[i - 1]);
    T.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
    if (Math.abs(T.dot(up)) > 0.9) up.set(1, 0, 0);
    N.crossVectors(up, T).normalize(); B.crossVectors(T, N); up.copy(B); // parallel-transport-ish frame
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const r = rad[i] * (1 + rough * (Math.sin(a * 3 + i * 0.9) * 0.5 + Math.sin(a * 5 - i * 1.7) * 0.3));
      pos.push(pts[i].x + (N.x * Math.cos(a) + B.x * Math.sin(a)) * r, pts[i].y + (N.y * Math.cos(a) + B.y * Math.sin(a)) * r, pts[i].z + (N.z * Math.cos(a) + B.z * Math.sin(a)) * r);
      uv.push((j / seg) * ur, len / vt);
    }
  }
  const R = seg + 1;
  for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * R + j, b = a + R; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  if (cap) for (const [ring, flip] of [[0, true], [pts.length - 1, false]] as [number, boolean][]) {
    const c = pos.length / 3; const p = pts[ring]; pos.push(p.x, p.y, p.z); uv.push(0.5, len / vt);
    for (let j = 0; j < seg; j++) { const a = ring * R + j; flip ? idx.push(c, a + 1, a) : idx.push(c, a, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
const ring = (y0: number, y1: number, r: number, n = 24) => { const g = new THREE.CylinderGeometry(r, r, Math.abs(y1 - y0), n, 1, true); g.translate(0, (y0 + y1) / 2, 0);
  const U = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < U.count; i++) U.setX(i, U.getX(i) * 4); return g; };

export function makeStaff(tex: { wood: THREE.Texture; band: THREE.Texture; cord: THREE.Texture; cryst: THREE.Texture }) {
  for (const t of Object.values(tex)) { t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 8; }
  tex.wood.wrapS = tex.wood.wrapT = THREE.RepeatWrapping; // procedural and periodic
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ map: tex.wood, bumpMap: tex.wood, bumpScale: 3, roughness: 0.95, color: 0xd9c2b2 });
  const vine = new THREE.MeshStandardMaterial({ map: tex.wood, bumpMap: tex.wood, bumpScale: 1, roughness: 0.92, color: 0xb59a86 });
  const band = new THREE.MeshStandardMaterial({ map: tex.band, bumpMap: tex.band, bumpScale: 1.5, roughness: 0.95 });
  const cord = new THREE.MeshStandardMaterial({ map: tex.cord, bumpMap: tex.cord, bumpScale: 2, roughness: 0.9 });
  const red = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.42, 0.035, 0.03), roughness: 0.95 });
  const bone = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.78, 0.68, 0.52), roughness: 0.55 });
  const turq = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.08, 0.42, 0.42), roughness: 0.35 });
  const string = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.25, 0.15, 0.08), roughness: 0.9 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; g.add(o); return o; };

  // shaft: a slightly crooked driftwood pole, thicker at the foot, flaring where the claws grow out
  const yTop = Y(285), yBot = Y(1505);
  const wob = (y: number) => new THREE.Vector3(0.006 * Math.sin(y * 4.1 + 0.5) + 0.004 * Math.sin(y * 9.3), y, 0.005 * Math.sin(y * 3.3 + 1.7));
  const rShaft = (y: number) => { const t = (y - yBot) / (yTop - yBot); return 0.025 - 0.004 * t + 0.014 * Math.max(0, (t - 0.9) / 0.1) ** 2; };
  const sp: THREE.Vector3[] = [], sr: number[] = [];
  for (let i = 0; i <= 90; i++) { const y = yBot + ((yTop - yBot) * i) / 90; sp.push(wob(y)); sr.push(rShaft(y) * (1 + 0.06 * Math.sin(i * 1.3) * Math.sin(i * 0.37))); }
  add(tube(sp, sr, 18, 1, 0.3, 0.05), wood);
  const at = (py: number) => wob(Y(py)); const rAt = (py: number) => rShaft(Y(py));

  // the vine twisting up the upper shaft (art py 560..770)
  { const p: THREE.Vector3[] = [], r: number[] = []; const y0 = Y(780), y1 = Y(545);
    for (let i = 0; i <= 60; i++) { const t = i / 60, y = y0 + (y1 - y0) * t, a = t * Math.PI * 3.2 + 0.6, c = wob(y), rr = rShaft(y) + 0.006;
      p.push(new THREE.Vector3(c.x + Math.cos(a) * rr, y, c.z + Math.sin(a) * rr)); r.push(0.0065 * (1 - 0.55 * Math.abs(t - 0.5) * 2) + 0.0015); }
    add(tube(p, r, 8, 1, 0.08, 0.1), vine); }

  // claws: seven carved branches growing from the flare, splaying out then curling in around the stone
  const yC = Y(130); // stone centre
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3 + (rnd() - 0.5) * 0.35, tall = 0.9 + rnd() * 0.25, twist = (rnd() - 0.5) * 0.6;
    // a root-like finger: out of the flare, bulging round the stone, the tip hooking in over its shoulder
    const key = [[0.02, yTop - 0.03], [0.042, yTop + 0.02], [0.058, yC - 0.045], [0.056, yC + 0.0], [0.042, yC + 0.035 * tall], [0.03, yC + 0.055 * tall]] as [number, number][];
    const curve = new THREE.CatmullRomCurve3(key.map(([r, y], i) => { const b = a + twist * (i / 5); return new THREE.Vector3(Math.cos(b) * r, y, Math.sin(b) * r); }));
    const p = curve.getPoints(24), rr = p.map((_, i) => 0.017 * (1 - i / 24) ** 0.8 + 0.003);
    add(tube(p, rr, 10, 1, 0.25, 0.18), wood);
    if (k % 2 === 0) { // a short side fork
      const s0 = curve.getPoint(0.45), b2 = a + 0.5;
      const q = new THREE.CatmullRomCurve3([s0, new THREE.Vector3(Math.cos(b2) * 0.07, s0.y + 0.03, Math.sin(b2) * 0.07), new THREE.Vector3(Math.cos(b2 + 0.2) * 0.064, s0.y + 0.05, Math.sin(b2 + 0.2) * 0.064)]).getPoints(10);
      add(tube(q, q.map((_, i) => 0.008 * (1 - i / 10) + 0.0018), 8, 1, 0.25, 0.15), wood);
    }
  }
  // a woven collar and a cord wrap binding the claws to the shaft
  add(ring(Y(345), Y(280), rAt(310) + 0.012, 28), band).geometry.computeVertexNormals();
  add(ring(Y(390), Y(345), rAt(370) + 0.009, 28), cord);

  // the stone: a rough faceted turquoise nugget held in the claws, faintly lit from within
  { const geo = new THREE.IcosahedronGeometry(1, 2); const P = geo.attributes.position as THREE.BufferAttribute; const v = new THREE.Vector3();
    const jit = new Map<string, number>();
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const kk = v.toArray().map((x) => x.toFixed(3)).join(); if (!jit.has(kk)) jit.set(kk, 0.82 + rnd() * 0.3);
      const f = jit.get(kk)!; P.setXYZ(i, v.x * f * 0.056, v.y * f * 0.075 + 0.008 * v.x, v.z * f * 0.052); }
    const flat = geo.toNonIndexed(); flat.computeVertexNormals();
    const uvA = flat.attributes.uv as THREE.BufferAttribute; const Q = flat.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < Q.count; i++) uvA.setXY(i, (Q.getX(i) + Q.getZ(i) * 0.6) * 7 + 0.5, Q.getY(i) * 6 + 0.5);
    const m = new THREE.MeshStandardMaterial({ map: tex.cryst, roughness: 0.45, metalness: 0, flatShading: true, color: new THREE.Color(0.85, 0.95, 0.92), emissive: new THREE.Color(0.1, 0.6, 0.55), emissiveMap: tex.cryst, emissiveIntensity: 0.08 });
    const o = add(flat, m); o.position.set(0, yC, 0); o.rotation.set(0.1, 0.4, -0.12); }

  // bead strings: beads down a thin cord, ending in a tassel, a tooth or a stone
  const beadStr = (px: number, py0: number, py1: number, ang: number, end: 'tassel' | 'tooth' | 'stone') => {
    const c0 = at(py0), r0 = rAt(py0) + 0.014; const x = c0.x + Math.cos(ang) * r0, z = c0.z + Math.sin(ang) * r0;
    const y0 = Y(py0), y1 = Y(py1); void px;
    add(tube([new THREE.Vector3(x, y0, z), new THREE.Vector3(x, y1, z)], [0.0012, 0.0012], 5, 1, 1, 0, false), string);
    let y = y0 - 0.012; const n = Math.max(2, Math.round((y0 - y1) / 0.03));
    for (let i = 0; i < n && y > y1 + 0.01; i++) {
      const cream = i % 3 !== 1;
      const geo = cream ? new THREE.CylinderGeometry(0.0062, 0.0068, 0.02, 10) : new THREE.SphereGeometry(0.0062, 10, 8);
      const o = add(geo, cream ? bone : turq); o.position.set(x, y - 0.01, z); y -= cream ? 0.024 : 0.015;
    }
    if (end === 'tassel') {
      const k = add(new THREE.SphereGeometry(0.009, 10, 8), red); k.position.set(x, y1 + 0.004, z); k.scale.set(1, 0.8, 1);
      for (let s = 0; s < 16; s++) { const sa = (s / 16) * Math.PI * 2, L = 0.1 + rnd() * 0.025, sp2 = 0.008 + rnd() * 0.006;
        const p = [new THREE.Vector3(x, y1, z), new THREE.Vector3(x + Math.cos(sa) * sp2 * 0.6, y1 - L * 0.5, z + Math.sin(sa) * sp2 * 0.6), new THREE.Vector3(x + Math.cos(sa) * sp2, y1 - L, z + Math.sin(sa) * sp2)];
        add(tube(new THREE.CatmullRomCurve3(p).getPoints(6), [0.0026, 0.0026, 0.0024, 0.0022, 0.002, 0.0017, 0.0012], 5, 1, 1, 0, true), red); }
    } else if (end === 'tooth') {
      const lg = new THREE.LatheGeometry([0, 0.004, 0.0055, 0.005, 0.0035, 0.0015, 0].map((r, i) => new THREE.Vector2(r, -i * 0.007)), 10);
      const o = add(lg, bone); o.position.set(x, y1, z); o.rotation.z = 0.12;
    } else {
      const o = add(new THREE.SphereGeometry(0.011, 12, 10), turq); o.position.set(x, y1 - 0.006, z); o.scale.set(0.85, 1.2, 0.55);
      const rim = add(new THREE.TorusGeometry(0.0105, 0.0018, 6, 18), string); rim.position.copy(o.position); rim.scale.set(0.9, 1.25, 1); rim.lookAt(x * 3, y1 - 0.006, z * 3);
    }
  };
  // four tassels from the collar (front-left, front-right, back-left, back-right as in the painting)
  beadStr(0, 350, 520, Math.PI * 0.5 + 0.8, 'tassel'); beadStr(0, 350, 560, Math.PI * 0.5 - 0.8, 'tassel');
  beadStr(0, 350, 545, -Math.PI * 0.5 + 0.7, 'tassel'); beadStr(0, 350, 500, -Math.PI * 0.5 - 0.7, 'tassel');
  // carved bone pendant hanging at the front of the collar
  { const c = at(395); const lg = new THREE.LatheGeometry([0, 0.006, 0.011, 0.012, 0.011, 0.008, 0.004, 0].map((r, i) => new THREE.Vector2(r, -i * 0.014)), 14);
    const o = add(lg, bone); o.scale.set(1, 1, 0.3); o.position.set(c.x, Y(395), c.z + rAt(395) + 0.008);
    add(tube([new THREE.Vector3(c.x, Y(385), c.z + rAt(385) + 0.004), new THREE.Vector3(c.x, Y(396), c.z + rAt(395) + 0.008)], [0.0013, 0.0013], 5, 1, 1, 0, false), string); }
  // lower decorations
  beadStr(0, 560, 735, 0.15, 'tooth');
  beadStr(0, 935, 1040, Math.PI + 0.2, 'tooth');
  beadStr(0, 1155, 1235, -0.3, 'stone');

  // woven bands and cord wraps down the shaft (art rows)
  for (const [a, b, m, e] of [[760, 812, cord, 0.006], [835, 905, band, 0.007], [905, 940, cord, 0.006], [1115, 1160, cord, 0.006], [1265, 1335, cord, 0.004], [1340, 1402, band, 0.007]] as [number, number, THREE.Material, number][]) {
    const o = add(ring(Y(b), Y(a), rAt((a + b) / 2) + e, 28), m); const c = at((a + b) / 2); o.position.x = c.x; o.position.z = c.z;
    // rolled lips so the band reads as a thick wrap, not a sleeve
    for (const yy of [Y(a), Y(b)]) { const t = add(new THREE.TorusGeometry(rAt((a + b) / 2) + e - 0.001, 0.0028, 6, 28), m === band ? cord : m); t.rotation.x = Math.PI / 2; t.position.set(c.x, yy, c.z); }
  }

  // glow and a soft light in the stone
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const cx = cv.getContext('2d')!; const gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(200,255,250,0.9)'); gr.addColorStop(0.25, 'rgba(60,230,220,0.45)'); gr.addColorStop(1, 'rgba(0,120,140,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
  const glowT = new THREE.CanvasTexture(cv); glowT.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.setScalar(0.16); glow.position.y = yC; g.add(glow);
  const light = new THREE.PointLight(new THREE.Color(0.35, 1, 0.95), 0.05, 1.2, 2); light.position.set(0, yC, -0.09); g.add(light);
  g.userData.glow = glow; g.userData.light = light;
  return g;
}

// ---------------------------------------------------------------- step 13b: the staves in the game

// U10 Spiritcaller staff (Elliott 2026-12-16, after the four-guardians picture): slim and elegant, not chunky. A thin, slightly
// crooked pole; the top splits into four slender tines that flare and curve up like antler or claw points; cord wraps
// and painted bands in the tribe's dye down the shaft; three strands of beads and the tribe's own feathers hang from under
// the fork; a small turquoise bead glows in the fork. Frame as makeStaff: metres, +Y along the shaft, the grip at y = 0.
export function makeStaff2(tex: { wood: THREE.Texture; cord: THREE.Texture; feathers: THREE.Texture[] }, dye: THREE.Color, seedIn = 11) {
  seed = seedIn;
  tex.wood.wrapS = tex.wood.wrapT = THREE.RepeatWrapping; tex.cord.wrapS = tex.cord.wrapT = THREE.MirroredRepeatWrapping;
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ map: tex.wood, bumpMap: tex.wood, bumpScale: 2, roughness: 0.9, color: new THREE.Color(0.78, 0.66, 0.56) });
  const cordM = new THREE.MeshStandardMaterial({ map: tex.cord, bumpMap: tex.cord, bumpScale: 2, roughness: 0.9, color: dye.clone().multiplyScalar(2.4) });
  const paint = new THREE.MeshStandardMaterial({ color: dye, roughness: 0.8 });
  const sinew = new THREE.MeshStandardMaterial({ map: tex.cord, roughness: 0.9, color: new THREE.Color(0.7, 0.6, 0.45) });
  const bone = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.72, 0.58), roughness: 0.5 });
  const turq = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.08, 0.45, 0.44), roughness: 0.3, emissive: new THREE.Color(0.05, 0.5, 0.45), emissiveIntensity: 0.15 });
  const bead = new THREE.MeshStandardMaterial({ color: dye.clone().multiplyScalar(1.6), roughness: 0.45 });
  const string = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.22, 0.14, 0.08), roughness: 0.9 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; g.add(o); return o; };
  const yBot = -1.17, yFork = 0.62, yTop = 0.86;
  const wob = (y: number) => new THREE.Vector3(0.007 * Math.sin(y * 3.1 + 0.5) + 0.003 * Math.sin(y * 8.3), y, 0.005 * Math.sin(y * 2.7 + 1.7));
  const rS = (y: number) => { const t = (y - yBot) / (yFork - yBot); return 0.0175 - 0.004 * t + 0.006 * Math.max(0, (t - 0.93) / 0.07) ** 2; };
  { const p: THREE.Vector3[] = [], r: number[] = [];
    for (let i = 0; i <= 80; i++) { const y = yBot + (yFork + 0.02 - yBot) * i / 80; p.push(wob(y)); r.push(rS(y) * (1 + 0.08 * Math.sin(i * 1.7) * Math.sin(i * 0.41))); }
    add(tube(p, r, 14, 1, 0.3, 0.06), wood); }
  // the fork: four slender tines, out then up, tips curving in a little, each a little different
  const F = wob(yFork);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4 + (rnd() - 0.5) * 0.3, L = (yTop - yFork) * (0.8 + rnd() * 0.35), out = 0.035 + rnd() * 0.02;
    const key = [[0, 0], [out * 0.45, L * 0.2], [out, L * 0.5], [out * 1.05, L * 0.8], [out * 0.8, L]].map(([r, y]) => new THREE.Vector3(F.x + Math.cos(a) * r, F.y + y, F.z + Math.sin(a) * r));
    const p = new THREE.CatmullRomCurve3(key).getPoints(20);
    add(tube(p, p.map((_, i) => 0.0085 * (1 - i / 20) ** 0.9 + 0.0012), 8, 1, 0.2, 0.12), wood);
    if (k % 2 === 0) { const s0 = p[9], b = a + 0.6; const q = new THREE.CatmullRomCurve3([s0, new THREE.Vector3(s0.x + Math.cos(b) * 0.025, s0.y + 0.035, s0.z + Math.sin(b) * 0.025), new THREE.Vector3(s0.x + Math.cos(b) * 0.03, s0.y + 0.06, s0.z + Math.sin(b) * 0.03)]).getPoints(8);
      add(tube(q, q.map((_, i) => 0.004 * (1 - i / 8) + 0.001), 6, 1, 0.2, 0.1), wood); }
  }
  // the glowing turquoise bead set in the fork
  { const o = add(new THREE.SphereGeometry(0.012, 14, 10), turq); o.position.set(F.x, F.y + 0.025, F.z); o.scale.set(1, 1.25, 1); }
  // cord wraps (tribe dye) and painted bands down the shaft, each with a rolled sinew lip
  const wrap = (y0: number, y1: number, m: THREE.Material, e: number) => { const c = wob((y0 + y1) / 2), r = rS((y0 + y1) / 2) + e;
    const o = add(ring(y0, y1, r, 20), m); o.position.x = c.x; o.position.z = c.z;
    for (const yy of [y0, y1]) { const t = add(new THREE.TorusGeometry(r, 0.0018, 5, 20), sinew); t.rotation.x = Math.PI / 2; t.position.set(c.x, yy, c.z); } };
  for (const [y0, y1, m, e] of [[0.565, 0.605, cordM, 0.002], [0.47, 0.485, paint, 0.0008], [0.14, 0.18, cordM, 0.002], [-0.1, -0.05, cordM, 0.002], [-0.3, -0.285, paint, 0.0008], [-0.6, -0.57, cordM, 0.002], [-0.95, -0.935, paint, 0.0008]] as [number, number, THREE.Material, number][]) wrap(y0, y1, m, e);
  // a spiral binding up the upper shaft in the tribe dye
  { const p: THREE.Vector3[] = []; for (let i = 0; i <= 70; i++) { const t = i / 70, y = 0.2 + (0.44 - 0.2) * t, a = t * Math.PI * 2 * 5, c = wob(y), r = rS(y) + 0.0015;
      p.push(new THREE.Vector3(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r)); }
    add(tube(p, p.map(() => 0.0016), 5, 1, 0.05, 0, false), cordM); }
  // a feather: a bent double-sided blade (textured) with the quill tied to a strand (one material per texture)
  const fMats = new Map<THREE.Texture, THREE.MeshStandardMaterial>();
  const feather = (top: THREE.Vector3, L: number, ti: number, ang: number) => {
    const t = tex.feathers[ti % tex.feathers.length]; const W = L * 0.2; const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const side = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)), nrm = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang));
    for (let r = 0; r <= 8; r++) { const v = r / 8; const y = top.y - L * v; const bend = 0.04 * L * v * v;
      for (const [uu, f] of [[0, 0], [0.5, 1], [1, 0]]) { const p = top.clone().add(side.clone().multiplyScalar((uu - 0.5) * W)).add(nrm.clone().multiplyScalar(f * 0.07 * W + bend)); p.y = y;
        pos.push(p.x, p.y, p.z); uv.push(uu, v); } }
    for (let r = 0; r < 8; r++) for (let c = 0; c < 2; c++) { const a = r * 3 + c, b = a + 3; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    let m = fMats.get(t); if (!m) { m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.45 }); fMats.set(t, m); } add(geo, m);
  };
  // three strands from just under the fork: cord with beads (bone, dye, turquoise), feathers tied at the end
  const strands = [[0.4, 0.2, 2], [2.5, 0.3, 3], [4.3, 0.16, 2]];
  for (let s = 0; s < strands.length; s++) {
    const [ang, len, nf] = strands[s]; const y0 = 0.6, c = wob(y0), r0 = rS(y0) + 0.022; const x = c.x + Math.cos(ang) * r0, z = c.z + Math.sin(ang) * r0, y1 = y0 - len;
    add(tube([new THREE.Vector3(c.x + Math.cos(ang) * rS(y0), y0 + 0.012, c.z + Math.sin(ang) * rS(y0)), new THREE.Vector3(x, y0, z), new THREE.Vector3(x, y1, z)], [0.0011, 0.0011, 0.0011], 5, 1, 1, 0, false), string);
    let y = y0 - 0.02; let i = 0;
    while (y > y1 + 0.03) { const k = i % 4; const geo = k === 1 ? new THREE.SphereGeometry(0.0038, 8, 6) : new THREE.CylinderGeometry(0.003, 0.0034, 0.011, 8);
      const o = add(geo, k === 1 ? turq : k === 3 ? bead : bone); o.position.set(x, y, z); y -= k === 1 ? 0.03 : 0.022; i++; }
    const tie = add(new THREE.SphereGeometry(0.006, 8, 6), bead); tie.position.set(x, y1, z);
    for (let f = 0; f < nf; f++) feather(new THREE.Vector3(x, y1 + 0.01, z), 0.15 + 0.05 * rnd(), s * 3 + f, ang + (f - (nf - 1) / 2) * 0.5);
  }
  // soft glow in the fork (the same hooks as makeStaff)
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const cx = cv.getContext('2d')!; const gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(200,255,250,0.8)'); gr.addColorStop(0.3, 'rgba(60,230,220,0.3)'); gr.addColorStop(1, 'rgba(0,120,140,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
  const glowT = new THREE.CanvasTexture(cv); glowT.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.setScalar(0.07); glow.position.set(F.x, F.y + 0.025, F.z); g.add(glow);
  const light = new THREE.PointLight(new THREE.Color(0.35, 1, 0.95), 0.03, 0.8, 2); light.position.set(F.x, F.y + 0.03, F.z - 0.05); g.add(light);
  g.userData.glow = glow; g.userData.light = light; g.userData.glowBase = 0.07; g.userData.glowAt = glow.position.clone();
  return g;
}

/** The stone's centre in the staff's frame (m along the shaft from the grip). */
export const STAFF_STONE_Y = Y(130);

/** U10 staff looks per tribe (Bison, Lion, Serpent, Owl): the dye of its wraps and beads, and its feathers' textures. */
export const STAFF_DYES: readonly [number, number, number][] = [[0.42, 0.05, 0.04], [0.06, 0.09, 0.3], [0.05, 0.25, 0.1], [0.6, 0.38, 0.06]];
export const STAFF_FEATHERS: readonly string[][] = [['u10_fRed', 'u10_fCream', 'u10_fRed2'], ['u10L_f0', 'u10L_f3', 'u10L_f5'], ['u10S_f0', 'u10S_f1', 'u10S_f4'], ['u10O_f2', 'u10O_f5', 'u10O_f8']];

/**
 * Every Spiritcaller's staff in a few draws (U10, Elliott 2026-12-16: slim and elegant, decorated in the tribe's colour).
 * Per tribe one makeStaff2: its meshes merged into the wood (textured), the cord wraps (textured, coloured per vertex),
 * the plain pieces (paint, bone, turquoise, beads, string: colours per vertex) and its three feathers, each an instanced
 * mesh with a copy per Spiritcaller of that tribe (a tribe that has none draws nothing); the fork bead's glow sprite each.
 */
export class SpiritStaffs {
  readonly group = new THREE.Group();
  private readonly tribes: { meshes: THREE.InstancedMesh[]; n: number; glowAt: THREE.Vector3; glowK: number }[] = [];
  private readonly glows: THREE.Sprite[] = [];
  private g = 0;
  private readonly v = new THREE.Vector3();
  constructor(tex: { wood: THREE.Texture; cord: THREE.Texture; feathers: THREE.Texture[][] }, readonly max = 8) {
    this.group.name = 'spirit-staffs';
    const woodM = new THREE.MeshStandardMaterial({ map: tex.wood, bumpMap: tex.wood, bumpScale: 2, roughness: 0.9, color: new THREE.Color(0.78, 0.66, 0.56) });
    const cordM = new THREE.MeshStandardMaterial({ map: tex.cord, bumpMap: tex.cord, bumpScale: 2, roughness: 0.9, vertexColors: true });
    const plainM = new THREE.MeshStandardMaterial({ roughness: 0.6, vertexColors: true });
    let glowMat: THREE.SpriteMaterial | null = null;
    for (let t = 0; t < 4; t++) {
      const d = STAFF_DYES[t];
      const g = makeStaff2({ wood: tex.wood, cord: tex.cord, feathers: tex.feathers[t] }, new THREE.Color(d[0], d[1], d[2]), 11 + 12 * t);
      g.updateMatrixWorld(true);
      const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        const geo = new THREE.BufferGeometry();
        for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, src.attributes[k]);
        geo.applyMatrix4(m.matrixWorld);
        const mat = m.material as THREE.MeshStandardMaterial;
        const into = mat.map === tex.wood ? woodM : mat.map === tex.cord ? cordM : !mat.map ? plainM : mat;
        if (into === cordM || into === plainM) {
          const n = geo.attributes.position.count, col = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) col.set([mat.color.r, mat.color.g, mat.color.b], i * 3);
          geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        }
        if (!groups.has(into)) groups.set(into, []);
        groups.get(into)!.push(geo);
      });
      const meshes: THREE.InstancedMesh[] = [];
      let k = 0;
      for (const [mat, list] of groups) {
        // the colour attribute only where the material reads it
        const merged = mergeGeometries(list.map((x) => { if (mat !== cordM && mat !== plainM) x.deleteAttribute('color'); return x; }))!;
        const im = new THREE.InstancedMesh(merged, mat, max);
        im.count = 0;
        im.visible = false;
        im.castShadow = mat === woodM; // the slim pole and tines; beads and feathers are too small for the sun's shadow
        im.receiveShadow = true;
        im.name = `spirit-staff-${t}-${k++}`;
        meshes.push(im);
        this.group.add(im);
      }
      this.tribes.push({ meshes, n: 0, glowAt: (g.userData.glowAt as THREE.Vector3).clone(), glowK: (g.userData.glowBase as number) / 0.16 });
      glowMat ??= (g.userData.glow as THREE.Sprite).material;
    }
    for (let i = 0; i < max; i++) {
      const sp = new THREE.Sprite(glowMat!);
      sp.visible = false;
      sp.name = `spirit-stone-glow-${i}`;
      this.glows.push(sp);
      this.group.add(sp);
    }
  }
  /** Draw calls this frame. */
  get draws(): number { let d = 0; for (const t of this.tribes) if (t.n) d += t.meshes.length; return d + this.glows.filter((x) => x.visible).length; }
  get materials(): number { return this.tribes[0].meshes.length; }
  begin(): void { for (const t of this.tribes) t.n = 0; this.g = 0; }
  /** One staff at a frame (world, metres; Y along the shaft, the grip at 0), in its tribe's look. Returns the fork bead's
   *  centre (world): where her spirit light sits. */
  add(m: THREE.Matrix4, glowScale: number, out: THREE.Vector3, tribe = 0): THREE.Vector3 {
    const T = this.tribes[Math.max(0, Math.min(3, tribe | 0))];
    out.copy(T.glowAt).applyMatrix4(m);
    if (T.n >= this.max) return out;
    for (const im of T.meshes) im.setMatrixAt(T.n, m);
    T.n++;
    if (this.g < this.max) {
      const sp = this.glows[this.g++];
      sp.position.copy(out);
      sp.scale.setScalar(glowScale * T.glowK * this.v.setFromMatrixScale(m).x);
      sp.visible = glowScale > 0;
    }
    return out;
  }
  end(): void {
    for (const T of this.tribes) for (const im of T.meshes) {
      im.count = T.n;
      im.visible = T.n > 0;
      if (!T.n) continue;
      im.instanceMatrix.needsUpdate = true;
      // (Left out of a view that none of them stands in: they were drawn from the far side of the planet too.)
      im.computeBoundingSphere();
    }
    for (let i = this.g; i < this.max; i++) this.glows[i].visible = false;
  }
}
