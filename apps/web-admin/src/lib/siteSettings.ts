/**
 * 사이트 정보(사업자 법정정보 · 고객센터) — 화장품 서비스(`kcos-store`) 몫으로 따로 저장한다. o4o-약국 값과 섞이지 않는다.
 * o4o-약국 `modules/service-legal/admin-service-legal.controller.ts`
 *   GET /api/v1/admin/services/kcos-store/legal-profile   화장품 운영자 이상(읽기) — 없으면 data:null
 *   PUT /api/v1/admin/services/kcos-store/legal-profile   화장품 Admin(쓰기) — 보낸 칸만 바꾸고, 빈 값은 비운다
 * 저장하면 바닥글 · 이용 안내(`/public/services/kcos-store/footer-legal`)에 바로 보인다.
 */
import { api } from '@o4o-retail/web-shared/api';
import { SERVICE_KEY } from '@o4o-retail/web-shared/auth';
import {
  LEGAL_PROFILE_FIELDS,
  safeEmail,
  safePhone,
  type LegalProfile,
} from '@o4o-retail/web-shared/siteInfo';

const URL = `/api/v1/admin/services/${SERVICE_KEY}/legal-profile`;

export type LegalProfileForm = Record<(typeof LEGAL_PROFILE_FIELDS)[number], string>;

export function emptyForm(): LegalProfileForm {
  return Object.fromEntries(LEGAL_PROFILE_FIELDS.map((k) => [k, ''])) as LegalProfileForm;
}

export function toForm(profile: Partial<LegalProfile> | null): LegalProfileForm {
  const form = emptyForm();
  for (const key of LEGAL_PROFILE_FIELDS) form[key] = profile?.[key] ?? '';
  return form;
}

export async function getLegalProfile(): Promise<LegalProfile | null> {
  const { data } = await api.get(URL);
  return ((data as { data?: LegalProfile | null }).data ?? null) as LegalProfile | null;
}

export async function saveLegalProfile(form: LegalProfileForm): Promise<LegalProfile> {
  const body = Object.fromEntries(LEGAL_PROFILE_FIELDS.map((k) => [k, form[k].trim()]));
  const { data } = await api.put(URL, { ...body, isActive: true });
  return (data as { data: LegalProfile }).data;
}

/** 입력 칸 — 라벨 · 최대 길이(o4o-약국 칼럼 길이) · 안내. */
export const FIELD_GROUPS: {
  title: string;
  fields: {
    key: keyof LegalProfileForm;
    label: string;
    max: number;
    hint?: string;
    long?: boolean;
  }[];
}[] = [
  {
    title: '사업자 정보',
    fields: [
      { key: 'companyName', label: '상호', max: 200 },
      { key: 'representativeName', label: '대표자', max: 100 },
      { key: 'businessRegistrationNumber', label: '사업자등록번호', max: 50 },
      { key: 'ecommerceRegistrationNumber', label: '통신판매업 신고번호', max: 100 },
      { key: 'ecommerceRegistrationAgency', label: '통신판매업 신고 기관', max: 100 },
      { key: 'businessAddress', label: '사업장 주소', max: 500 },
      {
        key: 'businessInfoVerificationUrl',
        label: '사업자 정보 확인 링크',
        max: 500,
        hint: 'https 주소만 보입니다(공정위 사업자 정보 확인 등).',
      },
      { key: 'hostingProvider', label: '호스팅 제공자', max: 200 },
    ],
  },
  {
    title: '고객센터',
    fields: [
      { key: 'customerServicePhone', label: '전화', max: 50, hint: '숫자 · - · ( ) · + 만' },
      { key: 'customerServiceEmail', label: '메일', max: 255 },
    ],
  },
  {
    title: '개인정보 보호책임자',
    fields: [
      { key: 'privacyOfficerName', label: '이름', max: 100 },
      { key: 'privacyOfficerEmail', label: '메일', max: 255 },
      { key: 'privacyOfficerPhone', label: '전화', max: 50 },
    ],
  },
  {
    title: '추가 안내',
    fields: [
      {
        key: 'additionalLegalNotice',
        label: '바닥글 추가 문구',
        max: 1000,
        hint: '예: 고객센터 응대 시간',
        long: true,
      },
    ],
  },
];

export const SITE_SETTINGS_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  UNKNOWN_SERVICE: '이 서비스의 사이트 정보를 저장할 수 없습니다(o4o-약국 설정).',
  FORBIDDEN: '화장품 Admin 만 사이트 정보를 바꿀 수 있습니다.',
  INSUFFICIENT_PERMISSIONS: '화장품 Admin 만 사이트 정보를 바꿀 수 있습니다.',
};

/** 칸 꼴 확인 — 메일 · 전화는 화면에서 링크로 쓰므로 꼴이 맞아야 보인다. */
export function formProblems(form: LegalProfileForm): string[] {
  const problems: string[] = [];
  for (const key of ['customerServiceEmail', 'privacyOfficerEmail'] as const) {
    if (form[key].trim() && !safeEmail(form[key])) problems.push('메일 주소 꼴을 확인해 주세요.');
  }
  for (const key of ['customerServicePhone', 'privacyOfficerPhone'] as const) {
    if (form[key].trim() && !safePhone(form[key]))
      problems.push('전화번호는 숫자 · - · ( ) · + 만 씁니다.');
  }
  const url = form.businessInfoVerificationUrl.trim();
  if (url && !url.startsWith('https://'))
    problems.push('사업자 정보 확인 링크는 https 주소여야 합니다.');
  return [...new Set(problems)];
}
