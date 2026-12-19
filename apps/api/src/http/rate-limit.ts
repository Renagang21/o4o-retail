import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/client.js';
import { requestLimits } from '../db/schema/index.js';

/**
 * 요청 제한(무작위 대입·비용 남용·과다 호출 방어). 여러 서버 인스턴스가 DB 한 곳에서 함께 센다.
 * 접속자 IP 는 신뢰 프록시 설정(TRUST_PROXY_HOPS)으로 판정한 request.ip 를 쓰고, 해시만 저장한다.
 * 로그인·가입은 Better Auth 자체 제한(인스턴스별)에 더해 여기서 공용으로 한 번 더 막는다.
 */
export interface LimitRule {
  name: string;
  /**
   * 무엇으로 셀지. ip: 접속 IP(기본, DB) · subject: 코드가 넘기는 값(외부 AI 사용자·연결·토큰, DB)
   * · instance: 이 서버 인스턴스 전체(메모리, 서버 보호용).
   * path 가 있는 ip·instance 규칙은 요청 훅이 자동으로 센다. subject 규칙은 인증 뒤 코드에서 센다(limiter.hit).
   */
  by?: 'ip' | 'subject' | 'instance';
  methods?: readonly string[];
  /** 주소(쿼리 제외)가 맞으면 적용 */
  path?: RegExp;
  max: number;
  windowSeconds: number;
  message: string;
}

export const LIMIT_RULES: readonly LimitRule[] = [
  {
    name: 'auth-sensitive',
    methods: ['POST'],
    path: /^\/api\/auth\/(sign-in\/email|sign-up\/email|request-password-reset|reset-password|send-verification-email)$/,
    max: 30,
    windowSeconds: 600,
    message: '로그인·가입 시도가 너무 많습니다.',
  },
  // ChatGPT 등은 여러 사용자의 연결 등록이 같은 서버 IP 에서 온다. 등록만으로는 아무 권한이 없고(동의는 로그인 필요) 가볍다
  { name: 'oauth-register', methods: ['POST'], path: /^\/api\/auth\/oauth2\/register$/, max: 300, windowSeconds: 3600, message: '외부 AI 연결 등록 요청이 너무 많습니다.' },
  /*
   * OAuth 토큰 교환·갱신(R1-10). oauth-token: 여러 인스턴스 공용 IP 한도(ChatGPT 공용 IP 를 고려해 넉넉히).
   * oauth-token-client: 연결(OAuth 클라이언트)마다. 한 연결이 갱신을 폭주시키면 그 연결만 막는다(인증 라우트가 센다)
   */
  { name: 'oauth-token', methods: ['POST'], path: /^\/api\/auth\/oauth2\/token$/, max: 1200, windowSeconds: 60, message: '외부 AI 토큰 요청이 너무 많습니다.' },
  { name: 'oauth-token-client', by: 'subject', max: 60, windowSeconds: 60, message: '이 외부 AI 연결의 토큰 요청이 너무 많습니다. 잠시 후 다시 시도하세요.' },
  { name: 'social-start', methods: ['POST'], path: /^\/api\/auth\/(sign-in\/social|link-social)$/, max: 30, windowSeconds: 600, message: '소셜 로그인 요청이 너무 많습니다.' },
  /*
   * 외부 AI(MCP). 사용자가 아주 많고, ChatGPT 등은 수많은 사용자의 요청을 소수의 같은 서버 IP 로 보낸다.
   * 그래서 인증된 요청에는 IP 한도를 걸지 않는다(걸면 한 IP 뒤의 모든 사용자가 함께 막힌다).
   * - mcp-connection: 인증된 요청은 사용자 + 연결(OAuth 클라이언트)마다. 토큰을 갱신해도 같은 연결이라 이어서 센다
   * - mcp-user: 한 사용자의 모든 연결 합계(연결을 여러 개 만들어 한도를 늘리는 것 방지)
   * - mcp-bad-token: 같은 틀린 토큰을 반복하면 그 토큰만 빨리 막는다
   * - mcp-unauth: 토큰이 없거나 틀린 요청을 IP 로 센다. 공용 IP 에서 만료 토큰·연결 확인 요청이 많이 섞이므로 넉넉히 둔다
   * - mcp-instance: 서버 보호 상한. 서버 인스턴스마다 메모리로 센다(DB 한 행에 모든 요청이 몰리는 병목을 만들지 않는다).
   *   인스턴스가 늘면 전체 처리량도 함께 는다
   */
  { name: 'mcp-connection', by: 'subject', max: 120, windowSeconds: 60, message: '이 AI 연결의 요청이 너무 많습니다.' },
  { name: 'mcp-user', by: 'subject', max: 300, windowSeconds: 60, message: '이 계정의 외부 AI 요청이 너무 많습니다.' },
  { name: 'mcp-bad-token', by: 'subject', max: 10, windowSeconds: 60, message: '잘못된 인증 정보로 요청이 반복되었습니다. 다시 연결하세요.' },
  { name: 'mcp-unauth', by: 'ip', max: 600, windowSeconds: 60, message: '인증되지 않은 외부 AI 요청이 너무 많습니다.' },
  { name: 'mcp-instance', by: 'instance', methods: ['GET', 'POST', 'DELETE'], path: /^\/mcp(\/|$)/, max: 6000, windowSeconds: 60, message: '지금 외부 AI 요청이 많아 잠시 처리할 수 없습니다.' },
  { name: 'ai', methods: ['POST'], path: /^\/api\/org\/ai\/(chat|actions|voice\/transcribe|voice\/speak)$/, max: 60, windowSeconds: 60, message: '업무 AI 요청이 너무 많습니다.' },
  { name: 'pc-pair', methods: ['POST'], path: /^\/api\/pc-agent\/pair$/, max: 10, windowSeconds: 600, message: 'PC 연결 시도가 너무 많습니다.' },
  { name: 'invite-accept', methods: ['POST'], path: /^\/api\/invitations\/accept$/, max: 30, windowSeconds: 600, message: '초대 수락 시도가 너무 많습니다.' },
  { name: 'public-inquiry', methods: ['POST'], path: /^\/api\/public\/inquiries$/, max: 5, windowSeconds: 3600, message: '문의 접수가 너무 많습니다.' },
  { name: 'tablet-call', methods: ['POST'], path: /^\/pub\/s\/[^/]+\/call$/, max: 20, windowSeconds: 600, message: '직원 호출이 너무 많습니다.' },
  // 공개 이미지(/pub/m)는 내용이 바뀌지 않아 오래 캐시되므로 세지 않는다(화면 이미지마다 DB 쓰기 방지)
  // 공동 매장 찾기: 상대 서비스 서버도 한 IP 로 부르므로 넉넉히
  { name: 'store-search', methods: ['GET'], path: /^\/api\/public\/(find|stores)$/, max: 300, windowSeconds: 60, message: '검색이 너무 많습니다. 잠시 뒤 다시 찾아 주세요.' },
  { name: 'public-pages', methods: ['GET'], path: /^\/pub\/(?!m\/)/, max: 600, windowSeconds: 60, message: '요청이 너무 많습니다.' },
];

/** IP·사용자 ID 등 대상 값은 해시로만 저장한다 */
const subjectHash = (v: string) => createHash('sha256').update(v).digest('hex').slice(0, 32);

/** 창 안에서 몇 번째 요청인지 센다(창이 지났으면 1부터 다시). 반환: 현재 횟수와 창 시작 */
export async function hitLimit(db: Db, key: string, windowSeconds: number) {
  const res = await db.execute<{ count: number; window_start: Date }>(sql`
    insert into ${requestLimits} (key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when ${requestLimits.windowStart} < now() - make_interval(secs => ${windowSeconds}) then 1 else ${requestLimits.count} + 1 end,
      window_start = case when ${requestLimits.windowStart} < now() - make_interval(secs => ${windowSeconds}) then now() else ${requestLimits.windowStart} end
    returning count, window_start`);
  const row = res.rows[0]!;
  return { count: Number(row.count), windowStart: new Date(row.window_start) };
}

/**
 * 운영 설정으로 한도 바꾸기: RATE_LIMIT_OVERRIDES="mcp-connection=200;oauth-register=500/3600"
 * (이름=최대 횟수[/창 초], 쉼표 또는 세미콜론으로 구분 — 배포는 환경변수를 쉼표로 잇기 때문에 세미콜론을 쓴다).
 * 모르는 이름·잘못된 값은 시작 때 오류로 알린다.
 */
export function applyOverrides(rules: readonly LimitRule[], spec: string | undefined): LimitRule[] {
  const out = rules.map((r) => ({ ...r }));
  if (!spec?.trim()) return out;
  for (const part of spec.split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^([a-z0-9-]+)=(\d{1,7})(?:\/(\d{1,6}))?$/.exec(part);
    if (!m) throw new Error(`RATE_LIMIT_OVERRIDES 형식 오류: ${part} (예: mcp-connection=200 또는 oauth-register=500/3600)`);
    const rule = out.find((r) => r.name === m[1]);
    if (!rule) throw new Error(`RATE_LIMIT_OVERRIDES: 모르는 규칙 이름 ${m[1]} (있는 이름: ${out.map((r) => r.name).join(', ')})`);
    rule.max = Number(m[2]);
    if (m[3]) rule.windowSeconds = Number(m[3]);
    if (rule.max < 1 || rule.windowSeconds < 1) throw new Error(`RATE_LIMIT_OVERRIDES: ${m[1]} 값은 1 이상이어야 합니다.`);
  }
  return out;
}

export interface LimitResult {
  limited: boolean;
  retryAfter: number;
  message: string;
  rule: string;
}

export type Limiter = ReturnType<typeof createLimiter>;

/** 규칙 이름과 대상(IP·사용자·연결)으로 센다. 여러 서버 인스턴스가 같은 DB 행을 함께 센다 */
export function createLimiter(db: Db, rules: readonly LimitRule[]) {
  const byName = new Map(rules.map((r) => [r.name, r]));
  // 서버 보호(instance) 규칙은 이 프로세스 메모리에서 센다: DB 쓰기·잠금 없이 아주 많은 요청을 견딘다
  const local = new Map<string, { windowStart: Date; count: number }>();
  const hitLocal = (rule: LimitRule) => {
    const now = new Date();
    let c = local.get(rule.name);
    if (!c || now.getTime() - c.windowStart.getTime() >= rule.windowSeconds * 1000) local.set(rule.name, (c = { windowStart: now, count: 0 }));
    c.count += 1;
    return c;
  };
  return {
    rules,
    async hit(name: string, subject: string, log?: { warn: (o: object, m: string) => void }): Promise<LimitResult | null> {
      const rule = byName.get(name);
      if (!rule) throw new Error(`요청 제한 규칙이 없습니다: ${name}`);
      let hit: { count: number; windowStart: Date };
      try {
        hit = rule.by === 'instance' ? hitLocal(rule) : await hitLimit(db, `${rule.name}:${subjectHash(subject)}`, rule.windowSeconds);
      } catch (err) {
        // 계수 저장이 실패해도 서비스는 막지 않는다(로그만)
        log?.warn({ err, rule: rule.name }, 'rate limit check failed');
        return null;
      }
      if (hit.count <= rule.max) return null;
      const retryAfter = Math.max(1, Math.ceil((hit.windowStart.getTime() + rule.windowSeconds * 1000 - Date.now()) / 1000));
      log?.warn({ rule: rule.name }, 'rate limited');
      return { limited: true, retryAfter, message: rule.message, rule: rule.name };
    },
  };
}

/** 제한 초과 응답: 429 + Retry-After + 다음 할 일 */
export function sendLimited(reply: FastifyReply, r: LimitResult) {
  const wait = r.retryAfter < 60 ? `${r.retryAfter}초` : `${Math.ceil(r.retryAfter / 60)}분`;
  return reply
    .code(429)
    .header('retry-after', String(r.retryAfter))
    .send({ error: { code: 'RATE_LIMITED', message: r.message, nextAction: `${wait} 뒤에 다시 시도하세요.`, details: { rule: r.rule, retryAfterSeconds: r.retryAfter } } });
}

/** 공개 화면 안내 페이지를 그리는 함수(업무 모듈 public-pages 가 준다. 기반 계층은 업무 모듈을 가져오지 않는다) */
export type PublicLimitPage = (reply: FastifyReply, url: string, status: number, retrySeconds: number) => unknown;

export function registerRateLimits(app: FastifyInstance, limiter: Limiter, publicPage?: PublicLimitPage) {
  const auto = limiter.rules.filter((r) => r.path && r.by !== 'subject');
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const path = request.url.split('?')[0]!;
    // 한 요청에 여러 규칙이 맞을 수 있다
    for (const rule of auto.filter((r) => (r.methods ?? []).includes(request.method) && r.path!.test(path))) {
      const r = await limiter.hit(rule.name, request.ip, request.log);
      if (!r) continue;
      // 공개 화면(손님 휴대폰·매장 TV)은 JSON 대신 안내 화면으로, TV 는 스스로 다시 연다
      if (publicPage && path.startsWith('/pub/')) return publicPage(reply, request.url, 429, Math.min(r.retryAfter, 300));
      return sendLimited(reply, r);
    }
  });
}

/**
 * 토큰 요청의 클라이언트 ID(요청 제한용). 기본 인증(client_secret_basic) 머리글 또는 본문(폼·JSON)의 client_id.
 * 비밀값은 쓰지 않고 ID 만 꺼낸다. 못 찾으면 null(공용 IP 한도만 적용).
 */
export function oauthClientIdOf(authorization: string | undefined, body: unknown): string | null {
  const basic = /^Basic\s+(.+)$/i.exec(authorization ?? '')?.[1];
  if (basic) {
    const decoded = Buffer.from(basic, 'base64').toString('utf8');
    const id = decoded.split(':')[0];
    if (id) {
      try {
        return decodeURIComponent(id).slice(0, 200);
      } catch {
        return id.slice(0, 200);
      }
    }
  }
  if (typeof body === 'string') return new URLSearchParams(body).get('client_id')?.slice(0, 200) || null;
  if (body && typeof body === 'object' && typeof (body as { client_id?: unknown }).client_id === 'string') {
    return ((body as { client_id: string }).client_id).slice(0, 200) || null;
  }
  return null;
}

/** 갱신 토큰 요청(grant_type=refresh_token)의 갱신 토큰. 다른 요청이면 null. 값은 잠금 키 해시에만 쓴다(기록하지 않음) */
export function refreshTokenOf(body: unknown): string | null {
  const get = (k: string) =>
    typeof body === 'string' ? new URLSearchParams(body).get(k) : body && typeof body === 'object' ? ((body as Record<string, unknown>)[k] as string | undefined) : undefined;
  if (get('grant_type') !== 'refresh_token') return null;
  const t = get('refresh_token');
  return typeof t === 'string' && t ? t : null;
}
