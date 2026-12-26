import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import {createRequire} from 'module';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

/**
 * Serves the text reader (Tesseract) from our own address. Left alone it is
 * fetched from a public CDN when a page is read, and whoever controls that
 * code could act as the person whose shop is connected.
 */
const require = createRequire(import.meta.url);
const OCR_DIR = `ocr/${require('tesseract.js/package.json').version}`;
function ownTextReader(): Plugin {
  const core = path.dirname(createRequire(require.resolve('tesseract.js')).resolve('tesseract.js-core/package.json'));
  const files = new Map([
    ['worker.min.js', path.join(path.dirname(require.resolve('tesseract.js/package.json')), 'dist/worker.min.js')],
    ...['', '-simd', '-relaxedsimd'].map((kind): [string, string] => {
      const name = `tesseract-core${kind}-lstm.wasm.js`;
      return [name, path.join(core, name)];
    }),
  ]);
  return {
    name: 'own-text-reader',
    configureServer(server) {
      server.middlewares.use(`/${OCR_DIR}`, (req, res, next) => {
        const file = files.get((req.url ?? '').slice(1).split('?')[0]);
        if (!file) return next();
        res.setHeader('Content-Type', 'text/javascript');
        fs.createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [name, file] of files) this.emitFile({type: 'asset', fileName: `${OCR_DIR}/${name}`, source: fs.readFileSync(file)});
    },
  };
}

export default defineConfig(() => {
  return {
    define: {__OCR_PATH__: JSON.stringify(`/${OCR_DIR}`)},
    plugins: [
      ownTextReader(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'OptiTable — Local OCR & Table Extraction',
          short_name: 'OptiTable',
          description:
            'Privacy-first client-side OCR and table extraction Progressive Web App with offline support.',
          theme_color: '#0F172A',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,wasm}'],
          // 12 MB, of which a device needs a third: kept when first used.
          globIgnores: ['ocr/**'],
          runtimeCaching: [
            {
              urlPattern: ({url, sameOrigin}) => sameOrigin && url.pathname.startsWith('/ocr/'),
              handler: 'CacheFirst',
              options: {cacheName: 'text-reader', expiration: {maxEntries: 8}},
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/npm\/@tesseract\.js-data\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'tesseract-assets-cache',
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
