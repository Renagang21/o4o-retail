import { normalizeGtin } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 협동조합 실운영 + 조합 공급 조건 수용시험.
 * 조합 소개·가입기준 판·재동의, 조합 검색(이름·업종·지역·나눔), 여러 조합 일괄 제안(조합별 가격·조건, 부분 실패, 같은 요청 재시도),
 * 조합별 독립 승인·반려, 회원 매장만 조건 보기·선택, 발주 때 서버 확인(조합 가격·최소 주문·배송비), 탈퇴 뒤 차단.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

const features = { notices: true, materials: true, community: true, supply: true };

async function coop(label: string, profile: Partial<{ slug: string; industry: string; region: string; published: boolean; supply: boolean; eligibility: string }> = {}) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'cooperative', `${label} 협동조합`);
  if (profile.slug !== undefined) {
    const res = await owner.request('POST', '/api/org/coop-profile', {
      org,
      body: {
        slug: profile.slug,
        intro: `${label} 조합 소개`,
        industry: profile.industry ?? 'food',
        region: profile.region ?? '서울',
        eligibility: profile.eligibility ?? '식품 소매 매장',
        policyText: '월 1회 모임',
        features: { ...features, supply: profile.supply ?? true },
        published: profile.published ?? true,
      },
    });
    expect(res.status).toBe(200);
  }
  return { owner, org };
}

async function supplier(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'supplier', `${label} 유통`);
  const rows = [
    { name: `${label} 쌀과자`, barcode: newGtin(), supplierCode: `${label}-A`, supplyPriceWon: 1000 },
    { name: `${label} 보리차`, barcode: newGtin(), supplierCode: `${label}-B`, supplyPriceWon: 2000 },
  ];
  const sub = await owner.request('POST', '/api/org/supplier-import/submit', { org, body: { requestId: randomUUID(), rows } });
  expect(sub.status).toBe(200);
  for (const r of sub.body.rows) expect((await admin.request('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  const offers = (await owner.request('GET', '/api/org/offers', { org })).body as { id: string; supplierCode: string; product: { id: string } }[];
  const a = offers.find((o) => o.supplierCode === `${label}-A`)!;
  const b = offers.find((o) => o.supplierCode === `${label}-B`)!;
  return { owner, org, offers: [a.id, b.id] as [string, string], products: [a.product.id, b.product.id] as [string, string] };
}

async function join(store: { owner: Client; org: string }, c: { owner: Client; org: string }) {
  const p = await store.owner.request('GET', `/api/coop-directory/${c.org}`);
  const applied = await store.owner.request('POST', '/api/org/cooperatives', { org: store.org, body: { cooperativeOrgId: c.org, agreedVersion: p.body.version, answer: '같이 하고 싶습니다' } });
  expect(applied.status).toBe(201);
  expect((await c.owner.request('POST', `/api/org/cooperative-members/${store.org}/approve`, { org: c.org })).status).toBe(200);
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('협동조합 소개·가입기준', () => {
  it('공개 주소는 고정, 가입기준을 바꾸면 판이 오르고 신청 매장은 다시 동의해야 승인된다', async () => {
    const c = await coop('cp1', { slug: 'cp1-coop' });
    const p = await c.owner.request('GET', '/api/org/coop-profile', { org: c.org });
    expect(p.body.profile).toMatchObject({ slug: 'cp1-coop', version: 1, published: true });
    const base = { intro: '소개', industry: 'food', region: '서울', eligibility: '식품 소매 매장', policyText: '월 1회 모임', features, published: true };
    expect((await c.owner.request('POST', '/api/org/coop-profile', { org: c.org, body: { ...base, slug: 'other-slug' } })).body.error.code).toBe('SLUG_FIXED');
    // 소개만 바꾸면 판은 그대로
    expect((await c.owner.request('POST', '/api/org/coop-profile', { org: c.org, body: { ...base, intro: '새 소개' } })).body.profile.version).toBe(1);
    // 다른 조합이 같은 주소를 쓰면 막는다
    const d = await coop('cp1b');
    expect((await d.owner.request('POST', '/api/org/coop-profile', { org: d.org, body: { ...base, slug: 'cp1-coop' } })).body.error.code).toBe('COOP_SLUG_TAKEN');

    const so = await signUp(t, 'cp1-store');
    const store = await activeOrg(admin, so, 'store', 'cp1 매장');
    // 동의 없이 신청 불가
    expect((await so.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: c.org } })).body.error.code).toBe('AGREEMENT_REQUIRED');
    expect((await so.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: c.org, agreedVersion: 1, answer: '참여 희망' } })).status).toBe(201);
    const list = await c.owner.request('GET', '/api/org/cooperative-members', { org: c.org });
    expect(list.body[0]).toMatchObject({ answer: '참여 희망', agreedVersion: 1, currentVersion: 1 });

    // 기준 변경 → 2판, 신청 매장에 알림, 승인 막힘
    expect((await c.owner.request('POST', '/api/org/coop-profile', { org: c.org, body: { ...base, eligibility: '식품 소매 매장(서울)' } })).body.profile.version).toBe(2);
    const notes = await so.request('GET', '/api/org/notifications', { org: store });
    expect(JSON.stringify(notes.body)).toContain('2판');
    expect((await c.owner.request('POST', `/api/org/cooperative-members/${store}/approve`, { org: c.org })).body.error.code).toBe('AGREEMENT_OUTDATED');
    // 매장 재동의 → 승인
    expect((await so.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: c.org, agreedVersion: 2 } })).status).toBe(200);
    expect((await c.owner.request('POST', `/api/org/cooperative-members/${store}/approve`, { org: c.org })).status).toBe(200);
    // 공개 소개 페이지: 서버가 그린 HTML + Schema.org, 공개를 끄면 410
    const pub = await t.app.inject({ method: 'GET', url: '/pub/coop/cp1-coop' });
    expect(pub.statusCode).toBe(200);
    expect(pub.body).toContain('application/ld+json');
    expect(pub.body).toContain('식품 소매 매장(서울)');
    expect(pub.headers['x-robots-tag']).toBe('all');
    expect((await c.owner.request('POST', '/api/org/coop-profile', { org: c.org, body: { ...base, eligibility: '식품 소매 매장(서울)', published: false } })).status).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/pub/coop/cp1-coop' })).statusCode).toBe(410);
    expect((await so.request('GET', `/api/coop-directory/${c.org}`)).status).toBe(404);
    // 직원·다른 업종은 소개를 고칠 수 없다
    expect((await so.request('POST', '/api/org/coop-profile', { org: store, body: base })).status).toBe(403);
  });

  it('조합 찾기: 공개된 조합만, 이름·업종·지역 검색과 나눔', async () => {
    const tag = `srch${Date.now() % 100000}`;
    for (let i = 0; i < 7; i++) await coop(`${tag}-${i}`, { slug: `${tag}-${i}`, industry: i < 5 ? 'beauty' : 'pet', region: i % 2 ? '부산' : '서울' });
    await coop(`${tag}-hidden`, { slug: `${tag}-hidden`, industry: 'beauty', published: false });
    await coop(`${tag}-nosupply`, { slug: `${tag}-nosupply`, industry: 'beauty', supply: false });
    const viewer = await signUp(t, 'srch-viewer');
    const p1 = await viewer.request('GET', `/api/coop-directory?q=${tag}&industry=beauty&size=5`);
    expect(p1.body.total).toBe(6); // 숨김 제외, 공급 제안 안 받는 조합은 가입 찾기엔 보인다
    expect(p1.body.items).toHaveLength(5);
    const p2 = await viewer.request('GET', `/api/coop-directory?q=${tag}&industry=beauty&size=5&page=2`);
    expect(p2.body.items).toHaveLength(1);
    expect(new Set([...p1.body.items, ...p2.body.items].map((i: { id: string }) => i.id)).size).toBe(6);
    const busan = await viewer.request('GET', `/api/coop-directory?q=${tag}&region=${encodeURIComponent('부산')}`);
    expect(busan.body.total).toBe(3);
    const sup = await supplier(`${tag}s`);
    const forSupply = await sup.owner.request('GET', `/api/org/supply-proposals/cooperatives?q=${tag}&industry=beauty`, { org: sup.org });
    expect(forSupply.body.total).toBe(5);
    expect(forSupply.body.items[0]).toMatchObject({ pendingProposalId: null, approvedProposalId: null });
  });
});

describe('조합 공급 조건', () => {
  it('여러 조합 일괄 제안: 조합별 가격·조건, 부분 실패, 재시도는 한 번만, 조합별 독립 결정', async () => {
    const sup = await supplier('sp1');
    const a = await coop('sp1a', { slug: 'sp1-a' });
    const b = await coop('sp1b', { slug: 'sp1-b' });
    const closed = await coop('sp1c', { slug: 'sp1-c', supply: false });
    const requestKey = randomUUID();
    const body = {
      requestKey,
      items: [
        { offerId: sup.offers[0], unitPriceWon: 900 },
        { offerId: sup.offers[1], unitPriceWon: 1800 },
      ],
      terms: { minOrderWon: 5000, shippingFeeWon: 3000, freeShippingOverWon: 20000 },
      note: '조합 회원 특가',
      cooperatives: [
        { cooperativeOrgId: a.org },
        { cooperativeOrgId: b.org, terms: { minOrderWon: 0, shippingFeeWon: 0, freeShippingOverWon: null }, prices: { [sup.offers[0]]: 850 } },
        { cooperativeOrgId: closed.org },
      ],
    };
    // 매장·조합은 제안할 수 없다
    expect((await a.owner.request('POST', '/api/org/supply-proposals', { org: a.org, body })).status).toBe(403);
    const first = await sup.owner.request('POST', '/api/org/supply-proposals', { org: sup.org, body });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ sent: 2, failed: 1 });
    expect(first.body.results.find((r: { cooperativeOrgId: string }) => r.cooperativeOrgId === closed.org).error.code).toBe('SUPPLY_CLOSED');
    // 같은 요청 재시도: 새로 만들지 않는다
    const again = await sup.owner.request('POST', '/api/org/supply-proposals', { org: sup.org, body });
    expect(again.body.batchId).toBe(first.body.batchId);
    expect(again.body.sent).toBe(0);
    expect(again.body.results.filter((r: { duplicate?: boolean }) => r.duplicate)).toHaveLength(2);
    // 새 요청이라도 검토 대기 중이면 그 조합만 실패
    const dup = await sup.owner.request('POST', '/api/org/supply-proposals', { org: sup.org, body: { ...body, requestKey: randomUUID(), cooperatives: [{ cooperativeOrgId: a.org }] } });
    expect(dup.body.results[0].error.code).toBe('PROPOSAL_PENDING');
    // 다른 공급자의 상품은 제안할 수 없다
    const other = await supplier('sp1o');
    expect((await sup.owner.request('POST', '/api/org/supply-proposals', { org: sup.org, body: { ...body, requestKey: randomUUID(), items: [{ offerId: other.offers[0], unitPriceWon: 1 }] } })).body.error.code).toBe('NOT_OFFERED');

    const mine = await sup.owner.request('GET', '/api/org/supply-proposals', { org: sup.org });
    expect(mine.body).toHaveLength(2);
    const toB = mine.body.find((p: { cooperative: { id: string } }) => p.cooperative.id === b.org);
    expect(toB).toMatchObject({ status: 'pending', minOrderWon: 0, shippingFeeWon: 0 });
    expect(toB.items.map((i: { unitPriceWon: number }) => i.unitPriceWon).sort()).toEqual([1800, 850]);

    // 조합은 자기 조합 앞 제안만 본다
    const aList = await a.owner.request('GET', '/api/org/coop-proposals', { org: a.org });
    expect(aList.body).toHaveLength(1);
    const toA = aList.body[0].id;
    expect((await b.owner.request('POST', `/api/org/coop-proposals/${toA}/approve`, { org: b.org })).status).toBe(404);
    // A 반려, B 승인: 서로 영향 없음
    expect((await a.owner.request('POST', `/api/org/coop-proposals/${toA}/reject`, { org: a.org, body: { note: '가격 재검토 요청' } })).body.status).toBe('rejected');
    expect((await b.owner.request('POST', `/api/org/coop-proposals/${toB.id}/approve`, { org: b.org, body: {} })).body.status).toBe('approved');
    expect((await b.owner.request('POST', `/api/org/coop-proposals/${toB.id}/approve`, { org: b.org, body: {} })).body.error.code).toBe('PROPOSAL_STATE');
    const after = await sup.owner.request('GET', '/api/org/supply-proposals', { org: sup.org });
    expect(Object.fromEntries(after.body.map((p: { cooperative: { id: string }; status: string }) => [p.cooperative.id, p.status]))).toEqual({ [a.org]: 'rejected', [b.org]: 'approved' });
    expect(after.body.find((p: { cooperative: { id: string } }) => p.cooperative.id === a.org).decisionNote).toBe('가격 재검토 요청');

    // 새 제안을 승인하면 앞 조건은 종료
    const next = await sup.owner.request('POST', '/api/org/supply-proposals', { org: sup.org, body: { ...body, requestKey: randomUUID(), cooperatives: [{ cooperativeOrgId: b.org }] } });
    expect((await b.owner.request('POST', `/api/org/coop-proposals/${next.body.results[0].proposalId}/approve`, { org: b.org })).status).toBe(200);
    const bList = await b.owner.request('GET', '/api/org/coop-proposals', { org: b.org });
    expect(bList.body.map((p: { status: string }) => p.status).sort()).toEqual(['approved', 'ended']);
    // 공급자 철회는 검토 대기만
    expect((await sup.owner.request('POST', `/api/org/supply-proposals/${next.body.results[0].proposalId}/withdraw`, { org: sup.org })).body.error.code).toBe('PROPOSAL_STATE');
  });

  it('회원 매장만 조건을 보고 고르며, 발주 때 서버가 조합 가격·최소 주문·배송비를 확인한다', async () => {
    const sup = await supplier('sp2');
    const a = await coop('sp2a', { slug: 'sp2-a' });
    const b = await coop('sp2b', { slug: 'sp2-b' });
    const outsider = await coop('sp2x', { slug: 'sp2-x' });
    const send = async (c: { org: string }, prices: [number, number], terms: object) => {
      const r = await sup.owner.request('POST', '/api/org/supply-proposals', {
        org: sup.org,
        body: { requestKey: randomUUID(), items: [{ offerId: sup.offers[0], unitPriceWon: prices[0] }, { offerId: sup.offers[1], unitPriceWon: prices[1] }], terms, cooperatives: [{ cooperativeOrgId: c.org }] },
      });
      return r.body.results[0].proposalId as string;
    };
    const pa = await send(a, [900, 1900], { minOrderWon: 5000, shippingFeeWon: 3000, freeShippingOverWon: 10000 });
    const pb = await send(b, [800, 2000], { minOrderWon: 0, shippingFeeWon: 2500, freeShippingOverWon: null });
    const px = await send(outsider, [100, 100], { minOrderWon: 0, shippingFeeWon: 0, freeShippingOverWon: null });
    await a.owner.request('POST', `/api/org/coop-proposals/${pa}/approve`, { org: a.org });
    await b.owner.request('POST', `/api/org/coop-proposals/${pb}/approve`, { org: b.org });
    await outsider.owner.request('POST', `/api/org/coop-proposals/${px}/approve`, { org: outsider.org });

    const so = await signUp(t, 'sp2-store');
    const store = { owner: so, org: await activeOrg(admin, so, 'store', 'sp2 매장') };
    await join(store, a);
    await join(store, b);

    // 가입한 두 조합의 조건만 보인다
    const terms = await so.request('GET', `/api/org/coop-supply-terms?supplierOrgId=${sup.org}`, { org: store.org });
    expect(terms.body.map((x: { cooperative: { id: string } }) => x.cooperative.id).sort()).toEqual([a.org, b.org].sort());
    const offers = await so.request('GET', `/api/org/supply-offers?supplierOrgId=${sup.org}`, { org: store.org });
    const rice = offers.body.find((o: { offerId: string }) => o.offerId === sup.offers[0]);
    expect(rice.coopPrices.map((c: { unitPriceWon: number }) => c.unitPriceWon).sort()).toEqual([800, 900]);

    const draft = async (qty: [number, number]) =>
      (await so.request('POST', '/api/org/orders', { org: store.org, body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: sup.products[0], quantity: qty[0] }, { productId: sup.products[1], quantity: qty[1] }] } })).body.id as string;

    // 가입하지 않은 조합 조건은 서버가 거절
    const d0 = await draft([1, 1]);
    expect((await so.request('POST', `/api/org/orders/${d0}/submit`, { org: store.org, body: { cooperativeOrgId: outsider.org } })).body.error.code).toBe('COOP_TERMS_UNAVAILABLE');
    // A 조건: 최소 주문 5000 미달
    expect((await so.request('POST', `/api/org/orders/${d0}/submit`, { org: store.org, body: { cooperativeOrgId: a.org } })).body.error.code).toBe('BELOW_MIN_ORDER');
    // A 조건: 900*4 + 1900*2 = 7400, 배송비 3000
    const d1 = await draft([4, 2]);
    const s1 = await so.request('POST', `/api/org/orders/${d1}/submit`, { org: store.org, body: { cooperativeOrgId: a.org } });
    expect(s1.status).toBe(200);
    expect(s1.body).toMatchObject({ status: 'submitted', totalWon: 7400, shippingFeeWon: 3000, cooperativeOrgId: a.org, cooperativeName: 'sp2a 협동조합' });
    expect(s1.body.items.map((i: { unitPriceWon: number }) => i.unitPriceWon).sort()).toEqual([1900, 900]);
    // A 조건: 900*10 + 1900*1 = 10900 ≥ 10000 → 배송비 0
    const d2 = await draft([10, 1]);
    expect((await so.request('POST', `/api/org/orders/${d2}/submit`, { org: store.org, body: { cooperativeOrgId: a.org } })).body).toMatchObject({ totalWon: 10900, shippingFeeWon: 0 });
    // 일반 공급가: 1000*1 + 2000*1
    const d3 = await draft([1, 1]);
    expect((await so.request('POST', `/api/org/orders/${d3}/submit`, { org: store.org, body: {} })).body).toMatchObject({ totalWon: 3000, shippingFeeWon: null, cooperativeOrgId: null });
    // 공급자 쪽에서도 조합 조건이 보인다
    const supView = await sup.owner.request('GET', `/api/org/supplier-orders/${d1}`, { org: sup.org });
    expect(supView.body).toMatchObject({ cooperativeName: 'sp2a 협동조합', shippingFeeWon: 3000 });

    // 조합에서 탈퇴하면 그 조건으로 보낼 수 없다
    expect((await so.request('POST', `/api/org/cooperatives/${b.org}/leave`, { org: store.org })).status).toBe(200);
    const d4 = await draft([1, 1]);
    expect((await so.request('POST', `/api/org/orders/${d4}/submit`, { org: store.org, body: { cooperativeOrgId: b.org } })).body.error.code).toBe('COOP_TERMS_UNAVAILABLE');
    // 조합이 조건을 종료해도 마찬가지
    expect((await a.owner.request('POST', `/api/org/coop-proposals/${pa}/end`, { org: a.org, body: { note: '기간 종료' } })).body.status).toBe('ended');
    expect((await so.request('POST', `/api/org/orders/${d4}/submit`, { org: store.org, body: { cooperativeOrgId: a.org } })).body.error.code).toBe('COOP_TERMS_UNAVAILABLE');
    expect((await so.request('GET', '/api/org/coop-supply-terms', { org: store.org })).body).toEqual([]);
  });
});

describe('이벤트 공급', () => {
  it('기간·수량 한도(전체·매장당·1회)를 서버가 지키고, 상시 조합가와 따로 적용된다', async () => {
    const sup = await supplier('ev1');
    const c = await coop('ev1c', { slug: 'ev1-c' });
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 9 * 3600_000 + 7 * 86400_000).toISOString().slice(0, 10);
    const terms = { minOrderWon: 0, shippingFeeWon: 0, freeShippingOverWon: null };
    const propose = async (body: object) => sup.owner.request('POST', '/api/org/supply-proposals', { org: sup.org, body: { requestKey: randomUUID(), terms, cooperatives: [{ cooperativeOrgId: c.org }], ...body } });
    // 한도는 이벤트에서만, 끝난 기간은 거절
    expect((await propose({ items: [{ offerId: sup.offers[0], unitPriceWon: 500, totalLimit: 5 }] })).status).toBe(400);
    expect((await propose({ items: [{ offerId: sup.offers[0], unitPriceWon: 500 }], event: { startsOn: '2020-01-01', endsOn: '2020-01-31' } })).body.error.code).toBe('EVENT_PAST');
    const regular = (await propose({ items: [{ offerId: sup.offers[0], unitPriceWon: 900 }] })).body.results[0].proposalId as string;
    const ev = (await propose({ items: [{ offerId: sup.offers[0], unitPriceWon: 500, totalLimit: 5, perStoreLimit: 3, perOrderLimit: 2 }], event: { startsOn: today, endsOn: later } })).body.results[0].proposalId as string;
    // 하루 점검 신호: 공급 제안 결정 대기 2건
    const home = await c.owner.request('GET', '/api/org/home', { org: c.org });
    expect(home.body.signals).toContainEqual({ key: 'coop.proposals', label: '공급 제안 결정 대기', count: 2, tab: 'coop-proposals' });
    // 이벤트와 상시 조건을 함께 승인할 수 있다(이벤트 승인이 상시 조건을 끝내지 않는다)
    expect((await c.owner.request('POST', `/api/org/coop-proposals/${regular}/approve`, { org: c.org })).status).toBe(200);
    expect((await c.owner.request('POST', `/api/org/coop-proposals/${ev}/approve`, { org: c.org })).status).toBe(200);
    const list = (await c.owner.request('GET', '/api/org/coop-proposals', { org: c.org })).body as { id: string; status: string; kind: string }[];
    expect(list.find((p) => p.id === regular)).toMatchObject({ status: 'approved', kind: 'regular' });
    expect(list.find((p) => p.id === ev)).toMatchObject({ status: 'approved', kind: 'event' });

    const mk = async (label: string) => {
      const o = await signUp(t, label);
      const s = { owner: o, org: await activeOrg(admin, o, 'store', `${label} 매장`) };
      await join(s, c);
      return s;
    };
    const s1 = await mk('ev1-s1');
    const s2 = await mk('ev1-s2');
    const termsSeen = (await s1.owner.request('GET', `/api/org/coop-supply-terms?supplierOrgId=${sup.org}`, { org: s1.org })).body as { proposalId: string; kind: string }[];
    expect(termsSeen.map((x) => x.kind).sort()).toEqual(['event', 'regular']);
    const offer = (await s1.owner.request('GET', `/api/org/supply-offers?supplierOrgId=${sup.org}`, { org: s1.org })).body.find((o: { offerId: string }) => o.offerId === sup.offers[0]);
    expect(offer.coopPrices.map((x: { unitPriceWon: number }) => x.unitPriceWon).sort()).toEqual([500, 900]);

    const send = async (s: { owner: Client; org: string }, qty: number, proposal: string | null) => {
      const d = (await s.owner.request('POST', '/api/org/orders', { org: s.org, body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: sup.products[0], quantity: qty }] } })).body.id as string;
      return s.owner.request('POST', `/api/org/orders/${d}/submit`, { org: s.org, body: { cooperativeOrgId: c.org, supplyProposalId: proposal } });
    };
    // 1회 한도 2
    expect((await send(s1, 3, ev)).body.error.code).toBe('EVENT_LIMIT');
    const ok1 = await send(s1, 2, ev);
    expect(ok1.body).toMatchObject({ status: 'submitted', totalWon: 1000, cooperativeOrgId: c.org });
    // 매장당 3: 2 + 2 는 넘는다
    expect((await send(s1, 2, ev)).body.error.code).toBe('EVENT_LIMIT');
    expect((await send(s1, 1, ev)).status).toBe(200);
    // 전체 5: s2 가 2 → 5, 그다음 1 은 매진
    expect((await send(s2, 2, ev)).status).toBe(200);
    expect((await send(s2, 1, ev)).body.error.code).toBe('EVENT_SOLD_OUT');
    // 상시 조합가는 그대로 쓸 수 있다(supplyProposalId 없으면 상시)
    expect((await send(s2, 1, null)).body).toMatchObject({ totalWon: 900, cooperativeOrgId: c.org });
    // 취소된 발주의 수량은 다시 쓸 수 있다
    expect((await s1.owner.request('POST', `/api/org/orders/${ok1.body.id}/cancel`, { org: s1.org, body: { reason: '변경' } })).status).toBe(200);
    expect((await send(s2, 1, ev)).status).toBe(200);
    // 남은 수량이 보인다
    const after = (await sup.owner.request('GET', '/api/org/supply-proposals', { org: sup.org })).body.find((p: { id: string }) => p.id === ev);
    expect(after.items[0]).toMatchObject({ totalLimit: 5, orderedQty: 4 });
    // 조합 자체 발주 집계: 이 조합 조건 발주만(취소 제외), CSV 도 같은 기준
    const sum = await c.owner.request('GET', '/api/org/coop-orders/summary?by=store', { org: c.org });
    expect(sum.body.total).toMatchObject({ orders: 4, stores: 2 });
    const csv = await t.app.inject({ method: 'GET', url: '/api/org/coop-orders/export?by=product', headers: { cookie: c.owner.cookies, 'x-org-id': c.org } });
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain('상품,발주 수,수량,금액(원)');
    // 매장은 조합 집계를 볼 수 없다
    expect((await s1.owner.request('GET', '/api/org/coop-orders/summary', { org: s1.org })).status).toBe(403);
    // 다른 조합의 이벤트는 쓸 수 없다(조합 격리)
    const other = await coop('ev1o', { slug: 'ev1-o' });
    expect((await s1.owner.request('POST', '/api/org/orders', { org: s1.org, body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: sup.products[0], quantity: 1 }] } })).status).toBe(201);
    const d = (await s1.owner.request('POST', '/api/org/orders', { org: s1.org, body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: sup.products[0], quantity: 1 }] } })).body.id;
    expect((await s1.owner.request('POST', `/api/org/orders/${d}/submit`, { org: s1.org, body: { cooperativeOrgId: other.org, supplyProposalId: ev } })).body.error.code).toBe('COOP_TERMS_UNAVAILABLE');
  });
});

describe('협업체 자료 → 회원 매장 사본(이용 권리)', () => {
  it('회원 매장만 보고 가져가며, 상업 이용 불가 자료는 막고, 출처 표시는 사본에 이어진다', async () => {
    const c = await coop('mat1', { slug: 'mat1-c' });
    const other = await coop('mat2', { slug: 'mat2-c' });
    const save = async (org: { owner: Client; org: string }, title: string, rights: object) => {
      const r = await org.owner.request('POST', '/api/org/contents', { org: org.org, body: { requestId: randomUUID(), title, body: '<p>조합 홍보 문구</p>', rights } });
      expect(r.status).toBe(200);
      expect((await org.owner.request('POST', `/api/org/contents/${r.body.id}/status`, { org: org.org, body: { expectedVersion: r.body.version, status: 'ready' } })).status).toBe(200);
      return r.body.id as string;
    };
    const credited = await save(c, '조합 공동 홍보물', { commercialUse: true, attributionRequired: true, attributionText: '자료 제공 mat1 협동조합' });
    const refOnly = await save(c, '조합 내부 참고자료', { commercialUse: false, attributionRequired: false });
    const otherDoc = await save(other, '다른 조합 자료', { commercialUse: true, attributionRequired: false });
    // 출처 표시를 켜면 문구가 필요하다
    expect((await c.owner.request('POST', '/api/org/contents', { org: c.org, body: { requestId: randomUUID(), title: 'x', body: '<p>x</p>', rights: { commercialUse: true, attributionRequired: true } } })).status).toBe(400);

    const so = await signUp(t, 'mat-store');
    const store = { owner: so, org: await activeOrg(admin, so, 'store', 'mat 매장') };
    const listIds = async () => ((await so.request('GET', '/api/org/shared-contents', { org: store.org })).body.items as { id: string }[]).map((i) => i.id);
    // 가입 전에는 조합 자료가 보이지 않는다
    expect(await listIds()).not.toContain(credited);
    expect((await so.request('POST', '/api/org/shared-contents/import', { org: store.org, body: { requestId: randomUUID(), sourceId: credited } })).status).toBe(404);
    await join(store, c);
    const ids = await listIds();
    expect(ids).toContain(credited);
    expect(ids).toContain(refOnly);
    expect(ids).not.toContain(otherDoc);
    const item = ((await so.request('GET', '/api/org/shared-contents', { org: store.org })).body.items as { id: string; sourceKind: string; rights: { commercialUse: boolean } }[]).find((i) => i.id === refOnly)!;
    expect(item).toMatchObject({ sourceKind: 'cooperative', rights: { commercialUse: false } });
    // 상업 이용 불가 자료는 가져갈 수 없다
    expect((await so.request('POST', '/api/org/shared-contents/import', { org: store.org, body: { requestId: randomUUID(), sourceId: refOnly } })).body.error.code).toBe('CONTENT_NOT_COMMERCIAL');
    // 가져온 사본은 출처 표시를 이어받는다
    const copy = await so.request('POST', '/api/org/shared-contents/import', { org: store.org, body: { requestId: randomUUID(), sourceId: credited } });
    expect(copy.status).toBe(200);
    expect(copy.body).toMatchObject({ origin: 'copy', rights: { attributionRequired: true, attributionText: '자료 제공 mat1 협동조합' } });
    // 탈퇴하면 다시 보이지 않는다(이미 가져간 사본은 매장 것으로 남는다)
    expect((await so.request('POST', `/api/org/cooperatives/${c.org}/leave`, { org: store.org })).status).toBe(200);
    expect(await listIds()).not.toContain(credited);
    expect((await so.request('GET', `/api/org/contents/${copy.body.id}`, { org: store.org })).status).toBe(200);
  });
});

describe('협업체 사업 안내', () => {
  it('공개 문의에 협업체 사업·홈페이지 비표준 작업 유형을 받는다', async () => {
    for (const kind of ['collaborator', 'homepage']) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/public/inquiries',
        payload: { kind, companyName: '가상 상인회', contactName: '홍길동', email: `${kind}@example.test`, message: '사업 상담을 원합니다.', agreePrivacy: true },
      });
      expect(res.statusCode).toBeLessThan(300);
    }
  });
});

describe('협업체 제공 기능 끄기(대표자 결정 2026-12-11, 8-1)', () => {
  it('공지·자료는 끄면 회원 매장에서 숨고(지우지 않음), 공급은 새 제안만 막고 승인된 조건은 유지한다', async () => {
    const c = await coop('ft1', { slug: 'ft1-c' });
    const sup = await supplier('ft1s');
    const so = await signUp(t, 'ft1-store');
    const store = { owner: so, org: await activeOrg(admin, so, 'store', 'ft1 매장') };
    await join(store, c);
    const base = { intro: '소개', industry: 'food', region: '서울', eligibility: '식품 소매 매장', policyText: '월 1회 모임', published: true };
    const setFeatures = async (f: Partial<typeof features>) =>
      expect((await c.owner.request('POST', '/api/org/coop-profile', { org: c.org, body: { ...base, features: { ...features, ...f } } })).status).toBe(200);

    // 켠 상태: 공지·자료·조건이 보인다
    expect((await c.owner.request('POST', '/api/org/coop-notices', { org: c.org, body: { title: '첫 공지', body: '안내' } })).status).toBe(201);
    const doc = await c.owner.request('POST', '/api/org/contents', { org: c.org, body: { requestId: randomUUID(), title: '조합 자료', body: '<p>자료</p>', rights: { commercialUse: true, attributionRequired: false } } });
    await c.owner.request('POST', `/api/org/contents/${doc.body.id}/status`, { org: c.org, body: { expectedVersion: doc.body.version, status: 'ready' } });
    const prop = await sup.owner.request('POST', '/api/org/supply-proposals', {
      org: sup.org,
      body: { requestKey: randomUUID(), items: [{ offerId: sup.offers[0], unitPriceWon: 900 }], terms: { minOrderWon: 0, shippingFeeWon: 0, freeShippingOverWon: null }, cooperatives: [{ cooperativeOrgId: c.org }] },
    });
    expect((await c.owner.request('POST', `/api/org/coop-proposals/${prop.body.results[0].proposalId}/approve`, { org: c.org })).status).toBe(200);
    const notices = async () => ((await so.request('GET', '/api/org/cooperative-notices', { org: store.org })).body as unknown[]).length;
    const docs = async () => ((await so.request('GET', '/api/org/shared-contents', { org: store.org })).body.items as { id: string }[]).some((i) => i.id === doc.body.id);
    const terms = async () => ((await so.request('GET', '/api/org/coop-supply-terms', { org: store.org })).body as unknown[]).length;
    expect([await notices(), await docs(), await terms()]).toEqual([1, true, 1]);
    // 내 정보(소속)에 제공 기능이 실린다(협업체 메뉴 숨김용)
    const me = await c.owner.request('GET', '/api/me');
    expect(me.body.memberships.find((m: { orgId: string }) => m.orgId === c.org).coopFeatures).toEqual(features);

    // 끄면: 공지·자료 숨김, 새 공지 막힘, 새 공급 제안 막힘, 승인된 조건은 유지
    await setFeatures({ notices: false, materials: false, supply: false });
    expect([await notices(), await docs(), await terms()]).toEqual([0, false, 1]);
    expect((await c.owner.request('POST', '/api/org/coop-notices', { org: c.org, body: { title: '둘째 공지', body: '안내' } })).body.error.code).toBe('COOP_FEATURE_OFF');
    const again = await sup.owner.request('POST', '/api/org/supply-proposals', {
      org: sup.org,
      body: { requestKey: randomUUID(), items: [{ offerId: sup.offers[1], unitPriceWon: 1900 }], terms: { minOrderWon: 0, shippingFeeWon: 0, freeShippingOverWon: null }, cooperatives: [{ cooperativeOrgId: c.org }] },
    });
    expect(again.body.results[0]).toMatchObject({ ok: false, error: { code: 'SUPPLY_CLOSED' } });
    // 협업체 운영진은 이미 쓴 공지를 그대로 본다(지우지 않는다)
    expect((await c.owner.request('GET', '/api/org/coop-notices', { org: c.org })).body.notices).toHaveLength(1);
    expect((await c.owner.request('GET', '/api/me')).body.memberships.find((m: { orgId: string }) => m.orgId === c.org).coopFeatures).toMatchObject({ notices: false, materials: false });

    // 다시 켜면 그대로 보인다
    await setFeatures({});
    expect([await notices(), await docs(), await terms()]).toEqual([1, true, 1]);
  });

  it('예전 기능 키(activities·recruitments)가 저장돼 있어도 읽기·저장이 된다', async () => {
    const c = await coop('ft2', { slug: 'ft2-c' });
    await t.db.execute(sql`update cooperative_profiles set features = features || '{"activities": false, "recruitments": true}'::jsonb where org_id = ${c.org}`);
    const p = await c.owner.request('GET', '/api/org/coop-profile', { org: c.org });
    expect(p.body.profile.features).toEqual(features);
    // 예전 화면이 옛 키를 보내도 걸러 낸다
    const base = { intro: '소개', industry: 'food', region: '서울', eligibility: '', policyText: '', published: true };
    const saved = await c.owner.request('POST', '/api/org/coop-profile', { org: c.org, body: { ...base, features: { ...features, activities: true, recruitments: true } } });
    expect(saved.status).toBe(200);
    expect(saved.body.profile.features).toEqual(features);
  });
});
