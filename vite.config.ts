import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client',
  publicDir: false,
  build: { outDir: '../../dist/public', emptyOutDir: true, chunkSizeWarningLimit: 1000 },
  server: { proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
});
