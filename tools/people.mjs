// Copies the private MetaHuman people data into public/people/ (never committed: see .gitignore and tools/checkPeople.mjs).
// Source: PEOPLE_SRC, else ./people-src (CI checkout), else ../SpiritlandsPeople (local clone).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const candidates = [process.env.PEOPLE_SRC, 'people-src', '../SpiritlandsPeople'].filter(Boolean);
const root = candidates.map((c) => resolve(c)).find((c) => existsSync(resolve(c, 'data', 'man_clips.json')));
if (!root) {
  console.error('npm run people: no private people data found. Clone EliBarrett11/SpiritlandsPeople next to this repo ' +
    '(C:\\SpiritlandsPeople) or set PEOPLE_SRC. In CI the PEOPLE_TOKEN secret must be set. The game cannot ship without its people.');
  process.exit(1);
}
const out = resolve('public', 'people');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(resolve(root, 'data'), out, { recursive: true });
// The Spiritcaller's outfits before woman_spirit4..7: kept in the people repo, not worn any more.
for (const f of ['woman_spirit', 'woman_spirit2', 'woman_spirit2L', 'woman_spirit2S', 'woman_spirit2O']) rmSync(resolve(out, f + '.json'), { force: true });
console.log(`people: copied ${readdirSync(out).length} files from ${root}\\data to public/people`);
// Step 11a: action clips made after a step's main clip file (`<who>_clips_<tag>.json`, e.g. 13c: shield-attack,
// ember-attack, truth-chant) are merged into `<who>_clips.json` (same bones; a clip already there is kept).
for (const who of ['man', 'woman']) {
  const main = resolve(out, `${who}_clips.json`);
  const file = JSON.parse(readFileSync(main, 'utf8'));
  const added = [];
  for (const f of readdirSync(out).filter((n) => n.startsWith(`${who}_clips_`) && n.endsWith('.json')).sort()) {
    const extra = JSON.parse(readFileSync(resolve(out, f), 'utf8'));
    if (JSON.stringify(extra.bones) !== JSON.stringify(file.bones)) throw new Error(`npm run people: ${f} has other bones than ${who}_clips.json`);
    for (const [k, c] of Object.entries(extra.clips)) if (!file.clips[k]) { file.clips[k] = c; added.push(k); }
    rmSync(resolve(out, f));
  }
  writeFileSync(main, JSON.stringify(file));
  if (added.length) console.log(`people: ${who}_clips.json + ${added.join(', ')}`);
}
// Step 106: the PNG pictures are kept as lossless WebP (about a third smaller to download, the same pixels: checked here,
// colour under see-through parts included). The code still names them .png (people.ts bitmap()).
const pngs = readdirSync(out).filter((n) => n.endsWith('.png'));
const pixels = (data) => sharp(data).toColourspace('srgb').ensureAlpha().raw().toBuffer();
let before = 0, after = 0;
const convert = async (n) => {
  const png = readFileSync(resolve(out, n));
  if ((await sharp(png).metadata()).depth !== 'uchar') throw new Error(`npm run people: ${n} has more than 8 bits a channel (WebP would lose some)`);
  const webp = await sharp(png).webp({ lossless: true, exact: true, effort: 4 }).toBuffer();
  if (!(await pixels(png)).equals(await pixels(webp))) throw new Error(`npm run people: ${n} changed as WebP`);
  writeFileSync(resolve(out, n.replace(/\.png$/, '.webp')), webp);
  rmSync(resolve(out, n));
  before += png.length;
  after += webp.length;
};
await Promise.all([0, 1, 2, 3].map(async () => { while (pngs.length) await convert(pngs.pop()); }));
console.log(`people: PNG ${(before / 1e6).toFixed(1)} MB -> lossless WebP ${(after / 1e6).toFixed(1)} MB`);
