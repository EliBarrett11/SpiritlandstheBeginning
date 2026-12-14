// node tools/videoFrames.mjs <video.webm> <out.png> [count=12] [cols=4] [width=480]: a contact sheet of evenly spaced
// frames from a video (Playwright's own ffmpeg, one frame per seek; sharp for the sheet). For checking the videos.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

const [video, out, countS = '12', colsS = '4', widthS = '480'] = process.argv.slice(2);
const count = Number(countS), cols = Number(colsS), width = Number(widthS);
const ffmpeg = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'ffmpeg-1013', 'ffmpeg-win64.exe');
// The webm's length: seek to the end and read the last time ffmpeg reports.
const probe = (() => {
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-i', video], { stdio: 'pipe' });
  } catch (e) {
    return String(e.stderr);
  }
  return '';
})();
const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe);
let dur = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
if (!(dur > 0)) dur = Number(process.env.DUR ?? 10);
const tmp = mkdtempSync(join(tmpdir(), 'frames-'));
const tiles = [];
for (let i = 0; i < count; i++) {
  const t = ((i + 0.5) / count) * dur;
  const f = join(tmp, `${i}.png`);
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', t.toFixed(2), '-i', video, '-frames:v', '1', f]);
  const img = sharp(readFileSync(f)).resize({ width });
  const svg = Buffer.from(`<svg width="${width}" height="28"><rect width="70" height="28" fill="black" opacity="0.6"/><text x="6" y="20" font-size="18" fill="white" font-family="sans-serif">${t.toFixed(1)} s</text></svg>`);
  tiles.push(await img.composite([{ input: svg, left: 0, top: 0 }]).png().toBuffer());
}
rmSync(tmp, { recursive: true, force: true });
const h = (await sharp(tiles[0]).metadata()).height;
const rows = Math.ceil(count / cols);
await sharp({ create: { width: width * cols, height: h * rows, channels: 3, background: '#000' } })
  .composite(tiles.map((t, i) => ({ input: t, left: (i % cols) * width, top: Math.floor(i / cols) * h })))
  .png().toFile(out);
console.log(`${out}: ${count} frames over ${dur.toFixed(1)} s`);
