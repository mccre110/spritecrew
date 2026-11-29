import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The landing page on GitHub Pages. Images and the demo video stay in docs/ (served as-is at img/…), so
// refreshing a screenshot is just replacing a file there; the page itself is built from src/.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  publicDir: fileURLToPath(new URL('../docs', import.meta.url)),
});
