import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { normalizeGtin } from '@o4o-retail/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiPendingActions, orders, products, storeListings, supplierOffers, tradeDocuments } from '../src/db/schema/index.js';
import { workGuides, workGuideTopics } from '../src/ai/knowledge.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * ChatGPT 심사 전 보완 R2 수용시험 (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1, R2-9 는 개발 2).
 * 합계 SQL 집계, 쪽 넘김, 동시성 확인 필수, 재고 비움 유지, 모집 결정 확인 카드, 업무 안내 주제,
 * workspace 기본 사업체·소속 없음 안내, 마무리 주소, add_listings.
 */

const ALL = 'retail:read retail:write ledger:read content:read content:write';

let t: Awaited<ReturnType<typeof createTestApp>>;
let c: ReturnType<typeof mcpClient>;
let admin: Client;
let owner: Client;
let supOwner: Client;
let storeId: string;
let supplierId: string;
let token: string;
let supToken: string;

const barcodeOf = (n: number) => {
  const base = `89${String(n).padStart(10, '0')}`;
  return Array.from({ length: 10 }, (_, d) => base + d).find((b) => normalizeGtin(b))!;
};

/** 검수된 공통 상품을 바로 넣는다(대량 자료용) */
async function verifiedProducts(prefix: string, n: number) {
  const rows = await t.db
    .insert(products)
    .values(Array.from({ length: n }, (_, i) => ({ name: `${prefix} ${String(i).padStart(4, '0')}`, status: 'verified' as const, submittedByOrgId: storeId, submittedBy: owner.userId })))
    .returning({ id: products.id });
  return rows.map((r) => r.id);
}

beforeAll(async () => {
  t = await createTestApp();
  c = mcpClient(t);
  admin = await signUp(t, 'r2-admin');
  await makeAdmin(t, admin);
  owner = await signUp(t, 'r2-owner');
  supOwner = await signUp(t, 'r2-sup');
  storeId = await activeOrg(admin, owner, 'store', 'R2 매장');
  supplierId = await activeOrg(admin, supOwner, 'supplier', 'R2 공급자');
  token = (await c.connect(owner, ALL)).accessToken;
  supToken = (await c.connect(supOwner, ALL)).accessToken;
});
afterAll(async () => {
  await t.app.close();
});

describe('R2-1 합계는 건수 제한 없이 SQL 로 모은다', () => {
  it('확정 거래장 501건의 통계·이번 달 요약, 발주 초안 60건의 개수', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await t.db.insert(tradeDocuments).values(
      Array.from({ length: 501 }, (_, i) => ({
        orgId: storeId,
        state: 'confirmed' as const,
        revision: `r${i}`,
        document: {} as never,
        documentType: i === 0 ? ('return' as const) : ('purchase' as const),
        sellerName: i % 2 ? 'R2 거래처 가' : 'R2 거래처 나',
        issuedOn: today,
        lineTotal: '1000',
        contentFingerprint: `fp${i}`,
        channel: 'web',
        createdBy: owner.userId,
        updatedBy: owner.userId,
        confirmedBy: owner.userId,
        confirmedAt: new Date(),
      })),
    );
    // 금액을 모르는 기록 1건
    await t.db.insert(tradeDocuments).values({ orgId: storeId, state: 'confirmed', revision: 'rx', document: {} as never, documentType: 'purchase', issuedOn: today, contentFingerprint: 'fpx', channel: 'web', createdBy: owner.userId, updatedBy: owner.userId, confirmedAt: new Date() });
    const stats = await c.call(token, 'get_trade_stats', { orgId: storeId });
    expect(stats.ok).toBe(true);
    expect(stats.data.count).toBe(502);
    expect(stats.data.unknownAmount).toBe(1);
    // 500 매입 − 1 반품 = 499,000원
    expect(stats.data.net).toBe('499000');
    expect(stats.data.bySeller.map((s: { count: number }) => s.count).reduce((a: number, b: number) => a + b, 0)).toBe(501);

    await t.db.insert(orders).values(Array.from({ length: 60 }, () => ({ storeOrgId: storeId, requestId: randomUUID(), status: 'draft' as const, createdBy: owner.userId })));
    const sum = await c.call(token, 'get_work_summary', { orgId: storeId });
    expect(sum.data.orders.drafts).toBe(60);
    expect(sum.data.tradeThisMonth.confirmed).toBe(502);
  });
});

describe('R2-2 쪽 넘김·검색', () => {
  it('list_listings: 200건씩, offset 으로 201번째, q·barcode 로 찾기', async () => {
    const ids = await verifiedProducts('R2 쪽상품', 205);
    await t.db.insert(storeListings).values(ids.map((productId) => ({ storeOrgId: storeId, productId, createdBy: owner.userId })));
    const first = (await c.call(token, 'list_listings', { orgId: storeId, q: 'R2 쪽상품' })) as any;
    expect(first.structured.items).toHaveLength(200);
    expect(first.structured.hasMore).toBe(true);
    expect(first.structured.nextAction).toContain('offset');
    const next = (await c.call(token, 'list_listings', { orgId: storeId, q: 'R2 쪽상품', offset: 200 })) as any;
    expect(next.structured.items).toHaveLength(5);
    expect(next.structured.items[0].product.name).toBe('R2 쪽상품 0200');
    expect(next.structured.hasMore).toBe(false);
    const one = (await c.call(token, 'list_listings', { orgId: storeId, q: '쪽상품 0042' })) as any;
    expect(one.structured.items.map((r: { product: { name: string } }) => r.product.name)).toEqual(['R2 쪽상품 0042']);
    // 웹 목록은 그대로 전체(상한 안)
    const web = await owner.request('GET', '/api/org/listings', { org: storeId });
    expect(web.body.length).toBeGreaterThanOrEqual(205);
  });

  it('search_supply_offers: 51번째를 offset 으로 찾는다', async () => {
    const ids = await verifiedProducts('R2 공급쪽', 55);
    await t.db.insert(supplierOffers).values(ids.map((productId) => ({ supplierOrgId: supplierId, productId, supplyPriceWon: 1000, createdBy: supOwner.userId })));
    const first = (await c.call(token, 'search_supply_offers', { orgId: storeId, q: 'R2 공급쪽' })) as any;
    expect(first.structured.items).toHaveLength(50);
    expect(first.structured.nextAction).toContain('offset');
    const next = (await c.call(token, 'search_supply_offers', { orgId: storeId, q: 'R2 공급쪽', offset: 50 })) as any;
    expect(next.structured.items).toHaveLength(5);
    expect(next.structured.items[0].product.name).toBe('R2 공급쪽 0050');
  });

  it('list_supplier_orders: 한도만큼이면 hasMore 와 before 안내', async () => {
    const now = Date.now();
    await t.db.insert(orders).values(
      Array.from({ length: 3 }, (_, i) => ({ storeOrgId: storeId, supplierOrgId: supplierId, requestId: randomUUID(), status: 'submitted' as const, createdBy: owner.userId, submittedAt: new Date(now - i * 1000) })),
    );
    const r = await c.call(supToken, 'list_supplier_orders', { orgId: supplierId, limit: 2 });
    expect(r.data.orders).toHaveLength(2);
    expect(r.data.hasMore).toBe(true);
    expect(r.data.nextAction).toContain('before');
    const all = await c.call(supToken, 'list_supplier_orders', { orgId: supplierId, limit: 10 });
    expect(all.data.hasMore).toBe(false);
  });
});

describe('R2-3 덮어쓰기 동시성 확인 필수', () => {
  it('update_order_draft·save_site_draft 는 확인 값 없이 부르면 입력 오류', async () => {
    const r = await c.call(token, 'update_order_draft', { orgId: storeId, orderId: randomUUID(), items: [{ productId: randomUUID(), quantity: 1 }] });
    expect(r.ok).toBe(false);
    const s = await c.call(token, 'save_site_draft', { orgId: storeId, pages: [{ path: '', title: '홈', html: '<p>안녕</p>' }] });
    expect(s.ok).toBe(false);
  });
});

describe('R2-4 공급자 일괄 등록에서 재고 칸을 비우면 기존 재고 유지', () => {
  it('재고 10 → 재고 없이 공급가만 다시 올려도 10', async () => {
    const barcode = barcodeOf(7001);
    const rows = (stock?: number, price = 2000) => [{ name: 'R2 재고 시험 상품', barcode, supplierCode: 'R2-STOCK', supplyPriceWon: price, ...(stock === undefined ? {} : { stock }) }];
    expect((await supOwner.request('POST', '/api/org/supplier-import/submit', { org: supplierId, body: { requestId: randomUUID(), rows: rows(10) } })).status).toBe(200);
    expect((await supOwner.request('POST', '/api/org/supplier-import/submit', { org: supplierId, body: { requestId: randomUUID(), rows: rows(undefined, 2500) } })).status).toBe(200);
    const [offer] = await t.db.select().from(supplierOffers).where(eq(supplierOffers.supplierCode, 'R2-STOCK'));
    expect(offer!.supplyPriceWon).toBe(2500);
    expect(offer!.stock).toBe(10);
  });
});

describe('R2-5 모집 결정 확인 카드', () => {
  it('매장 이름이 들어가고, 같은 신청은 대기 건을 다시 쓰고, 처리된 신청은 요청을 만들지 않는다', async () => {
    const barcode = barcodeOf(7002);
    const prod = await supOwner.request('POST', '/api/org/products', { org: supplierId, body: { name: 'R2 모집 크림', barcode } });
    expect((await admin.request('POST', `/api/admin/products/${prod.body.id}/review`, { body: { decision: 'verified' } })).status).toBe(200);
    await supOwner.request('POST', '/api/org/supplier-import/submit', { org: supplierId, body: { requestId: randomUUID(), rows: [{ name: 'R2 모집 크림', barcode, supplierCode: 'R2-RC', supplyPriceWon: 5000 }] } });
    const r = await supOwner.request('POST', '/api/org/recruitments', { org: supplierId, body: { productId: prod.body.id, title: 'R2 크림 모집', supplyPriceWon: 4000 } });
    expect(r.status).toBe(201);
    const app = await owner.request('POST', `/api/org/recruitments/${r.body.id}/apply`, { org: storeId, body: {} });
    expect(app.status).toBe(201);

    const first = await c.call(supToken, 'decide_recruitment_application', { orgId: supplierId, applicationId: app.body.id, decision: 'approve' });
    expect(first.data.summary).toContain('R2 매장');
    expect(first.data.summary).toContain('R2 크림 모집');
    expect(first.data.screenUrl).toContain('/my/ai');
    const again = await c.call(supToken, 'decide_recruitment_application', { orgId: supplierId, applicationId: app.body.id, decision: 'reject', reason: '조건 불일치' });
    expect(again.data.pendingId).toBe(first.data.pendingId);
    expect(again.data.summary).toContain('반려');
    const pend = await t.db.select().from(aiPendingActions).where(eq(aiPendingActions.userId, supOwner.userId));
    expect(pend.filter((p) => p.status === 'pending')).toHaveLength(1);

    // 화면에서 처리한 뒤에는(대기 상태 아님) 거래 종료 외 결정 요청을 만들지 않는다
    expect((await supOwner.request('POST', `/api/me/ai-pending/${first.data.pendingId}`, { body: { decision: 'run' } })).status).toBe(200);
    const late = await c.call(supToken, 'decide_recruitment_application', { orgId: supplierId, applicationId: app.body.id, decision: 'approve' });
    expect(late.ok).toBe(false);
    expect(late.error.code).toBe('APPLICATION_STATE');
  });
});

describe('R2-6 업무 안내 주제', () => {
  it('협업체·콘텐츠·홈페이지·처음 할 일이 있고, 상품 런칭·캠페인은 외부 AI 안내에 없다', async () => {
    for (const k of ['cooperative', 'content', 'site', 'getting_started']) expect(workGuideTopics).toContain(k);
    expect(workGuideTopics).not.toContain('cooperation');
    expect(JSON.stringify(workGuides)).not.toMatch(/상품 런칭|입금 계좌|크리에이터/);
    const g = await c.call(token, 'get_work_guide', { orgId: storeId, topic: 'getting_started' });
    expect(g.data.title).toBe('처음 할 일·오늘 할 일');
  });
});

describe('R2-7 workspace 기본 사업체·소속 없음', () => {
  it('종류마다 하나면 defaultOrgs 에 그 orgId, 소속이 없으면 사업 참여 신청 안내', async () => {
    const both = await signUp(t, 'r2-both');
    const s = await activeOrg(admin, both, 'store', 'R2 겸업 매장');
    const s2 = await activeOrg(admin, both, 'store', 'R2 겸업 매장 2');
    const sup = await activeOrg(admin, both, 'supplier', 'R2 겸업 공급자');
    const ws = await c.call((await c.connect(both, 'retail:read')).accessToken, 'workspace');
    expect(ws.data.defaultOrgs).toEqual({ supplier: sup });
    expect(ws.data.memberships.map((m: { orgId: string }) => m.orgId)).toEqual(expect.arrayContaining([s, s2, sup]));
    expect(ws.data.nextAction).toBeUndefined();

    const nobody = await signUp(t, 'r2-nobody');
    const empty = await c.call((await c.connect(nobody, 'retail:read')).accessToken, 'workspace');
    expect(empty.data.memberships).toEqual([]);
    expect(empty.data.defaultOrgs).toEqual({});
    expect(empty.data.applyUrl).toContain('/my/services#apply');
    expect(empty.data.nextAction).toContain('사업 참여 신청');
  });
});

describe('R2-8 마무리 주소', () => {
  it('발주 초안·홈페이지 초안·직원 호출에 맞는 화면 주소', async () => {
    const [pid] = await verifiedProducts('R2 발주 상품', 1);
    await t.db.insert(storeListings).values({ storeOrgId: storeId, productId: pid!, createdBy: owner.userId });
    const d = await c.call(token, 'create_order_draft', { orgId: storeId, requestId: randomUUID(), items: [{ productId: pid, quantity: 1 }] });
    expect(d.ok).toBe(true);
    expect(d.data.screenUrl).toContain('item=orders');
    expect(d.data.nextAction).toContain(d.data.screenUrl);
    const tasks = await c.call(token, 'get_today_tasks', { orgId: storeId });
    for (const task of tasks.data.tasks as { key: string; screenUrl: string }[]) {
      if (task.key === 'consult.open') expect(task.screenUrl).toContain('item=channel-calls');
    }
  });
});

describe('R2-10 add_listings', () => {
  it('여러 줄을 한 번에, 줄별 결과, 같은 requestId 재전송은 같은 결과', async () => {
    const ids = await verifiedProducts('R2 일괄', 3);
    const requestId = randomUUID();
    const items = [{ productId: ids[0], priceWon: 1000 }, { productId: ids[1] }, { productId: ids[1] }, { productId: randomUUID() }];
    const r = await c.call(token, 'add_listings', { orgId: storeId, requestId, items });
    expect(r.ok).toBe(true);
    expect(r.data.summary).toEqual({ created: 2, already: 1, failed: 1 });
    expect(r.data.rows.find((x: { outcome: string }) => x.outcome === 'failed').code).toBe('PRODUCT_NOT_FOUND');
    expect(r.data.org).toMatchObject({ name: 'R2 매장', kind: 'store' });
    const again = await c.call(token, 'add_listings', { orgId: storeId, requestId, items });
    expect(again.data.summary).toEqual(r.data.summary);
    // 201줄은 입력 오류
    const big = await c.call(token, 'add_listings', { orgId: storeId, requestId: randomUUID(), items: Array.from({ length: 201 }, () => ({ productId: ids[2] })) });
    expect(big.ok).toBe(false);
  });
});
