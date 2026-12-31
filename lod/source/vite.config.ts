import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', assetsDir: 'assets', sourcemap: false, chunkSizeWarningLimit: 900, rollupOptions: { input: ['index.html', 'ai.html'] } },
  test: { globals: true, environment: 'node' },
});
