import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/SpiritlandstheBeginning/',
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  preview: { port: 4173, strictPort: true },
  test: { include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 60000 },
});
