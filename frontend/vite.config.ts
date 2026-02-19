import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolveConfig } from './vite.resolve';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiBase = env.VITE_API_BASE_URL || '/api';
  const proxyTarget = env.VITE_DEV_API_PROXY_TARGET || 'http://127.0.0.1:8000';
  return {
    plugins: [react()],
    define: {
      __API_BASE__: JSON.stringify(apiBase),
    },
    resolve: resolveConfig,
    server: {
      port: Number(env.VITE_DEV_SERVER_PORT || 5173),
      host: true,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    build: {
      target: 'esnext',
      sourcemap: true,
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './tests/setup.ts',
      css: true,
      exclude: ['**/node_modules/**', '**/dist/**', '**/._*'],
    },
  };
});
