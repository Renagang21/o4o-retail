import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { organizations, storeMessageEntries, storeMessages, storeSites } from '../db/schema/index.js';
import { requireActor, requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError } from '../http/errors.js';
import { storeServiceLimited } from '../http/service-gate.js';
import { notify } from '../notify.js';
import { noticeUser } from '../user-notice.js';

/*
 * 소비자 ↔ 매장 문의 대화방 (모두의 AI 매장 서비스, PlayMCP 문의 도구 4개와 웹 화면이 부르는 업무 함수).
 * - 문의 한 건이 대화방 하나. 고객은 같은 문의에 이어 쓰고(threadId), 매장은 여러 번 답하고 '처리 완료'로 닫는다.
 * - 종류: 일반 문의(question) · 상품 구비 요청(stock_request, 상품명 필수).
 * - 소비자는 로그인한 회원 누구나. 매장에는 '고객'으로만 보이고 이름·연락처는 넘기지 않는다. 답변은 이 대화로만.
 * - 알림: 고객 글 → 매장 알림(message.received), 매장 답변 → 고객 내 알림·메일(store_message.replied).
 * - 전화·계좌·카드·주민등록번호처럼 보이는 긴 숫자는 받지 않는다(개인정보를 가지지 않는다, 카카오 심사 반려 사유).
 * - 회원마다 고객 글 1시간에 MESSAGE_HOURLY_MAX 건까지(새 문의·이어 쓰기 합산).
 */
export const MESSAGE_MAX_CHARS = 1000;
export const MESSAGE_HOURLY_MAX = 10;
const LIST_LIMIT = 50;
/** 목록에 대화방마다 보이는 최근 글 수(AI 응답 길이 제한) */
const ENTRY_LIMIT = 20;

export const storeMessageKinds = ['question', 'stock_request'] as const;
export type StoreMessageKind = (typeof storeMessageKinds)[number];
const kindLabel: Record<StoreMessageKind, string> = { question: '문의', stock_request: '상품 구비 요청' };

const text = z.string().trim().min(1).max(MESSAGE_MAX_CHARS);
export const sendStoreMessageInput = z
  .object({
    storeSlug: z.string().regex(/^[a-z0-9-]{3,40}$/).optional(),
    /** 이어 쓸 내 문의 id(있으면 storeSlug·kind·productName 은 쓰지 않는다) */
    threadId: z.uuid().optional(),
    body: text,
    kind: z.enum(storeMessageKinds).optional(),
    productName: z.string().trim().min(1).max(100).optional(),
  })
  .refine((v) => !!v.storeSlug !== !!v.threadId, { message: 'storeSlug(새 문의) 또는 threadId(이어 쓰기) 중 하나만 주세요.' })
  .refine((v) => v.threadId || v.kind !== 'stock_request' || !!v.productName, { message: '구비 요청에는 상품명(productName)이 필요합니다.', path: ['productName'] });
export type SendStoreMessage = z.input<typeof sendStoreMessageInput>;
export const replyStoreMessageInput = z.object({ reply: text });

/** 숫자 9개 이상이 띄어쓰기·하이픈으로만 이어지면(전화·계좌·카드·주민등록번호 꼴) 받지 않는다 */
export function hasSensitiveNumber(s: string) {
  for (const m of s.matchAll(/\d[\d\s-]*\d/g)) if (m[0].replace(/\D/g, '').length >= 9) return true;
  return false;
}
const sensitive = () =>
  new AppError(400, 'SENSITIVE_NUMBER', '전화번호·계좌번호·카드번호·주민등록번호 같은 숫자는 적을 수 없습니다.', '번호를 빼고 다시 보내세요. 답변은 이 대화로 받습니다.');
const storeNotFound = () => new AppError(404, 'STORE_NOT_FOUND', '문의를 받는 매장을 찾을 수 없습니다.', '매장 찾기로 홈페이지가 있는 매장을 먼저 찾으세요.');
const messageNotFound = () => new AppError(404, 'MESSAGE_NOT_FOUND', '문의를 찾을 수 없습니다.');

/** 문의를 받을 수 있는 매장(홈페이지 공개·운영 중·시험 사업체 아님·이용 제한 아님) */
async function openStore(db: DbOrTx, where: { slug: string } | { orgId: string }) {
  const [store] = await db
    .select({ orgId: storeSites.orgId, name: organizations.name })
    .from(storeSites)
    .innerJoin(organizations, eq(organizations.id, storeSites.orgId))
    .where(
      and(
        'slug' in where ? eq(storeSites.slug, where.slug) : eq(storeSites.orgId, where.orgId),
        eq(storeSites.enabled, true),
        eq(organizations.status, 'active'),
        eq(organizations.sandbox, false),
      ),
    );
  if (!store || (await storeServiceLimited(db, store.orgId))) throw storeNotFound();
  return store;
}

/** 새 문의 또는 내 문의에 이어 쓰기. 닫힌 문의에 이어 쓰면 다시 열린다 */
export async function sendStoreMessage(db: Db, userId: string, input: SendStoreMessage) {
  const v = sendStoreMessageInput.parse(input);
  if (hasSensitiveNumber(v.body) || (v.productName && hasSensitiveNumber(v.productName))) throw sensitive();
  const thread = v.threadId
    ? await db.query.storeMessages.findFirst({ where: and(eq(storeMessages.id, v.threadId), eq(storeMessages.userId, userId)), columns: { id: true, orgId: true, kind: true, productName: true } })
    : null;
  if (v.threadId && !thread) throw messageNotFound();
  const store = await openStore(db, thread ? { orgId: thread.orgId } : { slug: v.storeSlug! });
  return db.transaction(async (tx) => {
    // 같은 회원의 동시 요청이 한도를 넘지 않게 회원 단위로 잠근다
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`store-message:${userId}`}))`);
    const [recent] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(storeMessageEntries)
      .where(and(eq(storeMessageEntries.authorUserId, userId), eq(storeMessageEntries.author, 'customer'), gte(storeMessageEntries.createdAt, sql`now() - interval '1 hour'`)));
    if ((recent?.n ?? 0) >= MESSAGE_HOURLY_MAX) {
      throw new AppError(429, 'RATE_LIMITED', '문의를 너무 자주 보냈습니다.', '한 시간쯤 뒤에 다시 보내세요.');
    }
    const now = new Date();
    let id: string;
    let kind: StoreMessageKind;
    let productName: string | null;
    if (thread) {
      id = thread.id;
      kind = thread.kind as StoreMessageKind;
      productName = thread.productName;
      await tx.update(storeMessages).set({ status: 'open', lastAuthor: 'customer', lastAt: now }).where(eq(storeMessages.id, id));
    } else {
      kind = v.kind ?? 'question';
      productName = v.productName ?? null;
      const [row] = await tx
        .insert(storeMessages)
        .values({ orgId: store.orgId, userId, body: v.body, kind, productName, lastAt: now })
        .returning({ id: storeMessages.id });
      id = row!.id;
    }
    await tx.insert(storeMessageEntries).values({ messageId: id, author: 'customer', authorUserId: userId, body: v.body, createdAt: now });
    const head = thread ? `고객이 ${kindLabel[kind]}에 이어 썼습니다` : kind === 'stock_request' ? `상품 구비 요청이 왔습니다(${productName})` : '고객 문의가 왔습니다';
    await notify(tx, { orgId: store.orgId, kind: 'message.received', message: `${head}: ${v.body.slice(0, 60)}`, targetType: 'store_message', targetId: id });
    return { id, storeName: store.name, kind, productName, status: 'open' as const, followUp: !!thread };
  });
}

type Entry = { author: 'customer' | 'store'; body: string; createdAt: Date };

/** 대화방들의 최근 글(오래된 것부터, 대화방마다 ENTRY_LIMIT 개) */
async function entriesOf(db: DbOrTx, ids: string[]) {
  const out = new Map<string, Entry[]>();
  if (!ids.length) return out;
  const rows = await db
    .select({ messageId: storeMessageEntries.messageId, author: storeMessageEntries.author, body: storeMessageEntries.body, createdAt: storeMessageEntries.createdAt })
    .from(storeMessageEntries)
    .where(inArray(storeMessageEntries.messageId, ids))
    .orderBy(asc(storeMessageEntries.createdAt), asc(storeMessageEntries.id));
  for (const { messageId, ...e } of rows) {
    const list = out.get(messageId) ?? [];
    list.push(e as Entry);
    out.set(messageId, list);
  }
  for (const [k, list] of out) if (list.length > ENTRY_LIMIT) out.set(k, list.slice(-ENTRY_LIMIT));
  return out;
}

/** 이전 계약(한 번 묻고 한 번 답하기) 소비처를 위한 마지막 매장 답변 */
function lastReply(entries: Entry[]) {
  const r = entries.filter((e) => e.author === 'store').at(-1);
  return { reply: r?.body ?? null, repliedAt: r?.createdAt ?? null };
}

const threadColumns = {
  id: storeMessages.id,
  kind: storeMessages.kind,
  productName: storeMessages.productName,
  body: storeMessages.body,
  status: storeMessages.status,
  lastAuthor: storeMessages.lastAuthor,
  createdAt: storeMessages.createdAt,
  lastAt: storeMessages.lastAt,
};

/** 내 문의 대화방(최근 50개). storeReplied: 매장이 마지막으로 답했다(내가 읽을 차례) */
export async function listMyStoreMessages(db: DbOrTx, userId: string) {
  const rows = await db
    .select({ ...threadColumns, storeName: organizations.name, storeSlug: storeSites.slug })
    .from(storeMessages)
    .innerJoin(organizations, eq(organizations.id, storeMessages.orgId))
    .leftJoin(storeSites, eq(storeSites.orgId, storeMessages.orgId))
    .where(eq(storeMessages.userId, userId))
    .orderBy(desc(storeMessages.lastAt))
    .limit(LIST_LIMIT);
  const entries = await entriesOf(db, rows.map((r) => r.id));
  return rows.map(({ storeName, storeSlug, lastAuthor, ...r }) => {
    const e = entries.get(r.id) ?? [];
    return { ...r, store: { name: storeName, slug: storeSlug }, storeReplied: lastAuthor === 'store', ...lastReply(e), entries: e };
  });
}

/** 매장이 받은 문의. open=true 면 매장이 답할 차례인 것만(열려 있고 고객 글이 마지막) */
export async function listStoreMessages(db: DbOrTx, scope: OrgScope, opts: { open?: boolean; kind?: StoreMessageKind } = {}) {
  const rows = await db
    .select(threadColumns)
    .from(storeMessages)
    .where(
      and(
        eq(storeMessages.orgId, scope.org.id),
        opts.open ? and(eq(storeMessages.status, 'open'), eq(storeMessages.lastAuthor, 'customer')) : undefined,
        opts.kind ? eq(storeMessages.kind, opts.kind) : undefined,
      ),
    )
    .orderBy(desc(storeMessages.lastAt))
    .limit(LIST_LIMIT);
  const entries = await entriesOf(db, rows.map((r) => r.id));
  return rows.map(({ lastAuthor, ...r }) => {
    const e = entries.get(r.id) ?? [];
    return { ...r, awaitingReply: r.status === 'open' && lastAuthor === 'customer', ...lastReply(e), entries: e };
  });
}

async function threadInOrg(db: DbOrTx, scope: OrgScope, id: string) {
  const t = await db.query.storeMessages.findFirst({
    where: and(eq(storeMessages.id, id), eq(storeMessages.orgId, scope.org.id)),
    columns: { id: true, userId: true, body: true, kind: true, productName: true, createdAt: true },
  });
  if (!t) throw messageNotFound();
  return t;
}

/** 매장 답변(여러 번 가능). 고객에게 내 알림·메일로 알린다 */
export async function replyStoreMessage(db: Db, scope: OrgScope, id: string, input: { reply: string }) {
  const { reply } = replyStoreMessageInput.parse(input);
  if (hasSensitiveNumber(reply)) throw sensitive();
  return db.transaction(async (tx) => {
    const t = await threadInOrg(tx, scope, id);
    const now = new Date();
    await tx.insert(storeMessageEntries).values({ messageId: id, author: 'store', authorUserId: scope.actor.userId, body: reply, createdAt: now });
    await tx.update(storeMessages).set({ lastAuthor: 'store', lastAt: now }).where(eq(storeMessages.id, id));
    const what = t.kind === 'stock_request' ? `상품 구비 요청(${t.productName})` : '문의';
    await noticeUser(tx, {
      userId: t.userId,
      kind: 'store_message.replied',
      message: `${scope.org.name} 매장이 ${what}에 답했습니다: ${reply.slice(0, 80)}`,
      orgName: scope.org.name,
      path: '/my/messages',
    });
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'store_message.reply', targetType: 'store_message', targetId: id });
    return { id, body: t.body, reply, repliedAt: now, status: 'open' as const };
  });
}

/** 처리 완료(닫기). 고객이 다시 쓰면 열린다 */
export async function closeStoreMessage(db: Db, scope: OrgScope, id: string) {
  await threadInOrg(db, scope, id);
  await db.update(storeMessages).set({ status: 'closed' }).where(eq(storeMessages.id, id));
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'store_message.close', targetType: 'store_message', targetId: id });
  return { id, status: 'closed' as const };
}

export function storeMessageRoutes(app: FastifyInstance, ctx: RequestContext) {
  app.get('/api/org/store-messages', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.read');
    const q = z.object({ open: z.enum(['1', '0']).optional(), kind: z.enum(storeMessageKinds).optional() }).parse(request.query);
    return { items: await listStoreMessages(ctx.db, scope, { open: q.open === '1', kind: q.kind }) };
  });
  app.post('/api/org/store-messages/:id/reply', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.write');
    return replyStoreMessage(ctx.db, scope, z.object({ id: z.uuid() }).parse(request.params).id, z.object({ reply: z.string() }).parse(request.body));
  });
  app.post('/api/org/store-messages/:id/close', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.write');
    return closeStoreMessage(ctx.db, scope, z.object({ id: z.uuid() }).parse(request.params).id);
  });
  // 고객(로그인한 회원 누구나): 내 문의 보기·이어 쓰기. 새 문의는 매장 홈페이지·AI 대화에서
  app.get('/api/me/store-messages', async (request) => ({ items: await listMyStoreMessages(ctx.db, (await requireActor(ctx, request)).userId) }));
  app.post('/api/me/store-messages', async (request) => sendStoreMessage(ctx.db, (await requireActor(ctx, request)).userId, request.body as SendStoreMessage));
}
