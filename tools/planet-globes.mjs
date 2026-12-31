// npm run planet-globes: the small globes of the ready-made planets for the new match window (step 221), drawn from the
// game's own terrain, and the land shapes' pictures (step 264: the whole planet laid flat, as the window's own picture is):
// public/ui/planets/*.webp. Run it after adding a preset (src/ui/planetChoices.ts) or a shape, or changing the land.
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { generateTerrain } = await server.ssrLoadModule('/src/sim/index.ts');
  const { GRID_N } = await server.ssrLoadModule('/src/sim/planetConstants.ts');
  const { cubeToDir, dirToFace, HeightField } = await server.ssrLoadModule('/src/render/terrainMath.ts');
  const { globeOf, PRESET_GROUPS, shapePicture } = await server.ssrLoadModule('/src/ui/planetChoices.ts');
  const { landColour, previewFrame, previewPixels, PREVIEW_RES } = await server.ssrLoadModule('/src/ui/setupPreview.ts');
  const R = 160, SS = 2, SUN = [-0.45, 0.55, 0.7].map((v) => v / Math.hypot(0.45, 0.55, 0.7));
  const { CLASSIC, LAND_SHAPES } = await server.ssrLoadModule('/src/sim/planetSettings.ts');
  mkdirSync('public/ui/planets', { recursive: true });
  for (const p of PRESET_GROUPS.flatMap((g) => g.presets)) {
    const t = generateTerrain(1, p.settings), hf = new HeightField(t), f = { face: 0, s: 0, t: 0 };
    const [a, b] = [0, 2].map((v) => { const d = [0, 0, 0], q = t.villages[v]; cubeToDir(q.face, q.i, q.j, d); return d; });
    const F = previewFrame(a, b), out = Buffer.alloc(R * R * 4);
    // The near half of the planet as seen from far off, lit from the upper left.
    const at = (x, y) => { const z = Math.sqrt(Math.max(0, 1 - x * x - y * y)); return [0, 1, 2].map((k) => F.c[k] * z + F.r[k] * x + F.f[k] * y); };
    for (let k = 0; k < R * R; k++) {
      let n = 0;
      const sum = [0, 0, 0];
      for (let q = 0; q < SS * SS; q++) {
        const x = (((k % R) + ((q % SS) + 0.5) / SS) / R) * 2 - 1, y = 1 - ((Math.floor(k / R) + (Math.floor(q / SS) + 0.5) / SS) / R) * 2;
        if (x * x + y * y > 1) continue;
        n++;
        const d = at(x, y), h = hf.groundDir(...d), h2 = hf.groundDir(...at(x + 0.008, y - 0.008)), z = Math.sqrt(1 - x * x - y * y);
        dirToFace(...d, f);
        const col = landColour(h, t.terrainAt(f.face, Math.round(f.t) * (GRID_N + 1) + Math.round(f.s)));
        const slope = h < 0 ? 1 : Math.max(0.55, Math.min(1.5, 1 + (h - h2) * 0.09));
        const sun = Math.max(0, x * SUN[0] + y * SUN[1] + z * SUN[2]), lit = 0.16 + 1.02 * sun ** 0.8, air = (1 - z) ** 3 * 0.5 * (0.25 + sun);
        for (let c = 0; c < 3; c++) sum[c] += col[c] * slope * lit + [90, 150, 190][c] * air;
      }
      for (let c = 0; c < 3; c++) out[k * 4 + c] = n ? Math.min(255, sum[c] / n) : 0;
      out[k * 4 + 3] = (255 * n) / (SS * SS);
    }
    await sharp(out, { raw: { width: R, height: R, channels: 4 } }).webp({ quality: 84 }).toFile(`public/ui/planets/${globeOf(p.name)}`);
  }
  for (const shape of LAND_SHAPES.keys()) {
    const t = generateTerrain(1, { ...CLASSIC, shape }), hf = new HeightField(t), f = { face: 0, s: 0, t: 0 };
    const [a, b] = [0, 1].map((v) => { const d = [0, 0, 0], q = t.villages[v]; cubeToDir(q.face, q.i, q.j, d); return d; });
    const px = previewPixels(previewFrame(a, b), (x, y, z) => hf.groundDir(x, y, z), (x, y, z) => { dirToFace(x, y, z, f); return t.terrainAt(f.face, Math.round(f.t) * (GRID_N + 1) + Math.round(f.s)); });
    await sharp(Buffer.from(px.buffer), { raw: { width: PREVIEW_RES, height: PREVIEW_RES, channels: 4 } }).resize(R, R).webp({ quality: 84 }).toFile(`public/ui/planets/${shapePicture(shape)}`);
  }
} finally {
  await server.close();
}
