import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { organizations, storeMessages, storeSites } from '../db/schema/index.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError, conflict } from '../http/errors.js';
import { storeServiceLimited } from '../http/service-gate.js';
import { notify } from '../notify.js';

/*
 * 소비자 → 매장 문의 (모두의 AI 매장 서비스, PlayMCP 문의 도구 4개가 부르는 업무 함수).
 * - 소비자는 로그인한 회원 누구나. 매장에는 '고객'으로만 보이고 이름·연락처는 넘기지 않는다. 답변은 이 대화로만.
 * - 전화·계좌·카드·주민등록번호처럼 보이는 긴 숫자는 받지 않는다(개인정보를 가지지 않는다, 카카오 심사 반려 사유).
 * - 회원마다 1시간에 MESSAGE_HOURLY_MAX 건까지.
 */
export const MESSAGE_MAX_CHARS = 1000;
export const MESSAGE_HOURLY_MAX = 10;
const LIST_LIMIT = 50;

const text = z.string().trim().min(1).max(MESSAGE_MAX_CHARS);
export const sendStoreMessageInput = z.object({ storeSlug: z.string().regex(/^[a-z0-9-]{3,40}$/), body: text });
export const replyStoreMessageInput = z.object({ reply: text });

/** 숫자 9개 이상이 띄어쓰기·하이픈으로만 이어지면(전화·계좌·카드·주민등록번호 꼴) 받지 않는다 */
export function hasSensitiveNumber(s: string) {
  for (const m of s.matchAll(/\d[\d\s-]*\d/g)) if (m[0].replace(/\D/g, '').length >= 9) return true;
  return false;
}
const sensitive = () =>
  new AppError(400, 'SENSITIVE_NUMBER', '전화번호·계좌번호·카드번호·주민등록번호 같은 숫자는 적을 수 없습니다.', '번호를 빼고 다시 보내세요. 답변은 이 대화로 받습니다.');

export async function sendStoreMessage(db: Db, userId: string, input: { storeSlug: string; body: string }) {
  const { storeSlug, body } = sendStoreMessageInput.parse(input);
  if (hasSensitiveNumber(body)) throw sensitive();
  const [store] = await db
    .select({ orgId: storeSites.orgId, name: organizations.name })
    .from(storeSites)
    .innerJoin(organizations, eq(organizations.id, storeSites.orgId))
    .where(and(eq(storeSites.slug, storeSlug), eq(storeSites.enabled, true), eq(organizations.status, 'active'), eq(organizations.sandbox, false)));
  if (!store || (await storeServiceLimited(db, store.orgId))) {
    throw new AppError(404, 'STORE_NOT_FOUND', '문의를 받는 매장을 찾을 수 없습니다.', '매장 찾기로 홈페이지가 있는 매장을 먼저 찾으세요.');
  }
  return db.transaction(async (tx) => {
    // 같은 회원의 동시 요청이 한도를 넘지 않게 회원 단위로 잠근다
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`store-message:${userId}`}))`);
    const [recent] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(storeMessages)
      .where(and(eq(storeMessages.userId, userId), gte(storeMessages.createdAt, sql`now() - interval '1 hour'`)));
    if ((recent?.n ?? 0) >= MESSAGE_HOURLY_MAX) {
      throw new AppError(429, 'RATE_LIMITED', '문의를 너무 자주 보냈습니다.', '한 시간쯤 뒤에 다시 보내세요.');
    }
    const [row] = await tx.insert(storeMessages).values({ orgId: store.orgId, userId, body }).returning({ id: storeMessages.id });
    await notify(tx, { orgId: store.orgId, kind: 'message.received', message: `고객 문의가 왔습니다: ${body.slice(0, 60)}`, targetType: 'store_message', targetId: row!.id });
    return { id: row!.id };
  });
}

/** 내 문의와 답변(최근 50건) */
export async function listMyStoreMessages(db: DbOrTx, userId: string) {
  const rows = await db
    .select({
      id: storeMessages.id,
      storeName: organizations.name,
      storeSlug: storeSites.slug,
      body: storeMessages.body,
      reply: storeMessages.reply,
      createdAt: storeMessages.createdAt,
      repliedAt: storeMessages.repliedAt,
    })
    .from(storeMessages)
    .innerJoin(organizations, eq(organizations.id, storeMessages.orgId))
    .leftJoin(storeSites, eq(storeSites.orgId, storeMessages.orgId))
    .where(eq(storeMessages.userId, userId))
    .orderBy(desc(storeMessages.createdAt))
    .limit(LIST_LIMIT);
  return rows.map(({ storeName, storeSlug, ...r }) => ({ ...r, store: { name: storeName, slug: storeSlug } }));
}

/** 매장이 받은 문의. open=true 면 답하지 않은 것만 */
export async function listStoreMessages(db: DbOrTx, scope: OrgScope, opts: { open?: boolean } = {}) {
  return db
    .select({ id: storeMessages.id, body: storeMessages.body, reply: storeMessages.reply, createdAt: storeMessages.createdAt, repliedAt: storeMessages.repliedAt })
    .from(storeMessages)
    .where(and(eq(storeMessages.orgId, scope.org.id), opts.open ? isNull(storeMessages.repliedAt) : undefined))
    .orderBy(desc(storeMessages.createdAt))
    .limit(LIST_LIMIT);
}

/** 답변은 한 번. 이미 답한 문의는 고치지 않는다 */
export async function replyStoreMessage(db: Db, scope: OrgScope, id: string, input: { reply: string }) {
  const { reply } = replyStoreMessageInput.parse(input);
  if (hasSensitiveNumber(reply)) throw sensitive();
  const [row] = await db
    .update(storeMessages)
    .set({ reply, repliedBy: scope.actor.userId, repliedAt: new Date() })
    .where(and(eq(storeMessages.id, id), eq(storeMessages.orgId, scope.org.id), isNull(storeMessages.repliedAt)))
    .returning({ id: storeMessages.id, body: storeMessages.body, reply: storeMessages.reply, createdAt: storeMessages.createdAt, repliedAt: storeMessages.repliedAt });
  if (!row) {
    const exists = await db.query.storeMessages.findFirst({ where: and(eq(storeMessages.id, id), eq(storeMessages.orgId, scope.org.id)), columns: { id: true } });
    if (!exists) throw new AppError(404, 'MESSAGE_NOT_FOUND', '문의를 찾을 수 없습니다.');
    throw conflict('INVALID_STATE', '이미 답한 문의입니다.');
  }
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'store_message.reply', targetType: 'store_message', targetId: id });
  return row;
}

export function storeMessageRoutes(app: FastifyInstance, ctx: RequestContext) {
  app.get('/api/org/store-messages', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.read');
    const { open } = z.object({ open: z.enum(['1', '0']).optional() }).parse(request.query);
    return { items: await listStoreMessages(ctx.db, scope, { open: open === '1' }) };
  });
  app.post('/api/org/store-messages/:id/reply', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.write');
    return replyStoreMessage(ctx.db, scope, z.object({ id: z.uuid() }).parse(request.params).id, z.object({ reply: z.string() }).parse(request.body));
  });
}
