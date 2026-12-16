import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { brandIndexHtml } from '../src/http/static.js';

/** 서비스별 브랜드: retailtok 은 서버가 index.html 의 아이콘·제목·공유 정보를 retailtok 것으로 바꿔 낸다 */
describe('brandIndexHtml', () => {
  const html = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8');

  it('O4O Retail 은 그대로 낸다', () => {
    expect(brandIndexHtml(html, 'o4o-retail', 'https://o4o-retail.co.kr')).toBe(html);
  });

  it('retailtok 은 아이콘·매니페스트·공유 이미지·제목이 모두 retailtok 것이다', () => {
    const out = brandIndexHtml(html, 'retailtok', 'https://retailtok.co.kr/');
    expect(out).not.toContain('/brand/v1/');
    expect(out).not.toContain('O4O Retail');
    expect(out).toContain('<title>retailtok</title>');
    expect(out).toContain('href="/brand/retailtok/v1/favicon.ico"');
    expect(out).toContain('href="/brand/retailtok/v1/site.webmanifest"');
    expect(out).toContain('content="https://retailtok.co.kr/brand/retailtok/v1/og-image.png"');
    expect(out).toContain('<meta property="og:site_name" content="retailtok"');
    // 바꾸는 아이콘 파일이 실제로 있다
    for (const m of out.matchAll(/\/brand\/retailtok\/v1\/[\w.-]+/g)) {
      expect(() => readFileSync(new URL(`../../web/public${m[0]}`, import.meta.url)), m[0]).not.toThrow();
    }
  });
});
