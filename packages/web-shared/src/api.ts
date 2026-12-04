import axios from 'axios';

// O4O API 호출은 이 클라이언트 하나로 모은다. 주소는 환경 변수 한 곳에서만 읽는다.
// 운영: VITE_API_BASE_URL=https://api.k-cosmetics.site (같은 사이트라 로그인 쿠키가 1st-party 로 붙는다).
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '',
  withCredentials: true,
  timeout: 10_000,
});
