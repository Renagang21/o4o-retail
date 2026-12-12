import { adminDuties, adminScreens, adminWorks, canDoAdminWork, legacyAdminAnchors } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, auditLogs, platformAdmins, user } from '../src/db/schema/index.js';
import { bootstrapAdmin } from '../src/modules/staff.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * 전체 관리자·업무 운영자 분리(IR-O4O-RETAIL-ADMIN-OPERATOR A1, 대표자 결정 D1~D5).
 * 한 주소 방식(일반 로그인 + 원장)으로 판정 규칙을 시험한다. admin. 주소의 Google 전용 세션은 spaces.test.ts.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let boss: Client;

beforeAll(async () => {
  t = await createTestApp();
  boss = await signUp(t, 'staff-boss');
  await makeAdmin(t, boss);
});
afterAll(async () => {
  await t?.app.close();
});

const linkGoogle = (c: Client) =>
  t.db.insert(account).values({ id: randomUUID(), accountId: `g-${randomUUID()}`, providerId: 'google', userId: c.userId, createdAt: new Date(), updatedAt: new Date() });

async function inviteAndAccept(c: Client, role: 'admin' | 'operator', duties: string[] = []) {
  const inv = await boss.request('POST', '/api/admin/staff/invitations', { body: { email: c.email, role, duties } });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  await linkGoogle(c);
  const acc = await c.request('POST', '/api/staff-invitations/accept', { body: { token: inv.body.token } });
  expect(acc.status, JSON.stringify(acc.body)).toBe(200);
  return acc.body;
}

describe('업무 등록부', () => {
  it('위임 묶음은 6개이고, 전체 관리자 전용 업무는 운영자에게 열리지 않는다', () => {
    expect(adminDuties).toEqual(['members', 'products', 'cooperation', 'content', 'support', 'usage']);
    const all = { role: 'operator' as const, duties: adminDuties };
    for (const [key, w] of Object.entries(adminWorks)) {
      const k = key as keyof typeof adminWorks;
      expect(canDoAdminWork({ role: 'admin', duties: [] }, k)).toBe(true);
      expect(canDoAdminWork(all, k), key).toBe(w.level !== 'admin');
      expect(canDoAdminWork({ role: 'operator', duties: [] }, k), key).toBe(w.level === 'any');
    }
  });

  it('대표자 결정 D2: 전체 관리자 전용 업무', () => {
    const adminOnly = Object.entries(adminWorks).filter(([, w]) => w.level === 'admin').map(([k]) => k);
    expect(adminOnly).toEqual(
      expect.arrayContaining(['admin.billing.refund', 'admin.billing.price', 'admin.orgs.termination', 'admin.legal', 'admin.users.withdraw', 'admin.users.withdrawn', 'admin.purge', 'admin.ai', 'admin.staff', 'admin.products.edit']),
    );
  });
});

describe('기존 관리자', () => {
  it('넓히기 전 행(역할 칸 없음)은 전체 관리자로 그대로 쓴다', async () => {
    const [row] = await t.db.select().from(platformAdmins).where(eq(platformAdmins.userId, boss.userId));
    expect(row).toMatchObject({ role: 'admin', duties: [], revokedAt: null });
    const s = await boss.request('GET', '/api/admin/session');
    expect(s.status).toBe(200);
    expect(s.body.role).toBe('admin');
    expect(s.body.works).toEqual(Object.keys(adminWorks));
    expect((await boss.request('GET', '/api/admin/policies')).status).toBe(200);
  });
});

describe('초대 → 본인 수락', () => {
  it('운영자는 담당 업무를 고르지 않으면 초대할 수 없다(기본 미선택)', async () => {
    const c = await signUp(t, 'op-none');
    const res = await boss.request('POST', '/api/admin/staff/invitations', { body: { email: c.email, role: 'operator', duties: [] } });
    expect(res.status).toBe(400);
  });

  it('다른 이메일·Google 미연결이면 수락하지 못하고, 맞으면 바로 그 권한으로 쓴다', async () => {
    const op = await signUp(t, 'op-products');
    const other = await signUp(t, 'op-other');
    const inv = await boss.request('POST', '/api/admin/staff/invitations', { body: { email: op.email, role: 'operator', duties: ['products'] } });
    expect(inv.status).toBe(201);
    const wrong = await other.request('POST', '/api/staff-invitations/accept', { body: { token: inv.body.token } });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('EMAIL_MISMATCH');
    const noGoogle = await op.request('POST', '/api/staff-invitations/accept', { body: { token: inv.body.token } });
    expect(noGoogle.status).toBe(409);
    expect(noGoogle.body.error.code).toBe('GOOGLE_REQUIRED');
    await linkGoogle(op);
    const ok = await op.request('POST', '/api/staff-invitations/accept', { body: { token: inv.body.token } });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ role: 'operator', duties: ['products'] });
    // 같은 초대는 다시 쓰지 못한다
    expect((await op.request('POST', '/api/staff-invitations/accept', { body: { token: inv.body.token } })).status).toBe(404);

    const s = await op.request('GET', '/api/admin/session');
    expect(s.body).toMatchObject({ role: 'operator', duties: ['products'] });
    expect(s.body.works).toContain('products.review');
    expect(s.body.works).not.toContain('admin.legal');
    expect((await op.request('GET', '/api/admin/products')).status).toBe(200);
    const legal = await op.request('GET', '/api/admin/policies');
    expect(legal.status).toBe(403);
    expect(legal.body.error.code).toBe('ADMIN_ONLY');
    const funding = await op.request('GET', '/api/admin/fundings');
    expect(funding.status).toBe(403);
    expect(funding.body.error.code).toBe('NOT_YOUR_DUTY');
    // 운영자는 다른 사람을 지정·해제하지 못한다(재위임 없음)
    expect((await op.request('GET', '/api/admin/staff')).status).toBe(403);
    expect((await op.request('POST', '/api/admin/staff/invitations', { body: { email: 'x@example.test', role: 'operator', duties: ['products'] } })).status).toBe(403);
  });

  it('7일이 지난 초대는 수락하지 못한다', async () => {
    const c = await signUp(t, 'op-late');
    const inv = await boss.request('POST', '/api/admin/staff/invitations', { body: { email: c.email, role: 'operator', duties: ['support'] } });
    await t.db.execute(`update platform_invitations set expires_at = now() - interval '1 minute' where id = '${inv.body.id}'`);
    await linkGoogle(c);
    const res = await c.request('POST', '/api/staff-invitations/accept', { body: { token: inv.body.token } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVITE_EXPIRED');
  });
});

describe('담당 변경·해제는 다음 요청부터 반영', () => {
  it('담당을 빼면 바로 막히고, 해제하면 관리 화면 전체가 막힌다', async () => {
    const op = await signUp(t, 'op-change');
    await inviteAndAccept(op, 'operator', ['support', 'content']);
    expect((await op.request('GET', '/api/admin/inquiries')).status).toBe(200);
    const patched = await boss.request('PATCH', `/api/admin/staff/${op.userId}`, { body: { duties: ['content'] } });
    expect(patched.status).toBe(200);
    expect((await op.request('GET', '/api/admin/inquiries')).status).toBe(403);
    expect((await op.request('GET', '/api/admin/community/reports')).status).toBe(200);
    expect((await boss.request('POST', `/api/admin/staff/${op.userId}/revoke`)).status).toBe(200);
    expect((await op.request('GET', '/api/admin/session')).status).toBe(403);
    expect((await op.request('GET', '/api/admin/community/reports')).status).toBe(403);
    const logs = await t.db.select({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.targetId, op.userId));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['staff.updated', 'staff.revoked']));
  });

  it('해제한 사람을 다시 초대하면 같은 행이 되살아난다', async () => {
    const op = await signUp(t, 'op-again');
    await inviteAndAccept(op, 'operator', ['usage']);
    await boss.request('POST', `/api/admin/staff/${op.userId}/revoke`);
    const inv = await boss.request('POST', '/api/admin/staff/invitations', { body: { email: op.email, role: 'operator', duties: ['members'] } });
    const acc = await op.request('POST', '/api/staff-invitations/accept', { body: { token: inv.body.token } });
    expect(acc.status).toBe(200);
    expect((await op.request('GET', '/api/admin/organizations')).status).toBe(200);
    expect((await op.request('GET', '/api/admin/usage')).status).toBe(403);
  });
});

describe('운영 홈·알림은 담당 업무만', () => {
  it('운영자는 담당 묶음의 할 일 건수·알림만 받고, 정기 작업 오류는 전체 관리자만 본다', async () => {
    const op = await signUp(t, 'duty-support');
    await inviteAndAccept(op, 'operator', ['support']);
    const ov = await op.request('GET', '/api/admin/overview');
    expect(ov.status).toBe(200);
    expect(Object.keys(ov.body).sort()).toEqual(['inquiriesOpen', 'publicInquiriesOpen']);
    const all = await boss.request('GET', '/api/admin/overview');
    expect(Object.keys(all.body)).toContain('orgsPending');
    expect(Object.keys(all.body)).toContain('withdrawalsOpen');
    // 처리 대기 만들기: 승인 대기 사업체(회원·사업체 담당 일)
    const owner = await signUp(t, 'duty-owner');
    expect((await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '담당 알림 시험 매장' } })).status).toBe(201);
    const bossAlerts = (await boss.request('GET', '/api/admin/alerts')).body.alerts as { key: string; path: string; work: string }[];
    const pending = bossAlerts.find((a) => a.key === 'pending:orgsPending');
    expect(pending?.path).toBe('/operations/members/approvals');
    const opAlerts = (await op.request('GET', '/api/admin/alerts')).body.alerts as { key: string; work: string }[];
    expect(opAlerts.some((a) => a.key === 'pending:orgsPending')).toBe(false);
    expect(opAlerts.some((a) => a.key.startsWith('job-'))).toBe(false);
    expect(opAlerts.every((a) => a.work.startsWith('support.'))).toBe(true);
    // 세션 응답의 works 는 등록부 판정과 같다
    const sess = (await op.request('GET', '/api/admin/session')).body;
    expect(sess).toMatchObject({ role: 'operator', duties: ['support'] });
    expect(sess.works).toEqual(Object.keys(adminWorks).filter((k) => canDoAdminWork({ role: 'operator', duties: ['support'] }, k as keyof typeof adminWorks)));
  });

  it('화면 등록부: 모든 화면 주소는 /admin·/operations 아래이고, 옛 구역 주소는 모두 새 화면으로 간다', () => {
    for (const s of adminScreens) {
      expect(s.path.startsWith(s.space === 'admin' ? '/admin' : '/operations')).toBe(true);
      for (const w of s.works) expect(adminWorks[w]).toBeTruthy();
    }
    expect(new Set(adminScreens.map((s) => s.path)).size).toBe(adminScreens.length);
    for (const id of Object.values(legacyAdminAnchors)) expect(adminScreens.some((s) => s.id === id)).toBe(true);
    // 운영자 묶음 6개 모두 화면이 있다
    for (const d of adminDuties) expect(adminScreens.some((s) => s.space === 'operations' && s.works.some((w) => (adminWorks[w] as { duty?: string }).duty === d))).toBe(true);
  });
});

describe('보호 규칙', () => {
  it('자기 역할을 바꾸거나 자신을 해제할 수 없다', async () => {
    expect((await boss.request('PATCH', `/api/admin/staff/${boss.userId}`, { body: { role: 'operator', duties: ['support'] } })).body.error.code).toBe('SELF_ROLE');
    expect((await boss.request('POST', `/api/admin/staff/${boss.userId}/revoke`)).body.error.code).toBe('SELF_REVOKE');
  });

  it('마지막 전체 관리자 보호: 두 관리자가 동시에 서로를 해제해도 한 사람은 남는다', async () => {
    // 같은 시험 DB 의 다른 관리자 행을 잠시 비켜 두어 a·b 두 사람만 전체 관리자로 남긴다
    const a = await signUp(t, 'last-a');
    const b = await signUp(t, 'last-b');
    await inviteAndAccept(a, 'admin');
    await inviteAndAccept(b, 'admin');
    const others = (await t.db.select({ id: platformAdmins.userId }).from(platformAdmins).where(and(eq(platformAdmins.role, 'admin'), isNull(platformAdmins.revokedAt))))
      .map((r) => r.id)
      .filter((id) => id !== a.userId && id !== b.userId);
    await t.db.update(platformAdmins).set({ revokedAt: new Date() }).where(inArray(platformAdmins.userId, others));
    try {
      const [ra, rb] = await Promise.all([
        a.request('POST', `/api/admin/staff/${b.userId}/revoke`),
        b.request('POST', `/api/admin/staff/${a.userId}/revoke`),
      ]);
      const statuses = [ra.status, rb.status].sort();
      expect(statuses[0]).toBe(200);
      expect(statuses[1]).not.toBe(200);
      const loser = ra.status === 200 ? rb : ra;
      // 잠금 안에서 판정되면 LAST_ADMIN, 앞 요청이 먼저 끝났으면 권한 확인에서 막힌다
      expect(['LAST_ADMIN', 'FORBIDDEN']).toContain(loser.body.error.code);
      const left = await t.db.select().from(platformAdmins).where(and(inArray(platformAdmins.userId, [a.userId, b.userId]), isNull(platformAdmins.revokedAt)));
      expect(left).toHaveLength(1);
      // 남은 사람은 여전히 관리 화면을 쓴다
      const survivor = left[0]!.userId === a.userId ? a : b;
      expect((await survivor.request('GET', '/api/admin/session')).status).toBe(200);
    } finally {
      await t.db.update(platformAdmins).set({ revokedAt: null }).where(inArray(platformAdmins.userId, others));
    }
  });

  it('첫 관리자 스크립트는 전체 관리자가 이미 있으면 거절한다', async () => {
    const c = await signUp(t, 'bootstrap-late');
    await expect(bootstrapAdmin(t.db, c.email)).rejects.toThrow(/이미 전체 관리자/);
  });

  it('관리자·운영자 계정은 회원 탈퇴 처리를 할 수 없다', async () => {
    const op = await signUp(t, 'op-withdraw');
    await inviteAndAccept(op, 'operator', ['members']);
    const res = await boss.request('POST', `/api/admin/users/${op.userId}/withdraw`, { body: { reason: '시험' } });
    expect(res.status).toBe(409);
  });
});
