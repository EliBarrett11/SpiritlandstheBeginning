import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

/** The commit being built (short hash), shown in the site's version label; 'dev' outside git. */
function commit(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  base: '/SpiritlandstheBeginning/',
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  // Step 44: the terrain workers load their chunk builder after setting the planet's size (a dynamic import): ES workers.
  worker: { format: 'es' },
  preview: { port: 4173, strictPort: true },
  define: {
    __BUILD_COMMIT__: JSON.stringify(commit()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  test: { include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 60000 },
});
