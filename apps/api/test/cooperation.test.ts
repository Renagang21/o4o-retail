import { normalizeGtin } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayKst } from '../src/modules/cooperation.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 협력 업무 수용시험 (약국 O4O 판매 매장 모집·매장 참여형 상품 런칭·크리에이터 캠페인 정책).
 * 상태 전이 · 역할(경영자 전용) · 사업체 격리 · 정원 · 멱등 기록 · 돈을 중개하지 않음.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

async function org(kind: 'store' | 'supplier', label: string) {
  const owner = await signUp(t, label);
  const id = await activeOrg(admin, owner, kind, `${label} ${kind === 'store' ? '매장' : '공급'}`);
  return { owner, id };
}

async function member(owner: Client, orgId: string, role: 'manager' | 'staff') {
  const u = await signUp(t, role);
  const inv = await owner.request('POST', '/api/org/invitations', { org: orgId, body: { email: u.email, role } });
  const acc = await u.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org: orgId });
  return u;
}

/** 공급자의 공급 상품(검수 완료)을 하나 만든다 */
async function offered(sup: { owner: Client; id: string }, name: string) {
  const barcode = newGtin();
  const p = await sup.owner.request('POST', '/api/org/products', { org: sup.id, body: { name, barcode } });
  expect((await admin.request('POST', `/api/admin/products/${p.body.id}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  const sub = await sup.owner.request('POST', '/api/org/supplier-import/submit', {
    org: sup.id,
    body: { requestId: randomUUID(), rows: [{ name, barcode, supplierCode: `C-${barcode.slice(-5)}`, supplyPriceWon: 5000 }] },
  });
  expect(sub.status).toBe(200);
  return p.body.id as string;
}

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('판매 매장 모집', () => {
  it('공급 상품만 모집하고, 매장 경영자만 신청하며, 승인하면 취급상품에 들어간다', async () => {
    const sup = await org('supplier', 'rsup');
    const store = await org('store', 'rstore');
    const productId = await offered(sup, '모집 크림');

    // 공급 상품이 아니면 거부
    const stranger = await org('supplier', 'rsup2');
    const notMine = await stranger.owner.request('POST', '/api/org/recruitments', {
      org: stranger.id,
      body: { productId, title: '남의 상품', supplyPriceWon: 4000 },
    });
    expect(notMine.body.error.code).toBe('PRODUCT_NOT_OFFERED');

    const r = await sup.owner.request('POST', '/api/org/recruitments', {
      org: sup.id,
      body: { productId, title: '크림 취급 매장 모집', supplyPriceWon: 4000, consumerPriceWon: 9900, conditions: '최소 10개' },
    });
    expect(r.status).toBe(201);
    const dup = await sup.owner.request('POST', '/api/org/recruitments', { org: sup.id, body: { productId, title: '중복', supplyPriceWon: 1 } });
    expect(dup.body.error.code).toBe('RECRUITMENT_EXISTS');

    // 매장 직원은 볼 수 있지만 신청은 경영자만
    const staff = await member(store.owner, store.id, 'staff');
    const list = await staff.request('GET', '/api/org/recruitments', { org: store.id });
    expect(list.body.find((x: { id: string }) => x.id === r.body.id)).toMatchObject({ supplierName: 'rsup 공급', myApplication: null });
    expect((await staff.request('POST', `/api/org/recruitments/${r.body.id}/apply`, { org: store.id, body: {} })).status).toBe(403);

    const app1 = await store.owner.request('POST', `/api/org/recruitments/${r.body.id}/apply`, { org: store.id, body: { message: '취급하고 싶습니다' } });
    expect(app1.status).toBe(201);
    const again = await store.owner.request('POST', `/api/org/recruitments/${r.body.id}/apply`, { org: store.id, body: {} });
    expect(again.body.error.code).toBe('ALREADY_APPLIED');

    // 다른 공급자는 이 신청을 처리할 수 없다
    const foreign = await stranger.owner.request('POST', `/api/org/recruitment-applications/${app1.body.id}/decide`, {
      org: stranger.id,
      body: { decision: 'approve' },
    });
    expect(foreign.status).toBe(404);

    const apps = await sup.owner.request('GET', '/api/org/recruitment-applications', { org: sup.id });
    expect(apps.body[0]).toMatchObject({ storeName: 'rstore 매장', status: 'pending', message: '취급하고 싶습니다' });
    const ok = await sup.owner.request('POST', `/api/org/recruitment-applications/${app1.body.id}/decide`, {
      org: sup.id,
      body: { decision: 'approve' },
    });
    expect(ok.body).toMatchObject({ status: 'approved', listing: 'created' });
    const listings = await store.owner.request('GET', '/api/org/listings', { org: store.id });
    expect(listings.body.find((l: { product: { id: string } }) => l.product.id === productId)).toMatchObject({ priceWon: 9900 });
    // 이미 처리된 신청은 다시 승인·반려되지 않는다
    const twice = await sup.owner.request('POST', `/api/org/recruitment-applications/${app1.body.id}/decide`, {
      org: sup.id,
      body: { decision: 'reject', reason: '늦은 반려' },
    });
    expect(twice.body.error.code).toBe('STATE_CHANGED');
    // 승인된 신청은 매장이 취소하지 못하고, 공급자가 사유와 함께 종료한다
    expect((await store.owner.request('POST', `/api/org/recruitment-applications/${app1.body.id}/cancel`, { org: store.id })).status).toBe(409);
    const end = await sup.owner.request('POST', `/api/org/recruitment-applications/${app1.body.id}/decide`, {
      org: sup.id,
      body: { decision: 'terminate', reason: '공급 중단' },
    });
    expect(end.body.status).toBe('terminated');

    // 종료 뒤 다시 신청할 수 있고, 마감하면 신청을 받지 않는다
    const app2 = await store.owner.request('POST', `/api/org/recruitments/${r.body.id}/apply`, { org: store.id, body: {} });
    expect(app2.status).toBe(201);
    expect((await store.owner.request('POST', `/api/org/recruitment-applications/${app2.body.id}/cancel`, { org: store.id })).body.status).toBe('cancelled');
    await sup.owner.request('POST', `/api/org/recruitments/${r.body.id}/status`, { org: sup.id, body: { status: 'closed' } });
    const closed = await store.owner.request('POST', `/api/org/recruitments/${r.body.id}/apply`, { org: store.id, body: {} });
    expect(closed.body.error.code).toBe('RECRUITMENT_CLOSED');
  });
});

describe('매장 참여형 상품 런칭', () => {
  it('운영자 검토 후 열리고, 참여는 의사 등록뿐이며 입금·환불·결과는 운영자가 기록한다', async () => {
    const sup = await org('supplier', 'fsup');
    const s1 = await org('store', 'fs1');
    const s2 = await org('store', 'fs2');
    const s3 = await org('store', 'fs3');
    const today = todayKst();
    const body = {
      title: '신제품 유통 상품 런칭',
      summary: '요약',
      targetAmountWon: 1_000_000,
      minPledgeWon: 100_000,
      maxParticipants: 2,
      startsOn: today,
      endsOn: addDays(today, 14),
      rewardText: '첫 입고분 우선 공급',
    };
    const account = { bankName: '가상은행', accountNumber: '000-0000-0000', accountHolder: 'fsup 공급', payeeName: 'fsup 공급' };
    const f = await sup.owner.request('POST', '/api/org/fundings', { org: sup.id, body });
    expect(f.status).toBe(201);
    expect(f.body.status).toBe('draft');

    // 초안·검토 중에는 매장에 보이지 않고 참여할 수 없다
    expect((await s1.owner.request('GET', '/api/org/fundings', { org: s1.id })).body.some((x: { id: string }) => x.id === f.body.id)).toBe(false);
    expect((await s1.owner.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s1.id, body: { pledgeWon: 100_000, agreed: true } })).status).toBe(404);

    await sup.owner.request('POST', `/api/org/fundings/${f.body.id}/submit`, { org: sup.id });
    // 공급자는 검토 요청 뒤 고칠 수 없다. 운영자가 돌려보내면 다시 고친다
    expect((await sup.owner.request('POST', `/api/org/fundings/${f.body.id}`, { org: sup.id, body: { ...body, expectedVersion: 2 } })).body.error.code).toBe('FUNDING_NOT_DRAFT');
    expect((await sup.owner.request('POST', `/api/admin/fundings/${f.body.id}/review`, { body: { decision: 'open' } })).status).toBe(403);
    const ret = await admin.request('POST', `/api/admin/fundings/${f.body.id}/review`, { body: { decision: 'return', note: '기간을 확인하세요' } });
    expect(ret.body.status).toBe('draft');
    const edited = await sup.owner.request('POST', `/api/org/fundings/${f.body.id}`, { org: sup.id, body: { ...body, title: '고친 상품 런칭', expectedVersion: 3 } });
    expect(edited.body).toMatchObject({ title: '고친 상품 런칭', version: 4 });
    await sup.owner.request('POST', `/api/org/fundings/${f.body.id}/submit`, { org: sup.id });
    // 입금 계좌를 운영자가 검토하기 전에는 열 수 없다
    expect((await admin.request('POST', `/api/admin/fundings/${f.body.id}/review`, { body: { decision: 'open' } })).body.error.code).toBe('FUNDING_ACCOUNT_REQUIRED');
    const badAcc = await sup.owner.request('POST', `/api/org/fundings/${f.body.id}/account`, { org: sup.id, body: { ...account, accountNumber: '12a' } });
    expect(badAcc.status).toBe(400);
    const acc1 = await sup.owner.request('POST', `/api/org/fundings/${f.body.id}/account`, { org: sup.id, body: account });
    expect(acc1.body.status).toBe('pending');
    expect((await sup.owner.request('POST', `/api/org/fundings/${f.body.id}/account`, { org: sup.id, body: account })).body.error.code).toBe('ACCOUNT_REVIEW_PENDING');
    expect((await sup.owner.request('POST', `/api/admin/funding-accounts/${acc1.body.id}/review`, { body: { decision: 'approve' } })).status).toBe(403);
    expect((await admin.request('POST', `/api/admin/funding-accounts/${acc1.body.id}/review`, { body: { decision: 'approve' } })).body).toMatchObject({ status: 'approved', noticedStores: 0 });
    expect((await admin.request('POST', `/api/admin/fundings/${f.body.id}/review`, { body: { decision: 'open' } })).body.status).toBe('recruiting');
    // 참여하지 않은 매장에는 계좌를 보이지 않는다
    const before = (await s1.owner.request('GET', '/api/org/fundings', { org: s1.id })).body.find((x: { id: string }) => x.id === f.body.id);
    expect(before.depositAccount).toBeNull();

    // 매장 관리자는 볼 수 있지만 참여는 경영자만, 동의 없이는 안 된다
    const mgr = await member(s1.owner, s1.id, 'manager');
    expect((await mgr.request('GET', '/api/org/fundings', { org: s1.id })).status).toBe(200);
    expect((await mgr.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s1.id, body: { pledgeWon: 100_000, agreed: true } })).status).toBe(403);
    expect((await s1.owner.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s1.id, body: { pledgeWon: 100_000 } })).status).toBe(400);
    expect((await s1.owner.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s1.id, body: { pledgeWon: 5_000, agreed: true } })).body.error.code).toBe('PLEDGE_TOO_SMALL');

    const j1 = await s1.owner.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s1.id, body: { pledgeWon: 300_000, agreed: true } });
    expect(j1.status).toBe(201);
    expect((await s1.owner.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s1.id, body: { pledgeWon: 300_000, agreed: true } })).body.error.code).toBe('ALREADY_JOINED');
    // 정원 2: 동시에 두 매장이 들어와도 한 곳만 된다
    const [a, b] = await Promise.all([
      s2.owner.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s2.id, body: { pledgeWon: 200_000, agreed: true } }),
      s3.owner.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s3.id, body: { pledgeWon: 200_000, agreed: true } }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code).toBe('FUNDING_FULL');

    // 운영자 입금 기록: 같은 requestId 는 한 번만, 환불은 입금을 넘지 못한다
    const requestId = randomUUID();
    const dep = { participantId: j1.body.id, kind: 'deposit', amountWon: 300_000, note: '계좌 확인', requestId };
    expect((await admin.request('POST', `/api/admin/fundings/${f.body.id}/entries`, { body: dep })).body.replayed).toBe(false);
    expect((await admin.request('POST', `/api/admin/fundings/${f.body.id}/entries`, { body: dep })).body.replayed).toBe(true);
    expect((await admin.request('POST', `/api/admin/fundings/${f.body.id}/entries`, { body: { ...dep, amountWon: 1 } })).body.error.code).toBe('REQUEST_ID_REUSED');
    const over = await admin.request('POST', `/api/admin/fundings/${f.body.id}/entries`, {
      body: { participantId: j1.body.id, kind: 'refund', amountWon: 300_001, requestId: randomUUID() },
    });
    expect(over.body.error.code).toBe('REFUND_EXCEEDS');
    // 다른 상품 런칭의 참여자 ID 로는 기록할 수 없다
    const g = await sup.owner.request('POST', '/api/org/fundings', { org: sup.id, body });
    expect((await admin.request('POST', `/api/admin/fundings/${g.body.id}/entries`, { body: { ...dep, requestId: randomUUID() } })).status).toBe(404);

    // 참여 매장에는 계좌가 안내되고, 계좌가 바뀌면 안내와 확인 기록이 남는다
    const joined = (await s1.owner.request('GET', '/api/org/fundings', { org: s1.id })).body.find((x: { id: string }) => x.id === f.body.id);
    expect(joined.depositAccount).toMatchObject({ bankName: '가상은행', accountNumber: '000-0000-0000' });
    const acc2 = await sup.owner.request('POST', `/api/org/fundings/${f.body.id}/account`, {
      org: sup.id,
      body: { ...account, accountNumber: '111-1111-1111', changeReason: '정산 계좌 변경' },
    });
    // 승인 전에는 기존 계좌 그대로
    expect((await s1.owner.request('GET', '/api/org/fundings', { org: s1.id })).body.find((x: { id: string }) => x.id === f.body.id).depositAccount.accountNumber).toBe('000-0000-0000');
    expect((await admin.request('POST', `/api/admin/funding-accounts/${acc2.body.id}/review`, { body: { decision: 'approve' } })).body.noticedStores).toBe(2);
    const changed = (await s1.owner.request('GET', '/api/org/fundings', { org: s1.id })).body.find((x: { id: string }) => x.id === f.body.id);
    expect(changed.depositAccount.accountNumber).toBe('111-1111-1111');
    expect(changed.notices[0]).toMatchObject({ kind: 'account_changed', ackedAt: null });
    expect(changed.notices[0].body).toContain('111-1111-1111');
    // 다른 매장은 남의 안내를 확인 처리할 수 없다
    const outsider = await org('store', 'fs4');
    expect((await outsider.owner.request('POST', `/api/org/funding-notices/${changed.notices[0].id}/ack`, { org: outsider.id })).status).toBe(404);
    await s1.owner.request('POST', `/api/org/funding-notices/${changed.notices[0].id}/ack`, { org: s1.id });
    const acked = (await s1.owner.request('GET', '/api/org/fundings', { org: s1.id })).body.find((x: { id: string }) => x.id === f.body.id);
    expect(acked.notices[0].ackedAt).toBeTruthy();
    const history = await sup.owner.request('GET', `/api/org/fundings/${f.body.id}/accounts`, { org: sup.id });
    expect(history.body.map((a: { accountNumber: string }) => a.accountNumber)).toEqual(['111-1111-1111', '000-0000-0000']);
    const adminView = await admin.request('GET', `/api/admin/fundings/${f.body.id}`);
    expect(adminView.body.notices[0].ackedStoreOrgIds).toEqual([s1.id]);

    // 입금 기록이 있으면 매장이 직접 취소할 수 없다
    expect((await s1.owner.request('POST', `/api/org/fundings/${f.body.id}/withdraw`, { org: s1.id })).body.error.code).toBe('FUNDING_PAID');
    const mine = (await s1.owner.request('GET', '/api/org/fundings', { org: s1.id })).body.find((x: { id: string }) => x.id === f.body.id);
    expect(mine.mine[0]).toMatchObject({ pledgeWon: 300_000, depositedWon: 300_000, refundedWon: 0 });
    expect(mine.totals).toEqual({ participants: 2, pledgedWon: 500_000 });

    const detail = await sup.owner.request('GET', `/api/org/fundings/${f.body.id}`, { org: sup.id });
    expect(detail.body.totals).toMatchObject({ participants: 2, depositedWon: 300_000 });
    // 다른 공급자는 볼 수 없다
    const other = await org('supplier', 'fsup2');
    expect((await other.owner.request('GET', `/api/org/fundings/${f.body.id}`, { org: other.id })).status).toBe(404);

    // 결과는 운영자가 기록한다 (자동 판정 없음)
    expect((await admin.request('POST', `/api/admin/fundings/${f.body.id}/review`, { body: { decision: 'not_met', note: '목표 미달, 환불 진행' } })).body.status).toBe('closed');
    const after = (await s1.owner.request('GET', '/api/org/fundings', { org: s1.id })).body.find((x: { id: string }) => x.id === f.body.id);
    expect(after).toMatchObject({ status: 'closed', operatorNote: '목표 미달, 환불 진행' });
    expect((await s1.owner.request('POST', `/api/org/fundings/${f.body.id}/join`, { org: s1.id, body: { pledgeWon: 100_000, agreed: true } })).body.error.code).toBe('FUNDING_NOT_OPEN');
  });
});

describe('크리에이터 캠페인', () => {
  it('프로필이 있어야 지원하고, 정원 안에서 선정·납품·채택 후 콘텐츠 초안으로 가져온다', async () => {
    const sup = await org('supplier', 'csup');
    const productId = await offered(sup, '캠페인 세럼');
    const camp = await sup.owner.request('POST', '/api/org/campaigns', {
      org: sup.id,
      body: {
        title: '세럼 체험 후기',
        type: 'post',
        productId,
        deliverable: '인스타그램 게시물 1건',
        headcount: 1,
        deliveryDays: 14,
        fulfillment: 'shipping',
        rewardText: '제품 제공',
      },
    });
    expect(camp.status).toBe(201);
    const c1 = await signUp(t, 'creator1');
    const c2 = await signUp(t, 'creator2');

    // 초안은 크리에이터에게 보이지 않는다
    expect((await c1.request('GET', '/api/creator/campaigns')).body.some((x: { id: string }) => x.id === camp.body.id)).toBe(false);
    await sup.owner.request('POST', `/api/org/campaigns/${camp.body.id}/open`, { org: sup.id });
    const open = (await c1.request('GET', '/api/creator/campaigns')).body.find((x: { id: string }) => x.id === camp.body.id);
    expect(open).toMatchObject({ recruiting: true, supplierName: 'csup 공급', product: { id: productId } });
    // 모집을 시작하면 고칠 수 없다
    expect((await sup.owner.request('POST', `/api/org/campaigns/${camp.body.id}`, { org: sup.id, body: { ...camp.body, productId, expectedVersion: 2 } })).body.error.code).toBe('CAMPAIGN_NOT_DRAFT');

    // 프로필 없이는 지원하지 못하고, http 링크는 받지 않는다
    expect((await c1.request('POST', `/api/creator/campaigns/${camp.body.id}/apply`, { body: {} })).body.error.code).toBe('CREATOR_PROFILE_REQUIRED');
    const bad = await c1.request('POST', '/api/creator/profile', {
      body: { displayName: '크리', channels: [{ kind: 'blog', url: 'http://blog.example' }], workLinks: ['https://blog.example/1'] },
    });
    expect(bad.status).toBe(400);
    for (const c of [c1, c2]) {
      const p = await c.request('POST', '/api/creator/profile', {
        body: { displayName: `크리 ${c.email.slice(0, 6)}`, channels: [{ kind: 'instagram', url: 'https://instagram.example/me' }], workLinks: ['https://instagram.example/p/1'] },
      });
      expect(p.status).toBe(200);
    }
    // 자기 사업체 캠페인에는 지원할 수 없다
    await sup.owner.request('POST', '/api/creator/profile', {
      body: { displayName: '공급자 본인', channels: [{ kind: 'blog', url: 'https://b.example' }], workLinks: ['https://b.example/1'] },
    });
    expect((await sup.owner.request('POST', `/api/creator/campaigns/${camp.body.id}/apply`, { body: {} })).body.error.code).toBe('OWN_CAMPAIGN');

    const p1 = await c1.request('POST', `/api/creator/campaigns/${camp.body.id}/apply`, { body: { message: '피부 관리 채널입니다' } });
    const p2 = await c2.request('POST', `/api/creator/campaigns/${camp.body.id}/apply`, { body: {} });
    expect([p1.status, p2.status]).toEqual([201, 201]);
    expect((await c1.request('POST', `/api/creator/campaigns/${camp.body.id}/apply`, { body: {} })).body.error.code).toBe('ALREADY_APPLIED');

    // 공급자는 프로필에 적힌 것만 본다 (이메일 등 계정 정보 없음)
    const parts = await sup.owner.request('GET', `/api/org/campaigns/${camp.body.id}/participations`, { org: sup.id });
    expect(parts.body).toHaveLength(2);
    expect(JSON.stringify(parts.body)).not.toContain(c1.email);
    // 다른 공급자는 볼 수 없다
    const other = await org('supplier', 'csup2');
    expect((await other.owner.request('GET', `/api/org/campaigns/${camp.body.id}/participations`, { org: other.id })).status).toBe(404);

    // 선정 전에는 대화할 수 없다
    expect((await c1.request('POST', `/api/creator/participations/${p1.body.id}/messages`, { body: { body: '안녕하세요' } })).body.error.code).toBe('MESSAGE_NOT_ALLOWED');
    const sel = await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/decide`, { org: sup.id, body: { decision: 'select' } });
    expect(sel.body.status).toBe('selected');
    expect(sel.body.dueAt).toBeTruthy();
    const full = await sup.owner.request('POST', `/api/org/campaign-participations/${p2.body.id}/decide`, { org: sup.id, body: { decision: 'select' } });
    expect(full.body.error.code).toBe('HEADCOUNT_FULL');
    // 선정된 뒤에는 철회할 수 없다. 선정되지 않은 지원은 철회할 수 있다
    expect((await c1.request('POST', `/api/creator/participations/${p1.body.id}/withdraw`)).status).toBe(409);
    expect((await c2.request('POST', `/api/creator/participations/${p2.body.id}/withdraw`)).body.status).toBe('withdrawn');
    // 남의 참여는 건드릴 수 없다
    expect((await c2.request('POST', `/api/creator/participations/${p1.body.id}/deliver`, { body: { links: ['https://x.example'] } })).status).toBe(404);

    await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/messages`, { org: sup.id, body: { body: '배송지는 대화로 알려 주세요' } });
    await c1.request('POST', `/api/creator/participations/${p1.body.id}/messages`, { body: { body: '네' } });
    const msgs = await c1.request('GET', `/api/creator/participations/${p1.body.id}/messages`);
    expect(msgs.body.map((m: { senderRole: string }) => m.senderRole)).toEqual(['supplier', 'creator']);

    // 납품(https 링크) → 수정 요청 → 다시 납품 → 채택
    expect((await c1.request('POST', `/api/creator/participations/${p1.body.id}/deliver`, { body: { links: ['javascript:alert(1)'] } })).status).toBe(400);
    expect((await c1.request('POST', `/api/creator/participations/${p1.body.id}/deliver`, { body: { links: ['https://instagram.example/p/9'] } })).body.status).toBe('delivered');
    const rev = await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/review`, { org: sup.id, body: { decision: 'revision', note: '광고 표시를 넣어 주세요' } });
    expect(rev.body.status).toBe('revision_requested');
    await c1.request('POST', `/api/creator/participations/${p1.body.id}/deliver`, { body: { links: ['https://instagram.example/p/10'], note: '#광고 추가' } });
    // 채택 전에는 가져올 수 없다
    const early = await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/import`, { org: sup.id, body: { requestId: randomUUID(), rightsConfirmed: true } });
    expect(early.body.error.code).toBe('DELIVERY_NOT_ACCEPTED');
    expect((await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/review`, { org: sup.id, body: { decision: 'accept' } })).body.status).toBe('accepted');

    // 권리 확인 없이는 가져오지 않는다
    expect((await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/import`, { org: sup.id, body: { requestId: randomUUID() } })).status).toBe(400);
    const requestId = randomUUID();
    const imp = await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/import`, { org: sup.id, body: { requestId, rightsConfirmed: true } });
    expect(imp.status).toBe(200);
    const content = await sup.owner.request('GET', `/api/org/contents/${imp.body.contentId}`, { org: sup.id });
    expect(content.body).toMatchObject({ origin: 'original', status: 'draft', productIds: [productId] });
    expect(content.body.body).toContain('href="https://instagram.example/p/10"');
    // 같은 요청은 같은 콘텐츠, 새 요청은 거부
    expect((await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/import`, { org: sup.id, body: { requestId, rightsConfirmed: true } })).body.contentId).toBe(imp.body.contentId);
    const dupe = await sup.owner.request('POST', `/api/org/campaign-participations/${p1.body.id}/import`, { org: sup.id, body: { requestId: randomUUID(), rightsConfirmed: true } });
    expect(dupe.body.error.code).toBe('ALREADY_IMPORTED');

    // 진행 알림: 크리에이터 개인 소식과 공급자 사업체 알림
    const n1 = await c1.request('GET', '/api/creator/notices');
    expect(n1.body.items.map((x: { kind: string }) => x.kind).sort()).toEqual(['campaign.accepted', 'campaign.message', 'campaign.revision', 'campaign.selected'].sort());
    expect(n1.body.unread).toBe(4);
    expect((await c1.request('POST', '/api/creator/notices/read')).status).toBe(200);
    expect((await c1.request('GET', '/api/creator/notices')).body.unread).toBe(0);
    // 다른 사람 소식은 보이지 않는다(c2 는 선정 안 됨 → 미선정 소식 없음: 철회했으므로)
    expect((await c2.request('GET', '/api/creator/notices')).body.items).toHaveLength(0);
    const supNotes = await sup.owner.request('GET', '/api/org/notifications', { org: sup.id });
    const kinds = supNotes.body.items.map((x: { kind: string }) => x.kind);
    expect(kinds.filter((k: string) => k === 'campaign.applied')).toHaveLength(2);
    expect(kinds.filter((k: string) => k === 'campaign.delivered')).toHaveLength(2);
    expect(kinds).toContain('campaign.message');
  });

  it('운영자가 캠페인·프로필을 숨기면 모집 목록에서 빠지고 지원할 수 없다', async () => {
    const sup = await org('supplier', 'hsup');
    const camp = await sup.owner.request('POST', '/api/org/campaigns', {
      org: sup.id,
      body: { title: '숨김 시험', type: 'ugc', deliverable: '영상', headcount: 3, deliveryDays: 7, fulfillment: 'none', rewardText: '소정의 원고료' },
    });
    await sup.owner.request('POST', `/api/org/campaigns/${camp.body.id}/open`, { org: sup.id });
    const ext = await sup.owner.request('POST', `/api/org/campaigns/${camp.body.id}/extend`, { org: sup.id });
    expect(ext.body.extended).toBe(true);
    expect((await sup.owner.request('POST', `/api/org/campaigns/${camp.body.id}/extend`, { org: sup.id })).body.error.code).toBe('CAMPAIGN_EXTENDED');

    const c = await signUp(t, 'hcreator');
    await c.request('POST', '/api/creator/profile', {
      body: { displayName: '숨김', channels: [{ kind: 'youtube', url: 'https://video.example/c' }], workLinks: ['https://video.example/v/1'] },
    });
    expect((await c.request('POST', '/api/admin/campaigns/' + camp.body.id + '/visibility', { body: { decision: 'hide', reason: '신고' } })).status).toBe(403);
    await admin.request('POST', `/api/admin/campaigns/${camp.body.id}/visibility`, { body: { decision: 'hide', reason: '허위 광고 신고' } });
    expect((await c.request('GET', '/api/creator/campaigns')).body.some((x: { id: string }) => x.id === camp.body.id)).toBe(false);
    expect((await c.request('POST', `/api/creator/campaigns/${camp.body.id}/apply`, { body: {} })).status).toBe(404);
    await admin.request('POST', `/api/admin/campaigns/${camp.body.id}/visibility`, { body: { decision: 'unhide' } });

    const listed = await admin.request('GET', '/api/admin/campaigns');
    const creator = listed.body.creators.find((x: { displayName: string }) => x.displayName === '숨김');
    await admin.request('POST', `/api/admin/creators/${creator.userId}/visibility`, { body: { decision: 'hide', reason: '도용 의심' } });
    expect((await c.request('POST', `/api/creator/campaigns/${camp.body.id}/apply`, { body: {} })).body.error.code).toBe('CREATOR_HIDDEN');
  });
});
