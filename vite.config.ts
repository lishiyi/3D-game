import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const THREE_SLIM_PATH = path.resolve(__dirname, 'src/scene/three-slim.ts');

function threeSlimAliasPlugin(): Plugin {
  return {
    name: 'three-slim-alias',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === 'three' && importer && !importer.includes('three-slim.ts') && !importer.includes('/node_modules/three/')) {
        return THREE_SLIM_PATH;
      }
      return null;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [threeSlimAliasPlugin(), react(), tailwindcss()],
  esbuild: {
    legalComments: 'none',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) {
            return 'three-core';
          }
          if (id.includes('/node_modules/@react-three/')) {
            return 'r3f';
          }
          return undefined;
        },
      },
    },
  },
});
