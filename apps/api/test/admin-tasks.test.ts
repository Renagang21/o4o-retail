import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { platformAdmins } from '../src/db/schema/index.js';
import { inquiryCategories } from '@o4o-retail/shared';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * 처리 업무 상태·처리 이력·보완 요청·반려 사유 (IR-O4O-RETAIL-ADMIN-OPERATOR 12-3, A3).
 */
const INQ = inquiryCategories[0];
let t: Awaited<ReturnType<typeof createTestApp>>;
let boss: Client;
let op: Client;
let owner: Client;

beforeAll(async () => {
  t = await createTestApp();
  boss = await signUp(t, 'task-boss');
  await makeAdmin(t, boss);
  op = await signUp(t, 'task-op');
  await t.db.insert(platformAdmins).values({ userId: op.userId, role: 'operator', duties: ['members'] });
  owner = await signUp(t, 'task-owner');
});
afterAll(async () => {
  await t?.app.close();
});

async function pendingOrg(name: string) {
  const r = await owner.request('POST', '/api/organizations', { body: { kind: 'store', name } });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

describe('업무 상태', () => {
  it('확인 중 → 보류 → 보완 요청 → 신청자 보완 → 대기, 그리고 승인으로 완료', async () => {
    const id = await pendingOrg('업무상태 시험 매장');
    const mark = (c: Client, body: object) => c.request('POST', `/api/admin/tasks/organization/${id}`, { body });

    expect((await mark(op, { action: 'claim' })).body).toEqual({ state: 'in_review' });
    let list = await op.request('GET', '/api/admin/tasks?kind=organization');
    expect(list.body.items.find((m: { targetId: string }) => m.targetId === id)).toMatchObject({ state: 'in_review', stateLabel: '확인 중', assigneeUserId: op.userId });

    expect((await mark(op, { action: 'hold', reason: 'x' })).status).toBe(400); // 사유 2자 이상
    expect((await mark(op, { action: 'hold', reason: '사업자등록증 확인 필요' })).body).toEqual({ state: 'on_hold' });

    // 보완 요청 → 신청자에게 알림과 My Home 목록
    expect((await mark(boss, { action: 'needs_changes', reason: '사업자등록번호를 다시 확인해 주세요' })).body).toEqual({ state: 'needs_changes' });
    const mine = await owner.request('GET', '/api/me/review-requests');
    expect(mine.body.items).toEqual([expect.objectContaining({ kind: 'organization', targetId: id, kindLabel: '사업 참여 신청', title: '업무상태 시험 매장', reason: '사업자등록번호를 다시 확인해 주세요' })]);
    const notes = await owner.request('GET', '/api/org/notifications', { org: id });
    if (notes.status === 200) expect(notes.body.items.some((n: { kind: string }) => n.kind === 'review.needs_changes')).toBe(true);

    // 다른 사람은 답할 수 없다
    expect((await op.request('POST', `/api/me/review-requests/organization/${id}/resubmit`, { body: { note: '고쳤습니다' } })).status).toBe(403);
    expect((await owner.request('POST', `/api/me/review-requests/organization/${id}/resubmit`, { body: { note: '번호를 고쳤습니다' } })).body).toEqual({ state: 'pending' });
    list = await op.request('GET', '/api/admin/tasks?kind=organization');
    expect(list.body.items.some((m: { targetId: string }) => m.targetId === id)).toBe(false);

    // 실제 처리(승인)로 완료: 표시가 다시 생겨 있어도 지워진다
    await mark(op, { action: 'claim' });
    expect((await op.request('POST', `/api/admin/organizations/${id}/approve`)).status).toBe(200);
    list = await op.request('GET', '/api/admin/tasks?kind=organization');
    expect(list.body.items.some((m: { targetId: string }) => m.targetId === id)).toBe(false);
    // 끝난 업무에는 표시를 달 수 없다
    expect((await mark(op, { action: 'claim' })).body.error.code).toBe('TASK_CLOSED');

    // 처리 이력: 오래된 것부터, 누가·무엇을·사유
    const h = await op.request('GET', `/api/admin/tasks/organization/${id}/history`);
    expect(h.body.mark).toBeNull();
    expect(h.body.items.map((r: { action: string }) => r.action)).toEqual([
      'organization.apply',
      'task.in_review',
      'task.on_hold',
      'task.needs_changes',
      'task.resubmitted',
      'task.in_review',
      'organization.approve',
    ]);
    expect(h.body.items[3]).toMatchObject({ actorUserId: boss.userId, detail: { reason: '사업자등록번호를 다시 확인해 주세요' } });
    expect(h.body.items[4]).toMatchObject({ actorUserId: owner.userId, detail: { note: '번호를 고쳤습니다' } });
  });

  it('담당 묶음 밖 업무의 표시·이력은 볼 수 없다', async () => {
    expect((await op.request('GET', '/api/admin/tasks?kind=product')).status).toBe(403);
    expect((await op.request('POST', `/api/admin/tasks/inquiry/00000000-0000-4000-8000-000000000000`, { body: { action: 'claim' } })).status).toBe(403);
    expect((await owner.request('GET', '/api/admin/tasks?kind=organization')).status).toBe(403);
  });

  it('보완 요청은 신청 사업체가 있는 업무에만', async () => {
    const q = await owner.request('POST', '/api/inquiries', { body: { category: INQ, title: '보완 시험 문의', body: '내용입니다 내용' } });
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    const r = await boss.request('POST', `/api/admin/tasks/inquiry/${q.body.id}`, { body: { action: 'needs_changes', reason: '더 알려 주세요' } });
    expect(r.body.error.code).toBe('CHANGES_NOT_SUPPORTED');
  });
});

describe('첫 신청 흐름(WO-FIRST-USER-JOURNEY)', () => {
  it('같은 종류·같은 이름의 신청이 승인 대기 중이면 다시 받지 않는다(다른 이름·다른 종류는 된다)', async () => {
    await pendingOrg('중복 시험 매장');
    const again = await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '중복 시험 매장' } });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('DUPLICATE_APPLICATION');
    await pendingOrg('중복 시험 매장 2호점');
    expect((await owner.request('POST', '/api/organizations', { body: { kind: 'supplier', name: '중복 시험 매장' } })).status).toBe(201);
  });

  it('사업 참여 보완 요청에는 신청 때 적은 정보가 오고, 고친 칸만 반영된다', async () => {
    const r = await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '보완 정보 매장', profile: { bizNo: '111-11-11111', ceoName: '가상 대표' } } });
    const id = r.body.id as string;
    await boss.request('POST', `/api/admin/tasks/organization/${id}`, { body: { action: 'needs_changes', reason: '사업자등록번호와 주소를 적어 주세요' } });
    const mine = await owner.request('GET', '/api/me/review-requests');
    expect(mine.body.items.find((x: { targetId: string }) => x.targetId === id).profile).toEqual({ name: '보완 정보 매장', bizNo: '1111111111', ceoName: '가상 대표', phone: null, address: null });
    // 잘못된 번호는 받지 않는다
    expect((await owner.request('POST', `/api/me/review-requests/organization/${id}/resubmit`, { body: { note: '고쳤습니다', profile: { bizNo: '12' } } })).status).toBe(400);
    const sent = await owner.request('POST', `/api/me/review-requests/organization/${id}/resubmit`, { body: { note: '번호와 주소를 고쳤습니다', profile: { bizNo: '222-22-22222', address: '가상시 가상로 2' } } });
    expect(sent.body).toEqual({ state: 'pending' });
    const pending = await op.request('GET', `/api/admin/organizations?status=pending&q=보완 정보 매장`);
    expect(pending.body.items.find((o: { id: string }) => o.id === id)).toMatchObject({ bizNo: '2222222222', address: '가상시 가상로 2', ceoName: '가상 대표' });
    const h = await op.request('GET', `/api/admin/tasks/organization/${id}/history`);
    // 값은 이력에 남기지 않고 고친 항목 이름만
    expect(h.body.items.at(-1)).toMatchObject({ action: 'task.resubmitted', detail: { note: '번호와 주소를 고쳤습니다', fields: ['bizNo', 'address'] } });
  });
});

describe('반려 사유·즉시 해지 사유(D6)', () => {
  it('사업 참여 반려는 사유가 있어야 하고, 신청자 알림에 사유가 들어간다', async () => {
    const id = await pendingOrg('반려 시험 매장');
    expect((await op.request('POST', `/api/admin/organizations/${id}/reject`)).body.error.code).toBe('REASON_REQUIRED');
    const r = await op.request('POST', `/api/admin/organizations/${id}/reject`, { body: { reason: '사업자 정보가 확인되지 않습니다' } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.status).toBe('closed');
    const h = await op.request('GET', `/api/admin/tasks/organization/${id}/history`);
    expect(h.body.items.at(-1)).toMatchObject({ action: 'organization.reject', detail: { reason: '사업자 정보가 확인되지 않습니다' } });
    // 닫힌 사업체 알림은 읽을 수 없으므로 사유는 My Home '내 알림'에 남는다
    expect((await owner.request('GET', '/api/org/notifications', { org: id })).status).toBe(403);
    const mine = await owner.request('GET', '/api/me/notices');
    expect(mine.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'org.rejected', orgId: id, message: expect.stringContaining('사업자 정보가 확인되지 않습니다') })]));
    // 같은 이름으로 다시 신청할 수 있다(반려된 신청은 승인 대기가 아니다)
    expect((await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '반려 시험 매장' } })).status).toBe(201);
  });

  it('즉시 해지는 전체 관리자만, 사유 필수', async () => {
    const id = await pendingOrg('즉시해지 시험 매장');
    expect((await op.request('POST', `/api/admin/organizations/${id}/close`, { body: { reason: '약관 위반' } })).status).toBe(403);
    expect((await boss.request('POST', `/api/admin/organizations/${id}/close`)).body.error.code).toBe('REASON_REQUIRED');
    expect((await boss.request('POST', `/api/admin/organizations/${id}/close`, { body: { reason: '약관 위반' } })).status).toBe(200);
  });
});

describe('내가 처리한 일·감사 기록 조회', () => {
  it('내가 처리한 일은 내 기록만, 감사 기록 조회는 전체 관리자만', async () => {
    const mine = await op.request('GET', '/api/admin/history/mine?size=100');
    expect(mine.status).toBe(200);
    expect(mine.body.total).toBeGreaterThan(0);
    expect(mine.body.items.every((r: { actorUserId: string }) => r.actorUserId === op.userId)).toBe(true);

    expect((await op.request('GET', '/api/admin/audit')).status).toBe(403);
    const all = await boss.request('GET', '/api/admin/audit?action=task.&size=2&page=1');
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ page: 1, size: 2 });
    expect(all.body.items).toHaveLength(2);
    expect(all.body.total).toBeGreaterThanOrEqual(5);
    expect(all.body.items.every((r: { action: string }) => r.action.startsWith('task.'))).toBe(true);
    const page2 = await boss.request('GET', '/api/admin/audit?action=task.&size=2&page=2');
    expect(page2.body.items[0].id).not.toBe(all.body.items[0].id);
    // 대상으로 찾기
    const [row] = all.body.items;
    const byTarget = await boss.request('GET', `/api/admin/audit?targetType=${row.targetType}&targetId=${row.targetId}`);
    expect(byTarget.body.items.every((r: { targetId: string }) => r.targetId === row.targetId)).toBe(true);
  });
});

describe('상품 검수 반려 사유', () => {
  it('반려에는 사유가 필요하다', async () => {
    const [p] = await t.db.select().from(platformAdmins).where(eq(platformAdmins.userId, boss.userId));
    expect(p).toBeTruthy();
    const bad = await boss.request('POST', '/api/admin/products/00000000-0000-4000-8000-000000000000/review', { body: { decision: 'rejected' } });
    expect(bad.status).toBe(400);
  });
});

describe('사업체 목록 쪽 나누기·상세', () => {
  it('검색·쪽 나누기와 상세 서랍 자료', async () => {
    const tag = `쪽나눔${Date.now().toString(36)}`;
    const a = await pendingOrg(`${tag} 가`);
    await pendingOrg(`${tag} 나`);
    const p1 = await op.request('GET', `/api/admin/organizations?status=pending&q=${encodeURIComponent(tag)}&size=1`);
    expect(p1.body).toMatchObject({ total: 2, page: 1, size: 1 });
    const p2 = await op.request('GET', `/api/admin/organizations?status=pending&q=${encodeURIComponent(tag)}&size=1&page=2`);
    expect(p2.body.items[0].id).not.toBe(p1.body.items[0].id);

    await op.request('POST', `/api/admin/tasks/organization/${a}`, { body: { action: 'claim' } });
    const d = await op.request('GET', `/api/admin/organizations/${a}/detail`);
    expect(d.status).toBe(200);
    expect(d.body.org.name).toBe(`${tag} 가`);
    expect(d.body.members).toEqual([expect.objectContaining({ userId: owner.userId, role: 'owner' })]);
    expect(d.body.mark).toMatchObject({ state: 'in_review', assigneeUserId: op.userId });
    expect(d.body.subscription).toBeNull();
    expect((await owner.request('GET', `/api/admin/organizations/${a}/detail`)).status).toBe(403);
  });
});
