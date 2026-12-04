import { describe, expect, it } from 'vitest';
import { parseCount, parseWon } from './format';

describe('숫자 입력', () => {
  it('공급가는 1원 이상, 쉼표 · 원 허용', () => {
    expect(parseWon('12,000원')).toBe(12000);
    expect(parseWon('0')).toBeNull();
    expect(parseWon('1.5')).toBeNull();
  });
  it('수량 · 참고가는 0 이상, 범위 밖은 거절', () => {
    expect(parseCount('0')).toBe(0);
    expect(parseCount('3 개')).toBe(3);
    expect(parseCount('-1')).toBeNull();
    expect(parseCount('2147483648')).toBeNull();
  });
});
