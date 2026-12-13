import { defineConfig } from 'vite';

// Relative base so the same build runs on Vercel, an itch.io upload or straight from a USB stick at the booth.
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
});
