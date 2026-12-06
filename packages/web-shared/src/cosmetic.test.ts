import { describe, expect, it } from 'vitest';
import { cosmeticRows } from './cosmetic';

describe('cosmeticRows', () => {
  it('값을 표시 이름으로 바꾸고 빈 칸은 null', () => {
    const rows = Object.fromEntries(
      cosmeticRows({ skinTypes: ['dry', 'unknown'], functionalTypes: [], shelfLifeMonths: 24 }),
    );
    expect(rows['피부 타입']).toBe('건성 · unknown');
    expect(rows['기능성']).toBeNull();
    expect(rows['사용 기한(제조 후)']).toBe('24개월');
    expect(rows['개봉 후 사용 기간']).toBeNull();
    expect(rows['전성분']).toBeNull();
  });
});
