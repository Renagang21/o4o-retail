import { describe, expect, it } from 'vitest';
import { EMPTY_SITE_INFO, hasContact, telHref, toSiteInfo } from './siteInfo';

describe('toSiteInfo', () => {
  it('정보가 없으면 빈 값 — 화면은 그 줄을 숨긴다', () => {
    expect(toSiteInfo(null)).toEqual(EMPTY_SITE_INFO);
    expect(hasContact(toSiteInfo({}))).toBe(false);
  });

  it('값 있는 칸만 순서대로 줄을 만든다', () => {
    const info = toSiteInfo({
      companyName: ' 예시 상호 ',
      businessRegistrationNumber: '000-00-00000',
      ecommerceRegistrationNumber: '제0000-서울-0000호',
      ecommerceRegistrationAgency: '예시구청',
      customerServiceEmail: 'help@example.com',
      customerServicePhone: '02-000-0000',
      businessInfoVerificationUrl: 'https://example.com/biz',
    });
    expect(info.businessLines).toEqual([
      '상호 예시 상호',
      '사업자등록번호 000-00-00000',
      '통신판매업 신고 제0000-서울-0000호(예시구청)',
    ]);
    expect(info.contact).toEqual({ email: 'help@example.com', phone: '02-000-0000' });
    expect(info.verificationUrl).toBe('https://example.com/biz');
  });

  it('꼴이 맞지 않는 메일 · 전화 · 링크는 버린다', () => {
    const info = toSiteInfo({
      customerServiceEmail: 'javascript:alert(1)',
      customerServicePhone: 'call me',
      businessInfoVerificationUrl: 'javascript:alert(1)',
    });
    expect(info.contact).toEqual({ email: null, phone: null });
    expect(info.verificationUrl).toBeNull();
  });

  it('전화 링크는 숫자와 + 만', () => {
    expect(telHref('+82 (2) 000-0000')).toBe('tel:+8220000000');
  });
});
