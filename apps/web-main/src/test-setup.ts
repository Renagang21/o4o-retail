import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// vitest globals 를 켜지 않아 testing-library 자동 정리가 돌지 않는다 — 테스트마다 화면을 비운다.
afterEach(() => cleanup());

// 바닥글은 사이트 정보를 서버에서 읽는다 — 화면 테스트에서는 비워 둔다(바닥글 테스트는 vi.unmock).
vi.mock('@o4o-retail/web-shared/SiteFooter', () => ({ SiteFooter: () => null }));
