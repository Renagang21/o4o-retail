import { eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jobRuns, requestLimits, subscriptions } from '../src/db/schema/index.js';
import { expectedJobs, jobStatus, purgeOpsRecords, recordJobRun } from '../src/jobs.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 운영 안전장치 수용시험: 요청 제한(여러 서버가 DB 로 함께 셈) · 정기 작업 실행 기록·늦음 표시 · 운영 기록 정리 ·
 * 한 매장이 여러 협동조합에 참여해도 구독(요금)은 하나.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp({ env: { RATE_LIMITS: 'on' } });
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('요청 제한', () => {
  it('PC 연결 시도는 10분에 10번까지, 넘으면 429 와 다시 시도할 시간을 알려준다', async () => {
    await t.db.delete(requestLimits).where(like(requestLimits.key, 'pc-pair:%'));
    const pair = () => t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: 'ZZZZZZZZ', name: '시험 PC' } });
    for (let i = 0; i < 10; i++) expect((await pair()).statusCode).not.toBe(429);
    const limited = await pair();
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(JSON.parse(limited.body).error.code).toBe('RATE_LIMITED');
    // 원래 IP 는 저장하지 않는다(해시만)
    const rows = await t.db.select().from(requestLimits).where(like(requestLimits.key, 'pc-pair:%'));
    expect(rows.every((r) => !r.key.includes('127.0.0.1'))).toBe(true);
    // 다른 규칙은 따로 센다
    expect((await t.app.inject({ method: 'GET', url: '/api/public/features' })).statusCode).toBe(200);
  });

  it('공개 화면은 제한에 걸려도 안내 화면(HTML)을 보이고, 공개 이미지는 세지 않는다', async () => {
    await t.db.delete(requestLimits).where(like(requestLimits.key, 'public-pages:%'));
    await t.app.inject({ method: 'GET', url: '/pub/m/00000000-0000-4000-8000-000000000000' });
    expect(await t.db.select().from(requestLimits).where(like(requestLimits.key, 'public-pages:%'))).toHaveLength(0);
    // 계수를 한도 직전으로 맞춘 뒤 한 번 더
    await t.app.inject({ method: 'GET', url: '/pub/s/unknown-screen-key' });
    await t.db.update(requestLimits).set({ count: 600 }).where(like(requestLimits.key, 'public-pages:%'));
    const limited = await t.app.inject({ method: 'GET', url: '/pub/s/unknown-screen-key' });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['content-type']).toContain('text/html');
    expect(limited.body).toContain('http-equiv="refresh"');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    const phone = await t.app.inject({ method: 'GET', url: '/pub/q/unknown-qr-code' });
    expect(phone.statusCode).toBe(429);
    expect(phone.body).toContain('다시 시도');
    await t.db.delete(requestLimits).where(like(requestLimits.key, 'public-pages:%'));
  });

  it('창이 지나면 다시 1부터 센다', async () => {
    await t.db.update(requestLimits).set({ windowStart: new Date(Date.now() - 3_600_000) }).where(like(requestLimits.key, 'pc-pair:%'));
    expect((await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: 'ZZZZZZZZ', name: '시험 PC' } })).statusCode).not.toBe(429);
  });

  it('제한을 끄면(개발·시험 기본) 세지 않는다', async () => {
    const off = await createTestApp();
    try {
      await off.db.delete(requestLimits).where(like(requestLimits.key, 'invite-accept:%'));
      await off.app.inject({ method: 'POST', url: '/api/invitations/accept', payload: {} });
      expect(await off.db.select().from(requestLimits).where(like(requestLimits.key, 'invite-accept:%'))).toHaveLength(0);
    } finally {
      await off.app.close();
    }
  });
});

describe('정기 작업 실행 기록', () => {
  it('성공·실패를 남기고, 운영자 화면에 마지막 성공·실패 수·늦음을 보인다', async () => {
    await t.db.delete(jobRuns).where(eq(jobRuns.job, 'reminders'));
    expect(await recordJobRun(t.db, 'reminders', async () => ({ sent: 3 }))).toEqual({ sent: 3 });
    await expect(recordJobRun(t.db, 'reminders', async () => Promise.reject(new Error('메일 서버 응답 없음')))).rejects.toThrow('메일 서버');

    const st = await jobStatus(t.db);
    const r = st.jobs.find((j) => j.job === 'reminders')!;
    expect(r).toMatchObject({ lastStatus: 'failed', lastError: '메일 서버 응답 없음', stale: false });
    expect(r.failures7d).toBeGreaterThanOrEqual(1);
    // 하루 넘게 성공이 없으면 늦음
    expect((await jobStatus(t.db, new Date(Date.now() + 27 * 3_600_000))).jobs.find((j) => j.job === 'reminders')!.stale).toBe(true);

    const owner = await signUp(t, 'job-owner');
    expect((await owner.request('GET', '/api/admin/jobs')).status).toBe(403);
    const view = await admin.request('GET', '/api/admin/jobs');
    expect(view.status).toBe(200);
    // 시험 서버는 메일(SMTP)이 없어 메일 발송 작업은 점검하지 않는다. 구독 작업은 그대로 점검한다
    expect(view.body.jobs.map((j: { job: string }) => j.job)).toEqual(['billing-renew', 'storage-purge', 'reminders', 'ops-alerts', 'pc-leases']);
  });

  it('점검 대상 작업: o4o-retail 운영(메일 켜짐)은 6개 그대로, 메일이 없으면 메일 발송 제외, 구독 없는 서비스는 자동결제·마감 알림 제외', () => {
    expect(expectedJobs({ subscription: true, mail: true })).toEqual(['billing-renew', 'storage-purge', 'mail-dispatch', 'reminders', 'ops-alerts', 'pc-leases']);
    expect(expectedJobs({ subscription: true, mail: false })).not.toContain('mail-dispatch');
    expect(expectedJobs({ subscription: false, mail: true })).toEqual(['storage-purge', 'mail-dispatch', 'ops-alerts', 'pc-leases']);
    expect(expectedJobs({ subscription: false, mail: false })).toEqual(['storage-purge', 'ops-alerts', 'pc-leases']);
  });

  it('운영 기록 정리: 하루 지난 요청 계수와 90일 지난 작업 기록을 지운다', async () => {
    await t.db.insert(requestLimits).values({ key: 'old-rule:x', windowStart: new Date(Date.now() - 2 * 86_400_000) }).onConflictDoNothing();
    const [old] = await t.db.insert(jobRuns).values({ job: 'reminders', status: 'ok', startedAt: new Date(Date.now() - 91 * 86_400_000) }).returning();
    const res = await purgeOpsRecords(t.db);
    expect(res.requestLimits).toBeGreaterThanOrEqual(1);
    expect(res.jobRuns).toBeGreaterThanOrEqual(1);
    expect(await t.db.select().from(jobRuns).where(eq(jobRuns.id, old!.id))).toHaveLength(0);
  });
});

describe('여러 협동조합 참여와 구독', () => {
  it('두 협동조합에 참여한 매장도 구독(요금)은 매장 하나에 하나다', async () => {
    const storeOwner = await signUp(t, 'multi-store');
    const store = await activeOrg(admin, storeOwner, 'store', '두 조합 매장');
    for (const label of ['coopa', 'coopb']) {
      const co = await signUp(t, label);
      const coop = await activeOrg(admin, co, 'cooperative', `${label} 협동조합`);
      expect((await storeOwner.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: coop } })).status).toBe(201);
      expect((await co.request('POST', `/api/org/cooperative-members/${store}/approve`, { org: coop })).status).toBe(200);
    }
    await storeOwner.request('GET', '/api/org/billing', { org: store });
    await storeOwner.request('GET', '/api/org/billing', { org: store });
    expect(await t.db.select().from(subscriptions).where(eq(subscriptions.orgId, store))).toHaveLength(1);
  });
});
