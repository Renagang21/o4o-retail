import { normalizeGtin, ORG_HEADER } from '@o4o-retail/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogs } from '../src/db/schema/index.js';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { runDeadlineReminders } from '../src/reminders.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/** 2차 보완(W4) 수용시험 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

/** 공급자와 검수된 공급 상품 2개(재고 8, 재고 30) */
async function supplier(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'supplier', `${label} 유통`);
  const rows = [
    { name: `${label} 크림`, barcode: newGtin(), supplierCode: `${label}-A`, supplyPriceWon: 1000, stock: 8 },
    { name: `${label} 로션`, barcode: newGtin(), supplierCode: `${label}-B`, supplyPriceWon: 2000, stock: 30 },
  ];
  const sub = await owner.request('POST', '/api/org/supplier-import/submit', { org, body: { requestId: randomUUID(), rows } });
  expect(sub.status).toBe(200);
  for (const r of sub.body.rows) expect((await admin.request('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  return { owner, org, products: sub.body.rows.map((r: { productId: string }) => r.productId) as [string, string] };
}

async function store(label: string) {
  const owner = await signUp(t, label);
  return { owner, org: await activeOrg(admin, owner, 'store', `${label} 매장`) };
}

const draft = (c: Client, org: string, supplierOrgId: string, items: { productId: string; quantity: number }[]) =>
  c.request('POST', '/api/org/orders', { org, body: { requestId: randomUUID(), supplierOrgId, items } });

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('취급상품 판매가·취급 중지', () => {
  it('판매가를 고치고 비우며, 취급을 중지하면 QR 안내가 닫힌다', async () => {
    const sup = await supplier('lp');
    const s = await store('lpstore');
    const created = await s.owner.request('POST', '/api/org/listings', { org: s.org, body: { productId: sup.products[0] } });
    expect(created.status).toBe(201);
    const id = created.body.id;
    const up = await s.owner.request('POST', `/api/org/listings/${id}`, { org: s.org, body: { priceWon: 4500 } });
    expect(up.status).toBe(200);
    expect(up.body.priceWon).toBe(4500);
    expect((await s.owner.request('GET', '/api/org/listings', { org: s.org })).body[0].priceWon).toBe(4500);
    expect((await s.owner.request('POST', `/api/org/listings/${id}`, { org: s.org, body: { priceWon: null } })).body.priceWon).toBeNull();
    expect((await s.owner.request('POST', `/api/org/listings/${id}`, { org: s.org, body: { priceWon: -1 } })).status).toBe(400);

    // 다른 매장은 고치거나 지울 수 없다
    const other = await store('lpother');
    expect((await other.owner.request('POST', `/api/org/listings/${id}`, { org: other.org, body: { priceWon: 1 } })).status).toBe(404);
    expect((await other.owner.request('DELETE', `/api/org/listings/${id}`, { org: other.org })).status).toBe(404);

    expect((await s.owner.request('DELETE', `/api/org/listings/${id}`, { org: s.org })).status).toBe(200);
    expect((await s.owner.request('GET', '/api/org/listings', { org: s.org })).body).toHaveLength(0);
    expect((await s.owner.request('DELETE', `/api/org/listings/${id}`, { org: s.org })).status).toBe(404);
    const logs = await t.db.select({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.targetId, id));
    expect(logs.map((l) => l.action).sort()).toEqual(['listing.create', 'listing.stop', 'listing.update', 'listing.update']);
    // 다시 취급할 수 있다
    expect((await s.owner.request('POST', '/api/org/listings', { org: s.org, body: { productId: sup.products[0] } })).status).toBe(201);
  });
});

describe('공급자 발주 조건 안내', () => {
  it('최소 주문 금액·안내를 저장하면 매장 공급 상품·초안에 보이고, 부족해도 보낼 수 있다', async () => {
    const sup = await supplier('ot');
    const s = await store('otstore');
    const set = await sup.owner.request('POST', '/api/org/supplier-settings', { org: sup.org, body: { minOrderWon: 5000, orderNote: '오후 2시 마감' } });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ minOrderWon: 5000, orderNote: '오후 2시 마감', customThreshold: null });
    // 재고 기준만 바꿔도 발주 조건은 그대로
    expect((await sup.owner.request('POST', '/api/org/supplier-settings', { org: sup.org, body: { lowStockThreshold: 5 } })).body).toMatchObject({ minOrderWon: 5000, customThreshold: 5 });

    const offers = await s.owner.request('GET', `/api/org/supply-offers?supplierOrgId=${sup.org}`, { org: s.org });
    expect(offers.body[0].supplier).toMatchObject({ minOrderWon: 5000, orderNote: '오후 2시 마감' });

    const d = await draft(s.owner, s.org, sup.org, [{ productId: sup.products[0], quantity: 2 }]);
    expect(d.body.supplierTerms).toEqual({ minOrderWon: 5000, orderNote: '오후 2시 마감', supplyTotalWon: 2000, shortWon: 3000 });
    expect((await s.owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: s.org })).status).toBe(200);

    // 비우기
    const cleared = await sup.owner.request('POST', '/api/org/supplier-settings', { org: sup.org, body: { minOrderWon: null, orderNote: '' } });
    expect(cleared.body).toMatchObject({ minOrderWon: null, orderNote: null });
    expect((await s.owner.request('GET', `/api/org/orders/${d.body.id}`, { org: s.org })).body.supplierTerms).toBeNull();
    // 직원·매장은 바꿀 수 없다
    expect((await s.owner.request('POST', '/api/org/supplier-settings', { org: s.org, body: { minOrderWon: 1 } })).status).toBe(403);
  });
});

describe('초대 취소', () => {
  it('수락 전 초대를 취소하면 링크로 들어올 수 없고, 관리자는 직원 초대만 취소한다', async () => {
    const s = await store('ivstore');
    const inv = await s.owner.request('POST', '/api/org/invitations', { org: s.org, body: { email: 'iv-staff@example.test', role: 'staff' } });
    expect(inv.status).toBe(201);
    const list = await s.owner.request('GET', '/api/org/members', { org: s.org });
    const invId = list.body.invitations[0].id;
    expect((await s.owner.request('POST', `/api/org/invitations/${invId}/revoke`, { org: s.org })).status).toBe(200);
    expect((await s.owner.request('GET', '/api/org/members', { org: s.org })).body.invitations).toHaveLength(0);
    expect((await s.owner.request('POST', `/api/org/invitations/${invId}/revoke`, { org: s.org })).status).toBe(409);
    // 다른 사업체는 취소할 수 없다
    const other = await store('ivother');
    expect((await other.owner.request('POST', `/api/org/invitations/${invId}/revoke`, { org: other.org })).status).toBe(404);

    const staff = await signUp(t, 'iv-staff');
    const accept = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    expect(accept.status).toBe(404);
  });
});

describe('캠페인 제출 마감 하루 전', () => {
  it('선정된 크리에이터에게 한 번만 개인 소식을 남긴다', async () => {
    const sup = await supplier('dd');
    const camp = await sup.owner.request('POST', '/api/org/campaigns', {
      org: sup.org,
      body: { title: '마감 시험', type: 'post', productId: sup.products[0], deliverable: '게시물 1건', headcount: 1, deliveryDays: 1, fulfillment: 'shipping', rewardText: '제품 제공' },
    });
    expect(camp.status).toBe(201);
    expect((await sup.owner.request('POST', `/api/org/campaigns/${camp.body.id}/open`, { org: sup.org })).status).toBe(200);
    const cr = await signUp(t, 'ddcreator');
    expect((await cr.request('POST', '/api/creator/profile', { body: { displayName: '마감작가', channels: [{ kind: 'instagram', url: 'https://instagram.example/dd' }], workLinks: ['https://instagram.example/p/1'] } })).status).toBe(200);
    const p = await cr.request('POST', `/api/creator/campaigns/${camp.body.id}/apply`, { body: {} });
    expect(p.status).toBe(201);
    expect((await sup.owner.request('POST', `/api/org/campaign-participations/${p.body.id}/decide`, { org: sup.org, body: { decision: 'select' } })).status).toBe(200);

    const now = new Date(Date.now() + 3_600_000); // 기한(1일 뒤)이 24시간 안으로 들어온 때
    const first = await runDeadlineReminders(t.db, now);
    expect(first.deliveries).toBeGreaterThanOrEqual(1);
    await runDeadlineReminders(t.db, now);
    const notes = (await cr.request('GET', '/api/creator/notices')).body.items.map((x: { kind: string }) => x.kind);
    expect(notes.filter((k: string) => k === 'campaign.due_soon')).toHaveLength(1);
  });
});

describe('매장 판매 매장 모집 목록', () => {
  it('닫힌 모집은 신청한 것만, 거르기·검색이 된다', async () => {
    const sup = await supplier('rq');
    const s = await store('rqstore');
    const mk = async (productId: string, title: string) => {
      const r = await sup.owner.request('POST', '/api/org/recruitments', { org: sup.org, body: { productId, title, supplyPriceWon: 1000 } });
      expect(r.status).toBe(201);
      return r.body.id as string;
    };
    const r1 = await mk(sup.products[0], '크림 모집 rq');
    const r2 = await mk(sup.products[1], '로션 모집 rq');
    expect((await s.owner.request('POST', `/api/org/recruitments/${r1}/apply`, { org: s.org, body: {} })).status).toBe(201);
    expect((await sup.owner.request('POST', `/api/org/recruitments/${r1}/status`, { org: sup.org, body: { status: 'closed' } })).status).toBe(200);
    const r3 = await mk(sup.products[1], '닫힌 다른 모집 rq').catch(() => null);
    if (r3) await sup.owner.request('POST', `/api/org/recruitments/${r3}/status`, { org: sup.org, body: { status: 'closed' } });

    const ids = async (qs = '') => (await s.owner.request('GET', `/api/org/recruitments${qs}`, { org: s.org })).body.map((x: { id: string }) => x.id);
    const all = await ids();
    expect(all).toContain(r1);
    expect(all).toContain(r2);
    if (r3) expect(all).not.toContain(r3);
    expect(await ids('?only=open')).not.toContain(r1);
    expect(await ids('?only=applied')).toEqual([r1]);
    expect(await ids(`?q=${encodeURIComponent('로션 모집 rq')}`)).toEqual([r2]);
    expect((await s.owner.request('GET', '/api/org/recruitments?only=bad', { org: s.org })).status).toBe(400);
  });
});

describe('운영자 공통 상품 고치기', () => {
  it('사유와 함께 이름·바코드를 고치고, 반려를 되돌린다', async () => {
    const sup = await supplier('pe');
    const id = sup.products[0];
    expect((await admin.request('POST', `/api/admin/products/${id}`, { body: { name: '고친 크림' } })).status).toBe(400); // 사유 없음
    const bad = await admin.request('POST', `/api/admin/products/${id}`, { body: { barcode: '1234567890123', reason: '바코드 오타' } });
    expect(bad.body.error.code).toBe('INVALID_BARCODE');
    // 다른 검수 상품 바코드와 겹치면 거절
    const other = (await admin.request('GET', `/api/admin/products?status=verified`)).body.find((p: { id: string }) => p.id === sup.products[1]);
    expect((await admin.request('POST', `/api/admin/products/${id}`, { body: { barcode: other.barcode, reason: '바코드 오타' } })).body.error.code).toBe('PRODUCT_EXISTS');
    const ok = await admin.request('POST', `/api/admin/products/${id}`, { body: { name: '고친 크림', brand: '', reason: '상품명 오타' } });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ name: '고친 크림', brand: null });
    const [log] = await t.db.select({ detail: auditLogs.detail }).from(auditLogs).where(and(eq(auditLogs.targetId, id), eq(auditLogs.action, 'product.edit')));
    expect(log!.detail).toMatchObject({ reason: '상품명 오타', after: { name: '고친 크림' } });
    // 운영자만
    expect((await sup.owner.request('POST', `/api/admin/products/${id}`, { body: { name: 'x', reason: '시도' } })).status).toBe(403);

    // 반려 되돌리기
    const s = await store('pestore');
    const req = await s.owner.request('POST', '/api/org/products', { org: s.org, body: { name: '반려될 상품 pe', barcode: newGtin() } });
    expect(req.status).toBe(201);
    expect((await admin.request('POST', `/api/admin/products/${req.body.id}/review`, { body: { decision: 'rejected', reason: '중복 상품' } })).status).toBe(200);
    const re = await admin.request('POST', `/api/admin/products/${req.body.id}/reopen`);
    expect(re.body.status).toBe('unverified');
    expect((await admin.request('POST', `/api/admin/products/${req.body.id}/reopen`)).status).toBe(409);
  });
});

describe('계약 종료 자료 반환 확대', () => {
  const csv = async (c: Client, org: string, url: string) => {
    const r = await t.app.inject({ method: 'GET', url, headers: { cookie: c.cookies, [ORG_HEADER]: org } });
    return { status: r.statusCode, text: r.body };
  };
  it('공급 상품·콘텐츠·조합 참여 매장·공지 CSV 를 내려받고, 다른 종류 사업체는 못 받는다', async () => {
    const sup = await supplier('ex');
    const offers = await csv(sup.owner, sup.org, '/api/org/offers/export');
    expect(offers.status).toBe(200);
    expect(offers.text).toContain('ex 크림');
    expect((await csv(sup.owner, sup.org, '/api/org/contents/export')).status).toBe(200);

    const coopOwner = await signUp(t, 'excoop');
    const coop = await activeOrg(admin, coopOwner, 'cooperative', 'ex 조합');
    const s = await store('exstore');
    expect((await s.owner.request('POST', '/api/org/cooperatives', { org: s.org, body: { cooperativeOrgId: coop } })).status).toBeLessThan(300);
    expect((await coopOwner.request('POST', '/api/org/coop-notices', { org: coop, body: { title: '공지 ex', body: '내용입니다' } })).status).toBe(201);
    const members = await csv(coopOwner, coop, '/api/org/cooperative-members/export');
    expect(members.status).toBe(200);
    expect(members.text).toContain('exstore 매장');
    expect((await csv(coopOwner, coop, '/api/org/cooperative-notices/export')).text).toContain('공지 ex');
    expect((await csv(s.owner, s.org, '/api/org/offers/export')).status).toBe(403);

    const contract = await coopOwner.request('GET', '/api/org/contract', { org: coop });
    expect(contract.body.exports.map((e: { path: string }) => e.path)).toContain('/api/org/cooperative-notices/export');
  });
});

describe('운영자 이용 실적', () => {
  it('기능별로 나눠 세고, 기간을 정해 CSV 로 내려받는다', async () => {
    const sup = await supplier('us');
    const s = await store('usstore');
    await s.owner.request('POST', '/api/org/listings', { org: s.org, body: { productId: sup.products[0] } });
    const d = await draft(s.owner, s.org, sup.org, [{ productId: sup.products[0], quantity: 1 }]);
    await s.owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: s.org });
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const res = await admin.request('GET', `/api/admin/usage?from=${today}&to=${today}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ from: today, to: today });
    const row = res.body.rows.find((r: { org_id: string }) => r.org_id === s.org);
    expect(row.products).toBeGreaterThanOrEqual(1);
    expect(row.orders).toBeGreaterThanOrEqual(1);
    expect((await admin.request('GET', '/api/admin/usage?from=2026-02-01&to=2026-01-01')).status).toBe(400);
    const csvRes = await t.app.inject({ method: 'GET', url: `/api/admin/usage?from=${today}&to=${today}&format=csv`, headers: { cookie: admin.cookies } });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain('usstore 매장');
  });
});

describe('약국(O4O)과 Retail 로그인 쿠키 분리 (ARCH 6-4)', () => {
  // 약국 API 는 상위 도메인(.o4o 계열)에 accessToken·refreshToken 쿠키를 둔다. 같은 상위 도메인 아래에 Retail 이 있어도
  // Retail 은 그 쿠키로 로그인되지 않고, Retail 쿠키는 자기 호스트에만 남으며 약국 쿠키 이름을 쓰거나 지우지 않는다.
  const pharmacy = 'accessToken=pharmacy.jwt.value; refreshToken=pharmacy-refresh';

  it('약국 쿠키만 있으면 Retail 은 로그인으로 보지 않는다', async () => {
    const me = await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: pharmacy } });
    expect(me.statusCode).toBe(401);
  });

  it('Retail 세션 쿠키는 호스트 전용·HttpOnly 이고, 약국 쿠키 이름을 건드리지 않는다', async () => {
    const email = `cookie-${randomUUID().slice(0, 8)}@example.test`;
    await ensureVerifiedEmailUser(t.db, { email, password: 'correct-horse-battery', name: '쿠키 시험' });
    const up = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: 'http://localhost:5173', cookie: pharmacy },
      payload: { email, password: 'correct-horse-battery' },
    });
    expect(up.statusCode).toBe(200);
    const set = ([] as string[]).concat(up.headers['set-cookie'] ?? []);
    expect(set.length).toBeGreaterThan(0);
    for (const c of set) {
      const name = c.split('=')[0]!;
      expect(['accessToken', 'refreshToken']).not.toContain(name);
      expect(c.toLowerCase()).not.toContain('domain=');
    }
    const session = set.find((c) => c.includes('session_token'))!;
    expect(session.toLowerCase()).toContain('httponly');

    // 약국 쿠키가 함께 와도 Retail 세션으로만 판단하고, 로그아웃이 약국 쿠키를 지우지 않는다
    const cookie = `${pharmacy}; ${set.map((c) => c.split(';')[0]).join('; ')}`;
    const me = await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(JSON.parse(me.body).user.email).toBe(email);
    const out = await t.app.inject({ method: 'POST', url: '/api/auth/sign-out', headers: { cookie, origin: 'http://localhost:5173' } });
    expect(out.statusCode).toBe(200);
    for (const c of ([] as string[]).concat(out.headers['set-cookie'] ?? [])) expect(['accessToken', 'refreshToken']).not.toContain(c.split('=')[0]);
  });
});
