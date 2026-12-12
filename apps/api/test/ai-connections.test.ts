import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiConnectionUsage, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, organizations, platformAdmins, session } from '../src/db/schema/index.js';
import { errorKindOf, normalizeErrorCode, summarizeAiConnections, usageRecorder, usageWriteLimit, AI_SUMMARY_MIN_GROUP } from '../src/modules/ai-connections.js';
import { runRetention } from '../src/retention.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 외부 AI 연결 상태(팀장 배정 2026-12-12): 내 연결 상태 API·MCP 최근 호출 기록·운영자 집계.
 * 연결(동의)·토큰·실제 호출을 따로 보이고, 토큰·IP·질문·결과·식별자를 내보내거나 저장하지 않는다.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let gpt: ReturnType<typeof mcpClient>;
let claude: ReturnType<typeof mcpClient>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  gpt = mcpClient(t, 'https://chatgpt.com/connector_platform_oauth_redirect');
  claude = mcpClient(t, 'https://claude.ai/api/mcp/auth_callback');
  admin = await signUp(t, 'aic-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

type Status = {
  consentId: string;
  clientName: string;
  channel: string;
  scopes: string[];
  connectedAt: string | null;
  clientDisabled: boolean;
  tokenState: string;
  lastTokenAt: string | null;
  lastCallAt: string | null;
  lastCallOk: boolean | null;
  lastErrorCode: string | null;
  lastErrorKind: string | null;
  lastSuccessAt: string | null;
};
const mine = async (u: Client) => {
  const r = await u.request('GET', '/api/me/ai-connections');
  expect(r.status).toBe(200);
  return r.body as Status[];
};
const consentIdOf = async (u: Client, clientId: string) =>
  (await t.db.select({ id: oauthConsent.id }).from(oauthConsent).where(and(eq(oauthConsent.userId, u.userId), eq(oauthConsent.clientId, clientId))))[0]!.id;

describe('GET /api/me/ai-connections', () => {
  it('로그인이 필요하고, 연결이 없으면 빈 목록', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/me/ai-connections' })).statusCode).toBe(401);
    const u = await signUp(t, 'aic-empty');
    expect(await mine(u)).toEqual([]);
  });

  it('연결·토큰·실제 호출을 따로 보인다: 연결 직후는 호출 기록 없음(null), 도구 호출 뒤 성공, 실패는 코드·종류', async () => {
    const u = await signUp(t, 'aic-flow');
    const c = await gpt.connect(u, 'retail:read offline_access');
    let [s] = await mine(u);
    expect(s).toMatchObject({ consentId: await consentIdOf(u, c.clientId), channel: 'chatgpt', clientName: 'Test AI', clientDisabled: false, tokenState: 'active' });
    expect(s!.scopes).toContain('retail:read');
    expect(s!.lastTokenAt).not.toBeNull();
    expect(s!.lastCallOk).toBeNull(); // 아직 확인 못 함: 정상이라고 하지 않는다
    expect(s!.lastCallAt).toBeNull();

    // 목록 조회·초기화는 호출로 세지 않는다
    expect((await gpt.rpc(c.accessToken, 'tools/list')).status).toBe(200);
    await t.aiUsage.flush();
    expect((await mine(u))[0]!.lastCallAt).toBeNull();

    expect((await gpt.call(c.accessToken, 'workspace')).ok).toBe(true);
    await t.aiUsage.flush();
    [s] = await mine(u);
    expect(s!.lastCallOk).toBe(true);
    expect(s!.lastCallAt).not.toBeNull();
    expect(s!.lastSuccessAt).toBe(s!.lastCallAt);
    expect(s!.lastErrorCode).toBeNull();

    // 입력 형식 오류: request(AI 가 고쳐 다시 부를 일)
    const bad = await gpt.call(c.accessToken, 'list_listings', { orgId: 'not-a-uuid' });
    expect(bad.ok).toBe(false);
    await t.aiUsage.flush();
    [s] = await mine(u);
    expect(s).toMatchObject({ lastCallOk: false, lastErrorCode: 'INVALID_TOOL_INPUT', lastErrorKind: 'request' });
    expect(s!.lastSuccessAt).not.toBeNull(); // 마지막 성공은 남는다

    // 소속이 아닌 사업체: 권한 쪽 실패
    const denied = await gpt.call(c.accessToken, 'list_listings', { orgId: '00000000-0000-4000-8000-000000000000' });
    expect(denied.ok).toBe(false);
    await t.aiUsage.flush();
    [s] = await mine(u);
    expect(s!.lastCallOk).toBe(false);
    expect(['access', 'request']).toContain(s!.lastErrorKind);
    expect(s!.lastErrorCode).toMatch(/^[A-Z][A-Z0-9_]+$/);

    // 다시 성공하면 오류 칸이 비워진다
    expect((await gpt.call(c.accessToken, 'workspace')).ok).toBe(true);
    await t.aiUsage.flush();
    [s] = await mine(u);
    expect(s).toMatchObject({ lastCallOk: true, lastErrorCode: null, lastErrorKind: null });
  });

  it('토큰·식별자·IP·사용자 정보를 내보내지 않고, 저장 표에도 내용이 없다', async () => {
    const u = await signUp(t, 'aic-secret');
    const c = await claude.connect(u, 'retail:read offline_access');
    await claude.call(c.accessToken, 'workspace');
    await t.aiUsage.flush();
    const r = await u.request('GET', '/api/me/ai-connections');
    const text = JSON.stringify(r.body);
    expect(text).not.toContain(c.accessToken);
    expect(text).not.toContain(c.refreshToken!);
    expect(text).not.toContain(c.clientId);
    expect(text).not.toContain(u.userId);
    expect(text).not.toContain(u.email);
    expect(text).not.toMatch(/127\.0\.0\.1|ipAddress|userAgent/i);
    expect(r.body[0].channel).toBe('general');
    // 저장 표의 칸: 시각·성공 여부·코드·종류뿐
    const cols = await t.db.execute<{ column_name: string }>(sql`select column_name from information_schema.columns where table_name = 'ai_connection_usage' order by column_name`);
    expect(cols.rows.map((x) => x.column_name)).toEqual([
      'client_id', 'last_call_at', 'last_call_ok', 'last_error_code', 'last_error_kind', 'last_failure_at', 'last_success_at', 'user_id',
    ]);
  });

  it('본인 연결만 보인다', async () => {
    const a = await signUp(t, 'aic-a');
    const b = await signUp(t, 'aic-b');
    await gpt.connect(a, 'retail:read');
    expect((await mine(a)).length).toBe(1);
    expect(await mine(b)).toEqual([]);
  });

  it('토큰 상태: 갱신 토큰 없음(none)·만료(expired)·끊김(revoked)·차단된 클라이언트', async () => {
    const u = await signUp(t, 'aic-token');
    const noOffline = await gpt.connect(u, 'retail:read');
    const withOffline = await claude.connect(u, 'retail:read offline_access');
    const by = async (clientId: string) => {
      const id = await consentIdOf(u, clientId);
      return (await mine(u)).find((s) => s.consentId === id)!;
    };
    expect((await by(noOffline.clientId)).tokenState).toBe('none');
    expect((await by(noOffline.clientId)).lastTokenAt).toBeNull();
    expect((await by(withOffline.clientId)).tokenState).toBe('active');

    await t.db.update(oauthRefreshToken).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(oauthRefreshToken.clientId, withOffline.clientId));
    expect((await by(withOffline.clientId)).tokenState).toBe('expired');
    await t.db.update(oauthRefreshToken).set({ revoked: new Date() }).where(eq(oauthRefreshToken.clientId, withOffline.clientId));
    expect((await by(withOffline.clientId)).tokenState).toBe('revoked');

    // 갱신하면 새 토큰 시각이 생긴다(실제 도구 호출 시각과 따로)
    const fresh = await claude.connect(u, 'retail:read offline_access');
    const t0 = (await by(fresh.clientId)).lastTokenAt!;
    await new Promise((r) => setTimeout(r, 1100));
    expect((await claude.refresh(fresh.clientId, fresh.refreshToken!)).status).toBe(200);
    const after = await by(fresh.clientId);
    expect(after.tokenState).toBe('active');
    expect(new Date(after.lastTokenAt!).getTime()).toBeGreaterThan(new Date(t0).getTime());
    expect(after.lastCallAt).toBeNull();

    await t.db.update(oauthClient).set({ disabled: true }).where(eq(oauthClient.clientId, fresh.clientId));
    expect((await by(fresh.clientId)).clientDisabled).toBe(true);
  });

  it('연결을 해제했다가 다시 연결하면 그 전 호출·토큰은 새 연결의 것으로 보이지 않는다', async () => {
    const u = await signUp(t, 'aic-reconnect');
    const c = await gpt.connect(u, 'retail:read offline_access');
    await gpt.call(c.accessToken, 'workspace');
    await t.aiUsage.flush();
    expect((await mine(u))[0]!.lastCallOk).toBe(true);
    // 다시 동의한 것처럼 동의 시각을 뒤로 민다
    await t.db.update(oauthConsent).set({ createdAt: new Date(Date.now() + 60_000) }).where(eq(oauthConsent.clientId, c.clientId));
    const [s] = await mine(u);
    expect(s).toMatchObject({ lastCallAt: null, lastCallOk: null, lastSuccessAt: null, tokenState: 'none', lastTokenAt: null });
  });
});

describe('MCP 최근 호출 기록', () => {
  it('인증되지 않은 호출·틀린 토큰은 기록하지 않는다', async () => {
    const before = (await t.db.select({ n: sql<number>`count(*)::int` }).from(aiConnectionUsage))[0]!.n;
    expect((await gpt.rpc(null, 'tools/call', { name: 'workspace', arguments: {} })).status).toBe(401);
    expect((await gpt.rpc('not-a-token', 'tools/call', { name: 'workspace', arguments: {} })).status).toBe(401);
    await t.aiUsage.flush();
    expect((await t.db.select({ n: sql<number>`count(*)::int` }).from(aiConnectionUsage))[0]!.n).toBe(before);
  });

  it('같은 연결에 동시 호출이 몰려도 업무 응답은 모두 정상이고, 기록은 연결마다 한 줄·적은 쓰기', async () => {
    const u = await signUp(t, 'aic-burst');
    const c = await gpt.connect(u, 'retail:read');
    const before = t.aiUsage.stats.written;
    const results = await Promise.all(Array.from({ length: 30 }, () => gpt.rpc(c.accessToken, 'tools/call', { name: 'workspace', arguments: {} })));
    for (const r of results) expect(r.status).toBe(200);
    await t.aiUsage.flush();
    const rows = await t.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.userId, u.userId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.lastCallOk).toBe(true);
    // 같은 상태는 1분에 한 번만 쓴다(첫 쓰기 + 진행 중일 때 들어온 마지막 하나까지)
    expect(t.aiUsage.stats.written - before).toBeLessThanOrEqual(2);
  });

  it('기록 쓰기가 실패해도 던지지 않고, 동시 쓰기 상한을 넘으면 건너뛴다', async () => {
    const broken = {
      insert: () => ({ values: () => ({ onConflictDoUpdate: () => Promise.reject(Object.assign(new Error('secret raw text'), { code: '57P01' })) }) }),
    } as unknown as Parameters<typeof usageRecorder>[0];
    const warnings: object[] = [];
    const rec = usageRecorder(broken, { log: { warn: (o) => warnings.push(o) } });
    expect(() => rec.record('u', 'c', { ok: true })).not.toThrow();
    await rec.flush();
    expect(rec.stats.failed).toBe(1);
    expect(JSON.stringify(warnings)).not.toContain('secret raw text');

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = {
      insert: () => ({ values: () => ({ onConflictDoUpdate: () => gate }) }),
    } as unknown as Parameters<typeof usageRecorder>[0];
    const capped = usageRecorder(slow, { maxInflight: 2 });
    for (let i = 0; i < 5; i++) capped.record(`u${i}`, 'c', { ok: true });
    expect(capped.stats.dropped).toBe(3);
    release();
    await capped.flush();
    expect(capped.stats.written).toBe(2);
  });

  it('DB 연결 묶음이 바쁘면 기록을 기다리지 않고 건너뛰고, 상한은 풀 크기에 맞춘다', async () => {
    expect(usageWriteLimit(5)).toBe(1);
    expect(usageWriteLimit(9)).toBe(1);
    expect(usageWriteLimit(10)).toBe(2);
    let writes = 0;
    const counting = {
      insert: () => ({ values: () => ({ onConflictDoUpdate: () => ((writes++), Promise.resolve()) }) }),
    } as unknown as Parameters<typeof usageRecorder>[0];
    let busy = true;
    const rec = usageRecorder(counting, { poolBusy: () => busy });
    rec.record('u', 'c', { ok: true });
    await rec.flush();
    expect(writes).toBe(0);
    expect(rec.stats.dropped).toBe(1);
    // 건너뛴 결과는 기억하지 않으므로 풀이 풀리면 다음 호출에 바로 쓴다
    busy = false;
    rec.record('u', 'c', { ok: true });
    await rec.flush();
    expect(writes).toBe(1);
    // 확인 함수가 실패하면 바쁜 것으로 본다
    const throwing = usageRecorder(counting, { poolBusy: () => { throw new Error('x'); } });
    throwing.record('u2', 'c', { ok: true });
    await throwing.flush();
    expect(writes).toBe(1);
  });

  it('많은 연결의 동시 기록: 실제 DB 에 연결마다 한 줄, 늦게 온 옛 결과가 새 결과를 덮지 않는다', async () => {
    const users = await Promise.all(Array.from({ length: 8 }, (_, i) => signUp(t, `aic-load-${i}`)));
    const conns = [];
    for (const u of users) conns.push({ u, c: await claude.connect(u, 'retail:read') });
    let clock = Date.now();
    const rec = usageRecorder(t.db, { now: () => new Date(clock), maxInflight: 16 });
    for (let round = 0; round < 25; round++) {
      clock += 1000;
      for (const { u, c } of conns) rec.record(u.userId, c.clientId, round % 2 ? { ok: true } : { ok: false, code: 'NOT_FOUND', kind: 'request' });
    }
    await rec.flush();
    expect(rec.stats.failed).toBe(0);
    const rows = await t.db.select().from(aiConnectionUsage).where(sql`${aiConnectionUsage.userId} in ${users.map((u) => u.userId)}`);
    expect(rows).toHaveLength(users.length);
    // 마지막 라운드(24, 짝수)는 실패
    for (const r of rows) expect(r).toMatchObject({ lastCallOk: false, lastErrorCode: 'NOT_FOUND' });

    // 옛 시각의 결과는 새 결과를 덮지 않는다(다른 인스턴스가 늦게 쓴 경우)
    const old = usageRecorder(t.db, { now: () => new Date(clock - 3600_000) });
    old.record(users[0]!.userId, conns[0]!.c.clientId, { ok: true });
    await old.flush();
    const [kept] = await t.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.userId, users[0]!.userId));
    expect(kept!.lastCallOk).toBe(false);
  });

  it('오류 코드 정리·실패 종류', () => {
    expect(normalizeErrorCode('NOT_FOUND')).toBe('NOT_FOUND');
    expect(normalizeErrorCode('relation "x" does not exist')).toBe('OTHER');
    expect(normalizeErrorCode('a@b.com')).toBe('OTHER');
    expect(normalizeErrorCode(undefined)).toBe('OTHER');
    expect(errorKindOf(400)).toBe('request');
    expect(errorKindOf(404)).toBe('request');
    expect(errorKindOf(403)).toBe('access');
    expect(errorKindOf(429)).toBe('limit');
    expect(errorKindOf(500)).toBe('server');
    expect(errorKindOf(undefined)).toBe('server');
  });

  it('DB 제약: 코드 형식이 다르면 거부', async () => {
    const u = await signUp(t, 'aic-ck');
    const c = await gpt.connect(u, 'retail:read');
    await expect(
      t.db.insert(aiConnectionUsage).values({ userId: u.userId, clientId: c.clientId, lastCallAt: new Date(), lastCallOk: false, lastErrorCode: 'raw error text' }),
    ).rejects.toThrow();
  });

  it('회원 탈퇴 때 호출 기록도 지운다', async () => {
    const u = await signUp(t, 'aic-withdraw');
    const c = await gpt.connect(u, 'retail:read');
    await gpt.call(c.accessToken, 'workspace');
    await t.aiUsage.flush();
    expect(await t.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.userId, u.userId))).toHaveLength(1);
    expect((await u.request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴' } })).status).toBe(200);
    expect(await t.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.userId, u.userId))).toHaveLength(0);
  });

  it('연결 해제 때 이용 기록을 바로 지우고, 정리 작업은 동의 없는 기록을 지운다', async () => {
    const u = await signUp(t, 'aic-retention');
    const kept = await gpt.connect(u, 'retail:read');
    const gone = await claude.connect(u, 'retail:read');
    const long = new Date(Date.now() - 100 * 86400_000);
    await t.db.insert(aiConnectionUsage).values([
      { userId: u.userId, clientId: kept.clientId, lastCallAt: long, lastCallOk: true },
      { userId: u.userId, clientId: gone.clientId, lastCallAt: long, lastCallOk: true },
    ]);
    await claude.revokeConsent(u, gone.clientId);
    expect((await t.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.userId, u.userId))).map((r) => r.clientId)).toEqual([kept.clientId]);
    await runRetention(t.db);
    const left = await t.db.select({ clientId: aiConnectionUsage.clientId }).from(aiConnectionUsage).where(eq(aiConnectionUsage.userId, u.userId));
    expect(left.map((r) => r.clientId)).toEqual([kept.clientId]);
  });
});

describe('개인정보 단순화', () => {
  it('정리 작업은 끝난 토큰만 지우고 살아 있는 토큰은 둔다', async () => {
    const u = await signUp(t, 'aic-tokens');
    await gpt.connect(u, 'retail:read offline_access');
    const old = new Date(Date.now() - 3 * 86400_000);
    await t.db.update(oauthAccessToken).set({ expiresAt: old }).where(eq(oauthAccessToken.userId, u.userId));
    await runRetention(t.db);
    expect(await t.db.select().from(oauthAccessToken).where(eq(oauthAccessToken.userId, u.userId))).toHaveLength(0);
    expect(await t.db.select().from(oauthRefreshToken).where(eq(oauthRefreshToken.userId, u.userId))).toHaveLength(1);
  });

  it('회원 로그인 세션에 IP·브라우저 정보를 남기지 않는다', async () => {
    const u = await signUp(t, 'aic-session');
    const rows = await t.db.select().from(session).where(eq(session.userId, u.userId));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect([r.ipAddress, r.userAgent]).toEqual([null, null]);
  });
});

describe('운영자 집계 (GET /api/admin/connections 의 ai.callStatus)', () => {
  it('admin.system 만, 건수만(사람·클라이언트 식별 없음), 작은 수는 숨김', async () => {
    const r = await admin.request('GET', '/api/admin/connections');
    expect(r.status).toBe(200);
    const cs = r.body.ai.callStatus;
    expect(cs).toMatchObject({ minGroup: AI_SUMMARY_MIN_GROUP, excludesSandbox: true });
    for (const v of [cs.connections.chatgpt, cs.connections.general, cs.tokenUnusable, cs.failing7d, cs.called7d]) {
      expect(v === null || (typeof v === 'number' && (v === 0 || v >= AI_SUMMARY_MIN_GROUP))).toBe(true);
    }
    const text = JSON.stringify(r.body);
    expect(text).not.toContain('Test AI');
    expect(text).not.toContain('@');
    const member = await signUp(t, 'aic-member');
    expect((await member.request('GET', '/api/admin/connections')).status).toBe(403);
    const op = await signUp(t, 'aic-op');
    await t.db.insert(platformAdmins).values({ userId: op.userId, role: 'operator', duties: ['members'] });
    expect((await op.request('GET', '/api/admin/connections')).status).toBe(403);
  });

  it('시험·심사용 사업체 회원의 연결은 세지 않는다', async () => {
    const now = new Date();
    const base = await summarizeAiConnections(t.db, now);
    const owner = await signUp(t, 'aic-sbx-owner');
    const orgId = await activeOrg(admin, owner, 'store', '집계 제외 시험 매장');
    await t.db.update(organizations).set({ sandbox: true }).where(eq(organizations.id, orgId));
    for (let i = 0; i < AI_SUMMARY_MIN_GROUP + 1; i++) {
      const c = await gpt.connect(owner, 'retail:read');
      await t.db.insert(aiConnectionUsage).values({ userId: owner.userId, clientId: c.clientId, lastCallAt: now, lastCallOk: false, lastErrorCode: 'INTERNAL', lastErrorKind: 'server', lastFailureAt: now });
    }
    expect(await summarizeAiConnections(t.db, now)).toEqual(base);
  });

  it('실제 회원 연결은 종류별로 세고, 최근 7일 실패·토큰 못 씀을 센다', async () => {
    const now = new Date();
    const raw = async () => {
      const r = await t.db.execute<{ n: number }>(sql`select count(*)::int as n from oauth_consent`);
      return r.rows[0]!.n;
    };
    const total0 = await raw();
    const users = await Promise.all(Array.from({ length: AI_SUMMARY_MIN_GROUP }, (_, i) => signUp(t, `aic-real-${i}`)));
    for (const u of users) {
      const c = await gpt.connect(u, 'retail:read');
      await t.db.insert(aiConnectionUsage).values({ userId: u.userId, clientId: c.clientId, lastCallAt: now, lastCallOk: false, lastErrorCode: 'INTERNAL', lastErrorKind: 'server', lastFailureAt: now });
    }
    expect(await raw()).toBe(total0 + users.length);
    const s = await summarizeAiConnections(t.db, now);
    expect(s.connections.chatgpt).toBeGreaterThanOrEqual(AI_SUMMARY_MIN_GROUP);
    expect(s.failing7d).toBeGreaterThanOrEqual(AI_SUMMARY_MIN_GROUP);
    expect(s.called7d).toBeGreaterThanOrEqual(AI_SUMMARY_MIN_GROUP);
    // offline_access 없이 연결했으므로 쓸 수 있는 갱신 토큰이 없다
    expect(s.tokenUnusable).toBeGreaterThanOrEqual(AI_SUMMARY_MIN_GROUP);
    // 8일 전 실패는 최근 7일에 넣지 않는다
    const later = await summarizeAiConnections(t.db, new Date(now.getTime() + 8 * 86400_000));
    expect((later.failing7d ?? 0)).toBeLessThan(s.failing7d!);
  });
});
