import { describe, expect, it } from 'vitest';
import { hasBusiness, hasContact, readSiteInfo, telHref } from './siteInfo';

describe('readSiteInfo', () => {
  it('값이 없으면 모두 null — 화면은 그 줄을 숨긴다', () => {
    const info = readSiteInfo({});
    expect(info.contact).toEqual({ email: null, phone: null, hours: null });
    expect(hasContact(info)).toBe(false);
    expect(hasBusiness(info)).toBe(false);
  });

  it('공백을 정리하고 꼴이 맞지 않는 메일 · 전화는 버린다', () => {
    const info = readSiteInfo({
      VITE_CONTACT_EMAIL: '  help@example.com ',
      VITE_CONTACT_PHONE: '02-000-0000',
      VITE_CONTACT_HOURS: ' 평일   10시~17시 ',
      VITE_BIZ_NAME: '예시 상호',
    });
    expect(info.contact).toEqual({
      email: 'help@example.com',
      phone: '02-000-0000',
      hours: '평일 10시~17시',
    });
    expect(info.business.name).toBe('예시 상호');
    expect(hasContact(info)).toBe(true);
    expect(hasBusiness(info)).toBe(true);

    const bad = readSiteInfo({
      VITE_CONTACT_EMAIL: 'javascript:alert(1)',
      VITE_CONTACT_PHONE: 'call me',
    });
    expect(bad.contact.email).toBeNull();
    expect(bad.contact.phone).toBeNull();
  });

  it('전화 링크는 숫자와 + 만', () => {
    expect(telHref('+82 (2) 000-0000')).toBe('tel:+8220000000');
  });
});
