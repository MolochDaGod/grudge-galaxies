import { defineConfig } from 'vite';

// Relative base so the same build runs on the claude.ai artifact, GitHub Pages (/grudge-galaxies/) and Cloudflare Pages.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    // function form: Vite 8 (rolldown) rejects the object form of manualChunks; this works on Vite 6 too
    rollupOptions: { output: { manualChunks: (id: string) => (/[\\/]node_modules[\\/]three[\\/]/.test(id) ? 'three' : undefined) } },
  },
  worker: { format: 'es' }, // the navmesh worker (src/nav/worker.ts) is an ES module
  server: { port: 5173 },
});
