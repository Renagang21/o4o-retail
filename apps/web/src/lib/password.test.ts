import { describe, expect, it } from 'vitest';
import {
  checkPasswordPolicy,
  isLoginEmailShapeValid,
  normalizeLoginEmail,
  passwordUtf8ByteLength,
} from './password';
import { readHashToken } from './oneTimeToken';
import { safeReturnPath } from '@/pages/LoginPage';

describe('비밀번호 규칙(o4o-약국 정본 사본)', () => {
  it('8자 이상 · 영문 · 숫자 · 특수기호', () => {
    expect(checkPasswordPolicy('abcd123!')).toEqual([]);
    expect(checkPasswordPolicy('abc12!')).toContain('too_short');
    expect(checkPasswordPolicy('abcdefgh!')).toContain('no_digit');
    expect(checkPasswordPolicy('12345678!')).toContain('no_letter');
    expect(checkPasswordPolicy('abcdef1가')).toContain('no_symbol');
  });

  it('72바이트 상한(한글 3바이트)', () => {
    expect(passwordUtf8ByteLength('가')).toBe(3);
    expect(checkPasswordPolicy(`a1!${'가'.repeat(24)}`)).toContain('too_long');
    expect(checkPasswordPolicy(`a1!${'가'.repeat(23)}`)).not.toContain('too_long');
  });

  it('이메일 정규화 · 형태', () => {
    expect(normalizeLoginEmail('  Me@Example.COM ')).toBe('me@example.com');
    expect(isLoginEmailShapeValid('me@example.com')).toBe(true);
    expect(isLoginEmailShapeValid('me@example')).toBe(false);
    expect(isLoginEmailShapeValid('a@b@c.com')).toBe(false);
  });
});

describe('메일 링크 토큰 · 돌아갈 경로', () => {
  it('fragment 의 token 만 읽는다', () => {
    expect(readHashToken('#token=abc')).toBe('abc');
    expect(readHashToken('')).toBeNull();
  });

  it('사이트 안 경로만 돌아간다', () => {
    expect(safeReturnPath('/account')).toBe('/account');
    expect(safeReturnPath('//evil.example')).toBe('/account');
    expect(safeReturnPath('/\\evil.example')).toBe('/account');
    expect(safeReturnPath('https://evil.example')).toBe('/account');
    expect(safeReturnPath(null)).toBe('/account');
  });
});
