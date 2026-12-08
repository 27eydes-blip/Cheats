import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 4317, strictPort: true },
  preview: { port: 4317, strictPort: true },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1600,
    rollupOptions: { output: { manualChunks: { phaser: ['phaser'] } } },
  },
});
