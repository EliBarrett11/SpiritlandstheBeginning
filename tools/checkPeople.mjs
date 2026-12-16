// Licence check: no MetaHuman asset may be a tracked file in this public repo.
import { execSync } from 'node:child_process';
import { statSync } from 'node:fs';

const files = execSync('git ls-files -z', { encoding: 'utf8' }).split('\0').filter(Boolean);
const byName = [
  /_body\.b64\.txt$/i, /_head_[^/]*\.jpg$/i, /(^|\/)Hair_[^/]*$/, /(^|\/)(Beard|Eyebrows)_[^/]*$/,
  /(^|\/)(man|woman)_clips\.json$/i, /(^|\/)(man|woman)_(outfit|shield\d?|ember|truth|shade|spirit)(_lo)?\.json$/i,
  /(^|\/)(man|woman)_(body|eye|teeth|lash)[^/]*\.(jpg|png)$/i, /(^|\/)u[3-7]b?s?_[^/]*\.(png|jpg)$/i,
  // Step 13b: the Shade's and the Spiritcaller's own files (skins, outfits).
  /(^|\/)(man|woman)_[^/]*(shade|spirit)[^/]*\.(json|jpg|png|txt)$/i,
];
const bad = [];
for (const f of files) {
  if (f.startsWith('public/people/')) { bad.push(`${f} (under public/people)`); continue; }
  if (byName.some((r) => r.test(f))) { bad.push(`${f} (MetaHuman asset name)`); continue; }
}
for (const f of files) {
  if (!f.startsWith('public/')) continue;
  try { if (statSync(f).size > 1024 * 1024 && f.includes('people')) bad.push(`${f} (over 1 MB)`); } catch { /* deleted */ }
}
if (bad.length) {
  console.error('check:people FAILED: MetaHuman assets are tracked in this public repo:\n  ' + bad.join('\n  '));
  process.exit(1);
}
console.log(`check:people: ${files.length} tracked files, no MetaHuman assets`);
