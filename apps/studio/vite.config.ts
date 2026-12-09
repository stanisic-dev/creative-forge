import { defineConfig } from 'vite';

// GitHub Pages serves the demo under /creative-forge/; override with BASE=/ for other hosts.
export default defineConfig({
  base: process.env.BASE ?? './',
  server: { fs: { allow: ['../..'] } },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 },
});
