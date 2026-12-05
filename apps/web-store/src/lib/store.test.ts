import { describe, expect, it } from 'vitest';
import {
  documentProblem,
  formatBusinessNumber,
  normalizeBusinessNumber,
  safeImageUrl,
} from './store';
import { htmlParagraphs } from './text';

describe('사업자등록번호', () => {
  it('공백 · 하이픈을 빼고 10자리만 받는다', () => {
    expect(normalizeBusinessNumber(' 123-45-67890 ')).toBe('1234567890');
    expect(normalizeBusinessNumber('12345678')).toBeNull();
    expect(normalizeBusinessNumber('12345678ab')).toBeNull();
    expect(formatBusinessNumber('1234567890')).toBe('123-45-67890');
  });
});

describe('사업자등록증 파일', () => {
  it('PDF · PNG · JPEG, 8MB 까지', () => {
    expect(documentProblem(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toBeNull();
    expect(documentProblem(new File(['x'], 'a.gif', { type: 'image/gif' }))).not.toBeNull();
    const big = new File([new Uint8Array(8_000_001)], 'a.png', { type: 'image/png' });
    expect(documentProblem(big)).toBe('파일은 8MB 까지 올릴 수 있습니다.');
  });
});

describe('설명 HTML → 문단', () => {
  it('문단 · 목록만 살리고 태그는 글로 넣지 않는다', () => {
    expect(
      htmlParagraphs('<p>가<br>나</p><ul><li>하나</li><li>둘</li></ul><p><b>굵게</b></p>'),
    ).toEqual(['가\n나', '· 하나', '· 둘', '굵게']);
    expect(htmlParagraphs(null)).toEqual([]);
  });
});

describe('상품 사진 주소', () => {
  it('https 주소만 쓴다', () => {
    expect(safeImageUrl('https://cdn.example.com/a.jpg')).toBe('https://cdn.example.com/a.jpg');
    expect(safeImageUrl('http://cdn.example.com/a.jpg')).toBeNull();
    expect(safeImageUrl('javascript:alert(1)')).toBeNull();
    expect(safeImageUrl('/a.jpg')).toBeNull();
    expect(safeImageUrl(undefined)).toBeNull();
  });
});
