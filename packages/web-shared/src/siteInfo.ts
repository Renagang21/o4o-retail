/**
 * 사이트 운영 정보 — 문의 창구 · 사업자 정보(STAGE-5 결정 3 · 4).
 * 저장소가 공개라 값은 커밋하지 않는다. 배포 때 GitHub 저장소 변수(`vars.KCOS_*`)가
 * 빌드 값(`VITE_*`)으로 들어온다(deploy.yml → Dockerfile ARG). 값이 없으면 그 줄은 숨긴다.
 */

type Env = Readonly<Record<string, string | boolean | undefined>>;

export interface SiteContact {
  email: string | null;
  phone: string | null;
  hours: string | null;
}

export interface SiteBusiness {
  /** 상호 */
  name: string | null;
  /** 대표자 */
  owner: string | null;
  /** 사업자등록번호 */
  registrationNo: string | null;
  /** 통신판매업 신고번호 */
  mailOrderNo: string | null;
  address: string | null;
}

export interface SiteInfo {
  contact: SiteContact;
  business: SiteBusiness;
}

function text(env: Env, key: string, max = 200): string | null {
  const raw = env[key];
  if (typeof raw !== 'string') return null;
  const value = raw.replace(/\s+/g, ' ').trim();
  return value ? value.slice(0, max) : null;
}

/** 메일 주소 꼴만 받는다(링크로 쓰므로). */
function email(env: Env, key: string): string | null {
  const value = text(env, key, 120);
  return value && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value) ? value : null;
}

/** 숫자 · 하이픈 · 괄호 · 공백 · + 만 받는다(전화 링크로 쓰므로). */
function phone(env: Env, key: string): string | null {
  const value = text(env, key, 30);
  return value && /^[0-9+\-() ]+$/.test(value) ? value : null;
}

export function readSiteInfo(env: Env): SiteInfo {
  return {
    contact: {
      email: email(env, 'VITE_CONTACT_EMAIL'),
      phone: phone(env, 'VITE_CONTACT_PHONE'),
      hours: text(env, 'VITE_CONTACT_HOURS', 100),
    },
    business: {
      name: text(env, 'VITE_BIZ_NAME', 100),
      owner: text(env, 'VITE_BIZ_OWNER', 50),
      registrationNo: text(env, 'VITE_BIZ_REG_NO', 30),
      mailOrderNo: text(env, 'VITE_BIZ_MAIL_ORDER_NO', 50),
      address: text(env, 'VITE_BIZ_ADDRESS', 200),
    },
  };
}

export const SITE_INFO: SiteInfo = readSiteInfo(import.meta.env as unknown as Env);

export function hasContact(info: SiteInfo = SITE_INFO): boolean {
  return Boolean(info.contact.email || info.contact.phone);
}

export function hasBusiness(info: SiteInfo = SITE_INFO): boolean {
  return Object.values(info.business).some(Boolean);
}

/** `tel:` 링크용 — 숫자와 + 만. */
export function telHref(value: string): string {
  return `tel:${value.replace(/[^0-9+]/g, '')}`;
}
