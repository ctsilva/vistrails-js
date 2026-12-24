import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Use the sources of the packages, so that nothing has to be built first.
  resolve: { conditions: ['vistrails-source', 'browser', 'module', 'development|production'] },
  server: { host: '127.0.0.1', open: false },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'esnext',
    rolldownOptions: {
      input: [
        resolve('index.html'),
        resolve('tutorial/first-app.html'),
        resolve('tutorial/shapes.html'),
        resolve('tutorial/modules.html'),
        resolve('tutorial/maps.html'),
        resolve('examples/birds/index.html'),
        resolve('examples/tables/index.html'),
      ],
    },
  },
});
