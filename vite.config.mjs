import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Use the sources of the packages, so that nothing has to be built first.
  resolve: { conditions: ['vistrails-source', 'browser', 'module', 'development|production'] },
  // Not the usual port, where the server of another project can be. Vite takes the next one if this is in use.
  server: { host: 'localhost', port: 5190, open: false },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'esnext',
    rolldownOptions: {
      input: [
        resolve('index.html'),
        resolve('tutorial/javascript.html'),
        resolve('tutorial/first-app.html'),
        resolve('tutorial/existing-app.html'),
        resolve('tutorial/shapes.html'),
        resolve('tutorial/modules.html'),
        resolve('tutorial/maps.html'),
        resolve('examples/birds/index.html'),
        resolve('examples/tables/index.html'),
        resolve('examples/shapes/index.html'),
      ],
    },
  },
});
