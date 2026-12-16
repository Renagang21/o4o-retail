import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/** 시험 전용 가짜 계정·자료. 실제 개인정보를 쓰지 않는다 */
export const ADMIN = { email: 'e2e-admin@example.test', password: 'e2e-admin-password-1' };
export const PASSWORD = 'e2e-password-12345';
export const ORG_HEADER = 'x-org-id';

export const BASE = `http://127.0.0.1:${process.env.E2E_PORT ?? 4173}`;
// 로그인·가입 등 쓰기 요청은 같은 출처에서 온 것만 받는다
const origin = (_r: APIRequestContext) => ({ origin: BASE });

export async function signUp(r: APIRequestContext, label: string) {
  const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
  // 이메일 가입은 메일 인증을 마쳐야 끝나므로, 시험 서버가 인증을 마친 계정을 만들고 로그인한다(가입 화면은 core.spec 에서 본다)
  const made = await r.post(`${BASE}/__e2e/users`, { data: { email, password: PASSWORD, name: label } });
  expect(made.status(), await made.text()).toBe(200);
  const res = await r.post('/api/auth/sign-in/email', { headers: origin(r), data: { email, password: PASSWORD } });
  expect(res.status(), await res.text()).toBe(200);
  // 가입 뒤 첫 동의 화면처럼 만 14세 이상 확인을 기록한다(약관이 게시되지 않은 시험 DB 라 약관 동의는 없음)
  const age = await r.post('/api/me/policy-acceptances', { headers: origin(r), data: { documentIds: [], ageConfirmed: true } });
  expect(age.status(), await age.text()).toBe(200);
  return { email, userId: (await res.json()).user.id as string };
}

/** 그 주소로 보낸 마지막 메일의 링크(시험 서버 메모리) */
export async function mailLink(to: string) {
  const r = await fetch(`${BASE}/__e2e/mail-link?to=${encodeURIComponent(to)}`);
  return ((await r.json()) as { link: string | null }).link;
}

export async function signIn(r: APIRequestContext, email: string, password: string) {
  const res = await r.post('/api/auth/sign-in/email', { headers: origin(r), data: { email, password } });
  expect(res.status(), await res.text()).toBe(200);
}

export async function call<T = any>(r: APIRequestContext, method: 'GET' | 'POST', url: string, opts: { org?: string; body?: unknown } = {}): Promise<T> {
  const res = await r.fetch(url, { method, headers: { ...origin(r), ...(opts.org ? { [ORG_HEADER]: opts.org } : {}) }, ...(opts.body !== undefined ? { data: opts.body } : {}) });
  expect(res.ok(), `${method} ${url} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}

/** 사업체 신청 → 운영자 승인 */
export async function activeOrg(owner: APIRequestContext, admin: APIRequestContext, kind: 'store' | 'supplier' | 'cooperative', name: string) {
  const org = await call<{ id: string }>(owner, 'POST', '/api/organizations', { body: { kind, name } });
  await call(admin, 'POST', `/api/admin/organizations/${org.id}/approve`);
  return org.id;
}

export function gtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) {
    const s = body + d;
    const sum = [...s.slice(0, 12)].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
    if ((10 - (sum % 10)) % 10 === d) return s;
  }
  throw new Error('unreachable');
}

/** 공급자: 검수된 공급 상품 두 개(재고 20) */
export async function supplierWithOffers(sup: APIRequestContext, admin: APIRequestContext, orgId: string, label: string) {
  const rows = [
    { name: `${label} 수분크림`, barcode: gtin(), supplierCode: `${label}-1`, supplyPriceWon: 1500, stock: 20 },
    { name: `${label} 핸드크림`, barcode: gtin(), supplierCode: `${label}-2`, supplyPriceWon: 2500, stock: 20 },
  ];
  const sub = await call<{ rows: { productId: string }[] }>(sup, 'POST', '/api/org/supplier-import/submit', { org: orgId, body: { requestId: randomUUID(), rows } });
  for (const r of sub.rows) await call(admin, 'POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
  return sub.rows.map((r) => r.productId);
}

/** 업무 항목이 있는 위쪽 영역(PR-B 업무 메뉴, src/shell/workspaceMenu.tsx). manage 는 오른쪽 ‘○○ 관리’ 보조 메뉴 */
const WORK_AREA: Record<string, string> = {
  취급상품: '상품·거래',
  '엑셀로 추가': '상품·거래',
  발주: '상품·거래',
  거래장: '상품·거래',
  '판매·재고': '상품·거래',
  '받은 발주': '상품·주문',
  '공급 상품': '상품·주문',
  '상품 등록': '상품·주문',
  홈페이지: '매장 운영·활용',
  QR: '매장 운영·활용',
  '고객 문의': '매장 운영·활용',
  '우리 자료함': '매장 콘텐츠',
  협업체: '사업 협력',
  '공급자 모집': '사업 협력',
  '협업체 공급 제안': '사업 협력',
  '판매 매장 모집': '사업 협력',
  '매장 PC': 'AI·업무 자동화',
  '공급 제안': '공급·발주',
  '발주 집계': '공급·발주',
  '참여 매장': '회원 매장',
  '사업체 정보': 'manage',
  구성원: 'manage',
  '활동 기록': 'manage',
  '구독·결제': 'manage',
  '계약·해지': 'manage',
};

/** 업무 영역 → 세부 항목으로 연다(사람이 누르는 순서 그대로) */
export async function openWork(page: Page, item: string) {
  const area = WORK_AREA[item];
  if (!area) throw new Error(`업무 메뉴에 없는 항목: ${item}`);
  if (area === 'manage') {
    await page.getByRole('button', { name: /관리 ▾/ }).click();
    await page.getByRole('menuitem', { name: item, exact: true }).click();
  } else {
    await page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: area, exact: true }).click();
    await page.getByRole('tablist', { name: /세부 업무/ }).getByRole('tab', { name: item, exact: true }).click();
  }
}
