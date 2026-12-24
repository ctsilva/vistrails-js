import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'examples',
  base: './',
  // Use the sources of the packages, so that nothing has to be built first.
  resolve: { conditions: ['vistrails-source', 'browser', 'module', 'development|production'] },
  server: { host: '127.0.0.1', open: false },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'esnext',
    rolldownOptions: { input: [resolve('examples/birds/index.html')] },
  },
});
