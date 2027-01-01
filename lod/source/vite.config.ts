import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', assetsDir: 'assets', sourcemap: false, chunkSizeWarningLimit: 900, rollupOptions: { input: ['index.html', 'ai.html'],
    // GitHub Pages does not serve files whose name begins with an underscore.
    output: { chunkFileNames: c => `assets/${c.name.replace(/^_+/, '')}-[hash].js` } } },
  test: { globals: true, environment: 'node' },
});
