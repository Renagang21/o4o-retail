import { describe, expect, it } from 'vitest';
import { accountCenterUrl } from './leave';

describe('계정 센터 주소', () => {
  it('메일 링크의 쿼리 · fragment 토큰을 그대로 붙인다', () => {
    expect(accountCenterUrl('/reset-password', '?a=1', '#token=t1')).toBe(
      'https://neture.co.kr/reset-password?a=1#token=t1',
    );
  });
});
