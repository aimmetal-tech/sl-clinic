import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('..', import.meta.url));
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '');
  const cert = env.DEV_HTTPS_CERT;
  const key = env.DEV_HTTPS_KEY;
  if (Boolean(cert) !== Boolean(key))
    throw new Error('DEV_HTTPS_CERT 与 DEV_HTTPS_KEY 必须同时设置');
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      https:
        cert && key
          ? { cert: readFileSync(resolve(root, cert)), key: readFileSync(resolve(root, key)) }
          : undefined,
      proxy: { '/api': { target: env.API_PROXY_TARGET || 'http://127.0.0.1:8000', ws: true } },
    },
    test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  };
});
