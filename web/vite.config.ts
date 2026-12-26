import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Not the default "assets": browsers may hold a year-long cached 404 for files there, from when
  // vercel.json marked that folder immutable. Do not add such a rule back: Vercel applies it to 404s
  // too, and a page opened while a deploy goes live can hit one and then stay blank.
  build: { assetsDir: 'static' },
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
