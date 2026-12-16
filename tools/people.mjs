// Copies the private MetaHuman people data into public/people/ (never committed: see .gitignore and tools/checkPeople.mjs).
// Source: PEOPLE_SRC, else ./people-src (CI checkout), else ../SpiritlandsPeople (local clone).
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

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
console.log(`people: copied ${readdirSync(out).length} files from ${root}\\data to public/people`);
