import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectRoutes, renderApiReference, renderErd } from '../src/reference.js';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const doc = (n: string) => readFileSync(fileURLToPath(new URL(`../../../docs/reference/${n}`, import.meta.url)), 'utf8');

describe('코드에서 만든 참고 문서', () => {
  it('API 목록·ERD 가 코드와 같다(다르면 pnpm --filter @o4o-retail/api docs:reference)', () => {
    expect(doc('API-ROUTES.md')).toBe(renderApiReference(src));
    expect(doc('ERD.md')).toBe(renderErd());
  });

  it('사업체·운영자 주소는 모두 권한 확인을 거친다', () => {
    const loose = collectRoutes(src).filter((r) => (r.path.startsWith('/api/org/') || r.path.startsWith('/api/admin/')) && !r.access.startsWith('사업체 권한') && r.access !== '플랫폼 운영자');
    expect(loose.map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });
});
