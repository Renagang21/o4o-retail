/**
 * 사이트 운영 정보 — 사업자 법정정보 · 고객센터(바닥글 · 이용 안내).
 * 화장품 운영자 화면 「사이트 정보」에서 화장품 Admin 이 입력한다(저장소 · 배포 설정에 두지 않는다).
 * o4o-약국 `modules/service-legal` (대상 서비스에 `kcos-store` 포함)
 *   GET /api/v1/public/services/kcos-store/footer-legal   공개(로그인 없음) — 없으면 data:null
 *   GET /api/v1/admin/services/kcos-store/legal-profile   운영자(읽기)
 *   PUT /api/v1/admin/services/kcos-store/legal-profile   화장품 Admin(쓰기) — 빈 값은 null 로 저장
 */
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { SERVICE_KEY } from './auth';

/** 공개 응답 필드(값 없는 칸은 null). */
export interface LegalProfile {
  companyName: string | null;
  representativeName: string | null;
  businessRegistrationNumber: string | null;
  ecommerceRegistrationNumber: string | null;
  ecommerceRegistrationAgency: string | null;
  businessAddress: string | null;
  customerServicePhone: string | null;
  customerServiceEmail: string | null;
  privacyOfficerName: string | null;
  privacyOfficerEmail: string | null;
  privacyOfficerPhone: string | null;
  hostingProvider: string | null;
  businessInfoVerificationUrl: string | null;
  additionalLegalNotice: string | null;
}

export const LEGAL_PROFILE_FIELDS = [
  'companyName',
  'representativeName',
  'businessRegistrationNumber',
  'ecommerceRegistrationNumber',
  'ecommerceRegistrationAgency',
  'businessAddress',
  'customerServicePhone',
  'customerServiceEmail',
  'privacyOfficerName',
  'privacyOfficerEmail',
  'privacyOfficerPhone',
  'hostingProvider',
  'businessInfoVerificationUrl',
  'additionalLegalNotice',
] as const satisfies readonly (keyof LegalProfile)[];

export interface SiteContact {
  email: string | null;
  phone: string | null;
}

export interface SiteInfo {
  contact: SiteContact;
  /** 바닥글 사업자 정보 줄(표시 순서, 값 있는 것만) */
  businessLines: string[];
  /** 사업자 정보 확인 링크(https 만) */
  verificationUrl: string | null;
  notice: string | null;
}

export const EMPTY_SITE_INFO: SiteInfo = {
  contact: { email: null, phone: null },
  businessLines: [],
  verificationUrl: null,
  notice: null,
};

function text(value: unknown, max = 500): string | null {
  if (typeof value !== 'string') return null;
  const v = value.replace(/\s+/g, ' ').trim();
  return v ? v.slice(0, max) : null;
}

/** 메일 주소 꼴만(링크로 쓰므로). */
export function safeEmail(value: unknown): string | null {
  const v = text(value, 255);
  return v && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v) ? v : null;
}

/** 숫자 · 하이픈 · 괄호 · 공백 · + 만(전화 링크로 쓰므로). */
export function safePhone(value: unknown): string | null {
  const v = text(value, 50);
  return v && /^[0-9+\-() ]+$/.test(v) ? v : null;
}

function safeHttps(value: unknown): string | null {
  const v = text(value, 500);
  if (!v) return null;
  try {
    return new URL(v).protocol === 'https:' ? v : null;
  } catch {
    return null;
  }
}

export function toSiteInfo(profile: Partial<LegalProfile> | null | undefined): SiteInfo {
  if (!profile) return EMPTY_SITE_INFO;
  const p = profile;
  const mailOrder = text(p.ecommerceRegistrationNumber);
  const agency = text(p.ecommerceRegistrationAgency);
  const officer = text(p.privacyOfficerName);
  const officerContact = safeEmail(p.privacyOfficerEmail) ?? safePhone(p.privacyOfficerPhone);
  const lines = [
    text(p.companyName) && `상호 ${text(p.companyName)}`,
    text(p.representativeName) && `대표 ${text(p.representativeName)}`,
    text(p.businessRegistrationNumber) && `사업자등록번호 ${text(p.businessRegistrationNumber)}`,
    mailOrder && `통신판매업 신고 ${mailOrder}${agency ? `(${agency})` : ''}`,
    text(p.businessAddress) && `주소 ${text(p.businessAddress)}`,
    officer && `개인정보 보호책임자 ${officer}${officerContact ? ` · ${officerContact}` : ''}`,
    text(p.hostingProvider) && `호스팅 ${text(p.hostingProvider)}`,
  ].filter((line): line is string => Boolean(line));
  return {
    contact: { email: safeEmail(p.customerServiceEmail), phone: safePhone(p.customerServicePhone) },
    businessLines: lines,
    verificationUrl: safeHttps(p.businessInfoVerificationUrl),
    notice: text(p.additionalLegalNotice, 1000),
  };
}

export async function getFooterLegal(): Promise<LegalProfile | null> {
  const { data } = await api.get(`/api/v1/public/services/${SERVICE_KEY}/footer-legal`);
  return ((data as { data?: LegalProfile | null }).data ?? null) as LegalProfile | null;
}

export const SITE_INFO_QUERY_KEY = ['site', 'footer-legal'] as const;

/** 공개 사이트 정보 — 못 읽으면 빈 값(바닥글은 약관 링크만). */
export function useSiteInfo(): SiteInfo {
  const query = useQuery({
    queryKey: SITE_INFO_QUERY_KEY,
    queryFn: getFooterLegal,
    retry: false,
    staleTime: 10 * 60_000,
  });
  return query.data ? toSiteInfo(query.data) : EMPTY_SITE_INFO;
}

export function hasContact(info: SiteInfo): boolean {
  return Boolean(info.contact.email || info.contact.phone);
}

/** `tel:` 링크용 — 숫자와 + 만. */
export function telHref(value: string): string {
  return `tel:${value.replace(/[^0-9+]/g, '')}`;
}
