import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const srcDir = fileURLToPath(new URL('./src', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // 개발 서버에서는 /api 요청을 O4O API로 넘겨 브라우저 CORS를 피한다.
  const apiTarget = env.O4O_API_PROXY_TARGET || 'https://api.neture.co.kr';
  return {
    plugins: [react()],
    resolve: { alias: { '@': srcDir } },
    server: {
      port: 5180,
      host: true,
      proxy: {
        '/api': { target: apiTarget, changeOrigin: true, secure: true },
        '/health': { target: apiTarget, changeOrigin: true, secure: true },
      },
    },
    preview: { port: 5180 },
  };
});
