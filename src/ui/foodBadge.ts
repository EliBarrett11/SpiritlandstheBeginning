/**
 * The painted tokens of the Food Sources (step 270, Elliott's choice): a picture of the food on dark hide, its rim in the
 * food's own colour. The same one on the small map, the big map and over the land. `kind` as in web.ts: berries, meat, fish.
 */
type G2 = CanvasRenderingContext2D;
/** Each food's colour. */
export const FOOD_RIM = ['#e0475a', '#e39a3c', '#46bcd9'] as const;
/** How wide one is on the small map, and over the land near and far (px). */
export const TOKEN = { small: 17, big: 28, near: 46, far: 29 } as const;

// Each picture on a field 100 wide, its middle at 0, 0.
let shapes: { leaf: Path2D; fish: Path2D; stag: Path2D } | null = null;
const shape = (): NonNullable<typeof shapes> => (shapes ??= {
  leaf: new Path2D('M0-14C-4-34-24-42-36-34C-32-18-16-10 0-14ZM2-14C6-36 26-42 38-32C32-16 18-10 2-14Z'),
  fish: new Path2D('M-46 0C-32-24 2-30 26-6L46-24C41-8 41 8 46 24L26 6C2 30-32 24-46 0Z'),
  stag: new Path2D('M-10 44C-14 26-16 12-10 2C-15 0-24-2-30-8C-22-12-14-11-8-8C-12-18-24-20-32-30C-35-36-36-44-34-50C-29-42-24-36-17-32C-20-39-20-46-17-52C-13-42-8-30-4-20L4-20C8-30 13-42 17-52C20-46 20-39 17-32C24-36 29-42 34-50C36-44 35-36 32-30C24-20 12-18 8-8C14-11 22-12 30-8C24-2 15 0 10 2C16 12 14 26 10 44C6 50-6 50-10 44Z'),
});

function berries(g: G2): void {
  for (const [x, y, r] of [[-17, 12, 17], [17, 12, 17], [0, 32, 17], [0, 0, 16]] as const) {
    const q = g.createRadialGradient(x - r * 0.4, y - r * 0.45, 1, x, y, r);
    q.addColorStop(0, '#ffb09a');
    q.addColorStop(0.35, '#e0263a');
    q.addColorStop(1, '#6d0a1c');
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = q;
    g.fill();
    g.strokeStyle = '#3c0610';
    g.lineWidth = 3;
    g.stroke();
  }
  g.fillStyle = '#5f9a35';
  g.fill(shape().leaf);
  g.strokeStyle = '#223d12';
  g.stroke(shape().leaf);
}

function fish(g: G2): void {
  g.save();
  g.rotate(-0.3);
  const q = g.createLinearGradient(0, -26, 0, 26);
  q.addColorStop(0, '#1d566e');
  q.addColorStop(0.5, '#7fc6d6');
  q.addColorStop(1, '#f2fbf6');
  g.fillStyle = q;
  g.fill(shape().fish);
  g.strokeStyle = g.fillStyle = '#0b2a38';
  g.lineWidth = 3.4;
  g.stroke(shape().fish);
  g.beginPath();
  g.arc(-28, -4, 4.4, 0, 7);
  g.fill();
  g.lineWidth = 3;
  g.beginPath();
  g.arc(-26, 0, 13, -0.9, 0.9);
  g.stroke();
  g.restore();
  g.strokeStyle = '#eafcff';
  g.lineWidth = 5;
  g.lineCap = 'round';
  for (const y of [34, 45]) {
    g.beginPath();
    g.moveTo(-34, y);
    g.quadraticCurveTo(-17, y - 9, 0, y);
    g.quadraticCurveTo(17, y + 9, 34, y);
    g.stroke();
  }
}

function stag(g: G2): void {
  const q = g.createLinearGradient(0, -50, 0, 46);
  q.addColorStop(0, '#fff0cc');
  q.addColorStop(0.42, '#e8c78c');
  q.addColorStop(0.5, '#a8683a');
  q.addColorStop(1, '#5b3218');
  g.fillStyle = q;
  g.fill(shape().stag);
  g.strokeStyle = '#2a1508';
  g.lineWidth = 3;
  g.stroke(shape().stag);
  g.fillStyle = '#1a0d05';
  for (const e of [-6, 6]) {
    g.beginPath();
    g.arc(e, 10, 2.6, 0, 7);
    g.fill();
  }
  g.beginPath();
  g.ellipse(0, 40, 5, 3.6, 0, 0, 7);
  g.fill();
}

/** Draws one, its middle at x, y, `s` wide. */
export function drawToken(g: G2, kind: number, x: number, y: number, s: number): void {
  const r = s / 2, body = g.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
  g.save();
  g.shadowColor = 'rgba(0,0,0,.55)';
  g.shadowBlur = s * 0.12;
  g.shadowOffsetY = s * 0.04;
  body.addColorStop(0, '#5a402b');
  body.addColorStop(1, '#1f130b');
  g.beginPath();
  g.arc(x, y, r * 0.96, 0, 7);
  g.fillStyle = body;
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = s * 0.08;
  g.strokeStyle = FOOD_RIM[kind] ?? FOOD_RIM[0];
  g.stroke();
  g.translate(x, y + (kind === 0 ? s * 0.05 : 0));
  g.scale((s * 0.8) / 100, (s * 0.8) / 100);
  g.lineJoin = 'round';
  [berries, stag, fish][kind]?.(g);
  g.restore();
}

/** Room for its shadow round it: the picture is this much wider than the token. */
export const TOKEN_PAD = 1.25;
const drawn = new Map<number, HTMLCanvasElement>();
/** One as a picture, drawn once for each kind and size (px on the screen). */
export function token(kind: number, px: number): HTMLCanvasElement {
  const wide = px <= 20 ? 52 : px <= 30 ? 84 : 138, key = wide * 4 + kind;
  let c = drawn.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = Math.round(wide * TOKEN_PAD);
    drawToken(c.getContext('2d')!, kind, c.width / 2, c.height / 2, wide);
    drawn.set(key, c);
  }
  return c;
}
/** Draws that picture with its middle at x, y. */
export function stampToken(g: G2, kind: number, x: number, y: number, px: number): void {
  const w = px * TOKEN_PAD;
  g.drawImage(token(kind, px), x - w / 2, y - w / 2, w, w);
}
