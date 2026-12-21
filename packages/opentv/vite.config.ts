import { resolve } from 'node:path';
import { esmExternalRequirePlugin } from 'rolldown/plugins';
import { defineConfig, normalizePath } from 'vite';

const peers = [/^react(?:-dom|-router)?(?:\/|$)/, /^@opendesignai\/(?:shell-sdk|contracts)(?:\/|$)/];
const storeReact = (id: string, importer?: string) =>
  id === 'react' && !!importer && normalizePath(importer).includes('/use-sync-external-store/cjs/');

export default defineConfig({
  base: './',
  publicDir: false,
  define: { __OPENTV_MOUNTED__: 'true', 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: {
    alias: {
      // Library mode bundles static CSS into the entry. Keep settings in its lazy chunk.
      '@/components/settings/settingsStyles': resolve(import.meta.dirname, '../../web/src/components/settings/settings-center.css') + '?inline',
      '@shared': resolve(import.meta.dirname, '../../shared'),
      '@': resolve(import.meta.dirname, '../../web/src'),
    },
  },
  plugins: [
    {
      name: 'opentv:store-react-peer',
      enforce: 'pre',
      resolveId(id, importer) {
        if (storeReact(id, importer)) return resolve(import.meta.dirname, 'build/react-peer.js');
      },
    },
    esmExternalRequirePlugin({ external: peers }),
  ],
  build: {
    // Keep lazy import specifiers as string literals for the remote module checker.
    minify: 'terser',
    terserOptions: { maxWorkers: 4, compress: { passes: 2 } },
    lib: { entry: 'src/App.tsx', formats: ['es'], fileName: 'App', cssFileName: 'opentv' },
    rolldownOptions: {
      output: { assetFileNames: '[name]-[hash][extname]' },
      external: (id, importer) => peers.some((peer) => peer.test(id)) && !storeReact(id, importer),
    },
  },
});
