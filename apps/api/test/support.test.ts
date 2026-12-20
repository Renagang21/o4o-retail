import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inquiryCategories } from '@o4o-retail/shared';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 업무 04-2 수용시험: 협동조합 공지(참여 매장만·확인 표시), 문의함(탈퇴 요청의 마지막 경영자 확인, 운영자 답변 알림),
 * 경영자 넘기기(이메일 확인·관리자로 내려감), 취급상품·확정 거래기록 CSV, 운영자 할 일 요약.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

async function memberWithRole(owner: Client, org: string, role: 'manager' | 'staff') {
  const u = await signUp(t, role);
  const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: u.email, role } });
  const acc = await u.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
  return { client: u, membershipId: acc.body.membershipId as string };
}
const csv = (c: Client, org: string, url: string) => t.app.inject({ method: 'GET', url, headers: { cookie: c.cookies, 'x-org-id': org } });

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('협동조합 공지', () => {
  it('참여 승인된 매장만 보고, 확인 표시를 받고, 내린 공지는 사라진다', async () => {
    const coopOwner = await signUp(t, 'coop');
    const coop = await activeOrg(admin, coopOwner, 'cooperative', '공지 시험 조합');
    const aOwner = await signUp(t, 'store-a');
    const a = await activeOrg(admin, aOwner, 'store', '공지 매장 A');
    const bOwner = await signUp(t, 'store-b');
    const b = await activeOrg(admin, bOwner, 'store', '공지 매장 B');
    const staffA = await memberWithRole(aOwner, a, 'staff');
    // A 만 참여 승인, B 는 신청만
    for (const [c, o] of [[aOwner, a], [bOwner, b]] as const) {
      expect((await c.request('POST', '/api/org/cooperatives', { org: o, body: { cooperativeOrgId: coop } })).status).toBe(201);
    }
    expect((await coopOwner.request('POST', `/api/org/cooperative-members/${a}/approve`, { org: coop })).status).toBe(200);

    // 매장은 공지를 쓸 수 없다
    expect((await aOwner.request('POST', '/api/org/coop-notices', { org: a, body: { title: '안됨', body: '안됨' } })).status).toBe(403);
    const n = await coopOwner.request('POST', '/api/org/coop-notices', { org: coop, body: { title: '12월 공동구매 안내', body: '이번 달 공동 발주 품목입니다.' } });
    expect(n.status).toBe(201);
    expect(n.body.notifiedStores).toBe(1);

    const seenA = await staffA.client.request('GET', '/api/org/cooperative-notices', { org: a });
    expect(seenA.body).toHaveLength(1);
    expect(seenA.body[0]).toMatchObject({ title: '12월 공동구매 안내', cooperativeName: '공지 시험 조합' });
    expect(seenA.body[0]).not.toHaveProperty('ackAt');
    expect((await bOwner.request('GET', '/api/org/cooperative-notices', { org: b })).body).toHaveLength(0);
    // 알림: A 에만
    const notifA = await staffA.client.request('GET', '/api/org/notifications', { org: a });
    expect(notifA.body.items.some((i: { kind: string }) => i.kind === 'cooperative.notice')).toBe(true);
    expect((await bOwner.request('GET', '/api/org/notifications', { org: b })).body.items.some((i: { kind: string }) => i.kind === 'cooperative.notice')).toBe(false);

    // 공지 확인 여부는 추적하지 않는다(2026-12-09): 확인 표시·확인 현황 API 가 없다
    expect((await aOwner.request('POST', `/api/org/cooperative-notices/${n.body.id}/ack`, { org: a })).status).toBe(404);
    expect((await coopOwner.request('GET', `/api/org/coop-notices/${n.body.id}/acks`, { org: coop })).status).toBe(404);
    const list = await coopOwner.request('GET', '/api/org/coop-notices', { org: coop });
    expect(list.body).toMatchObject({ members: 1, notices: [{ id: n.body.id }] });
    expect(list.body.notices[0]).not.toHaveProperty('acks');
    const plain = await coopOwner.request('POST', '/api/org/coop-notices', { org: coop, body: { title: '휴무 안내', body: '25일 휴무' } });

    // 다른 조합은 이 공지를 내리거나 볼 수 없다
    const otherCoopOwner = await signUp(t, 'coop2');
    const otherCoop = await activeOrg(admin, otherCoopOwner, 'cooperative', '다른 조합');
    expect((await otherCoopOwner.request('POST', `/api/org/coop-notices/${n.body.id}/archive`, { org: otherCoop })).status).toBe(404);

    expect((await coopOwner.request('POST', `/api/org/coop-notices/${n.body.id}/archive`, { org: coop })).status).toBe(200);
    expect((await coopOwner.request('POST', `/api/org/coop-notices/${n.body.id}/archive`, { org: coop })).status).toBe(409);
    const after = await aOwner.request('GET', '/api/org/cooperative-notices', { org: a });
    expect(after.body.map((x: { id: string }) => x.id)).toEqual([plain.body.id]);

    // 정지된 협업체의 공지는 회원 매장에 보이지 않는다(다시 운영하면 다시 보임)
    expect((await admin.request('POST', `/api/admin/organizations/${coop}/suspend`)).status).toBe(200);
    expect((await aOwner.request('GET', '/api/org/cooperative-notices', { org: a })).body).toHaveLength(0);
  });
});

describe('문의함·탈퇴 요청·운영자 요약', () => {
  it('문의를 남기고 운영자가 답하면 사업체에 알림, 마지막 경영자는 탈퇴 요청이 막힌다', async () => {
    const owner = await signUp(t, 'inq-owner');
    const store = await activeOrg(admin, owner, 'store', '문의 매장');
    const outsider = await signUp(t, 'inq-out');

    // 내가 속하지 않은 사업체로는 문의할 수 없다
    expect((await outsider.request('POST', '/api/inquiries', { body: { category: 'question', orgId: store, title: '남의 매장', body: '남의 매장 문의입니다' } })).status).toBe(403);
    const q = await owner.request('POST', '/api/inquiries', { body: { category: 'improvement', orgId: store, title: '발주 화면 개선', body: '공급자별 합계를 보여 주세요.' } });
    expect(q.status).toBe(201);
    expect(q.body.status).toBe('open');

    // 마지막 경영자는 탈퇴 요청 불가, 사업체 없는 사용자는 가능
    const w = await owner.request('POST', '/api/inquiries', { body: { category: 'withdrawal', title: '탈퇴합니다', body: '더 이상 쓰지 않습니다' } });
    expect(w.status).toBe(409);
    expect(w.body.error.code).toBe('LAST_OWNER');
    expect(w.body.error.message).toContain('문의 매장');
    expect((await outsider.request('POST', '/api/inquiries', { body: { category: 'withdrawal', title: '탈퇴합니다', body: '더 이상 쓰지 않습니다' } })).status).toBe(201);

    // 일반 사용자는 운영자 문의함을 못 본다
    expect((await owner.request('GET', '/api/admin/inquiries')).status).toBe(403);
    const overview = await admin.request('GET', '/api/admin/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.inquiriesOpen).toBeGreaterThanOrEqual(2);
    expect(overview.body.withdrawalsOpen).toBeGreaterThanOrEqual(1);
    const open = await admin.request('GET', '/api/admin/inquiries?status=open&size=200');
    expect(open.body).toMatchObject({ page: 1, size: 200, total: expect.any(Number) });
    expect(open.body.items.find((x: { id: string }) => x.id === q.body.id)).toMatchObject({ orgName: '문의 매장', userEmail: owner.email });

    const ans = await admin.request('POST', `/api/admin/inquiries/${q.body.id}/answer`, { body: { answer: '다음 업데이트에 반영하겠습니다.' } });
    expect(ans.status).toBe(200);
    expect(ans.body.status).toBe('answered');
    const closed = await admin.request('POST', `/api/admin/inquiries/${q.body.id}/answer`, { body: { answer: '반영했습니다.', status: 'closed' } });
    expect(closed.body.status).toBe('closed');
    expect((await admin.request('POST', `/api/admin/inquiries/${q.body.id}/answer`, { body: { answer: '또 답변' } })).status).toBe(409);
    const mine = await owner.request('GET', '/api/inquiries');
    expect(mine.body[0]).toMatchObject({ id: q.body.id, answer: '반영했습니다.', status: 'closed' });
    expect((await outsider.request('GET', '/api/inquiries')).body.some((x: { id: string }) => x.id === q.body.id)).toBe(false);
    const notif = await owner.request('GET', '/api/org/notifications', { org: store });
    expect(notif.body.items.some((i: { kind: string }) => i.kind === 'inquiry.answered')).toBe(true);
  });
});

describe('경영자 넘기기', () => {
  it('이메일을 확인하고 넘기면 받는 사람이 경영자, 넘긴 사람은 관리자가 된다', async () => {
    const owner = await signUp(t, 'tr-owner');
    const store = await activeOrg(admin, owner, 'store', '넘기기 매장');
    const mgr = await memberWithRole(owner, store, 'manager');
    const staff = await memberWithRole(owner, store, 'staff');

    expect((await mgr.client.request('POST', '/api/org/transfer-owner', { org: store, body: { membershipId: staff.membershipId, confirmEmail: staff.client.email } })).status).toBe(403);
    const wrong = await owner.request('POST', '/api/org/transfer-owner', { org: store, body: { membershipId: mgr.membershipId, confirmEmail: staff.client.email } });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('EMAIL_MISMATCH');
    // 다른 사업체 구성원 ID 는 찾을 수 없다
    const otherOwner = await signUp(t, 'tr-other');
    const other = await activeOrg(admin, otherOwner, 'store', '다른 매장');
    const otherMgr = await memberWithRole(otherOwner, other, 'manager');
    expect((await owner.request('POST', '/api/org/transfer-owner', { org: store, body: { membershipId: otherMgr.membershipId, confirmEmail: otherMgr.client.email } })).status).toBe(404);

    const ok = await owner.request('POST', '/api/org/transfer-owner', { org: store, body: { membershipId: mgr.membershipId, confirmEmail: mgr.client.email.toUpperCase() } });
    expect(ok.status).toBe(200);
    // 이전 경영자는 이제 경영자 전용 작업을 못 한다, 새 경영자는 한다
    expect((await owner.request('POST', '/api/org/transfer-owner', { org: store, body: { membershipId: mgr.membershipId, confirmEmail: mgr.client.email } })).status).toBe(403);
    expect((await owner.request('GET', '/api/org/members', { org: store })).status).toBe(200);
    const members = (await mgr.client.request('GET', '/api/org/members', { org: store })).body.members as { id: string; role: string }[];
    expect(members.find((m) => m.id === mgr.membershipId)?.role).toBe('owner');
    // 이제 이전 경영자는 마지막 경영자가 아니므로 탈퇴 요청 가능
    expect((await owner.request('POST', '/api/inquiries', { body: { category: 'withdrawal', title: '탈퇴', body: '경영자를 넘겼습니다' } })).status).toBe(201);
  });
});

describe('내 자료 내려받기', () => {
  it('취급상품과 확정된 거래기록을 CSV 로 받는다(직원은 거래기록 제외, 다른 매장 차단)', async () => {
    const owner = await signUp(t, 'exp-owner');
    const store = await activeOrg(admin, owner, 'store', '내려받기 매장');
    const staff = await memberWithRole(owner, store, 'staff');
    const p = await owner.request('POST', '/api/org/products', { org: store, body: { name: '=SUM(A1) 상품', brand: '시험' } });
    expect(p.status).toBe(201);
    expect((await owner.request('POST', '/api/org/listings', { org: store, body: { productId: p.body.id, priceWon: 4500 } })).status).toBe(201);
    const listingsCsv = await csv(staff.client, store, '/api/org/listings/export');
    expect(listingsCsv.statusCode).toBe(200);
    expect(listingsCsv.body.charCodeAt(0)).toBe(0xfeff);
    expect(listingsCsv.body).toContain("'=SUM(A1) 상품");
    expect(listingsCsv.body).toContain('4500');

    const doc = {
      documentType: 'purchase',
      sellerName: '가상 도매',
      issuedOn: '2026-11-02',
      rows: [{ id: 'r1', productName: '가상 연고', quantity: '2', unit: '개', unitPrice: '3000', amount: '6000' }],
    };
    const prep = await owner.request('POST', '/api/org/trade-documents', { org: store, body: { requestId: randomUUID(), document: doc } });
    expect(prep.status).toBe(200);
    const draftOnly = await csv(owner, store, '/api/org/trade-documents/export');
    expect(draftOnly.body).not.toContain('가상 연고');
    const conf = await owner.request('POST', `/api/org/trade-documents/${prep.body.id}/confirm`, {
      org: store,
      body: { expectedVersion: prep.body.version, expectedRevision: prep.body.revision, acknowledgeMissingOriginal: true },
    });
    expect(conf.status).toBe(200);
    const ledger = await csv(owner, store, '/api/org/trade-documents/export?from=2026-11-01&to=2026-11-30');
    expect(ledger.body).toContain('가상 연고');
    expect(ledger.body).toContain('6000');
    // 문서 종류는 기존 열 순서를 지키려고 맨 끝 열에 둔다
    expect(ledger.body.split('\n')[0]).toMatch(/확정 시각,문서 종류\r?$/);
    expect(ledger.body).toMatch(/,매입(\r?\n|$)/);
    expect((await csv(owner, store, '/api/org/trade-documents/export?from=2026-12-01')).body).not.toContain('가상 연고');
    expect((await csv(staff.client, store, '/api/org/trade-documents/export')).statusCode).toBe(403);
    const otherOwner = await signUp(t, 'exp-other');
    const other = await activeOrg(admin, otherOwner, 'store', '남의 매장');
    expect((await csv(otherOwner, other, '/api/org/trade-documents/export')).body).not.toContain('가상 연고');
    expect((await csv(otherOwner, store, '/api/org/listings/export')).statusCode).toBe(403);
  });
});

describe('문의함 쪽 나누기(A5)', () => {
  it('전체 수와 쪽을 주고, 쪽마다 겹치지 않는다', async () => {
    const t2 = await createTestApp();
    const boss = await signUp(t2, 'inq-page-boss');
    await makeAdmin(t2, boss);
    const asker = await signUp(t2, 'inq-page-asker');
    for (let i = 0; i < 3; i++) await asker.request('POST', '/api/inquiries', { body: { category: inquiryCategories[0], title: `쪽 나누기 문의 ${i}`, body: '내용입니다' } });
    const p1 = await boss.request('GET', '/api/admin/inquiries?size=2&page=1');
    const p2 = await boss.request('GET', '/api/admin/inquiries?size=2&page=2');
    expect(p1.body.items).toHaveLength(2);
    expect(p1.body.total).toBeGreaterThanOrEqual(3);
    const ids1 = p1.body.items.map((x: { id: string }) => x.id);
    expect(p2.body.items.some((x: { id: string }) => ids1.includes(x.id))).toBe(false);
    expect((await boss.request('GET', '/api/admin/public-inquiries?size=2')).body).toMatchObject({ page: 1, size: 2 });
    await t2.app.close();
  });
});
