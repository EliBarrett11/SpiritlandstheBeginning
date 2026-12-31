// Tools: a fast look at the options' shapes only (plain colours, WebGL), without the game. node tools/looks/shapes.mjs OUT.png name...
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const [out, ...want] = process.argv.slice(2);
const src = `import * as THREE from 'three'; import * as M from './tools/looks/stores'; import * as X from './tools/looks/routes';
const AVG = ['#b99a62','#a37d55','#a08050','#b8a184','#8a6a46','#a88d5e','#7a5232','#6a7a40','#6b5644','#cfc8ba','#8d8983','#a37d4a','#8b6239','#bba','#8f7350'];
window.go = (names) => { const W = 640, H = 420, cols = Math.min(3, names.length), rows = Math.ceil(names.length / cols), r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W * cols, H * rows); document.body.append(r.domElement); r.setScissorTest(true); r.shadowMap.enabled = true;
 const info = [];
 names.forEach((nm, k) => { const [n, v] = nm.split('@'), [f, ...a] = n.split(':'); const s = new THREE.Scene(); s.background = new THREE.Color('#9db4c4'); const sun = new THREE.DirectionalLight('#fff2dc', 3); sun.position.set(14, 22, 12); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.002; s.add(sun, new THREE.HemisphereLight('#cfe0f0', '#6b5a45', 1.6));
  const rows4 = f === 'store' ? M.storeModel(a[0], +a[1], a[2] ? { way: a[2], others: a[3].split('').map(Number) } : undefined) : f === 'market' ? M.marketModel(a[0], +a[1], a[2].split('').map(Number)) : f === 'badges' ? (window.__b = 1, []) : X.piece(a[0], +(a[1] ?? 0));
  info.push(nm + ' ' + rows4.map((m) => Math.round((m.opaque.triangles + m.cutout.triangles) / 100) / 10 + 'k').join(' '));
  for (const g of [rows4[0].opaque, rows4[0].cutout]) { if (!g.triangles) continue; const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(g.position, 3)); b.setAttribute('normal', new THREE.BufferAttribute(g.normal, 3)); const c = new Float32Array(g.position.length); for (let i = 0; i < c.length / 3; i++) { const A = new THREE.Color(AVG[g.a[i * 4]] ?? '#a33'); c[i * 3] = A.r * g.c[i * 4]; c[i * 3 + 1] = A.g * g.c[i * 4 + 1]; c[i * 3 + 2] = A.b * g.c[i * 4 + 2]; } b.setAttribute('color', new THREE.BufferAttribute(c, 3)); b.setIndex(new THREE.BufferAttribute(g.index, 1)); const m = new THREE.Mesh(b, new THREE.MeshStandardMaterial({ vertexColors: true, side: 2, roughness: 1 })); m.castShadow = m.receiveShadow = true; s.add(m); }
  const water = f === 'store' && a[1] === '2'; const gr = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#76804f' })); gr.receiveShadow = true; if (water) { gr.position.z = 27; const w = new THREE.Mesh(gr.geometry, new THREE.MeshStandardMaterial({ color: '#3f8a93' })); w.position.set(0, -0.5, 0); w.receiveShadow = true; s.add(w); } s.add(gr);
  const cam = new THREE.PerspectiveCamera(35, W / H, 0.5, 200), y = +(v ?? 25) * Math.PI / 180, d = f === 'piece' ? 13 : 27; cam.position.set(Math.sin(y) * d, d * 0.62, Math.cos(y) * d); cam.lookAt(0, f === 'piece' ? 1.4 : 1.2, water ? -3 : 0);
  const x = (k % cols) * W, yy = (rows - 1 - Math.floor(k / cols)) * H; r.setViewport(x, yy, W, H); r.setScissor(x, yy, W, H); r.render(s, cam); });
 return { url: r.domElement.toDataURL(), info }; };`;
const r = await build({ stdin: { contents: src, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'iife', define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.PROD': 'true', 'import.meta.env.DEV': 'false', 'import.meta.env': '{}' }, logLevel: 'error', plugins: [{ name: 'v', setup(b) { b.onResolve({ filter: /^virtual:/ }, (a) => ({ path: a.path, namespace: 'v' })); b.onLoad({ filter: /.*/, namespace: 'v' }, () => ({ contents: 'module.exports = {}' })); } }] });
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--headless=new', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', String(e.stack).slice(0, 900))); p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 300)));
await p.setContent('<body></body>'); await p.addScriptTag({ content: r.outputFiles[0].text });
const o = await p.evaluate((n) => window.go(n), want);
writeFileSync(out, Buffer.from(o.url.split(',')[1], 'base64')); console.log(o.info.join('\n')); await b.close();
