import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 개발 중에는 /api 를 API 서버로 넘겨 같은 출처 쿠키를 쓴다.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: false },
      // 공개 페이지(QR·화면·홈페이지)도 API 가 낸다
      '/pub': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: false },
    },
  },
});
