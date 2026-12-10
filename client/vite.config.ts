import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  // VITE_OUT / VITE_KEEP_OUT let the Hostinger build write beside the PHP files without deleting them.
  build: { outDir: process.env.VITE_OUT || 'dist', emptyOutDir: process.env.VITE_KEEP_OUT !== '1' },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/socket.io': { target: 'http://localhost:4000', ws: true },
    },
  },
});
