import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/client.js';
import { requestLimits } from '../db/schema/index.js';
import { temporaryErrorPage } from '../modules/public-pages.js';

/**
 * 요청 제한(무작위 대입·비용 남용·과다 호출 방어). 여러 서버 인스턴스가 DB 한 곳에서 함께 센다.
 * 접속자 IP 는 신뢰 프록시 설정(TRUST_PROXY_HOPS)으로 판정한 request.ip 를 쓰고, 해시만 저장한다.
 * 로그인·가입은 Better Auth 자체 제한(인스턴스별)에 더해 여기서 공용으로 한 번 더 막는다.
 */
export interface LimitRule {
  name: string;
  methods: readonly string[];
  /** 주소(쿼리 제외)가 맞으면 적용 */
  path: RegExp;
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
  { name: 'oauth-register', methods: ['POST'], path: /^\/api\/auth\/oauth2\/register$/, max: 20, windowSeconds: 3600, message: '외부 AI 연결 등록 요청이 너무 많습니다.' },
  { name: 'social-start', methods: ['POST'], path: /^\/api\/auth\/(sign-in\/social|link-social)$/, max: 30, windowSeconds: 600, message: '소셜 로그인 요청이 너무 많습니다.' },
  { name: 'mcp', methods: ['GET', 'POST', 'DELETE'], path: /^\/mcp(\/|$)/, max: 120, windowSeconds: 60, message: '외부 AI 요청이 너무 많습니다.' },
  { name: 'ai', methods: ['POST'], path: /^\/api\/org\/ai\/(chat|actions|voice\/transcribe|voice\/speak)$/, max: 60, windowSeconds: 60, message: '업무 AI 요청이 너무 많습니다.' },
  { name: 'pc-pair', methods: ['POST'], path: /^\/api\/pc-agent\/pair$/, max: 10, windowSeconds: 600, message: 'PC 연결 시도가 너무 많습니다.' },
  { name: 'invite-accept', methods: ['POST'], path: /^\/api\/invitations\/accept$/, max: 30, windowSeconds: 600, message: '초대 수락 시도가 너무 많습니다.' },
  { name: 'public-inquiry', methods: ['POST'], path: /^\/api\/public\/inquiries$/, max: 5, windowSeconds: 3600, message: '문의 접수가 너무 많습니다.' },
  { name: 'tablet-call', methods: ['POST'], path: /^\/pub\/s\/[^/]+\/call$/, max: 20, windowSeconds: 600, message: '직원 호출이 너무 많습니다.' },
  // 공개 이미지(/pub/m)는 내용이 바뀌지 않아 오래 캐시되므로 세지 않는다(화면 이미지마다 DB 쓰기 방지)
  { name: 'public-pages', methods: ['GET'], path: /^\/pub\/(?!m\/)/, max: 600, windowSeconds: 60, message: '요청이 너무 많습니다.' },
];

const ipHash = (ip: string) => createHash('sha256').update(ip).digest('hex').slice(0, 32);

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

export function registerRateLimits(app: FastifyInstance, db: Db, rules: readonly LimitRule[] = LIMIT_RULES) {
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const path = request.url.split('?')[0]!;
    const rule = rules.find((r) => r.methods.includes(request.method) && r.path.test(path));
    if (!rule) return;
    let hit: { count: number; windowStart: Date };
    try {
      hit = await hitLimit(db, `${rule.name}:${ipHash(request.ip)}`, rule.windowSeconds);
    } catch (err) {
      // 계수 저장이 실패해도 서비스는 막지 않는다(로그만)
      request.log.warn({ err, rule: rule.name }, 'rate limit check failed');
      return;
    }
    if (hit.count <= rule.max) return;
    const retryAfter = Math.max(1, Math.ceil((hit.windowStart.getTime() + rule.windowSeconds * 1000 - Date.now()) / 1000));
    request.log.warn({ rule: rule.name }, 'rate limited');
    // 공개 화면(손님 휴대폰·매장 TV)은 JSON 대신 안내 화면으로, TV 는 스스로 다시 연다
    if (path.startsWith('/pub/')) return temporaryErrorPage(reply, path, 429, Math.min(retryAfter, 300));
    return reply
      .code(429)
      .header('retry-after', String(retryAfter))
      .send({ error: { code: 'RATE_LIMITED', message: rule.message, nextAction: `${Math.ceil(retryAfter / 60)}분 뒤에 다시 시도하세요.` } });
  });
}
