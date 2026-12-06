import path from 'node:path';
import { defineConfig } from 'vitest/config';

const root = path.resolve(import.meta.dirname, '../..');

export default defineConfig({
  root,
  resolve: { alias: { '@': path.join(root, 'src') } },
  define: {
    __APP_VERSION__: JSON.stringify('e2ee-load'),
    __APP_COMMIT__: JSON.stringify('e2ee-load'),
    __CRYPTO_WASM_INTEGRITY__: JSON.stringify(''),
    __CRYPTO_WASM_URL__: JSON.stringify(''),
  },
  test: {
    environment: 'jsdom',
    include: ['scripts/e2ee-load/*.load.ts'],
    testTimeout: 30 * 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
