import type { AiCallErrorKind, AiConnectionStatus, AiConnectionSummary, AiTokenState } from '@o4o-retail/shared';
import { desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { aiChannelOf } from '../ai-channel.js';
import type { Db } from '../db/client.js';
import { aiConnectionUsage, oauthClient, oauthConsent, oauthRefreshToken } from '../db/schema/index.js';
import { requireActor, type RequestContext } from '../http/context.js';

/*
 * 외부 AI 연결 상태 (팀장 배정 2026-12-12, 개발 2 화면 #69 연계).
 *
 * 세 가지를 따로 본다. 하나가 있다고 다른 것이 정상이라고 보지 않는다.
 *  1) 연결(동의): oauth_consent 행이 있음.
 *  2) 토큰: 갱신 토큰(oauth_refresh_token)의 상태. 접근 토큰은 1시간짜리 서명 토큰이라 DB 에 없다.
 *  3) 실제 호출: MCP 도구 호출의 마지막 결과(ai_connection_usage, 사용자 × 클라이언트 한 줄).
 *
 * 저장하는 것: 시각·성공 여부·정리된 오류 코드·실패 종류. 질문·도구 이름과 입력·결과·토큰·IP·예외 원문은 저장하지 않는다.
 * 호출마다 쌓지 않고(감사 기록 아님) 덮어쓴다. 기록 실패는 업무 응답을 막지 않는다.
 */

/** 같은 상태(성공/같은 오류)면 이 간격 안의 호출은 다시 쓰지 않는다. 상태가 바뀌면 바로 쓴다 */
export const AI_USAGE_WRITE_INTERVAL_MS = 60_000;
/**
 * 한 인스턴스에서 동시에 진행하는 기록 쓰기 상한. DB 연결 묶음(DB_POOL_MAX)을 업무 요청에 남겨 두려고 작게 둔다:
 * 풀 10 미만(운영 5)이면 1, 그 이상이면 2. 넘으면 이번 기록은 건너뛴다(병합·배포 검토 지적 2026-12-12)
 */
export const usageWriteLimit = (poolMax: number) => (poolMax >= 10 ? 2 : 1);
/** 최근 쓴 연결 기억 상한(인스턴스 메모리) */
const RECENT_MAX = 50_000;
/** 운영자 집계에서 이 수 미만(1 이상)은 숨긴다 */
export const AI_SUMMARY_MIN_GROUP = 5;

export type CallOutcome = { ok: true } | { ok: false; code: string; kind: AiCallErrorKind };

/** 오류 코드는 대문자·숫자·밑줄 코드만 남긴다(예외 원문·사용자 입력이 섞여 들어오지 않게). 다르면 OTHER */
export function normalizeErrorCode(code: unknown): string {
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,47}$/.test(code) ? code : 'OTHER';
}

/** HTTP 상태로 실패 종류를 정한다. 상태를 모르면 서버 오류로 본다 */
export function errorKindOf(status: number | undefined): AiCallErrorKind {
  if (status === undefined || status >= 500) return 'server';
  if (status === 429) return 'limit';
  if (status === 401 || status === 403) return 'access';
  return 'request';
}

export interface UsageRecorder {
  /** 기다릴 필요 없다. 실패해도 던지지 않는다 */
  record(userId: string, clientId: string, outcome: CallOutcome): void;
  /** 시험용: 진행 중인 기록이 모두 끝날 때까지 */
  flush(): Promise<void>;
  readonly stats: { written: number; skipped: number; dropped: number; failed: number };
}

export function usageRecorder(
  db: Db,
  opts: {
    now?: () => Date;
    log?: { warn: (o: object, msg: string) => void };
    intervalMs?: number;
    maxInflight?: number;
    /** DB 연결 묶음이 바쁜지(빈 연결이 없거나 기다리는 요청이 있음). 바쁘면 기록을 기다리지 않고 건너뛴다 */
    poolBusy?: () => boolean;
  } = {},
): UsageRecorder {
  const interval = opts.intervalMs ?? AI_USAGE_WRITE_INTERVAL_MS;
  const maxInflight = opts.maxInflight ?? 1;
  const busy = () => {
    try {
      return opts.poolBusy?.() === true;
    } catch {
      return true;
    }
  };
  const recent = new Map<string, { at: number; sig: string }>();
  /** 연결마다 진행 중인 쓰기 하나와, 그동안 들어온 마지막 결과 하나 */
  const running = new Map<string, Promise<void>>();
  const queued = new Map<string, { userId: string; clientId: string; outcome: CallOutcome; at: Date }>();
  const stats = { written: 0, skipped: 0, dropped: 0, failed: 0 };

  const write = async (userId: string, clientId: string, outcome: CallOutcome, at: Date) => {
    const failed = !outcome.ok;
    await db
      .insert(aiConnectionUsage)
      .values({
        userId,
        clientId,
        lastCallAt: at,
        lastCallOk: outcome.ok,
        lastErrorCode: outcome.ok ? null : outcome.code,
        lastErrorKind: outcome.ok ? null : outcome.kind,
        lastSuccessAt: outcome.ok ? at : null,
        lastFailureAt: failed ? at : null,
      })
      .onConflictDoUpdate({
        target: [aiConnectionUsage.userId, aiConnectionUsage.clientId],
        set: {
          lastCallAt: sql`excluded.last_call_at`,
          lastCallOk: sql`excluded.last_call_ok`,
          lastErrorCode: sql`excluded.last_error_code`,
          lastErrorKind: sql`excluded.last_error_kind`,
          lastSuccessAt: sql`coalesce(excluded.last_success_at, ${aiConnectionUsage.lastSuccessAt})`,
          lastFailureAt: sql`coalesce(excluded.last_failure_at, ${aiConnectionUsage.lastFailureAt})`,
        },
        // 여러 인스턴스가 늦게 도착한 옛 결과로 새 결과를 덮지 않게
        setWhere: sql`${aiConnectionUsage.lastCallAt} <= excluded.last_call_at`,
      });
  };

  const start = (key: string, userId: string, clientId: string, outcome: CallOutcome, at: Date) => {
    const p = write(userId, clientId, outcome, at)
      .then(() => {
        stats.written++;
      })
      .catch((error: unknown) => {
        stats.failed++;
        // 기록을 못 남기면 다음 쓰기 때 다시 쓰도록 잊는다. 예외 원문·식별자는 남기지 않는다
        recent.delete(key);
        opts.log?.warn({ code: (error as { code?: string })?.code ?? 'UNKNOWN' }, 'ai connection usage write failed');
      })
      .finally(() => {
        running.delete(key);
        const next = queued.get(key);
        if (next) {
          queued.delete(key);
          if (busy()) {
            stats.dropped++;
            recent.delete(key);
          } else start(key, next.userId, next.clientId, next.outcome, next.at);
        }
      });
    running.set(key, p);
  };

  return {
    stats,
    record(userId, clientId, outcome) {
      try {
        const at = opts.now?.() ?? new Date();
        const key = `${userId}\u0000${clientId}`;
        const sig = outcome.ok ? 'ok' : `${outcome.kind}:${outcome.code}`;
        const last = recent.get(key);
        if (last && last.sig === sig && at.getTime() - last.at < interval) {
          stats.skipped++;
          return;
        }
        if (running.has(key)) {
          // 같은 연결의 쓰기는 한 번에 하나(같은 행을 두고 다투지 않게). 마지막 결과만 이어서 쓴다
          queued.set(key, { userId, clientId, outcome, at });
          recent.set(key, { at: at.getTime(), sig });
          return;
        }
        if (running.size >= maxInflight || busy()) {
          // 업무 요청이 쓸 DB 연결을 빼앗지 않는다. 다음 호출 때 다시 쓴다(같은 결과여도 기억하지 않았으므로 바로 씀)
          stats.dropped++;
          return;
        }
        if (recent.size >= RECENT_MAX) recent.clear();
        recent.set(key, { at: at.getTime(), sig });
        start(key, userId, clientId, outcome, at);
      } catch {
        stats.failed++;
      }
    },
    async flush() {
      while (running.size) await Promise.all([...running.values()]);
    },
  };
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** 내 외부 AI 연결과 상태. 연결(동의)마다 한 줄 */
export async function listAiConnections(db: Db, userId: string, now: Date): Promise<AiConnectionStatus[]> {
  const consents = await db
    .select({
      id: oauthConsent.id,
      clientId: oauthConsent.clientId,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
      name: oauthClient.name,
      disabled: oauthClient.disabled,
      redirectUris: oauthClient.redirectUris,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.createdAt));
  if (!consents.length) return [];

  // 연결마다 가장 최근 갱신 토큰 하나(회전된 옛 토큰은 revoked 가 채워져 있다)
  const tokens = await db
    .selectDistinctOn([oauthRefreshToken.clientId], {
      clientId: oauthRefreshToken.clientId,
      createdAt: oauthRefreshToken.createdAt,
      expiresAt: oauthRefreshToken.expiresAt,
      revoked: oauthRefreshToken.revoked,
    })
    .from(oauthRefreshToken)
    .where(eq(oauthRefreshToken.userId, userId))
    .orderBy(oauthRefreshToken.clientId, desc(oauthRefreshToken.createdAt));
  const tokenBy = new Map(tokens.map((t) => [t.clientId, t]));

  const usage = await db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.userId, userId));
  const usageBy = new Map(usage.map((u) => [u.clientId, u]));

  return consents.map((c) => {
    const t = tokenBy.get(c.clientId);
    // 연결(동의) 전의 토큰·호출은 이 연결의 것이 아니다(해제 후 다시 연결한 경우)
    const since = c.createdAt?.getTime() ?? 0;
    const token = t && (t.createdAt?.getTime() ?? 0) >= since ? t : undefined;
    const tokenState: AiTokenState = !token
      ? 'none'
      : token.revoked
        ? 'revoked'
        : token.expiresAt && token.expiresAt.getTime() <= now.getTime()
          ? 'expired'
          : 'active';
    const u = usageBy.get(c.clientId);
    const call = u && u.lastCallAt.getTime() >= since ? u : undefined;
    return {
      consentId: c.id,
      clientName: c.name?.trim() || '이름 없는 AI 연결',
      channel: aiChannelOf({ clientId: c.clientId, redirectUris: c.redirectUris }),
      scopes: c.scopes,
      connectedAt: iso(c.createdAt),
      clientDisabled: c.disabled === true,
      tokenState,
      lastTokenAt: iso(token?.createdAt),
      lastCallAt: iso(call?.lastCallAt),
      lastCallOk: call ? call.lastCallOk : null,
      lastErrorCode: call && !call.lastCallOk ? call.lastErrorCode : null,
      lastErrorKind: call && !call.lastCallOk ? ((call.lastErrorKind as AiCallErrorKind | null) ?? 'server') : null,
      lastSuccessAt: call && call.lastSuccessAt && call.lastSuccessAt.getTime() >= since ? iso(call.lastSuccessAt) : null,
    };
  });
}

const hideSmall = (n: number) => (n > 0 && n < AI_SUMMARY_MIN_GROUP ? null : n);

/**
 * 운영자 집계: 건수만. 시험·심사용 사업체에 참여한 회원의 연결은 빼고, 1~4 는 숨긴다(작은 무리로 사람을 알아보지 않게).
 * 사람·사업체·클라이언트 이름은 내지 않는다.
 */
export async function summarizeAiConnections(db: Db, now: Date): Promise<AiConnectionSummary> {
  const week = new Date(now.getTime() - 7 * 86400_000);
  const real = sql`not exists (
    select 1 from memberships m join organizations o on o.id = m.org_id
    where m.user_id = c.user_id and o.sandbox and m.status <> 'revoked')`;
  const [byClient, totals] = await Promise.all([
    db.execute<{ client_id: string; redirect_uris: string[]; n: number }>(sql`
      select c.client_id, k.redirect_uris, count(*)::int as n
      from oauth_consent c join oauth_client k on k.client_id = c.client_id
      where ${real}
      group by c.client_id, k.redirect_uris`),
    db.execute<{ unusable: number; failing: number; called: number }>(sql`
      select
        count(*) filter (where not exists (
          select 1 from oauth_refresh_token r
          where r.user_id = c.user_id and r.client_id = c.client_id and r.revoked is null
            and (r.expires_at is null or r.expires_at > ${now})
            and (c.created_at is null or r.created_at >= c.created_at)))::int as unusable,
        count(*) filter (where u.last_call_ok = false and u.last_call_at >= ${week}
          and (c.created_at is null or u.last_call_at >= c.created_at))::int as failing,
        count(*) filter (where u.last_call_at >= ${week}
          and (c.created_at is null or u.last_call_at >= c.created_at))::int as called
      from oauth_consent c
      left join ai_connection_usage u on u.user_id = c.user_id and u.client_id = c.client_id
      where ${real}`),
  ]);
  const kinds = { chatgpt: 0, general: 0, play: 0 };
  for (const r of byClient.rows) kinds[aiChannelOf({ clientId: r.client_id, redirectUris: r.redirect_uris })] += r.n;
  const t = totals.rows[0] ?? { unusable: 0, failing: 0, called: 0 };
  return {
    connections: { chatgpt: hideSmall(kinds.chatgpt), general: hideSmall(kinds.general), play: hideSmall(kinds.play) },
    tokenUnusable: hideSmall(t.unusable),
    failing7d: hideSmall(t.failing),
    called7d: hideSmall(t.called),
    minGroup: AI_SUMMARY_MIN_GROUP,
    excludesSandbox: true,
  };
}

export function aiConnectionRoutes(app: FastifyInstance, ctx: RequestContext) {
  /** 내 외부 AI 연결 상태(로그인한 본인 것만). 토큰·IP·질문·결과는 없다 */
  app.get('/api/me/ai-connections', async (request) => {
    const actor = await requireActor(ctx, request);
    return listAiConnections(ctx.db, actor.userId, ctx.now?.() ?? new Date());
  });
}
