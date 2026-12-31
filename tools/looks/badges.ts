/* eslint-disable @typescript-eslint/no-explicit-any */
// Three badges for the Food Sources, drawn over the running game: on the small map and over the land.
import { G, S, R, height } from './lib';
import * as THREE from 'three/webgpu';
type G2 = CanvasRenderingContext2D;
export type Way = 'a' | 'b' | 'c';
const DYE = ['#b3202c', '#a8641c', '#1f7f9e'], RIM = ['#ffd9b0', '#ffe2ac', '#d6f6ff'];
const P = (d: string): Path2D => new Path2D(d);
// Each on a field 100 wide, its middle at 0, 0.
const LEAF = P('M0-14C-4-34-24-42-36-34C-32-18-16-10 0-14ZM2-14C6-36 26-42 38-32C32-16 18-10 2-14Z');
const FISH = P('M-46 0C-32-24 2-30 26-6L46-24C41-8 41 8 46 24L26 6C2 30-32 24-46 0Z');
const STAG = P('M-10 44C-14 26-16 12-10 2C-15 0-24-2-30-8C-22-12-14-11-8-8C-12-18-24-20-32-30C-35-36-36-44-34-50C-29-42-24-36-17-32C-20-39-20-46-17-52C-13-42-8-30-4-20L4-20C8-30 13-42 17-52C20-46 20-39 17-32C24-36 29-42 34-50C36-44 35-36 32-30C24-20 12-18 8-8C14-11 22-12 30-8C24-2 15 0 10 2C16 12 14 26 10 44C6 50-6 50-10 44Z');
function berriesArt(g: G2, flat: string | null): void {
  for (const [x, y, r] of [[-17, 12, 17], [17, 12, 17], [0, 32, 17], [0, 0, 16]] as const) {
    g.beginPath(); g.arc(x, y, r, 0, 7);
    if (flat) { g.fillStyle = flat; g.fill(); g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 3; g.stroke(); continue; }
    const q = g.createRadialGradient(x - r * 0.4, y - r * 0.45, 1, x, y, r); q.addColorStop(0, '#ffb09a'); q.addColorStop(0.35, '#e0263a'); q.addColorStop(1, '#6d0a1c'); g.fillStyle = q; g.fill(); g.strokeStyle = '#3c0610'; g.lineWidth = 3; g.stroke();
  }
  g.fillStyle = flat ?? '#5f9a35'; g.fill(LEAF); g.strokeStyle = flat ? 'rgba(0,0,0,.4)' : '#223d12'; g.lineWidth = 3; g.stroke(LEAF);
}
function mark(g: G2, kind: number, x: number, y: number, s: number, flat: string | null): void {
  g.save(); g.translate(x, y); g.scale(s / 100, s / 100); g.lineJoin = 'round';
  if (kind === 0) berriesArt(g, flat);
  else if (kind === 2) {
    if (!flat) { const q = g.createLinearGradient(0, -26, 0, 26); q.addColorStop(0, '#1d566e'); q.addColorStop(0.5, '#7fc6d6'); q.addColorStop(1, '#f2fbf6'); g.fillStyle = q; g.save(); g.rotate(-0.3); } else g.fillStyle = flat;
    g.fill(FISH); g.strokeStyle = flat ? 'rgba(0,0,0,.45)' : '#0b2a38'; g.lineWidth = 3.4; g.stroke(FISH);
    g.fillStyle = flat ? DYE[2] : '#0b2a38'; g.beginPath(); g.arc(-28, -4, 4.4, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = flat ? DYE[2] : '#0b2a38'; g.beginPath(); g.arc(-26, 0, 13, -0.9, 0.9); g.stroke();
    if (!flat) { g.restore(); g.strokeStyle = '#eafcff'; g.lineWidth = 5; g.lineCap = 'round'; for (const y1 of [34, 45]) { g.beginPath(); g.moveTo(-34, y1); g.quadraticCurveTo(-17, y1 - 9, 0, y1); g.quadraticCurveTo(17, y1 + 9, 34, y1); g.stroke(); } }
  } else {
    if (!flat) { const q = g.createLinearGradient(0, -50, 0, 46); q.addColorStop(0, '#fff0cc'); q.addColorStop(0.42, '#e8c78c'); q.addColorStop(0.5, '#a8683a'); q.addColorStop(1, '#5b3218'); g.fillStyle = q; } else g.fillStyle = flat;
    g.fill(STAG); g.strokeStyle = flat ? 'rgba(0,0,0,.45)' : '#2a1508'; g.lineWidth = 3; g.stroke(STAG);
    g.fillStyle = flat ? DYE[1] : '#1a0d05'; for (const e of [-6, 6]) { g.beginPath(); g.arc(e, 10, 2.6, 0, 7); g.fill(); } g.beginPath(); g.ellipse(0, 40, 5, 3.6, 0, 0, 7); g.fill();
  }
  g.restore();
}
/** a: a dyed medallion in the food's colour, one pale mark. b: a different outline for each food. c: a painted picture of it on dark hide. */
export function badge(g: G2, way: Way, kind: number, x: number, y: number, s: number): void {
  g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = s * 0.12; g.shadowOffsetY = s * 0.04;
  const r = s / 2, body = g.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
  if (way === 'c') { body.addColorStop(0, '#5a402b'); body.addColorStop(1, '#1f130b'); } else { body.addColorStop(0, ['#d8394a', '#d28a30', '#35a8c8'][kind]); body.addColorStop(1, ['#7c0f1c', '#6f3c0c', '#0f4f68'][kind]); }
  g.beginPath();
  if (way === 'b' && kind === 0) { for (let k = 0; k <= 144; k++) { const a = (k / 144) * 6.283, q = r * (0.94 + 0.08 * Math.cos(a * 6)); g.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q); } } // (a flower's round)
  else if (way === 'b' && kind === 1) { g.moveTo(x - r * 0.95, y - r * 0.8); g.quadraticCurveTo(x, y - r * 1.12, x + r * 0.95, y - r * 0.8); g.quadraticCurveTo(x + r * 0.98, y + r * 0.4, x, y + r * 1.12); g.quadraticCurveTo(x - r * 0.98, y + r * 0.4, x - r * 0.95, y - r * 0.8); } // (a hide shield)
  else if (way === 'b') { g.moveTo(x, y - r * 1.12); g.bezierCurveTo(x + r * 0.45, y - r * 0.55, x + r * 1.02, y - r * 0.1, x + r * 0.95, y + r * 0.35); g.bezierCurveTo(x + r * 0.85, y + r * 1.2, x - r * 0.85, y + r * 1.2, x - r * 0.95, y + r * 0.35); g.bezierCurveTo(x - r * 1.02, y - r * 0.1, x - r * 0.45, y - r * 0.55, x, y - r * 1.12); } // (a drop)
  else g.arc(x, y, r * 0.96, 0, 7);
  g.closePath(); g.fillStyle = body; g.fill(); g.shadowColor = 'transparent';
  g.lineWidth = Math.max(1.4, s * 0.075); g.strokeStyle = way === 'c' ? ['#e0475a', '#e39a3c', '#46bcd9'][kind] : RIM[kind]; g.stroke();
  if (s > 30 && way !== 'b') { g.lineWidth = s * 0.018; g.strokeStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(x, y, r * 0.83, 0, 7); g.stroke(); }
  mark(g, kind, x, y - (way === 'b' && kind === 1 ? s * 0.04 : way === 'b' && kind === 2 ? -s * 0.1 : kind === 0 ? s * 0.05 : 0), s * (way === 'c' ? 0.8 : 0.66), way === 'c' ? null : '#fff4dc');
  g.restore();
}
/** Draws them over the game from now on. `mini`, `world`: how wide (px); null: the ones it has today. */
export function show(way: Way | null, mini = 17, world = 46): void {
  const W = window as any, M = S.minimap, X = S.mapMarkers;
  let c = document.getElementById('look-badges') as HTMLCanvasElement | null;
  if (!c) { c = document.createElement('canvas'); c.id = 'look-badges'; c.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1'; document.body.append(c); }
  const groves = S.world.units.food.groves, kindAt = (p0: any): number => { let b = 0, d = 9; const l0 = Math.hypot(p0.x ?? p0[0], p0.y ?? p0[1], p0.z ?? p0[2]), p = [(p0.x ?? p0[0]) / l0, (p0.y ?? p0[1]) / l0, (p0.z ?? p0[2]) / l0]; for (const g of groves) { const l = Math.hypot(g.p[0], g.p[1], g.p[2]), q = Math.hypot(g.p[0] / l - p[0], g.p[1] / l - p[1], g.p[2] / l - p[2]); if (q < d) { d = q; b = g.kind; } } return b; };
  M.__small ??= M.smallDots.bind(M);
  M.smallDots = (dots: any[], place: any, h: number) => { if (!way) return M.__small(dots, place, h); M.__small(dots.filter((t) => t.kind !== 'food'), place, h); for (const t of dots) if (t.kind === 'food') { const q = place(t.p); if (q.inside) badge(M.ctx, way, kindAt(t.p), q.x, q.y, mini); } };
  const cc = c; W.__badges = way;
  X.__sprite ??= X.sprite.bind(X);
  X.sprite = (...a: any[]) => (way && a[0] === 'badge' && a[1] === '#b8562a' ? null : X.__sprite(...a));
  const v = new THREE.Vector3(), up = new THREE.Vector3();
  const draw = (): void => {
    if (W.__badges !== way) return;
    W.requestAnimationFrame(draw);
    cc.width = innerWidth * 2; cc.height = innerHeight * 2; cc.style.width = `${innerWidth}px`; cc.style.height = `${innerHeight}px`;
    const g = cc.getContext('2d')!; g.scale(2, 2);
    if (!way) return;
    const cam = S.cam.camera ?? G.camera;
    for (const gr of groves) {
      if ([...S.huts.shown.values()].some((b: any) => b.type === 11 && b.up.distanceTo(v.set(gr.p[0], gr.p[1], gr.p[2]).normalize()) < 0.02)) continue;
      up.set(gr.p[0], gr.p[1], gr.p[2]).normalize(); const h = R + Math.max(0, height(up)); v.copy(up).multiplyScalar(h + 4.5);
      if (cam.position.clone().sub(v).normalize().dot(up) < 0.12) continue;
      const far = cam.position.distanceTo(v); v.project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
      const s = Math.max(world * 0.62, Math.min(world, (world * 95) / far)), x = ((v.x + 1) / 2) * innerWidth, y = ((1 - v.y) / 2) * innerHeight - s / 2;
      g.fillStyle = 'rgba(20,10,4,.75)'; g.beginPath(); g.moveTo(x - s * 0.12, y + s * 0.5); g.lineTo(x + s * 0.12, y + s * 0.5); g.lineTo(x, y + s * 0.68); g.fill();
      badge(g, way, gr.kind, x, y, s);
    }
  };
  draw();
}
/** A sheet of one set, large and at its true sizes. */
export function sheet(w: Way): string {
  const c = document.createElement('canvas'); c.width = 960; c.height = 540; const g = c.getContext('2d')!, q = g.createLinearGradient(0, 0, 0, 540); q.addColorStop(0, '#8fa86a'); q.addColorStop(1, '#5e7a48'); g.fillStyle = q; g.fillRect(0, 0, 960, 540);
  for (let k = 0; k < 3; k++) { badge(g, w, k, 185 + k * 295, 190, 240); badge(g, w, k, 185 + k * 295 - 45, 430, 92); badge(g, w, k, 185 + k * 295 + 55, 430, 36); }
  return c.toDataURL('image/png');
}
