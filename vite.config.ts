import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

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

function resolveAppVersion(): { version: string; builtAt: string } {
  const builtAt = new Date().toISOString();
  const sha = process.env.GITHUB_SHA?.trim().slice(0, 7);
  const version = sha && sha.length > 0
    ? sha
    : builtAt.replace(/[-:T.Z]/g, '').slice(0, 14);
  return { version, builtAt };
}

function appVersionManifestPlugin(version: string, builtAt: string): Plugin {
  return {
    name: 'app-version-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify({ version, builtAt }, null, 2)}\n`,
      });
    },
  };
}

const { version: APP_VERSION, builtAt: APP_BUILT_AT } = resolveAppVersion();

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    threeSlimAliasPlugin(),
    appVersionManifestPlugin(APP_VERSION, APP_BUILT_AT),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      manifest: false,
      workbox: {
        cacheId: 'helio-terrarium',
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        globIgnores: ['**/version.json'],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            urlPattern: /\/version\.json(?:\?.*)?$/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/audio\/[^/?#]+\.m4a(?:\?.*)?$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'helio-terrarium-audio',
              expiration: {
                maxEntries: 6,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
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
