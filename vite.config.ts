import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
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
      console.log(`site: ${(left / 1e6).toFixed(0)} MB (GitHub Pages takes 1000), left out ${(gone / 1e6).toFixed(0)} MB nothing uses`);
    },
  };
}

export default defineConfig({
  plugins: [fileMarks(), leaveOut()],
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
