// npm run units:check [-- clip ...] (step 7b2): the retarget check. For each clip, stick figures of the source BVH
// skeleton (orange) next to our retargeted skeleton (blue) and the two laid over each other, at 6 frames, from the
// front and the side; and the angle between every matching bone pair. Saves docs/shots/step-07b2/retarget-check-<clip>.png.
// Body 0 (man-a) unless BODY=n.
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { BODIES, BONES, BONE_INDEX, CLIPS, bakeClip, buildBody, loadSources, makeMap, segmentPairs, sourceJoints, bvhFile } from './units.mjs';
import { readBvh, v3, quat } from './unitlib.mjs';

const OUT = 'docs/shots/step-07b2';
mkdirSync(OUT, { recursive: true });
const src = loadSources();
const bodyIndex = Number(process.env.BODY ?? 0);
const B = buildBody(src, BODIES[bodyIndex]);
const names = process.argv.slice(2).filter((a) => !a.startsWith('-'));
// Candidate takes: --try=file:kind:p0,p1:from,to[:gait] with DIR=folder (not in CLIPS yet).
const tries = process.argv.filter((a) => a.startsWith('--try=')).map((a) => {
  const [file, kind, per, win, g] = a.slice(6).split(':');
  const [from, to] = win.split(',').map(Number);
  return { name: 'try-' + file, file, dir: process.env.DIR, kind, period: per.split(',').map(Number), from, to, gait: g === 'gait', len: Number(per.split(',')[0]) };
});
const clips = tries.length ? tries : names.length ? CLIPS.filter((c) => names.includes(c.name)) : CLIPS;
const cache = {};
const FRAMES = 6;
const W = 170, H = 230; // one figure

/** Lines of a skeleton in one view: [[a, b, color]], points already in metres, root-centred. */
function svgFigure(lines, ox, oy, view, color) {
  const px = (p) => {
    const sx = view === 'front' ? -p[0] : p[2];
    return [ox + W / 2 + sx * 95, oy + H - 18 - p[1] * 95];
  };
  return lines.map(([a, b]) => {
    const [x1, y1] = px(a), [x2, y2] = px(b);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="3" stroke-linecap="round" opacity="0.85"/>`;
  }).join('');
}

for (const clip of clips) {
  const baked = bakeClip(clip, B, cache);
  const bvh = cache[clip.file] ?? readBvh(bvhFile(clip));
  const map = makeMap(bvh, B);
  const J = (nm) => bvh.joints.findIndex((x) => x.name === nm);
  const n = baked.frames.length;
  const report = segmentPairs.map(() => 0);
  let svg = '';
  const cols = FRAMES;
  const width = cols * W * 3, height = 2 * H + 60;
  for (let k = 0; k < n; k++) {
    const ours = baked.frames[k];
    const S = sourceJoints(bvh, map, baked, k);
    // Angle per segment pair, all frames.
    segmentPairs.forEach(([ga, gb, ja, jb], i) => {
      const a = BONE_INDEX[ga];
      const d1 = gb === 'hand'
        ? v3.norm(quat.rotate(ours.rot[a], v3.sub(B.handTip[ga.endsWith('L') ? 0 : 1], B.head[a])))
        : v3.norm(v3.sub(ours.pos[BONE_INDEX[gb]], ours.pos[a]));
      const d2 = v3.norm(v3.sub(S.pos[J(jb)], S.pos[J(ja)]));
      const ang = (Math.acos(Math.max(-1, Math.min(1, v3.dot(d1, d2)))) * 180) / Math.PI;
      report[i] = Math.max(report[i], ang);
    });
    const col = Math.floor((k * cols) / n);
    if (Math.floor(((k - 1) * cols) / n) === col && k > 0) continue;
    // Root-centred lines.
    const r0 = ours.pos[0], s0 = S.pos[map.hips];
    const lo = (p, r) => [p[0] - r[0], p[1] - r[1] + 0.98, p[2] - r[2]];
    const ourLines = BONES.map(([, p], b) => (p === null ? null : [lo(ours.pos[BONE_INDEX[p]], r0), lo(ours.pos[b], r0)])).filter(Boolean);
    const srcLines = bvh.joints.map((j, i) => (j.parent < 0 ? null : [lo(S.pos[j.parent], s0), lo(S.pos[i], s0)])).filter(Boolean);
    ['front', 'side'].forEach((view, row) => {
      const oy = 40 + row * H;
      const ox = col * W * 3;
      svg += svgFigure(srcLines, ox, oy, view, '#e07020');
      svg += svgFigure(ourLines, ox + W, oy, view, '#2060d0');
      svg += svgFigure(srcLines, ox + 2 * W, oy, view, '#e07020') + svgFigure(ourLines, ox + 2 * W, oy, view, '#2060d0');
      if (row === 0) svg += `<text x="${ox + 8}" y="${oy - 8}" font-size="15" font-family="Arial">frame ${k} / ${n}: source | ours | both</text>`;
    });
  }
  const worst = segmentPairs.map(([ga, gb], i) => `${ga}->${gb} ${report[i].toFixed(1)}`).filter((_, i) => report[i] > 0);
  const bad = segmentPairs.map((s, i) => [s, report[i]]).filter(([, a]) => a > 10).map(([[ga, gb], a]) => `${ga}->${gb} ${a.toFixed(0)} deg`);
  svg += `<text x="8" y="22" font-size="17" font-family="Arial" font-weight="bold">${clip.name} (${clip.file}), body ${BODIES[bodyIndex].name}. Front row: seen from the front; second row: from the side (facing right). Worst bone-direction error: ${Math.max(...report).toFixed(1)} deg${bad.length ? ' (over 10: ' + bad.join(', ') + ')' : ''}</text>`;
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f4f1ea"/>${svg}</svg>`;
  const file = `${OUT}/retarget-check-${clip.name}${bodyIndex ? '-body' + bodyIndex : ''}.png`;
  await sharp(Buffer.from(doc)).png().toFile(file);
  console.log(`${clip.name.padEnd(10)} worst ${Math.max(...report).toFixed(1)} deg  -> ${file}\n   ${worst.join(', ')}`);
}
