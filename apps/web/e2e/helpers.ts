import { expect, type APIRequestContext } from '@playwright/test';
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
  const res = await r.post('/api/auth/sign-up/email', { headers: origin(r), data: { email, password: PASSWORD, name: label } });
  expect(res.status(), await res.text()).toBe(200);
  return { email, userId: (await res.json()).user.id as string };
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
