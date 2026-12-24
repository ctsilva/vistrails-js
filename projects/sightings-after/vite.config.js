import { defineConfig } from 'vite';

export default defineConfig({
  // The finished app can be in any folder of a web server.
  base: './',
  // `main.js` waits for the app at its top level.
  build: { target: 'esnext' },
});
