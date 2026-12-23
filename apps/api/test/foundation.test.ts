import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invitations } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * WO 영역 A 수용시험 (ARCH 6장, WO 4장).
 * 실제 PostgreSQL에 마이그레이션을 적용한 상태에서 HTTP 경로 전체를 거쳐 검증한다.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('인증과 사업 참여 승인', () => {
  it('로그인하지 않으면 업무 API를 쓸 수 없다', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/me' });
    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body).error.code).toBe('UNAUTHENTICATED');
  });

  it('승인 전 사업체는 업무를 할 수 없고, 운영자 승인 후 가능하다', async () => {
    const owner = await signUp(t, 'owner');
    const created = await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '승인대기 매장' } });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('pending');
    const org = created.body.id;

    const before = await owner.request('GET', '/api/org/listings', { org });
    expect(before.status).toBe(403);
    expect(before.body.error.message).toContain('승인 전');

    // 일반 사용자는 승인할 수 없다
    expect((await owner.request('POST', `/api/admin/organizations/${org}/approve`)).status).toBe(403);

    expect((await admin.request('POST', `/api/admin/organizations/${org}/approve`)).status).toBe(200);
    expect((await owner.request('GET', '/api/org/listings', { org })).status).toBe(200);

    const me = await owner.request('GET', '/api/me');
    expect(me.body.memberships).toEqual([
      expect.objectContaining({ orgId: org, role: 'owner', memberStatus: 'active', orgStatus: 'active' }),
    ]);
  });

  it('정지된 사업체는 즉시 업무가 막히고 구성원 관계는 남는다', async () => {
    const owner = await signUp(t, 'owner');
    const org = await activeOrg(admin, owner, 'store', '정지 매장');
    expect((await admin.request('POST', `/api/admin/organizations/${org}/suspend`)).status).toBe(200);
    expect((await owner.request('GET', '/api/org/listings', { org })).status).toBe(403);
    const me = await owner.request('GET', '/api/me');
    expect(me.body.memberships[0]).toMatchObject({ orgId: org, orgStatus: 'suspended', memberStatus: 'active' });
    expect((await admin.request('POST', `/api/admin/organizations/${org}/reactivate`)).status).toBe(200);
    expect((await owner.request('GET', '/api/org/listings', { org })).status).toBe(200);
  });
});

describe('직원 초대 → 수락 → 최종 승인', () => {
  it('승인 전에는 접근할 수 없고, 해제는 즉시 반영된다', async () => {
    const owner = await signUp(t, 'owner');
    const staff = await signUp(t, 'staff');
    const org = await activeOrg(admin, owner, 'store', '직원 매장');

    const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: staff.email, role: 'staff' } });
    expect(inv.status).toBe(201);
    expect(inv.body.token).toBeTruthy();

    const accepted = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe('pending_approval');

    const blocked = await staff.request('GET', '/api/org/orders', { org });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.message).toContain('최종 승인 전');

    // 같은 토큰은 다시 쓸 수 없다
    expect((await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } })).status).toBe(404);

    const approved = await owner.request('POST', `/api/org/members/${accepted.body.membershipId}/approve`, { org });
    expect(approved.status).toBe(200);
    expect((await staff.request('GET', '/api/org/orders', { org })).status).toBe(200);

    // 직원은 취급상품을 바꾸거나 구성원을 볼 수 없다
    expect((await staff.request('GET', '/api/org/members', { org })).status).toBe(403);

    expect((await owner.request('POST', `/api/org/members/${accepted.body.membershipId}/revoke`, { org })).status).toBe(200);
    expect((await staff.request('GET', '/api/org/orders', { org })).status).toBe(403);
  });

  it('다시 초대하면 이전 링크는 무효가 되고, 구성원 해제 시 남은 초대도 무효가 된다', async () => {
    const owner = await signUp(t, 'owner');
    const staff = await signUp(t, 'staff');
    const org = await activeOrg(admin, owner, 'store', '재초대 매장');
    const invite = () => owner.request('POST', '/api/org/invitations', { org, body: { email: staff.email, role: 'staff' } });

    const first = await invite();
    const second = await invite();
    expect(second.status).toBe(201);
    const pending = await owner.request('GET', '/api/org/members', { org });
    expect(pending.body.invitations).toHaveLength(1);
    expect((await staff.request('POST', '/api/invitations/accept', { body: { token: first.body.token } })).status).toBe(404);

    const accepted = await staff.request('POST', '/api/invitations/accept', { body: { token: second.body.token } });
    expect(accepted.status).toBe(200);
    // 수락한 사람(승인 대기)을 다시 초대할 수는 없다
    expect((await invite()).body.error.code).toBe('ALREADY_MEMBER');

    // 해제 전에 남은 초대가 있어도 해제와 함께 무효가 된다
    await t.db.insert(invitations).values({
      orgId: org,
      email: staff.email.toLowerCase(),
      role: 'staff',
      tokenHash: 'stale-'.padEnd(64, '0'),
      invitedBy: owner.userId,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    expect((await owner.request('POST', `/api/org/members/${accepted.body.membershipId}/revoke`, { org })).status).toBe(200);
    const after = await owner.request('GET', '/api/org/members', { org });
    expect(after.body.invitations).toHaveLength(0);
  });

  it('다른 이메일 계정은 초대를 수락할 수 없다', async () => {
    const owner = await signUp(t, 'owner');
    const other = await signUp(t, 'other');
    const org = await activeOrg(admin, owner, 'store', '초대 매장');
    const inv = await owner.request('POST', '/api/org/invitations', {
      org,
      body: { email: 'someone-else@example.test', role: 'staff' },
    });
    const res = await other.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    expect(res.status).toBe(403);
  });

  it('관리자는 직원만 초대할 수 있고, 구성원 승인은 경영자만 한다', async () => {
    const owner = await signUp(t, 'owner');
    const manager = await signUp(t, 'manager');
    const org = await activeOrg(admin, owner, 'store', '관리자 매장');
    const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: manager.email, role: 'manager' } });
    const acc = await manager.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });

    const asManager = await manager.request('POST', '/api/org/invitations', {
      org,
      body: { email: 'x@example.test', role: 'manager' },
    });
    expect(asManager.status).toBe(403);
    const staffInv = await manager.request('POST', '/api/org/invitations', {
      org,
      body: { email: 'y@example.test', role: 'staff' },
    });
    expect(staffInv.status).toBe(201);

    const members = await owner.request('GET', '/api/org/members', { org });
    const ownerMembership = members.body.members.find((m: { role: string }) => m.role === 'owner');
    expect((await manager.request('POST', `/api/org/members/${ownerMembership.id}/revoke`, { org })).status).toBe(403);
  });
});

describe('매장 간 자료 격리', () => {
  it('다른 매장의 사업체 ID로 요청해도 접근할 수 없다', async () => {
    const ownerA = await signUp(t, 'ownerA');
    const ownerB = await signUp(t, 'ownerB');
    const storeA = await activeOrg(admin, ownerA, 'store', '매장 A');
    const storeB = await activeOrg(admin, ownerB, 'store', '매장 B');

    const product = await ownerA.request('POST', '/api/org/products', {
      org: storeA,
      body: { name: '매장A 전용 미검수 상품', barcode: '8800000000015' },
    });
    expect(product.status).toBe(201);
    await ownerA.request('POST', '/api/org/listings', { org: storeA, body: { productId: product.body.id, priceWon: 1000 } });
    const order = await ownerA.request('POST', '/api/org/orders', {
      org: storeA,
      body: { requestId: randomUUID(), items: [{ productId: product.body.id, quantity: 2 }] },
    });
    expect(order.status).toBe(201);

    // B가 A의 ID를 헤더에 넣어도 막힌다
    for (const url of ['/api/org/listings', '/api/org/orders', '/api/org/members', `/api/org/orders/${order.body.id}`]) {
      expect((await ownerB.request('GET', url, { org: storeA })).status).toBe(403);
    }
    // B 자기 범위로 A의 주문 ID를 조회해도 없다
    expect((await ownerB.request('GET', `/api/org/orders/${order.body.id}`, { org: storeB })).status).toBe(404);
    // A의 미검수 상품은 B의 검색·취급등록에 보이지 않는다
    const search = await ownerB.request('GET', '/api/products?barcode=8800000000015', { org: storeB });
    expect(search.body).toEqual([]);
    // 포장의 12자리 UPC 로 찾아도 표준형(앞에 0 붙인 13자리)으로 저장된 상품이 나온다
    const upc = await ownerA.request('POST', '/api/org/products', { org: storeA, body: { name: 'UPC 상품', barcode: '036000291452' } });
    expect(upc.body.barcode).toBe('0036000291452');
    await ownerA.request('POST', '/api/org/listings', { org: storeA, body: { productId: upc.body.id } });
    expect((await ownerA.request('GET', '/api/products?barcode=036000291452', { org: storeA })).body.map((p: { id: string }) => p.id)).toEqual([upc.body.id]);
    const list = await ownerB.request('POST', '/api/org/listings', { org: storeB, body: { productId: product.body.id } });
    expect(list.status).toBe(404);
  });

  it('사업체 헤더가 없거나 형식이 틀리면 거부한다', async () => {
    const owner = await signUp(t, 'owner');
    await activeOrg(admin, owner, 'store', '헤더 매장');
    expect((await owner.request('GET', '/api/org/listings')).status).toBe(403);
    expect((await owner.request('GET', '/api/org/listings', { org: 'not-a-uuid' })).status).toBe(403);
  });
});

describe('협동조합 참여', () => {
  it('한 매장이 두 협동조합에 참여해도 하나의 매장이고, 운영자는 자기 조합만 결정한다', async () => {
    const storeOwner = await signUp(t, 'store');
    const coopOwner1 = await signUp(t, 'coop1');
    const coopOwner2 = await signUp(t, 'coop2');
    const store = await activeOrg(admin, storeOwner, 'store', '복수 참여 매장');
    const coop1 = await activeOrg(admin, coopOwner1, 'cooperative', '화장품 협동조합');
    const coop2 = await activeOrg(admin, coopOwner2, 'cooperative', '운동용품 협동조합');

    expect((await storeOwner.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: coop1 } })).status).toBe(201);
    expect((await storeOwner.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: coop2 } })).status).toBe(201);
    expect((await storeOwner.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: coop1 } })).status).toBe(409);

    // 조합2 운영자가 조합1 범위로 결정할 수 없다
    expect((await coopOwner2.request('POST', `/api/org/cooperative-members/${store}/approve`, { org: coop1 })).status).toBe(403);
    expect((await coopOwner1.request('POST', `/api/org/cooperative-members/${store}/approve`, { org: coop1 })).status).toBe(200);
    expect((await coopOwner2.request('POST', `/api/org/cooperative-members/${store}/reject`, { org: coop2 })).status).toBe(200);

    // 협동조합 운영자는 매장 자료를 볼 수 없다
    expect((await coopOwner1.request('GET', '/api/org/listings', { org: store })).status).toBe(403);

    const mine = await storeOwner.request('GET', '/api/org/cooperatives', { org: store });
    expect(mine.body.map((r: { status: string }) => r.status).sort()).toEqual(['approved', 'rejected']);
    const me = await storeOwner.request('GET', '/api/me');
    expect(me.body.memberships).toHaveLength(1);

    // 협동조합은 매장 전용 업무를 할 수 없다
    expect((await coopOwner1.request('GET', '/api/org/orders', { org: coop1 })).status).toBe(403);
  });
});

describe('공통 상품 DB와 취급상품', () => {
  it('검수된 바코드와 중복되면 기존 상품을 안내하고, 검수 후 다른 매장도 쓸 수 있다', async () => {
    const supplierOwner = await signUp(t, 'supplier');
    const storeOwner = await signUp(t, 'store');
    const supplier = await activeOrg(admin, supplierOwner, 'supplier', '공급사');
    const store = await activeOrg(admin, storeOwner, 'store', '취급 매장');

    const p = await supplierOwner.request('POST', '/api/org/products', {
      org: supplier,
      body: { name: '수분 크림 50ml', barcode: '8800000000022', brand: '예시브랜드' },
    });
    expect(p.status).toBe(201);
    expect(p.body.status).toBe('unverified');
    // 검수 전에는 다른 사업체에 보이지 않는다
    // (다른 시험 파일이 같은 DB 에 검수된 '수분크림'을 만들 수 있어, 이 상품이 없는지만 본다)
    const before = (await storeOwner.request('GET', '/api/products?q=수분', { org: store })).body as { id: string }[];
    expect(before.some((x) => x.id === p.body.id)).toBe(false);

    expect((await admin.request('POST', `/api/admin/products/${p.body.id}/review`, { body: { decision: 'verified' } })).status).toBe(200);

    const found = await storeOwner.request('GET', '/api/products?barcode=8800000000022', { org: store });
    expect(found.body).toEqual([expect.objectContaining({ id: p.body.id, status: 'verified' })]);

    const dup = await storeOwner.request('POST', '/api/org/products', {
      org: store,
      body: { name: '같은 크림', barcode: '8800000000022' },
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.nextAction).toContain(p.body.id);

    expect((await storeOwner.request('POST', '/api/org/listings', { org: store, body: { productId: p.body.id, priceWon: 25000 } })).status).toBe(201);
    expect((await storeOwner.request('POST', '/api/org/listings', { org: store, body: { productId: p.body.id } })).status).toBe(409);

    // 공급자는 매장 취급상품 기능을 쓸 수 없다
    expect((await supplierOwner.request('POST', '/api/org/listings', { org: supplier, body: { productId: p.body.id } })).status).toBe(403);
  });

  it('같은 바코드 상품 두 개를 동시에 검수 승인해도 하나만 승인되고 나머지는 409 로 안내한다', async () => {
    const a = await signUp(t, 'store-a');
    const b = await signUp(t, 'store-b');
    const sa = await activeOrg(admin, a, 'store', '동시 검수 A');
    const sb = await activeOrg(admin, b, 'store', '동시 검수 B');
    const pa = await a.request('POST', '/api/org/products', { org: sa, body: { name: '동시 상품', barcode: '8800000000039' } });
    const pb = await b.request('POST', '/api/org/products', { org: sb, body: { name: '동시 상품', barcode: '8800000000039' } });
    const results = await Promise.all(
      [pa.body.id, pb.body.id].map((id) => admin.request('POST', `/api/admin/products/${id}/review`, { body: { decision: 'verified' } })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('PRODUCT_EXISTS');
  });

  it('상품명 검색어의 % 와 _ 는 글자 그대로 검색한다', async () => {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', '검색 매장');
    await owner.request('POST', '/api/org/products', { org: store, body: { name: '할인100%세트' } });
    await owner.request('POST', '/api/org/products', { org: store, body: { name: '일반세트' } });
    const res = await owner.request('GET', `/api/products?q=${encodeURIComponent('%')}`, { org: store });
    expect(res.body.map((r: { name: string }) => r.name)).toEqual(['할인100%세트']);
  });

  it('찾기 결과는 이름순 50개씩, offset 으로 다음 50개를 겹치지 않게 주고 다른 사업체의 미검수 상품은 어느 쪽에도 없다', async () => {
    const a = await signUp(t, 'more-a');
    const b = await signUp(t, 'more-b');
    const sa = await activeOrg(admin, a, 'store', '더보기 매장 A');
    const sb = await activeOrg(admin, b, 'store', '더보기 매장 B');
    const tag = `더보기${randomUUID().slice(0, 6)}`;
    for (let i = 0; i < 55; i++) {
      expect((await a.request('POST', '/api/org/products', { org: sa, body: { name: `${tag} 상품 ${String(i).padStart(2, '0')}` } })).status).toBe(201);
    }
    const others: string[] = [];
    for (let i = 0; i < 3; i++) others.push((await b.request('POST', '/api/org/products', { org: sb, body: { name: `${tag} 남의 상품 ${i}` } })).body.id as string);

    const q = `/api/products?q=${encodeURIComponent(tag)}`;
    const first = (await a.request('GET', q, { org: sa })).body as { id: string; name: string }[];
    const second = (await a.request('GET', `${q}&offset=50`, { org: sa })).body as { id: string; name: string }[];
    expect(first).toHaveLength(50);
    expect(second).toHaveLength(5);
    const all = [...first, ...second];
    expect(new Set(all.map((p) => p.id)).size).toBe(55);
    expect(all.map((p) => p.name)).toEqual([...all.map((p) => p.name)].sort());
    expect(all.some((p) => others.includes(p.id))).toBe(false);
    // B 도 자기 미검수 상품만(A 의 55개는 안 보임)
    expect(((await b.request('GET', q, { org: sb })).body as { id: string }[]).map((p) => p.id).sort()).toEqual([...others].sort());
    // 건너뛰기 상한 밖은 거절
    expect((await a.request('GET', `${q}&offset=5001`, { org: sa })).status).toBe(400);
  });
});

describe('주문 초안', () => {
  async function storeWithListing() {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', '주문 매장');
    const p1 = await owner.request('POST', '/api/org/products', { org: store, body: { name: '상품1' } });
    const p2 = await owner.request('POST', '/api/org/products', { org: store, body: { name: '상품2' } });
    await owner.request('POST', '/api/org/listings', { org: store, body: { productId: p1.body.id } });
    return { owner, store, listed: p1.body.id as string, unlisted: p2.body.id as string };
  }

  it('같은 requestId 재전송은 같은 초안을 돌려주고, 내용이 다르면 거부한다', async () => {
    const { owner, store, listed } = await storeWithListing();
    const requestId = randomUUID();
    const body = { requestId, items: [{ productId: listed, quantity: 3 }] };

    const first = await owner.request('POST', '/api/org/orders', { org: store, body });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'draft', items: [{ productId: listed, quantity: 3 }] });

    const replay = await owner.request('POST', '/api/org/orders', { org: store, body });
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(first.body.id);

    const changed = await owner.request('POST', '/api/org/orders', {
      org: store,
      body: { requestId, items: [{ productId: listed, quantity: 4 }] },
    });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('REQUEST_ID_REUSED');

    const list = await owner.request('GET', '/api/org/orders', { org: store });
    expect(list.body).toHaveLength(1);
  });

  it('동시에 같은 요청이 와도 초안은 하나만 생긴다', async () => {
    const { owner, store, listed } = await storeWithListing();
    const body = { requestId: randomUUID(), items: [{ productId: listed, quantity: 1 }] };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => owner.request('POST', '/api/org/orders', { org: store, body })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
  });

  it('취급상품이라도 운영자가 반려한 상품은 주문 초안에 담을 수 없다', async () => {
    const { owner, store, listed } = await storeWithListing();
    expect((await admin.request('POST', `/api/admin/products/${listed}/review`, { body: { decision: 'rejected', reason: '중복 상품' } })).status).toBe(200);
    const res = await owner.request('POST', '/api/org/orders', {
      org: store,
      body: { requestId: randomUUID(), items: [{ productId: listed, quantity: 1 }] },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PRODUCT_REJECTED');
    expect(res.body.error.nextAction).toBeTruthy();
  });

  it('취급상품이 아니거나 같은 상품이 두 번 담기면 거부한다', async () => {
    const { owner, store, listed, unlisted } = await storeWithListing();
    const notListed = await owner.request('POST', '/api/org/orders', {
      org: store,
      body: { requestId: randomUUID(), items: [{ productId: unlisted, quantity: 1 }] },
    });
    expect(notListed.status).toBe(400);
    expect(notListed.body.error.code).toBe('NOT_LISTED');
    expect(notListed.body.error.nextAction).toBeTruthy();

    const dupItem = await owner.request('POST', '/api/org/orders', {
      org: store,
      body: {
        requestId: randomUUID(),
        items: [
          { productId: listed, quantity: 1 },
          { productId: listed, quantity: 2 },
        ],
      },
    });
    expect(dupItem.status).toBe(400);

    const badQty = await owner.request('POST', '/api/org/orders', {
      org: store,
      body: { requestId: randomUUID(), items: [{ productId: listed, quantity: 0 }] },
    });
    expect(badQty.status).toBe(400);
    expect(badQty.body.error.code).toBe('INVALID_INPUT');
  });
});

describe('감사로그', () => {
  it('업무 변경은 사업체 범위와 함께 기록된다', async () => {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', '감사 매장');
    const rows = await t.db.query.auditLogs.findMany({
      where: (a, { eq }) => eq(a.orgId, store),
    });
    expect(rows.map((r) => r.action).sort()).toEqual(['organization.apply', 'organization.approve']);
    expect(rows.every((r) => r.actorUserId)).toBe(true);
  });
});
