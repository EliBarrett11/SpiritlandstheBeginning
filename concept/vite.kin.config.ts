import { defineConfig } from 'vite';
export default defineConfig({
  root: 'concept/kin',
  base: './',
  publicDir: '/home/user/concept/public',
  build: { outDir: '/home/user/concept/dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 4000 },
});
