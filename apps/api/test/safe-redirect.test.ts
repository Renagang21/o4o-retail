import { describe, expect, it } from 'vitest';
import { safeRedirectTarget } from '@o4o-retail/shared';

/* 로그인·가입 뒤 돌아갈 주소(next) 검사. 웹 safeNext 가 이 함수를 쓴다 */
const single = { origin: 'https://retail.example' };
const spaces = {
  origin: 'https://retail.example',
  allowedOrigins: ['https://store.retail.example', 'https://supplier.retail.example', 'https://retail.example'],
};

describe('safeRedirectTarget: 받는 주소', () => {
  it.each([
    ['/', '/'],
    ['/my', '/my'],
    ['/my/ai', '/my/ai'],
    ['/?org=abc&item=pc', '/?org=abc&item=pc'],
    ['/my/start#ai', '/my/start#ai'],
    ['/a/../my', '/my'],
    ['/search?q=%ED%95%9C%EA%B8%80', '/search?q=%ED%95%9C%EA%B8%80'],
  ])('같은 사이트 경로 %s → %s', (raw, out) => {
    expect(safeRedirectTarget(raw, single)).toBe(out);
    expect(safeRedirectTarget(raw, spaces)).toBe(out);
  });

  it('공간 주소를 쓰면 허용한 공간의 절대 주소를 받는다', () => {
    expect(safeRedirectTarget('https://store.retail.example/?org=1', spaces)).toBe('https://store.retail.example/?org=1');
    expect(safeRedirectTarget('https://retail.example/my', spaces)).toBe('https://retail.example/my');
  });

  it('같은 출처 절대 주소는 받는다', () => {
    expect(safeRedirectTarget('https://retail.example/my', single)).toBe('https://retail.example/my');
  });
});

describe('safeRedirectTarget: 받지 않는 주소는 기본 경로로', () => {
  const bad = [
    null,
    undefined,
    '',
    'my',
    '//other.example',
    '//other.example/my',
    '/\\other.example',
    '\\\\other.example',
    '/\t/other.example',
    '/\n/other.example',
    '/\r/other.example',
    ' /my',
    '/my\u0000',
    '/my\u00a0',
    '/.//other.example',
    'https://other.example/',
    'https://store.retail.example.other.example/',
    'https://user@store.retail.example/',
    'http:other.example',
    'javascript:alert(1)',
    'data:text/html,x',
    `/${'a'.repeat(3000)}`,
  ];
  it.each(bad.map((b) => [JSON.stringify(b), b]))('%s', (_label, raw) => {
    expect(safeRedirectTarget(raw as string | null, single)).toBe('/');
    expect(safeRedirectTarget(raw as string | null, spaces)).toBe('/');
  });

  it('공간 주소를 쓰지 않으면 다른 출처 절대 주소는 받지 않는다', () => {
    expect(safeRedirectTarget('https://store.retail.example/', single)).toBe('/');
  });

  it('https 화면에서는 허용 목록에 있어도 http 공간 주소로 보내지 않는다', () => {
    const mixed = { ...spaces, allowedOrigins: [...spaces.allowedOrigins, 'http://store.retail.example'] };
    expect(safeRedirectTarget('http://store.retail.example/x', mixed)).toBe('/');
    expect(safeRedirectTarget('https://store.retail.example/x', mixed)).toBe('https://store.retail.example/x');
    // 개발용 http 화면에서는 허용한 http 공간 주소를 받는다
    expect(safeRedirectTarget('http://localhost:5174/x', { origin: 'http://localhost:5173', allowedOrigins: ['http://localhost:5174'] })).toBe('http://localhost:5174/x');
  });

  it('기본 경로를 따로 줄 수 있다', () => {
    expect(safeRedirectTarget('//other.example', single, '/my')).toBe('/my');
    expect(safeRedirectTarget(null, single, '/my')).toBe('/my');
  });

  it('결과는 항상 슬래시 하나로 시작하거나 허용한 출처다', () => {
    const inputs = ['/%2F/other.example/..', '/%2f%2fother.example', '/%5Cother.example', '/./', '/..//x', '/%2e%2e//x', '/a/..//b', '/;//x', '/?//x', '/#//x'];
    for (const raw of inputs) {
      const out = safeRedirectTarget(raw, single);
      expect(out.startsWith('/') && !out.startsWith('//'), `${raw} → ${out}`).toBe(true);
      expect(new URL(out, single.origin).origin).toBe(single.origin);
    }
  });
});
