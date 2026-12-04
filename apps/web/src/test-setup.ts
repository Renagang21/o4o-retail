import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// vitest globals 를 켜지 않아 testing-library 자동 정리가 돌지 않는다 — 테스트마다 화면을 비운다.
afterEach(() => cleanup());
