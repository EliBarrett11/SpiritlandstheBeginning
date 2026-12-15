// Kin hero concept: one Kin at the highest quality we can make with the game's own method (MakeHuman CC0 body, CMU
// mocap, code-made clothes, ChatGPT textures), with no crowd budget. Not game code: a look target.
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { buildCloth } from './cloth';
import { HAIR_TONES, SKIN_TONES, HAIR_STYLES } from '../../src/render/kinLook';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  abs, atan, attribute, clamp, cross, dFdx, dFdy, dot, float, floor, fract, int, inverseSqrt, ivec2, max, min, mix, normalize, smoothstep, step,
  sin, texture, textureLoad, transformNormalToView, uniform, uniformArray, varying, vec2, vec3, vec4, fwidth, cameraPosition, modelWorldMatrix, pass,
  positionWorld, length, pow, screenUV, Fn, exp,
} = tsl as any;

const TRIBE_DYES = ['#9e2f24', '#2f4a7a', '#2e7a4f', '#d9a21b'];
const $ = (id: string) => document.getElementById(id)!;

// ------------------------------------------------------------------ loading
const prog = $('prog');
let got = 0;
const total = 39.3e6;
async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const reader = r.body!.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    got += value.length;
    prog.textContent = `${(got / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(0)} MB`;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out.buffer;
}
const json = async (u: string) => (await fetch(u)).json();
function fromB64(t: string): ArrayBuffer {
  const f = (Uint8Array as any).fromBase64;
  if (f) return (f(t.trim()) as Uint8Array).buffer;
  const s = atob(t.trim());
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

interface Hero {
  fps: number;
  kinds: Record<string, number>;
  hairStyles: string[];
  propStyles: Record<string, number>;
  accStyles: Record<string, number>;
  bones: { name: string; parent: number }[];
  bodies: {
    name: string; man: boolean; height: number; head: number[][]; crown: number[]; handTip: number[][]; eyes: number[]; tips: Record<string, number[]>;
    verts: number; tris: number; V: Slice; J: Slice; W: Slice; I: Slice;
    clips: { name: string; loop: boolean; frames: number; speed: number; prop: string | null; contacts: string; data: Slice }[];
  }[];
}
interface Slice { offset: number; bytes: number }

// ------------------------------------------------------------------ maths
type Q = [number, number, number, number];
type V = [number, number, number];
const qmul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qinv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const qrot = (q: Q, v: V): V => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
const qnorm = (q: Q): Q => { const l = Math.hypot(...q) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
const nlerp = (a: Q, b: Q, t: number): Q => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qnorm([a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t]);
};
const aa = (ax: V, a: number): Q => { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; };
const ID: Q = [0, 0, 0, 1];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
const dotv = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossv = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V): V => mul(a, 1 / (Math.hypot(...a) || 1));
const lerpv = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const fromTo = (a: V, b: V): Q => {
  const x = norm(a), y = norm(b);
  const d = dotv(x, y);
  if (d < -0.9999) return [1, 0, 0, 0];
  const c = crossv(x, y);
  return qnorm([c[0], c[1], c[2], 1 + d]);
};
const powQ = (q: Q, t: number): Q => nlerp(ID, q, t);
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const damp = (cur: number, target: number, rate: number, dt: number) => target + (cur - target) * Math.exp(-rate * dt);
const dampV = (cur: V, target: V, rate: number, dt: number): V => [damp(cur[0], target[0], rate, dt), damp(cur[1], target[1], rate, dt), damp(cur[2], target[2], rate, dt)];

// ------------------------------------------------------------------ main
async function main() {
  const base = './data/';
  const hero = (await json(base + 'hero.json')) as Hero;
  const unitM = await json(base + 'unit.json');
  const faceM = await json(base + 'faces.json');
  const cardM = await json(base + 'unitcards.json');
  const [binTxt, colP, nrmP, faceC, faceS, cardC] = await Promise.all([
    fetchBytes(base + 'hero.b64.txt'), fetchBytes(base + 'unit-colour.png'), fetchBytes(base + 'unit-normal.png'),
    fetchBytes(base + 'faces-colour.png'), fetchBytes(base + 'faces-shape.png'), fetchBytes(base + 'unitcards-colour.png'),
  ]);
  const bin = fromB64(new TextDecoder().decode(binTxt));
  prog.textContent = 'starting the GPU';

  const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.prepend(renderer.domElement);
  await renderer.init();

  // ---- textures (the game's own unit textures at full size: each array is a PNG strip of its layers)
  const arrayTex = async (png: ArrayBuffer, size: number, layers: number, srgb: boolean, wrap: THREE.Wrapping) => {
    const bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const cv = new OffscreenCanvas(size, size * layers);
    const cx = cv.getContext('2d', { willReadFrequently: true })!;
    cx.drawImage(bmp, 0, 0);
    const px = new Uint8Array(cx.getImageData(0, 0, size, size * layers).data.buffer);
    const t = new THREE.DataArrayTexture(px, size, size, layers);
    t.generateMipmaps = true;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = wrap;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 16;
    t.needsUpdate = true;
    return t;
  };
  const tiles = {
    colour: await arrayTex(colP, unitM.size, unitM.layers, true, THREE.RepeatWrapping),
    normal: await arrayTex(nrmP, unitM.size, unitM.layers, false, THREE.RepeatWrapping),
  };
  const faces = await arrayTex(faceC, faceM.size, faceM.layers, false, THREE.ClampToEdgeWrapping);
  const faceShape = await arrayTex(faceS, faceM.size, faceM.layers, false, THREE.ClampToEdgeWrapping);
  const cards = await arrayTex(cardC, cardM.files.colour.size, cardM.files.colour.layers, true, THREE.ClampToEdgeWrapping);

  // ---- scene
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.05, 400);
  camera.position.set(0, 1.5, 5);

  const sunDir = uniform(new THREE.Vector3(0, 1, 0));
  const sunCol = new THREE.Color(1.0, 0.82, 0.62);
  const sun = new THREE.DirectionalLight(sunCol, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 30;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.004;
  sun.shadow.radius = 3;
  const sc = sun.shadow.camera as THREE.OrthographicCamera;
  sc.left = sc.bottom = -4.5; sc.right = sc.top = 4.5;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.55, 0.66, 0.85), new THREE.Color(0.32, 0.22, 0.14), 0.9);
  scene.add(hemi);
  // A cool rim from behind (evening sky), no shadow.
  const rim = new THREE.DirectionalLight(new THREE.Color(0.6, 0.72, 1.0), 1.1);
  scene.add(rim, rim.target);

  // Sky: a warm evening gradient, the sun's glow (the same sky lights the scene through the environment map).
  const skyTop = vec3(0.14, 0.22, 0.4), skyMid = vec3(0.62, 0.48, 0.4), skyLow = vec3(1.0, 0.62, 0.36);
  const skyColor = (d: N, disc: boolean): N => {
    const h = d.y;
    let c: N = mix(skyLow, skyMid, smoothstep(0.0, 0.18, h));
    c = mix(c, skyTop, smoothstep(0.15, 0.75, h));
    c = mix(c, vec3(0.3, 0.2, 0.13), smoothstep(0.0, -0.2, h));
    const sd = max(dot(d, sunDir), 0);
    c = c.add(vec3(1.0, 0.62, 0.32).mul(pow(sd, 6).mul(0.9)));
    if (disc) c = c.add(vec3(1.0, 0.85, 0.6).mul(pow(sd, 900).mul(25)));
    return c;
  };
  const env = new THREE.Scene();
  {
    const g = new THREE.SphereGeometry(50, 48, 24);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    m.colorNode = skyColor(normalize(positionWorld), true);
    env.add(new THREE.Mesh(g, m));
    scene.backgroundNode = skyColor(tsl.positionWorldDirection, true);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT: THREE.RenderTarget | null = null;
  const updateEnv = () => {
    envRT?.dispose();
    envRT = pmrem.fromScene(env, 0.02);
    scene.environment = envRT.texture;
  };
  scene.environmentIntensity = 0.55;
  scene.fog = new THREE.Fog(new THREE.Color(0.78, 0.55, 0.38), 14, 70);

  // Ground: a trampled earth clearing that fades into the haze. The person stays at the origin facing +z; when they
  // walk, the ground turns and slides under them (so the camera and the light keep their framing).
  const groundGroup = new THREE.Group();
  groundGroup.matrixAutoUpdate = false;
  {
    const tl = new THREE.TextureLoader();
    const [earth, earthH, grass] = await Promise.all(['earth.jpg', 'earth_h.jpg', 'grass.jpg'].map((f) => tl.loadAsync(base + f)));
    for (const t of [earth, earthH, grass]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; }
    earth.colorSpace = grass.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.CircleGeometry(60, 96);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
    const p = tsl.positionLocal.xz;
    const uvE = p.div(1.6);
    const e = texture(earth, uvE).rgb;
    const gr = texture(grass, p.div(2.2)).rgb;
    const r = length(p);
    const n1 = sin(p.x.mul(0.9).add(sin(p.y.mul(0.7)).mul(2))).mul(0.5).add(0.5);
    const grassW = smoothstep(4.5, 9.0, r.add(n1.mul(2.5)));
    m.colorNode = mix(e.mul(vec3(0.95, 0.9, 0.85)), gr.mul(0.85), grassW);
    // Bump from the height photo.
    const hS = (o: N): N => texture(earthH, uvE.add(o)).r;
    const dx = hS(vec2(0.002, 0)).sub(hS(vec2(-0.002, 0))), dz = hS(vec2(0, 0.002)).sub(hS(vec2(0, -0.002)));
    m.normalNode = transformNormalToView(normalize(vec3(dx.mul(-1.2), 1, dz.mul(-1.2))).mul(mix(float(1), float(0), grassW)).add(vec3(0, mix(float(0), float(1), grassW), 0)).normalize());
    const ground = new THREE.Mesh(g, m);
    ground.receiveShadow = true;
    groundGroup.add(ground);
    scene.add(groundGroup);
  }

  // ---- the hero Kin
  const NB = hero.bones.length;
  const BI: Record<string, number> = Object.fromEntries(hero.bones.map((b, i) => [b.name, i]));
  const parents = hero.bones.map((b) => b.parent);
  const K = hero.kinds;
  const poseData = new Float32Array(NB * 2 * 4);
  const poseTex = new THREE.DataTexture(poseData, NB * 2, 1, THREE.RGBAFormat, THREE.FloatType);
  poseTex.magFilter = poseTex.minFilter = THREE.NearestFilter;
  poseTex.generateMipmaps = false;
  poseTex.needsUpdate = true;

  const U = {
    skin: uniform(1.6), hair: uniform(1), hairTone: uniform(0.6), tint: uniform(0.4), dye: uniform(new THREE.Color(TRIBE_DYES[0])), paint: uniform(1),
    neck: uniform(1), pouch: uniform(1), fur: uniform(0), prop: uniform(0), springHem: uniform(new THREE.Vector3()), springHair: uniform(new THREE.Vector3()),
    eyes: uniform(new THREE.Vector3()), faceLayer: uniform(0), propOff: uniform(new THREE.Vector3()), baked: uniform(0),
  };

  const bodies = hero.bodies.map((B, bIndex) => {
    const Vf = new Float32Array(bin, B.V.offset, B.V.bytes / 4);
    const Jb = new Uint8Array(bin, B.J.offset, B.J.bytes);
    const Wf = new Float32Array(bin, B.W.offset, B.W.bytes / 4);
    const If = new Uint32Array(bin, B.I.offset, B.I.bytes / 4);
    const n = B.verts;
    const P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), UV = new Float32Array(n * 2), KA = new Float32Array(n * 4), KS = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const o = i * 14;
      P.set(Vf.subarray(o, o + 3), i * 3);
      Nn.set(Vf.subarray(o + 3, o + 6), i * 3);
      UV.set(Vf.subarray(o + 6, o + 8), i * 2);
      KA.set(Vf.subarray(o + 8, o + 12), i * 4);
      KS.set(Vf.subarray(o + 12, o + 14), i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    g.setAttribute('kA', new THREE.BufferAttribute(KA, 4));
    g.setAttribute('kS', new THREE.BufferAttribute(KS, 2));
    g.setAttribute('bI', new THREE.BufferAttribute(new Float32Array(Jb), 4));
    g.setAttribute('bW', new THREE.BufferAttribute(Wf.slice(), 4));
    g.setIndex(new THREE.BufferAttribute(If.slice(), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);
    const clips = new Map(B.clips.map((c) => [c.name, { ...c, q: new Int16Array(bin, c.data.offset, c.data.bytes / 2) }]));
    const cloth = buildCloth({ V: Vf, J: Jb, W: Wf, I: If, n, head: B.head as V[], boneIndex: BI, kinds: K, hemY: (B as any).cloth.hemY });
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(cloth.rest, 3));
    cg.setAttribute('normal', new THREE.BufferAttribute(cloth.restN, 3));
    cg.setAttribute('uv', new THREE.BufferAttribute(cloth.uv, 2));
    cg.setAttribute('kA', new THREE.BufferAttribute(cloth.kA, 4));
    cg.setAttribute('kS', new THREE.BufferAttribute(cloth.kS, 2));
    const simA = new THREE.BufferAttribute(cloth.sim, 3).setUsage(THREE.DynamicDrawUsage);
    const simNA = new THREE.BufferAttribute(cloth.simN, 3).setUsage(THREE.DynamicDrawUsage);
    cg.setAttribute('simPos', simA);
    cg.setAttribute('simNrm', simNA);
    cg.setIndex(new THREE.BufferAttribute(cloth.index, 1));
    cg.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);
    return { B, geom: g, clips, faceLayer: bIndex === 0 ? 0 : 4, cloth, clothGeom: cg, simA, simNA };
  });

  const mat = kinMaterial();
  const kin = new THREE.Mesh(bodies[0].geom, mat);
  kin.castShadow = kin.receiveShadow = true;
  kin.frustumCulled = false;
  scene.add(kin);
  const clothMat = kinMaterial(true);
  const clothMesh = new THREE.Mesh(bodies[0].clothGeom, clothMat);
  clothMesh.castShadow = clothMesh.receiveShadow = true;
  clothMesh.frustumCulled = false;
  scene.add(clothMesh);
  let clothReset = true;

  // Chopping block: a felled trunk's stump at the axe's strike point (found from the chop clip).
  const stump = new THREE.Group();
  {
    const bark = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const pw = tsl.positionLocal;
    const ang = atan(pw.x, pw.z);
    const stripe = sin(ang.mul(40).add(sin(pw.y.mul(9)).mul(2))).mul(0.5).add(0.5);
    bark.colorNode = mix(vec3(0.1, 0.075, 0.055), vec3(0.2, 0.15, 0.11), stripe);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 2.5, 48, 8), bark);
    trunk.position.y = 1.25;
    const top = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
    const tp = tsl.positionLocal.xy;
    const rings = sin(length(tp).mul(160)).mul(0.5).add(0.5);
    top.colorNode = mix(vec3(0.55, 0.4, 0.25), vec3(0.42, 0.28, 0.16), rings.mul(0.6));
    const cap = new THREE.Mesh(new THREE.CircleGeometry(0.16, 40), top);
    cap.rotation.x = -Math.PI / 2;
    cap.position.y = 2.501;
    for (const m of [trunk, cap]) { m.castShadow = m.receiveShadow = true; stump.add(m); }
    stump.visible = false;
    scene.add(stump);
  }

  // ------------------------------------------------------------------ material (ported from the game's Kin shader)
  function kinMaterial(simMode = false): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.8, metalness: 0 });
    const pos = attribute('position', 'vec3'), nrm = attribute('normal', 'vec3');
    const kA = attribute('kA', 'vec4'), kS = attribute('kS', 'vec2');
    const bI = attribute('bI', 'vec4'), bW = attribute('bW', 'vec4');
    const style = kS.y;
    const isStyle = (n: number): N => step(abs(style.sub(n)), 0.5);
    const PS = hero.propStyles, AS = hero.accStyles;
    const shown = max(
      max(step(style, 0.5), step(abs(style.sub(U.hair)), 0.5).mul(step(style, 9.5))),
      max(
        max(isStyle(PS.axe).mul(U.prop), isStyle(PS.beltAxe).mul(float(1).sub(U.prop))),
        max(max(isStyle(AS.pouch).mul(U.pouch), isStyle(AS.necklace).mul(U.neck)), max(isStyle(AS.fur).mul(U.fur), max(isStyle(90), isStyle(91)).mul(U.baked))),
      ),
    );
    const rotQ = (q: N, v: N): N => { const t = cross(q.xyz, v).mul(2); return v.add(t.mul(q.w)).add(cross(q.xyz, t)); };
    let sp: N = vec3(0), sn: N = vec3(0);
    // The axe handle sits in the closed fist (in front of the palm), not through the palm's middle.
    const posP = pos.add(U.propOff.mul(isStyle(PS.axe)));
    for (const c of ['x', 'y', 'z', 'w'] as const) {
      const x = int(bI[c]).mul(2);
      const q = textureLoad(poseTex, ivec2(x, 0)), t = textureLoad(poseTex, ivec2(x.add(1), 0)).xyz;
      sp = sp.add(rotQ(q, posP).add(t).mul(bW[c]));
      sn = sn.add(rotQ(q, nrm).mul(bW[c]));
    }
    const kindV = kA.x;
    const hairish = step(abs(kindV.sub(K.hair)), 0.5);
    sp = sp.add(mix(U.springHem, U.springHair, hairish).mul(kS.x));
    if (simMode) { sp = attribute('simPos', 'vec3'); sn = attribute('simNrm', 'vec3'); }
    const local = simMode ? sp : sp.mul(shown);
    m.positionNode = local;
    const vN = varying(vec4(normalize(sn), kA.x));
    const vE = varying(kA.yzw);
    const vU = varying(attribute('uv', 'vec2'));
    const vR = varying(pos);
    const vRN = varying(nrm);
    const vO = varying(local);
    const vW = varying(modelWorldMatrix.mul(vec4(local, 1)).xyz);
    const fk = float(faceM.eyeHalf).div(U.eyes.x);
    const vF = varying(vec4(pos.x.mul(fk).add(0.5), U.eyes.y.sub(pos.y).mul(fk).add(faceM.eyeV), 0, smoothstep(0.1, 0.45, nrm.z).mul(step(U.eyes.y.sub(0.2), pos.y))));

    const isKind = (v: number): N => step(abs(vN.w.sub(v)), float(0.5));
    const hn2 = (p: N): N => { const i = floor(p), f = fract(p), u = f.mul(f).mul(f.mul(-2).add(3)); const h = (o: N): N => fract(sin(dot(i.add(o), vec2(127.1, 311.7))).mul(43758.5453)); return mix(mix(h(vec2(0, 0)), h(vec2(1, 0)), u.x), mix(h(vec2(0, 1)), h(vec2(1, 1)), u.x), u.y); };
    const ex = vE, uv = vU;
    const isSkin = isKind(K.skin), isEye = isKind(K.eye), isTunic = isKind(K.tunic), isLeg = isKind(K.leggings), isShoe = isKind(K.shoe);
    const isCord = isKind(K.cord), isSash = isKind(K.sash), isBone = isKind(K.bone), isTurq = isKind(K.turquoise), isWood = isKind(K.wood);
    const isStone = isKind(K.stone), isWrap = isKind(K.wrap), isPouch = isKind(K.pouch), isHair = max(isKind(K.hair), isKind(K.beard)), isFur = isKind(K.fur);
    const hideish = max(max(isTunic, isLeg), max(max(isShoe, isWrap), isPouch));
    const tint = U.tint;
    const outfit = min(floor(tint.mul(4)), float(3));
    const wrapsOn = step(1.5, outfit);
    const layerF = hideish.mul(5).add(isLeg.mul(wrapsOn)).add(isSash.mul(2)).add(isCord.mul(4)).add(isWood.mul(1)).add(isFur.mul(3));
    const layer = int(layerF.add(0.5));
    const isTri = max(isSkin, hideish);
    const triSize = mix(float(0.42), float(0.2), isSkin);
    const rp = vR.div(triSize);
    const wt0 = abs(normalize(vRN)).pow(vec3(4));
    const wt = wt0.div(wt0.x.add(wt0.y).add(wt0.z));
    const uvX = rp.zy, uvY = rp.xz, uvZ = rp.xy;
    const domX = step(max(wt.y, wt.z), wt.x), domY = step(wt.z, wt.y).mul(float(1).sub(domX));
    const uvDom = mix(mix(uvZ, uvY, domY), uvX, domX);
    const uvOwn = mix(mix(uv.div(0.4), vec2(uv.x.mul(0.09).div(0.18), uv.y.div(0.18)), isSash), uv.div(0.05), isCord);
    const uvT: N = mix(uvOwn, uvDom, isTri);
    const texOwn = texture(tiles.colour, uvT).depth(layer);
    const texTri = texture(tiles.colour, uvX).depth(layer).mul(wt.x).add(texture(tiles.colour, uvY).depth(layer).mul(wt.y)).add(texture(tiles.colour, uvZ).depth(layer).mul(wt.z));
    const tex = mix(texOwn, texTri, isTri);
    const nt = texture(tiles.normal, uvT).depth(layer).xy.mul(2).sub(1);
    const lum = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
    const skinTones = uniformArray(SKIN_TONES.map((h) => new THREE.Color(h)), 'color');
    const st = U.skin;
    const sti = min(floor(st), float(3));
    const skinCol = mix(skinTones.element(int(sti)), skinTones.element(int(sti.add(1))), st.sub(sti));
    const skinAvg = unitM.materials[0].avgLinear[1];
    let col: N = skinCol.mul(clamp(lum.div(skinAvg), 0.8, 1.2));
    const hairTones = uniformArray(HAIR_TONES.map((h) => new THREE.Color(h)), 'color');
    const hti = min(floor(U.hairTone), float(2));
    const hairCol = mix(hairTones.element(int(hti)), hairTones.element(int(hti.add(1))), U.hairTone.sub(hti));
    col = mix(col, hairCol.mul(1.3).add(col.mul(0.25)), ex.x.mul(0.8).mul(isSkin));
    col = mix(col, col.mul(vec3(0.78, 0.6, 0.58)), ex.z.mul(0.7).mul(isSkin));
    // Eyes: a real iris ring and pupil for the close-up (the game keeps them dark), whites slightly warm.
    const ec = vec3(U.eyes.x.mul(tsl.sign(vR.x)), U.eyes.y, U.eyes.z);
    const ed = normalize(vR.sub(ec));
    const ew = fwidth(ed.z).add(0.002);
    const irisW = smoothstep(float(0.868).sub(ew), float(0.868).add(ew), ed.z);
    const pupilW = smoothstep(float(0.984).sub(ew), float(0.984).add(ew), ed.z);
    const ea = atan(ed.x, ed.y);
    const fib = hn2(vec2(ea.mul(26), ed.z.mul(60))).mul(0.5).add(hn2(vec2(ea.mul(70), 3)).mul(0.5));
    const limbal = smoothstep(0.9, 0.87, ed.z);
    const irisCol = mix(vec3(0.2, 0.11, 0.05), vec3(0.34, 0.2, 0.08), fib).mul(mix(float(1), float(0.35), limbal)).mul(mix(float(0.7), float(1.1), smoothstep(0.975, 0.93, ed.z)));
    const sclera = mix(vec3(0.66, 0.6, 0.53), vec3(0.5, 0.36, 0.3), smoothstep(0.75, 0.2, ed.z));
    const eyeCol = mix(mix(sclera, irisCol, irisW), vec3(0.008), pupilW);
    col = mix(col, eyeCol, isEye);
    const fuv = vF.xy;
    const inFace = step(0, fuv.x).mul(step(fuv.x, 1)).mul(step(0, fuv.y)).mul(step(fuv.y, 1)).mul(vF.w);
    const fcol = texture(faces, fuv).depth(int(U.faceLayer));
    const fshape = texture(faceShape, fuv).depth(int(U.faceLayer));
    const faceW = fcol.a.mul(inFace).mul(isSkin);
    col = mix(col, skinCol.mul(fcol.rgb.mul(2)).mul(fshape.b), faceW);
        const cheek = abs(fuv.x.sub(0.5));
    const sw = max(fwidth(fuv.y), float(0.0005));
    const band = (c: number): N => smoothstep(sw.add(0.0022), float(0.0022), abs(fuv.y.sub(c)));
    const stripes = max(band(0.465), band(0.5)).mul(smoothstep(0.1, 0.12, cheek)).mul(smoothstep(0.28, 0.25, cheek));
    col = mix(col, vec3(0.42, 0.13, 0.04), stripes.mul(isSkin).mul(inFace).mul(0.85).mul(U.paint));
    const suedeAvg = vec3(...(unitM.materials[1].avgLinear as [number, number, number]));
    const smokedAvg = vec3(...(unitM.materials[5].avgLinear as [number, number, number]));
    const hideRaw = mix(smokedAvg, tex.rgb, 0.6).mul(dot(suedeAvg, vec3(0.3, 0.59, 0.11)).div(dot(smokedAvg, vec3(0.3, 0.59, 0.11)))).mul(0.95);
    const hideTex = hideRaw.mul(vec3(1.04, 1.0, 0.94));
    const trimV = outfit.add(1).sub(clamp(ex.y.div(0.06), 0, 1)).mul(0.25);
    const trim = texture(tiles.colour, vec2(atan(vR.x, vR.z).mul(0.67), trimV)).depth(7);
    const trimW = isTunic.mul(step(ex.y, 0.06)).mul(step(vR.y, 0.8));
    const tunicCol = hideTex.mul(mix(vec3(1.05, 0.95, 0.82), vec3(0.72, 0.6, 0.48), tint)).mul(mix(float(1), float(0.62), ex.x)).mul(mix(float(1), float(0.8), ex.z));
    col = mix(col, tunicCol, isTunic);
    col = mix(col, trim.rgb.mul(mix(vec3(1.05, 0.95, 0.82), vec3(0.72, 0.6, 0.48), tint)).mul(1.1), trimW);
    col = mix(col, mix(hideTex.mul(vec3(0.62, 0.5, 0.4)), tex.rgb.mul(0.9), wrapsOn).mul(mix(float(1), float(0.75), ex.z)), isLeg);
    col = mix(col, hideTex.mul(vec3(0.5, 0.4, 0.31)), isShoe);
    col = mix(col, hideTex.mul(vec3(0.95, 0.85, 0.72)), isWrap);
    col = mix(col, hideTex.mul(vec3(0.58, 0.44, 0.32)), isPouch);
    col = mix(col, tex.rgb.mul(vec3(0.8, 0.7, 0.58)), isCord);
    const dye = U.dye;
    col = mix(col, mix(vec3(dot(dye, vec3(0.3, 0.59, 0.11))), dye, 0.7).mul(lum.mul(1.7).add(0.12)), isSash);
    col = mix(col, tex.rgb.mul(vec3(0.62, 0.46, 0.34)).mul(1.1), isFur);
    col = mix(col, vec3(0.78, 0.72, 0.6), isBone);
    col = mix(col, vec3(0.12, 0.45, 0.42), isTurq);
    col = mix(col, tex.rgb.mul(vec3(0.85, 0.62, 0.45)), isWood);
    col = mix(col, vec3(0.15, 0.15, 0.16).mul(lum.add(0.6)), isStone);
    const card = texture(cards, uv).depth(int(ex.x.add(0.5)));
    const cardLum = dot(card.rgb, vec3(0.2126, 0.7152, 0.0722));
    const cardAvg = uniformArray(cardM.cards.map((c: { avgLinear: number[] }) => 0.2126 * c.avgLinear[0] + 0.7152 * c.avgLinear[1] + 0.0722 * c.avgLinear[2]), 'float');
    col = mix(col, hairCol.mul(clamp(cardLum.div(cardAvg.element(int(ex.x.add(0.5)))), 0.3, 2.2)), isHair);
    let alpha: N = mix(float(1), max(card.a, ex.y), isHair);
    const hn = (p: N): N => { const i = floor(p), f = fract(p), u = f.mul(f).mul(f.mul(-2).add(3)); const h = (o: N): N => fract(sin(dot(i.add(o), vec2(127.1, 311.7))).mul(43758.5453)); return mix(mix(h(vec2(0, 0)), h(vec2(1, 0)), u.x), mix(h(vec2(0, 1)), h(vec2(1, 1)), u.x), u.y); };
    const strand = hn(uv.mul(vec2(150, 8))).mul(0.65).add(hn(uv.mul(vec2(60, 4))).mul(0.35)).sub(0.4).mul(0.016);
    alpha = alpha.mul(mix(float(1), max(step(ex.z, 0.001), smoothstep(strand.add(0.496), strand.add(0.504), ex.z)), isHair));
    const ang = atan(vR.x, vR.z);
    const topEdge = step(0.8, vR.y);
    const fray = hn(vec2(ang.mul(14), vR.y.mul(40))).mul(0.012);
    const tongue = mix(abs(fract(ang.mul(2.2)).sub(0.5)).mul(0.07).add(hn(vec2(ang.mul(9), 0.5)).mul(0.03)), fray, topEdge);
    alpha = alpha.mul(mix(float(1), step(tongue, ex.y), isTunic));
    const fromCut = ex.y.sub(tongue);
    const turned = smoothstep(0.011, 0.003, fromCut).mul(isTunic);
    const stitchLine = smoothstep(0.004, 0.0, abs(fromCut.sub(0.016))).mul(isTunic).mul(step(0.5, fract(ang.mul(40).add(vR.y.mul(60)))));
    col = col.mul(float(1).add(turned.mul(0.22))).mul(float(1).sub(stitchLine.mul(0.45)));
    const torn = hn(vec2(ang.mul(16), 1.5)).mul(0.05).add(abs(fract(ang.mul(3.1)).sub(0.5)).mul(0.04));
    alpha = alpha.mul(mix(float(1), step(torn, ex.x), isFur.mul(float(1).sub(step(0.99, ex.x)))));
    alpha = alpha.mul(mix(float(1), step(ex.x, hn(vec2(uv.x.mul(36), 2.5)).mul(0.1).add(0.88)), isSash));
    // Normals: tile normal on a derivative frame (object space), the face's own soft normal.
    const Nn: N = normalize(vN.xyz);
    const dp1 = dFdx(vO), dp2 = dFdy(vO), duv1 = dFdx(uvT), duv2 = dFdy(uvT);
    const dp2p = cross(dp2, Nn), dp1p = cross(Nn, dp1);
    const T = dp2p.mul(duv1.x).add(dp1p.mul(duv2.x));
    const Bv = dp2p.mul(duv1.y).add(dp1p.mul(duv2.y));
    const inv = inverseSqrt(max(max(dot(T, T), dot(Bv, Bv)), float(1e-12)));
    const bump = mix(float(0.8), float(0.3), isSkin).mul(float(1).sub(max(isHair, max(isEye, max(isBone, isTurq)))));
    let nW: N = normalize(T.mul(inv).mul(nt.x.mul(bump)).add(Bv.mul(inv).mul(nt.y.mul(bump))).add(Nn));
    const fd1 = dFdx(fuv), fd2 = dFdy(fuv);
    const Tf = dp2p.mul(fd1.x).add(dp1p.mul(fd2.x)), Bf = dp2p.mul(fd1.y).add(dp1p.mul(fd2.y));
    const invF = inverseSqrt(max(max(dot(Tf, Tf), dot(Bf, Bf)), float(1e-12)));
    const fn = fshape.xy.mul(2).sub(1);
    const nFace = normalize(Tf.mul(invF).mul(fn.x).sub(Bf.mul(invF).mul(fn.y)).add(Nn).add(T.mul(inv).mul(nt.x.mul(0.15))).add(Bv.mul(inv).mul(nt.y.mul(0.15))));
    nW = normalize(mix(nW, nFace, faceW));
    // Skin light: wrap into the shadow side with a red bleed (light under the skin), a thin back-light glow on ears and
    // fingers, and a soft rim.
    const nWorld = normalize(modelWorldMatrix.mul(vec4(Nn, 0)).xyz);
    const ndl = dot(nWorld, sunDir);
    const wrapK = clamp(ndl.add(0.6).div(1.6), 0, 1).sub(clamp(ndl, 0, 1));
    const toEye = normalize(cameraPosition.sub(vW));
    const back = pow(clamp(dot(toEye, sunDir.negate()), 0, 1), 6).mul(smoothstep(0.35, 0.0, abs(dot(nWorld, toEye))));
    const rimK = float(1).sub(clamp(dot(nWorld, toEye), 0, 1)).pow(3).mul(0.08).mul(float(1).sub(isHair));
    const sunC = vec3(sunCol.r, sunCol.g, sunCol.b);
    const sss = col.mul(sunC).mul(vec3(1.0, 0.45, 0.3)).mul(wrapK.mul(0.35).add(back.mul(0.6))).mul(isSkin);
    if (simMode) {
      // The skirt's inside: darker (little light gets under it), and lit from its own side.
      col = col.mul(tsl.frontFacing.select(float(1), float(0.45)));
      nW = nW.mul(tsl.frontFacing.select(float(1), float(-1)));
    }
    m.colorNode = col;
    m.emissiveNode = sss.add(col.mul(sunC).mul(rimK));
    // Surfaces: skin with an oily top layer, wet eyes, velvet hide (sheen), hair with a soft sheen.
    m.roughnessNode = mix(mix(mix(float(0.9), float(0.52), isSkin), float(0.08), isEye), float(0.45), max(max(isBone, isStone), isTurq)).mul(mix(float(1), float(0.95), isHair));
    m.clearcoatNode = mix(isSkin.mul(0.18), float(1), isEye);
    m.clearcoatRoughnessNode = mix(float(0.38), float(0.03), isEye);
    m.specularIntensityNode = mix(mix(float(0.5), float(0.35), hideish), float(0.12), isHair);
    m.sheenNode = vec3(0.32, 0.26, 0.2).mul(max(hideish, isFur)).add(hairCol.mul(0.9).add(vec3(0.05, 0.035, 0.02)).mul(isHair)).add(vec3(0.35, 0.18, 0.12).mul(isSkin).mul(0.25));
    m.sheenRoughnessNode = mix(float(0.75), float(0.35), isHair);
    m.normalNode = transformNormalToView(nW);
    m.opacityNode = alpha;
    m.alphaTest = 0.5;
    m.alphaToCoverage = true;
    m.side = THREE.DoubleSide;
    return m;
  }

  // ------------------------------------------------------------------ animation
  let body = bodies[0];
  let restHead: V[] = body.B.head as V[];

  /** A pose: local turns per bone (rest frames are world-aligned, so rest = identity) and the root's position. */
  interface Pose { L: Q[]; root: V }
  function frameWorld(clip: { q: Int16Array }, f: number): { W: Q[]; root: V } {
    const W: Q[] = [];
    const o = f * NB * 7;
    for (let b = 0; b < NB; b++) {
      const k = o + b * 7;
      W.push(qnorm([clip.q[k] / 32767, clip.q[k + 1] / 32767, clip.q[k + 2] / 32767, clip.q[k + 3] / 32767]));
    }
    const k = o;
    return { W, root: [clip.q[k + 4] / 5000, clip.q[k + 5] / 5000, clip.q[k + 6] / 5000] };
  }
  const toLocal = (W: Q[]): Q[] => W.map((w, b) => (parents[b] < 0 ? w : qmul(qinv(W[parents[b]]), w)));
  const frameCache = new Map<string, Pose[]>();
  function clipPoses(name: string): Pose[] {
    const key = body.B.name + '/' + name;
    let c = frameCache.get(key);
    if (!c) {
      const clip = body.clips.get(name)!;
      c = [];
      for (let f = 0; f < clip.frames; f++) { const fw = frameWorld(clip, f); c.push({ L: toLocal(fw.W), root: fw.root }); }
      frameCache.set(key, c);
    }
    return c;
  }
  function sample(name: string, t: number): Pose {
    const clip = body.clips.get(name)!;
    const ps = clipPoses(name);
    const n = clip.frames;
    let f = t * hero.fps;
    if (clip.loop) f = ((f % n) + n) % n; else f = Math.min(n - 1, Math.max(0, f));
    const f0 = Math.floor(f), a = f - f0;
    const f1 = clip.loop ? (f0 + 1) % n : Math.min(n - 1, f0 + 1);
    const A = ps[f0], Bp = ps[f1];
    return { L: A.L.map((q, b) => nlerp(q, Bp.L[b], a)), root: lerpv(A.root, Bp.root, a) };
  }
  const blendPose = (a: Pose, b: Pose, t: number): Pose => ({ L: a.L.map((q, i) => nlerp(q, b.L[i], t)), root: lerpv(a.root, b.root, t) });
  function fk(p: Pose, pre: (Q | null)[] = []): { W: Q[]; P: V[] } {
    const W: Q[] = [], P: V[] = [];
    for (let b = 0; b < NB; b++) {
      const pa = parents[b];
      let w = pa < 0 ? p.L[b] : qmul(W[pa], p.L[b]);
      if (pre[b]) w = qmul(pre[b]!, w);
      W.push(qnorm(w));
      P.push(pa < 0 ? p.root : add(P[pa], qrot(W[pa], sub(restHead[b], restHead[pa]))));
    }
    return { W, P };
  }

  // Finger curl axes (rest space), from the rest joints as the bake curled them.
  let fingerAxes: Record<string, V> = {};
  let propN = 0.032, propD = 0.012;
  function setupBody(i: number) {
    body = bodies[i];
    restHead = body.B.head as V[];
    kin.geometry = body.geom;
    clothMesh.geometry = body.clothGeom;
    clothReset = true;
    U.eyes.value.set(...(body.B.eyes as V));
    U.faceLayer.value = body.faceLayer;
    fingerAxes = {};
    for (const s of ['L', 'R']) {
      const H = (n: string) => restHead[BI[`${n}.${s}`]];
      const knuckles = sub(H('finger2-1'), H('finger5-1'));
      const wrist = H('wrist');
      for (let f = 1; f <= 5; f++) {
        const d = norm(sub(H(`finger${f}-3`), H(`finger${f}-1`)));
        let n = norm(crossv(d, knuckles));
        if (n[0] * -wrist[0] < 0) n = mul(n, -1);
        fingerAxes[`${f}${s}`] = norm(crossv(d, n));
        fingerAxes[`n${s}`] = n;
        fingerAxes[`d${f}${s}`] = d;
      }
    }
    const nR = fingerAxes.nR, dR = fingerAxes.d3R;
    const off = add(mul(nR, propN), mul(dR, propD));
    U.propOff.value.set(...off);
    {
      const wR = restHead[BI['wrist.R']], wL = restHead[BI['wrist.L']];
      const tipR = body.B.handTip[1] as V, tipL = body.B.handTip[0] as V;
      const hd = norm(sub(tipR, wR));
      const z: V = [0, 0, 1];
      const thumb = norm(sub(z, mul(hd, dotv(z, hd))));
      const gripR = add(wR, mul(sub(tipR, wR), 0.5));
      gripTargetR = add(add(gripR, off), mul(thumb, -0.095));
      const gripL = add(wL, mul(sub(tipL, wL), 0.5));
      palmOffL = add(sub(gripL, wL), add(mul(fingerAxes.nL, propN), mul(fingerAxes.d3L, propD)));
    }
    findStump();
  }

  // Hand shapes: curl per finger joint (rad) for index..little, thumb (curl, opposition).
  interface Hand { curl: number; spread: number; thumb: number; oppose: number }
  const HANDS: Record<string, Hand> = {
    relaxed: { curl: 0.25, spread: 0.02, thumb: 0.15, oppose: 0.25 },
    open: { curl: -0.05, spread: 0.12, thumb: 0.0, oppose: 0.0 },
    loose: { curl: 0.55, spread: 0.0, thumb: 0.3, oppose: 0.4 },
    grip: { curl: 1.15, spread: -0.03, thumb: 0.6, oppose: 0.85 },
    flat: { curl: 0.02, spread: -0.02, thumb: 0.05, oppose: 0.1 },
  };
  const handNow: Record<'L' | 'R', Hand> = { L: { ...HANDS.relaxed }, R: { ...HANDS.relaxed } };

  // ---- actions
  interface Act { id: string; label: string; clips: string[]; note: string; hands: [string, string]; move?: number; prop?: boolean; shot: string; dur: number }
  const ACTS: Act[] = [
    { id: 'idle', label: 'Stand', clips: ['idle-a'], note: 'Breathing, weight shifts, eyes that look and blink.', hands: ['relaxed', 'relaxed'], shot: 'body', dur: 9 },
    { id: 'walk', label: 'Walk', clips: ['walk'], note: 'An unhurried stroll on a circle: hem, sash and hair swing with the body.', hands: ['relaxed', 'relaxed'], move: 1, shot: 'track', dur: 9 },
    { id: 'run', label: 'Run', clips: ['run'], note: 'The purposeful jog of a Kin with a job to do.', hands: ['loose', 'loose'], move: 1, shot: 'track', dur: 7 },
    { id: 'chop', label: 'Chop wood', clips: ['chop'], note: 'Both fists close round the axe handle, side by side, and the stone head bites the trunk.', hands: ['grip', 'grip'], prop: true, shot: 'chop', dur: 9 },
    { id: 'talk', label: 'Talk', clips: ['talk-a'], note: 'Gestures, a moving jaw, and eye contact with you.', hands: ['relaxed', 'relaxed'], shot: 'face', dur: 9 },
    { id: 'listen', label: 'Listen', clips: ['listen-a'], note: 'Weight on one leg, nods, the eyes follow you.', hands: ['relaxed', 'relaxed'], shot: 'face', dur: 7 },
    { id: 'wave', label: 'Wave', clips: ['wave', 'idle-c'], note: 'An open hand, fingers spread.', hands: ['relaxed', 'open'], shot: 'body', dur: 5.5 },
    { id: 'celebrate', label: 'Celebrate', clips: ['celebrate', 'idle-c'], note: 'Arms up, open hands.', hands: ['open', 'open'], shot: 'body', dur: 6.5 },
    { id: 'dance', label: 'Dance', clips: ['dance-a'], note: 'The bent-knee stamping dance round the fire.', hands: ['loose', 'loose'], shot: 'low', dur: 8 },
    { id: 'pray', label: 'Kneel and pray', clips: ['kneel', 'pray'], note: 'Down on one knee, palms together, head bowed.', hands: ['flat', 'flat'], shot: 'side', dur: 9 },
    { id: 'rise', label: 'Rise', clips: ['rise', 'idle-a'], note: 'Back on the feet.', hands: ['relaxed', 'relaxed'], shot: 'body', dur: 4 },
  ];
  const actsEl = $('acts');
  actsEl.insertAdjacentHTML('beforeend', ACTS.map((a) => `<button type="button" data-act="${a.id}" aria-pressed="false">${a.label}</button>`).join(''));

  // Playback state: a queue of clips per action; cross-fades with the pose frozen... no: the old clip keeps running.
  interface Track { clip: string; t: number }
  let cur: Track = { clip: 'idle-a', t: 0 };
  let prev: Track | null = null;
  let fade = 1;
  let oldMotion = false;
  /** The game's current (CMU) clip in place of the new one, for the before/after switch. */
  const clipFor = (n: string) => (oldMotion && body.clips.has(`${n}-cmu`) ? `${n}-cmu` : n);
  let inert: { off: Q[]; root: V; t: number } | null = null;
  let lastPose: Pose | null = null;
  let inertPending = false;
  const INERT_T = 0.45;
  let blendMode: 'inertial' | 'fade' = 'inertial';
  const FADE = 0.4;
  let act = ACTS[0];
  let queue: string[] = [];
  let actT = 0;
  let speed = 1;
  let reel = true;
  let reelI = 0;
  const REEL = ['idle', 'walk', 'run', 'chop', 'talk', 'wave', 'dance', 'pray', 'rise', 'celebrate', 'listen'];

  function playClip(name: string) {
    if (name === cur.clip) return;
    prev = cur;
    cur = { clip: name, t: 0 };
    fade = 0;
    inertPending = true;
  }
  function startAct(id: string) {
    act = ACTS.find((a) => a.id === id)!;
    queue = act.clips.slice(1).map(clipFor);
    playClip(clipFor(act.clips[0]));
    if (clipFor(act.clips[0]) === cur.clip && fade >= 1) cur.t = 0;
    actT = 0;
    for (const b of actsEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.act === id));
    $('now').innerHTML = `${act.label}<small>${act.note}</small>`;
    if (reel) shot = act.shot;
  }
  actsEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b?.dataset.act) return;
    setReel(false);
    startAct(b.dataset.act);
  });

  // World movement (walk/run on a circle), heading.
  const CIRCLE_R = 3.2;
  let circleA = 0;
  let moveSpeed = 0;
  let heading = 0; // radians, the body faces (sin h, 0, cos h)
  let homeHeading = 0;
  const world: V = [0, 0, 0];

  // Stump: where the axe tip strikes in the chop clip (model space).
  function findStump() {
    const clip = body.clips.get('chop');
    if (!clip) return;
    const tip = add(body.B.tips.axe as V, [U.propOff.value.x, U.propOff.value.y, U.propOff.value.z]);
    const wr = BI['wrist.R'];
    let best: V = [0, 1, 0.6], bestZ = -1, bestF = 0;
    for (let f = 0; f < clip.frames; f++) {
      const fw = frameWorld(clip, f);
      const p = fk({ L: toLocal(fw.W), root: fw.root });
      const tp = add(p.P[wr], qrot(p.W[wr], sub(tip, restHead[wr])));
      if (tp[2] > bestZ) { bestZ = tp[2]; best = tp; bestF = f; }
    }
    stumpDebug = { best, bestZ, bestF };
    stumpLocal = [best[0], 2.5, best[2] + 0.15];
  }
  let stumpLocal: V = [0, 0.8, 0.7];
  let stumpDebug: unknown = null;

  // ---- procedural layers state
  let blinkT = 2, blink = 0;
  let saccade: V = [0, 0, 0], saccadeT = 0;
  let lookW = 0;
  let jaw = 0, jawT = 0;
  const springHem = { p: [0, 0, 0] as V, v: [0, 0, 0] as V };
  const springHair = { p: [0, 0, 0] as V, v: [0, 0, 0] as V };
  let lastPelvis: V | null = null, lastPelvisV: V = [0, 0, 0];
  let lookTarget: V = [0, 1.6, 2];
  let time = 0;

  function update(dt: number) {
    time += dt;
    // Clips advance.
    cur.t += dt;
    if (prev) prev.t += dt;
    fade = Math.min(1, fade + dt / FADE);
    if (fade >= 1) prev = null;
    actT += dt;
    const clip = body.clips.get(cur.clip)!;
    if (!clip.loop && cur.t * hero.fps >= clip.frames - 1 - FADE * hero.fps && queue.length) playClip(queue.shift()!);
    if (reel && actT > act.dur) { reelI = (reelI + 1) % REEL.length; startAct(REEL[reelI]); }

    // Pose = blend of the running clips.
    // Inertial transitions: the new clip starts at once; the jump from the last shown pose is an offset per joint that
    // dies away smoothly (no two clips mixed half and half, so no doubled steps or floating feet).
    let pose = sample(cur.clip, cur.t);
    if (inertPending && lastPose) {
      inertPending = false;
      inert = { off: lastPose.L.map((q, b) => qnorm(qmul(q, qinv(pose.L[b])))), root: sub(lastPose.root, pose.root), t: 0 };
    }
    if (inert) {
      inert.t += dt;
      const x = Math.min(1, inert.t / INERT_T);
      const w = 1 - x * x * x * (x * (x * 6 - 15) + 10);
      if (w <= 0) inert = null;
      else pose = { L: pose.L.map((q, b) => qmul(powQ(inert!.off[b], w), q)), root: add(pose.root, mul(inert.root, w)) };
    }
    if (blendMode === 'fade' && prev) { inert = null; pose = blendPose(sample(prev.clip, prev.t), sample(cur.clip, cur.t), fade * fade * (3 - 2 * fade)); }
    lastPose = pose;

    // Moving on the circle.
    const target = act.move ? body.clips.get(clipFor(act.clips[0]))!.speed : 0;
    moveSpeed = damp(moveSpeed, target, 3, dt);
    if (moveSpeed > 0.01 || act.move) {
      circleA += (moveSpeed * dt) / CIRCLE_R;
      world[0] = CIRCLE_R - Math.cos(circleA) * CIRCLE_R;
      world[2] = Math.sin(circleA) * CIRCLE_R;
      heading = circleA;
      homeHeading = heading;
    } else {
    }
    // The ground under the person: the inverse of their place and heading on the circle.
    groundGroup.matrix.makeRotationY(heading).setPosition(world[0], 0, world[2]).invert();
    groundGroup.matrixWorldNeedsUpdate = true;
    stump.visible = act.id === 'chop';
    if (stump.visible) stump.position.set(stumpLocal[0], stumpLocal[1] - 2.5, stumpLocal[2]);
    U.prop.value = act.prop ? 1 : 0;

    // Hands: ease to this action's shape.
    for (const [k, s] of [[0, 'L'], [1, 'R']] as const) {
      const h = HANDS[handOverride ? handOverride.split('|')[k] ?? handOverride : act.hands[k]];
      const hn = handNow[s];
      for (const f of ['curl', 'spread', 'thumb', 'oppose'] as const) hn[f] = damp(hn[f], h[f], 8, dt);
    }
    // Local layers before FK.
    const L = pose.L.slice();
    const lmul = (name: string, q: Q) => { const b = BI[name]; L[b] = qmul(L[b], q); };
    // Breathing: chest rises, shoulders lift a little (faster after running).
    const breathRate = 0.25 + Math.min(1, moveSpeed / 3) * 0.35;
    const br = Math.sin(time * Math.PI * 2 * breathRate);
    lmul('spine02', aa([1, 0, 0], -0.012 * br));
    lmul('spine01', aa([1, 0, 0], -0.01 * br));
    lmul('clavicle.L', aa([0, 0, 1], 0.012 * br));
    lmul('clavicle.R', aa([0, 0, 1], -0.012 * br));
    // Fingers.
    for (const s of ['L', 'R'] as const) {
      const h = handNow[s];
      const n = fingerAxes[`n${s}`];
      for (let f = 2; f <= 5; f++) {
        const ax = mul(fingerAxes[`${f}${s}`], curlSign);
        const extra = (f - 2) * 0.06;
        const spreadQ = aa(n, (f - 3.5) * h.spread * (s === 'L' ? 1 : -1));
        lmul(`finger${f}-1.${s}`, qmul(spreadQ, aa(ax, h.curl * 0.9 + extra)));
        lmul(`finger${f}-2.${s}`, aa(ax, h.curl * 1.25 + extra));
        lmul(`finger${f}-3.${s}`, aa(ax, h.curl * 0.8 + extra * 0.5));
      }
      const tax = mul(fingerAxes[`1${s}`], curlSign);
      const tdir = fingerAxes[`d2${s}`];
      lmul(`finger1-1.${s}`, qmul(aa(tdir, h.oppose * (s === 'L' ? -0.6 : 0.6)), aa(tax, h.thumb * 0.4)));
      lmul(`finger1-2.${s}`, aa(tax, h.thumb * 0.6));
      lmul(`finger1-3.${s}`, aa(tax, h.thumb * 0.7));
    }
    // Blinks (every 2-6 s, 0.15 s, sometimes double).
    blinkT -= dt;
    if (forceBlink) { blinkT = 1; blink = 0.08; }
    if (blinkT < 0) { blink = 0.16; blinkT = 2 + Math.random() * 4; if (Math.random() < 0.15) blinkT = 0.35; }
    blink = Math.max(0, blink - dt);
    const lid = blink > 0 ? Math.sin((blink / 0.16) * Math.PI) : 0;
    for (const s of ['L', 'R']) {
      lmul(`orbicularis03.${s}`, aa([1, 0, 0], 0.5 * lid + 0.03));
      lmul(`orbicularis04.${s}`, aa([1, 0, 0], -0.15 * lid));
    }
    // Jaw: syllables while talking, closed otherwise.
    const talking = act.id === 'talk';
    jawT -= dt;
    if (jawT < 0) { jawT = 0.09 + Math.random() * 0.14; jaw = talking && Math.random() < 0.8 ? 0.05 + Math.random() * 0.11 : 0.0; }
    jawNow = damp(jawNow, jaw, 22, dt);
    lmul('jaw', aa([1, 0, 0], jawNow + 0.01));

    // Look at the camera (head and neck share the turn), eyes the rest, with small saccades.
    let fkr = fk({ L, root: pose.root });
    const camLocal = worldToModel([camera.position.x, camera.position.y, camera.position.z]);
    lookTarget = dampV(lookTarget, camLocal, 4, dt);
    const head = BI.head;
    const eyesMid = add(fkr.P[head], qrot(fkr.W[head], sub(body.B.eyes as V, restHead[head])));
    const fwd = qrot(fkr.W[head], [0, 0, 1]);
    const want = norm(sub(lookTarget, eyesMid));
    // Only when the camera is in front-ish, and less while busy.
    const busy = act.id === 'chop' || act.id === 'dance' || act.id === 'pray' || act.id === 'run' || act.id === 'celebrate' ? 0.25 : 1;
    const facing = dotv(norm([fwd[0], 0, fwd[2]]), norm([want[0], 0, want[2]]));
    lookW = damp(lookW, facing > -0.1 ? busy : 0, 3, dt);
    let R = fromTo(fwd, want);
    // Clamp to ~65 degrees.
    const ang = 2 * Math.acos(Math.min(1, Math.abs(R[3])));
    if (ang > 1.13) R = powQ(R, 1.13 / ang);
    R = powQ(R, lookW * 0.85);
    const pre: (Q | null)[] = [];
    pre[BI.neck01] = powQ(R, 0.25);
    pre[BI.neck03] = powQ(R, 0.3);
    pre[head] = powQ(R, 0.45);
    // Eyes: aim exactly (within 30 degrees), with saccades.
    saccadeT -= dt;
    if (saccadeT < 0) { saccadeT = 0.5 + Math.random() * 1.8; saccade = Math.random() < 0.6 ? [0, 0, 0] : [(Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.06, 0]; }
    fkr = fk({ L, root: pose.root }, pre);
    for (const s of ['L', 'R']) {
      const e = BI[`eye.${s}`];
      const ef = qrot(fkr.W[e], [0, 0, 1]);
      const ew = norm(add(sub(lookTarget, fkr.P[e]), mul(saccade, Math.hypot(...sub(lookTarget, fkr.P[e])))));
      let Re = fromTo(ef, ew);
      const a2 = 2 * Math.acos(Math.min(1, Math.abs(Re[3])));
      if (a2 > 0.5) Re = powQ(Re, 0.5 / a2);
      pre[e] = powQ(Re, Math.min(1, lookW + 0.3));
    }
    fkr = fk({ L, root: pose.root }, pre);

    // Two hands on the axe: the left fist is placed on the handle beside the right (two-bone arm reach, the wrist keeps
    // the mocap's turn).
    ikW = damp(ikW, act.id === 'chop' ? 1 : 0, 6, dt);
    if (ikW > 0.01) {
      const wr = BI['wrist.R'], wl = BI['wrist.L'];
      const T = add(fkr.P[wr], qrot(fkr.W[wr], sub(gripTargetR, restHead[wr])));
      const palmL = qrot(fkr.W[wl], palmOffL);
      const Wt0 = sub(T, palmL);
      const u1 = BI['upperarm01.L'], l1 = BI['lowerarm01.L'];
      const S = fkr.P[u1], E = fkr.P[l1], Wp = fkr.P[wl];
      const a = Math.hypot(...sub(E, S)), b = Math.hypot(...sub(Wp, E));
      const Wt = lerpv(Wp, Wt0, ikW);
      const D = sub(Wt, S);
      const d = Math.min((a + b) * 0.995, Math.max(Math.abs(a - b) + 1e-3, Math.hypot(...D)));
      const axv = norm(D);
      const pole = sub(E, S);
      const side = norm(sub(pole, mul(axv, dotv(pole, axv))));
      const cosA = (a * a + d * d - b * b) / (2 * a * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      const En = add(S, add(mul(axv, a * cosA), mul(side, a * sinA)));
      const R1 = fromTo(sub(E, S), sub(En, S));
      pre[u1] = R1;
      fkr = fk({ L, root: pose.root }, pre);
      const R2 = fromTo(sub(fkr.P[wl], En), sub(add(S, mul(axv, d)), En));
      pre[l1] = R2;
      pre[wl] = qinv(qmul(R2, R1));
      fkr = fk({ L, root: pose.root }, pre);
    }

    // Planted feet: while the clip says a foot is on the ground, it is held where it landed on the ground (which turns
    // and slides under the person), and the leg reaches for it (hip-knee-ankle, the knee keeps its own direction).
    {
      const clipC = body.clips.get(cur.clip)!;
      const fi = Math.floor(cur.t * hero.fps);
      const f = clipC.loop ? ((fi % clipC.frames) + clipC.frames) % clipC.frames : Math.min(clipC.frames - 1, Math.max(0, fi));
      const code = Number(clipC.contacts[f] ?? 0);
      contactNow = code;
      const moving = !!act.move && !inert && footLockOn;
      gInv.copy(groundGroup.matrix).invert();
      for (const [i, sd] of [[0, 'L'], [1, 'R']] as const) {
        const lk = locks[i];
        const fb = BI[`foot.${sd}`];
        const down = moving && ((code >> i) & 1) === 1;
        const anim = fkr.P[fb];
        if (down && !lk.on && !lk.held) { lk.on = true; lk.held = true; tmpV.set(...anim).applyMatrix4(gInv); lk.g = [tmpV.x, tmpV.y, tmpV.z]; lk.y0 = anim[1]; }
        if (!down) lk.held = false;
        // Let go as the heel lifts (the ankle rises over the ball of the foot) or if the leg would have to stretch.
        if (lk.on && (!down || anim[1] > lk.y0 + 0.03)) lk.on = false;
        tmpV.set(...lk.g).applyMatrix4(groundGroup.matrix);
        const tgt: V = [tmpV.x, anim[1], tmpV.z];
        if (lk.on && Math.hypot(tgt[0] - anim[0], tgt[2] - anim[2]) > 0.08) lk.on = false;
        lk.w = damp(lk.w, lk.on ? 1 : 0, lk.on ? 30 : 16, dt);
        if (lk.w < 0.01) continue;
        fkr = twoBone({ L, root: pose.root }, pre, BI[`upperleg01.${sd}`], BI[`lowerleg01.${sd}`], fb, lerpv(anim, tgt, lk.w), fkr);
      }
    }

    // Springs (hem, sash, hair): driven by the pelvis's acceleration in model space, plus the turn on the circle.
    const pelvis = fkr.P[0];
    const pv: V = lastPelvis ? mul(sub(pelvis, lastPelvis), 1 / Math.max(dt, 1e-3)) : [0, 0, 0];
    const worldV: V = [0, 0, moveSpeed];
    const vel = add(pv, worldV);
    const acc = mul(sub(vel, lastPelvisV), 1 / Math.max(dt, 1e-3));
    lastPelvis = pelvis; lastPelvisV = vel;
    const cent: V = act.move ? [moveSpeed * moveSpeed / CIRCLE_R, 0, 0] : [0, 0, 0];
    const drag = mul(vel, -0.012);
    stepSpring(springHem, add(mul(add(acc, cent), -0.006), drag), 38, 7, dt, 0.06);
    stepSpring(springHair, add(mul(add(acc, cent), -0.004), mul(drag, 0.6)), 26, 5, dt, 0.05);
    // Cloth: the skirt and sash tail, in the person's frame (they stay put, the world turns under them).
    const frameAcc: V = [cent[0], 0, (moveSpeed - lastMoveSpeed) / Math.max(dt, 1e-3)];
    lastMoveSpeed = moveSpeed;
    if (clothReset || clothSkinOnly) { body.cloth.reset(fkr.W, fkr.P); clothReset = false; }
    else body.cloth.step(dt, fkr.W, fkr.P, frameAcc, [0, 0, moveSpeed]);
    body.simA.needsUpdate = true;
    body.simNA.needsUpdate = true;
    U.springHem.value.set(...springHem.p);
    U.springHair.value.set(...springHair.p);

    // Pose texture.
    for (let b = 0; b < NB; b++) {
      const q = fkr.W[b];
      const t = sub(fkr.P[b], qrot(q, restHead[b]));
      poseData.set(q, b * 8);
      poseData.set([t[0], t[1], t[2], 0], b * 8 + 4);
    }
    poseTex.needsUpdate = true;
    lastFK = fkr;
    eyeDbg = ['L', 'R'].map((sd) => { const e = BI[`eye.${sd}`]; return { fwd: qrot(fkr.W[e], [0, 0, 1]), want: norm(sub(lookTarget, fkr.P[e])), pos: fkr.P[e] }; });
  }
  let jawNow = 0;
  const locks = [0, 1].map(() => ({ on: false, held: false, w: 0, y0: 0, g: [0, 0, 0] as V }));
  let footLockOn = true;
  let contactNow = 0;
  const gInv = new THREE.Matrix4(), tmpV = new THREE.Vector3();
  /** Two-bone reach: turns u1 and l1 (world pre-turns) so w's head lands on the target; w keeps its world turn. */
  function twoBone(p: Pose, pre: (Q | null)[], u1: number, l1: number, w: number, target: V, cur: { W: Q[]; P: V[] }) {
    const S = cur.P[u1], E = cur.P[l1], Wp = cur.P[w];
    const a = Math.hypot(...sub(E, S)), b = Math.hypot(...sub(Wp, E));
    const D = sub(target, S);
    const d = Math.min((a + b) * 0.999, Math.max(Math.abs(a - b) + 1e-3, Math.hypot(...D)));
    const axv = norm(D);
    const pole = sub(E, S);
    const side = norm(sub(pole, mul(axv, dotv(pole, axv))));
    const cosA = (a * a + d * d - b * b) / (2 * a * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const En = add(S, add(mul(axv, a * cosA), mul(side, a * sinA)));
    const R1 = fromTo(sub(E, S), sub(En, S));
    pre[u1] = pre[u1] ? qmul(R1, pre[u1]!) : R1;
    let r = fk(p, pre);
    const R2 = fromTo(sub(r.P[w], En), sub(add(S, mul(axv, d)), En));
    pre[l1] = pre[l1] ? qmul(R2, pre[l1]!) : R2;
    pre[w] = qinv(qmul(R2, R1));
    r = fk(p, pre);
    return r;
  }
  let lastMoveSpeed = 0;
  let clothSkinOnly = false;
  let forceBlink = false;
  let ikW = 0;
  let gripTargetR: V = [0, 0, 0], palmOffL: V = [0, 0, 0];
  let handOverride: string | null = null;
  let curlSign = 1;
  let eyeDbg: unknown = null;
  let lastFK: { W: Q[]; P: V[] } | null = null;
  function stepSpring(s: { p: V; v: V }, force: V, k: number, c: number, dt: number, maxLen: number) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = sub(mul(force, k * k * 0.04), add(mul(s.p, k), mul(s.v, c)));
      s.v = add(s.v, mul(a, h));
      s.p = add(s.p, mul(s.v, h));
    }
    const l = Math.hypot(...s.p);
    if (l > maxLen) s.p = mul(s.p, maxLen / l);
  }
  const worldToModel = (p: V): V => p;
  const modelToWorld = (p: V): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);

  // ------------------------------------------------------------------ camera
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 0.35;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.53;
  controls.enabled = false;
  let shot = 'body';
  let orbit = 0;
  const camPos = new THREE.Vector3(0, 1.4, 5), camTgt = new THREE.Vector3(0, 1, 0);
  let lastShot = '';
  function directorCamera(dt: number) {
    if (!lastFK) return;
    if (shot !== lastShot) { lastShot = shot; orbit = 0; }
    orbit += dt;
    const P = lastFK.P;
    const at = (name: string) => modelToWorld(P[BI[name]]);
    let tgt: THREE.Vector3, off: V;
    const s = orbit * 0.12;
    switch (shot) {
      case 'face': {
        tgt = at('head').add(new THREE.Vector3(0, 0.06, 0));
        off = [Math.sin(0.35 + Math.sin(s) * 0.45) * 0.95, 0.02, Math.cos(0.35 + Math.sin(s) * 0.45) * 0.95];
        break;
      }
      case 'hands': {
        const h = at('wrist.R').add(at('wrist.L')).multiplyScalar(0.5);
        tgt = h.lerp(at('spine02'), 0.35);
        off = [Math.sin(-0.9 + s * 0.6) * 2.1, 0.25, Math.cos(-0.9 + s * 0.6) * 2.1];
        break;
      }
      case 'track': {
        tgt = at('spine03');
        const fwd = new THREE.Vector3(0, 0, 1);
        const side = new THREE.Vector3(1, 0, 0);
        const o = fwd.multiplyScalar(2.6).add(side.multiplyScalar(-2.4));
        off = [o.x, 0.15, o.z];
        break;
      }
      case 'low': {
        tgt = at('spine03');
        off = [Math.sin(0.4 + s) * 3.4, -0.45, Math.cos(0.4 + s) * 3.4];
        break;
      }
      case 'chop': {
        tgt = at('spine03').add(new THREE.Vector3(0, 0.05, 0));
        const hd = -0.8 + Math.sin(s * 2) * 0.25;
        off = [Math.sin(hd) * 3.5, 0.3, Math.cos(hd) * 3.5];
        break;
      }
      case 'side': {
        tgt = at('spine01').lerp(at('head'), 0.4);
        off = [Math.sin(0.95 + s * 0.4) * 2.2, 0.1, Math.cos(0.95 + s * 0.4) * 2.2];
        break;
      }
      default: {
        tgt = at('spine03').add(new THREE.Vector3(0, -0.05, 0));
        off = [Math.sin(0.5 + s) * 4.6, 0.35, Math.cos(0.5 + s) * 4.6];
      }
    }
    const want = tgt.clone().add(new THREE.Vector3(off[0], off[1], off[2]));
    want.y = Math.max(0.25, want.y);
    const k = 1 - Math.exp(-2.2 * dt);
    camPos.lerp(want, k);
    camTgt.lerp(tgt, 1 - Math.exp(-4 * dt));
    camera.position.copy(camPos);
    camera.lookAt(camTgt);
    camera.fov = shot === 'face' ? 24 : shot === 'hands' ? 30 : 32;
    camera.updateProjectionMatrix();
  }
  function setReel(on: boolean) {
    reel = on;
    controls.enabled = !on;
    $('camReel').setAttribute('aria-pressed', String(on));
    $('camFree').setAttribute('aria-pressed', String(!on));
    if (!on) { controls.target.copy(camTgt); controls.update(); }
  }
  $('camReel').onclick = () => { setReel(true); startAct(act.id); };
  $('camFree').onclick = () => setReel(false);
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-shot]')) b.onclick = () => {
    // A framed shot: the director's camera holds this framing; the reel keeps its action.
    shot = b.dataset.shot!;
    if (!reel) { reel = false; controls.enabled = false; holdShot = true; $('camFree').setAttribute('aria-pressed', 'false'); }
  };
  let holdShot = false;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-speed]')) b.onclick = () => {
    speed = Number(b.dataset.speed);
    for (const o of document.querySelectorAll('[data-speed]')) o.setAttribute('aria-pressed', String(o === b));
  };

  // ------------------------------------------------------------------ look panel
  const hairSel = $('hair') as HTMLSelectElement;
  hairSel.innerHTML = HAIR_STYLES.map((h, i) => `<option value="${i + 1}">${h.replace('-', ' ')}</option>`).join('');
  const bind = (id: string, fn: (v: string, el: HTMLInputElement) => void) => { const el = $(id) as HTMLInputElement; const f = () => fn(el.type === 'checkbox' ? String(el.checked) : el.value, el); el.addEventListener('input', f); f(); };
  bind('skin', (v) => { U.skin.value = Number(v); });
  bind('hair', (v) => { U.hair.value = Number(v); });
  bind('hairTone', (v) => { U.hairTone.value = Number(v); });
  bind('tint', (v) => { U.tint.value = Number(v); });
  bind('tribe', (v) => { U.dye.value.set(TRIBE_DYES[Number(v)]); });
  bind('paint', (v) => { U.paint.value = v === 'true' ? 1 : 0; });
  bind('neck', (v) => { U.neck.value = v === 'true' ? 1 : 0; });
  bind('pouch', (v) => { U.pouch.value = v === 'true' ? 1 : 0; });
  bind('fur', (v) => { U.fur.value = v === 'true' ? 1 : 0; });
  bind('body', (v) => {
    setupBody(Number(v));
    hairSel.value = v === '0' ? '2' : '1';
    U.hair.value = Number(hairSel.value);
    lastPelvis = null;
  });
  let sunEl = 18, sunAz = 35;
  const placeSun = () => {
    const e = (sunEl * Math.PI) / 180, a = (sunAz * Math.PI) / 180;
    const d = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    sunDir.value.copy(d);
    const warm = smooth(4, 40, sunEl);
    sunCol.setRGB(1.0, 0.68 + 0.2 * warm, 0.42 + 0.35 * warm);
    sun.color.copy(sunCol);
    sun.intensity = 2.4 + 1.4 * warm;
    rim.position.set(-d.x * 10, 4, -d.z * 10);
    updateEnv();
  };
  bind('sun', (v) => { sunEl = Number(v); placeSun(); });
  bind('sunAz', (v) => { sunAz = Number(v); placeSun(); });
  // Before and after.
  const upd = () => {
    const on = (id: string) => ($(id) as HTMLInputElement).checked;
    const wasOld = oldMotion;
    oldMotion = !on('upMotion');
    footLockOn = on('upFeet');
    blendMode = on('upBlend') ? 'inertial' : 'fade';
    const cloth = on('upCloth');
    if (cloth && !clothMesh.visible) clothReset = true;
    clothMesh.visible = cloth;
    U.baked.value = cloth ? 0 : 1;
    aoOn.value = on('upAO') ? 1 : 0;
    const all = ['upMotion', 'upFeet', 'upBlend', 'upCloth', 'upAO'].map(on);
    $('cmpOld').setAttribute('aria-pressed', String(all.every((x) => !x)));
    $('cmpNew').setAttribute('aria-pressed', String(all.every((x) => x)));
    if (wasOld !== oldMotion) startAct(act.id);
  };
  for (const id of ['upMotion', 'upFeet', 'upBlend', 'upCloth', 'upAO']) $(id).addEventListener('input', upd);
  const setAll = (v: boolean) => { for (const id of ['upMotion', 'upFeet', 'upBlend', 'upCloth', 'upAO']) ($(id) as HTMLInputElement).checked = v; upd(); };
  $('cmpOld').onclick = () => setAll(false);
  $('cmpNew').onclick = () => setAll(true);
  $('hideBtn').onclick = () => { for (const id of ['side', 'title', 'bar', 'now']) $(id).style.display = 'none'; $('hide').style.display = 'block'; };
  $('hide').onclick = () => { for (const id of ['side', 'title', 'now']) $(id).style.display = ''; $('bar').style.display = 'flex'; $('hide').style.display = 'none'; };

  // ------------------------------------------------------------------ post: MSAA scene, gentle bloom, warm grade, vignette
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera, { samples: 4 });
  const color = scenePass.getTextureNode('output');
  // Ground-truth ambient occlusion: soft contact darkening where the feet meet the ground, in the folds, under the
  // sash, arms against the body.
  const aoPass = ao(scenePass.getTextureNode('depth'), null, camera);
  aoPass.radius.value = 0.3;
  aoPass.samples.value = 16;
  aoPass.distanceExponent.value = 1.4;
  const aoOn = uniform(1);
  const aoV = mix(float(1), aoPass.getTextureNode().r, aoOn.mul(0.85));
  const bl = bloom(color, 0.18, 0.5, 1.6);
  const graded = Fn(() => {
    const c = color.rgb.mul(aoV).add(bl.rgb);
    const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    let g: N = c.mul(mix(vec3(1), vec3(0.93, 0.99, 1.05), float(1).sub(smoothstep(0.02, 0.3, l))));
    g = g.mul(mix(vec3(1), vec3(1.08, 1.0, 0.88), smoothstep(0.25, 2.0, l)));
    const v = length(screenUV.sub(0.5));
    g = g.mul(mix(float(1), float(0.62), smoothstep(0.35, 0.85, v)));
    return vec4(g, 1);
  })();
  pipeline.outputNode = graded;

  // ------------------------------------------------------------------ go
  setupBody(0);
  startAct('idle');
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
  // Hooks for the screenshot tool.
  (window as any).__kin = {
    clothSkin: (on: boolean) => { clothSkinOnly = on; },
    blend: (m: 'inertial' | 'fade') => { blendMode = m; },
    ao: (on: boolean) => { aoOn.value = on ? 1 : 0; },
    compare: (v: boolean) => setAll(v),
    footLock: (on: boolean) => { footLockOn = on; },
    locks: () => locks,
    contact: () => contactNow,
    feetGround: () => { const gi = new THREE.Matrix4().copy(groundGroup.matrix).invert(); return ['L', 'R'].map((sd) => { const v = new THREE.Vector3(...lastFK!.P[BI[`foot.${sd}`]]).applyMatrix4(gi); return [v.x, v.y, v.z]; }); },
    act: (id: string) => { setReel(false); controls.enabled = false; startAct(id); },
    shot: (s: string) => { shot = s; holdShot = true; },
    reel: () => setReel(true),
    step: (sec: number) => { for (let i = 0; i < sec * 60; i++) { update(1 / 60); directorCamera(1 / 60); } },
    freeze: (f: boolean) => { frozen = f; },
    body: (i: number) => { ($('body') as HTMLSelectElement).value = String(i); $('body').dispatchEvent(new Event('input')); },
    ready: false,
    blinkOn: (b: boolean) => { forceBlink = b; },
    hand: (h: string | null, sg = 1) => { handOverride = h; curlSign = sg; },
    prop: (n: number, d: number) => { propN = n; propD = d; setupBody(bodies.indexOf(body)); },
    info: () => ({ hand: JSON.parse(JSON.stringify(handNow)), tipD: lastFK ? ['L','R'].map((sd) => Math.hypot(...sub(lastFK!.P[BI[`finger3-3.${sd}`]], lastFK!.P[BI[`wrist.${sd}`]]))) : null, act: act.id, clip: cur.clip, t: cur.t, prev: prev?.clip, stumpLocal, stumpDebug, heading, world, eyeDbg, lookTarget, cam: camera.position.toArray() }),
    setT: (t: number) => { cur.t = t; prev = null; fade = 1; },
  };
  let frozen = false;
  let last = performance.now();
  $('load').style.display = 'none';
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!frozen) {
      update(dt * speed);
      if (reel || holdShot) directorCamera(dt);
      else controls.update();
    }
    if (reel) holdShot = false;
    // The sun's shadow box follows the person.
    const c = modelToWorld([0, 1, 0]);
    sun.target.position.copy(c);
    sun.position.copy(c).addScaledVector(sunDir.value, 14);
    rim.target.position.copy(c);
    pipeline.render();
    (window as any).__kin.ready = true;
  });
  void exp; void clamp; void K;
}

main().catch((e) => {
  console.error(e);
  $('err').textContent = `Could not start: ${e?.message ?? e}. This page needs Chrome or Edge with WebGPU (or WebGL2).`;
});
