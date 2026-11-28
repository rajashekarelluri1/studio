import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// SINGLE=1 builds one self-contained HTML file (used for the hosted artifact).
export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/studio/' : '/',
  plugins: [react(), ...(process.env.SINGLE ? [viteSingleFile()] : [])],
  worker: { format: 'es' },
  build: { target: 'es2020', chunkSizeWarningLimit: 2000 },
});
