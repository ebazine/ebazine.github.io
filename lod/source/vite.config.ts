import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

export default defineConfig({
  base: './',
  plugins: [react()],
  // The version on every page comes from package.json alone.
  define: { __VERSION__: JSON.stringify(pkg.version) },
  build: { outDir: 'dist', assetsDir: 'assets', sourcemap: false, chunkSizeWarningLimit: 900, rollupOptions: { input: ['index.html', 'ai.html'],
    // GitHub Pages does not serve files whose name begins with an underscore.
    output: { chunkFileNames: c => `assets/${c.name.replace(/^_+/, '')}-[hash].js` } } },
  test: { globals: true, environment: 'node' },
});
