import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { gunzipSync, gzip } from 'node:zlib';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { inHalves, isPacked, piecesOf } from './src/render/packed.ts';
import { leftOut } from './tools/leftOut.mjs';
import { rulesId } from './tools/rulesId.mjs';

/** The commit being built (short hash), shown in the site's version label; 'dev' outside git. */
function commit(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

/** Step 106: `virtual:file-marks`: the match's files with their content's mark (src/render/keep.ts keeps files by it).
 *  Empty on the dev server and in tests, where files are not kept. */
function fileMarks(): Plugin {
  const id = 'virtual:file-marks';
  let build = false;
  return {
    name: 'file-marks',
    configResolved(c) { build = c.command === 'build'; },
    resolveId(s) { return s === id ? `\0${id}` : null; },
    load(s) {
      if (s !== `\0${id}`) return null;
      const marks: Record<string, string> = {};
      for (const dir of build ? ['people', 'textures', 'units'] : []) {
        if (!existsSync(`public/${dir}`)) continue;
        for (const f of readdirSync(`public/${dir}`, { recursive: true, withFileTypes: true })) {
          if (!f.isFile()) continue;
          const path = `${f.parentPath}/${f.name}`.replaceAll('\\', '/');
          marks[path.replace(/^public\//, '')] = createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 12);
        }
      }
      return `export default ${JSON.stringify(marks)}`;
    },
  };
}

/** Step 147: takes the art nothing uses (tools/leftOut.mjs) out of the built site and says how big the site is. */
function leaveOut(): Plugin {
  return {
    name: 'leave-out',
    apply: 'build',
    closeBundle() {
      if (!existsSync('dist')) return;
      const listed = readFileSync('src/render/matchFiles.json', 'utf8');
      let gone = 0, left = 0;
      for (const f of readdirSync('dist', { recursive: true, withFileTypes: true })) {
        if (!f.isFile()) continue;
        const full = `${f.parentPath}/${f.name}`.replaceAll('\\', '/'), path = full.replace(/^dist\//, ''), size = statSync(full).size;
        if (!leftOut(path)) { left += size; continue; }
        if (listed.includes(`"${path}"`)) throw new Error(`tools/leftOut.mjs leaves out ${path}, but a match loads it`);
        rmSync(full);
        gone += size;
      }
      console.log(`site: ${(left / 1e6).toFixed(0)} MB before packing, left out ${(gone / 1e6).toFixed(0)} MB nothing uses`);
    },
  };
}

/** Step 249: where a file in halves is cut: at its second level of detail, which is where Lowest starts reading. */
function cutOf(path: string): number {
  const [, set, key] = /^textures\/(\w+)-(\w+)\./.exec(path)!;
  const at = JSON.parse(readFileSync(`public/textures/${set}.json`, 'utf8')).files[key].levels[1].offset as number;
  if (!(at > 0)) throw new Error(`${path}: no second level of detail to cut at`);
  return at;
}

/** Step 249: packs the big data files of the built site (src/render/packed.ts); each is unpacked again here and compared. */
function pack(): Plugin {
  return {
    name: 'pack',
    apply: 'build',
    closeBundle: {
      order: 'post', // after leaveOut
      sequential: true,
      async handler() {
        if (!existsSync('dist')) return;
        const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
          .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/^dist\//, ''));
        const todo = files.filter(isPacked);
        let site = 0, before = 0, after = 0;
        for (const f of files) if (!isPacked(f)) site += statSync(`dist/${f}`).size;
        await Promise.all([0, 1, 2, 3].map(async () => {
          for (let path = todo.pop(); path; path = todo.pop()) {
            const data = readFileSync(`dist/${path}`), cut = inHalves(path) ? cutOf(path) : 0;
            const parts = cut ? [data.subarray(0, cut), data.subarray(cut)] : [data];
            const packed = await Promise.all(parts.map((p) => promisify(gzip)(p, { level: 9 })));
            piecesOf(path).forEach((name, k) => {
              if (!gunzipSync(packed[k]).equals(parts[k])) throw new Error(`${path} changed when packed`);
              writeFileSync(`dist/${name}`, packed[k]);
              after += packed[k].length;
            });
            rmSync(`dist/${path}`);
            before += data.length;
          }
        }));
        console.log(`packed ${(before / 1e6).toFixed(0)} MB into ${(after / 1e6).toFixed(0)}: site ${((site + after) / 1e6).toFixed(0)} MB (GitHub Pages takes 1000)`);
      },
    },
  };
}

export default defineConfig({
  plugins: [fileMarks(), leaveOut(), pack()],
  base: '/SpiritlandstheBeginning/',
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  // Step 44: the terrain workers load their chunk builder after setting the planet's size (a dynamic import): ES workers.
  worker: { format: 'es' },
  preview: { port: 4173, strictPort: true },
  define: {
    __BUILD_COMMIT__: JSON.stringify(commit()),
    __RULES_ID__: JSON.stringify(rulesId()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  test: { include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 60000 },
});
