import { demoEnabled, isDemoUser } from '../demo.js';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { viewerSandbox } from '../db/sandbox.js';
import { organizations, storeMessageEntries, storeMessages, storeSites, user } from '../db/schema/index.js';
import { requireActor, requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError, conflict } from '../http/errors.js';
import { storeServiceLimited } from '../http/service-gate.js';
import { notify } from '../notify.js';
import { kstToday } from '../time.js';
import { noticeUser } from '../user-notice.js';
import { guardDemoBase } from '../demo-data.js';

/*
 * 소비자 ↔ 매장 문의 대화방 (모두의 AI 매장 서비스, PlayMCP 문의 도구 4개와 웹 화면이 부르는 업무 함수).
 * - 문의 한 건이 대화방 하나. 고객은 같은 문의에 이어 쓰고(threadId), 매장은 여러 번 답하고 '처리 완료'로 닫는다.
 * - 종류: 일반 문의(question) · 상품 구비 요청(stock_request, 상품명 필수) · 방문 구매 예약(visit_purchase, 상품·수량·방문일).
 *   방문 구매 예약은 새로 받지 않는다(대표자 결정 2026-12-20, 화면·API 진입만 막음). 이미 받은 예약의 기록·이어 쓰기·취소·매장 처리는 보존한다.
 * - 방문 구매 예약은 주문·결제가 아니다. 매장이 확인하고, 고객은 매장에 가서 결제한다(O4O 는 대금을 받지 않는다).
 *   매장이 자체 온라인 결제 링크를 쓰면 답변에 그 링크를 넣을 수 있다. 상태: requested → confirmed → completed, 또는 cancelled.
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

/** MCP 문의 도구가 입력으로 받는 종류(도구 계약). 방문 구매 예약은 개발 1이 도구를 넓힐 때 allStoreMessageKinds 로 옮긴다 */
export const storeMessageKinds = ['question', 'stock_request'] as const;
export const allStoreMessageKinds = ['question', 'stock_request', 'visit_purchase'] as const;
export type StoreMessageKind = (typeof allStoreMessageKinds)[number];
const kindLabel: Record<StoreMessageKind, string> = { question: '문의', stock_request: '상품 구비 요청', visit_purchase: '방문 구매 예약' };
export const reservationStates = ['requested', 'confirmed', 'completed', 'cancelled'] as const;
export type ReservationState = (typeof reservationStates)[number];
/** 매장이 예약에 하는 일: 확인 · 방문 구매 완료(매장에서 결제까지 끝남) · 거절(취소) */
export const reservationActions = ['confirm', 'complete', 'cancel'] as const;
export type ReservationAction = (typeof reservationActions)[number];
export const VISIT_MAX_DAYS = 30;
const visitItem = z.object({ name: z.string().trim().min(1).max(100), quantity: z.number().int().min(1).max(999) });

const text = z.string().trim().min(1).max(MESSAGE_MAX_CHARS);
export const sendStoreMessageInput = z
  .object({
    storeSlug: z.string().regex(/^[a-z0-9-]{3,40}$/).optional(),
    /** 이어 쓸 내 문의 id(있으면 storeSlug·kind·productName 은 쓰지 않는다) */
    threadId: z.uuid().optional(),
    /** 방문 구매 예약은 비우면 상품·방문일로 첫 글을 만든다 */
    body: text.optional(),
    kind: z.enum(allStoreMessageKinds).optional(),
    productName: z.string().trim().min(1).max(100).optional(),
    /** 방문 구매 예약: 상품 이름·수량(1~10개)과 방문 예정일(YYYY-MM-DD, 오늘부터 30일 안) */
    items: z.array(visitItem).min(1).max(10).optional(),
    visitDate: z.iso.date().optional(),
    /** 이어 쓰기에서 내 방문 구매 예약을 취소한다(body 는 취소 사유, 비우면 기본 문구) */
    cancelReservation: z.boolean().optional(),
  })
  .refine((v) => !!v.storeSlug !== !!v.threadId, { message: 'storeSlug(새 문의) 또는 threadId(이어 쓰기) 중 하나만 주세요.' })
  .refine((v) => !!v.body || v.cancelReservation || (!v.threadId && v.kind === 'visit_purchase'), { message: '보낼 글(body)이 필요합니다.', path: ['body'] })
  .refine((v) => v.threadId || v.kind !== 'visit_purchase' || (!!v.items && !!v.visitDate), { message: '방문 구매 예약에는 상품(items)과 방문 예정일(visitDate)이 필요합니다.', path: ['items'] })
  .refine((v) => !v.cancelReservation || !!v.threadId, { message: '예약 취소는 threadId 로 합니다.', path: ['cancelReservation'] })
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

/**
 * 문의를 받을 수 있는 매장(홈페이지 공개·운영 중·이용 제한 아님).
 * - 실제 회원은 실제 쪽 매장에만, 시험용 계정(시험·심사용 쪽 사람)은 시험·심사용 매장 중 '지정 매장'에만 보낸다.
 *   지정 매장은 심사 시드가 그 계정의 첫 문의를 남긴 매장이다(muse-seed·retail-review-seed).
 * - 공용 체험(Demo) 계정은 Demo 매장에만 문의하고, 보호가 켜지면 Demo 매장은 Demo 계정 문의만 받는다(demo.ts).
 */
async function openStore(db: Db, where: { slug: string } | { orgId: string }, sender: { userId: string; sandbox: boolean; demo: boolean }) {
  const [store] = await db
    .select({ orgId: storeSites.orgId, name: organizations.name, demo: organizations.demo })
    .from(storeSites)
    .innerJoin(organizations, eq(organizations.id, storeSites.orgId))
    .where(
      and(
        'slug' in where ? eq(storeSites.slug, where.slug) : eq(storeSites.orgId, where.orgId),
        eq(storeSites.enabled, true),
        eq(organizations.status, 'active'),
        sender.demo ? eq(organizations.demo, true) : eq(organizations.sandbox, sender.sandbox),
      ),
    );
  if (!store || (await storeServiceLimited(db, store.orgId))) throw storeNotFound();
  // 보호가 켜진 공용 체험 매장(공개 시범매장)은 Demo 계정의 문의만 받는다. 일반 회원 문의는 체험자 여럿에게 보일 수 없어 받지 않는다
  if (demoEnabled() && !sender.demo && store.demo) {
    throw new AppError(403, 'DEMO_STORE', '공용 체험 매장이라 체험 계정으로만 문의할 수 있습니다.', '실제 매장에 문의하려면 매장 찾기에서 다른 매장을 고르세요.');
  }
  if (sender.sandbox && !sender.demo) {
    const [designated] = await db
      .select({ id: storeMessages.id })
      .from(storeMessages)
      .where(and(eq(storeMessages.orgId, store.orgId), eq(storeMessages.userId, sender.userId)))
      .limit(1);
    if (!designated) throw storeNotFound();
  }
  return { orgId: store.orgId, name: store.name };
}

/**
 * 시험·심사용 계정이 찾고 문의할 수 있는 지정 매장(시드가 그 계정의 첫 문의를 남긴 시험·심사용 매장).
 * 실제 회원·공용 체험 계정·비회원이면 null(공개 기준 그대로). 매장 찾기·상품 찾기 도구가 같은 범위를 쓴다.
 */
export async function designatedStores(db: Db, userId: string | undefined): Promise<{ sandboxStores: string[] } | undefined> {
  if (!userId || !(await viewerSandbox(db, userId)) || (await isDemoUser(db, userId))) return undefined;
  const rows = await db
    .selectDistinct({ orgId: storeMessages.orgId })
    .from(storeMessages)
    .innerJoin(organizations, eq(organizations.id, storeMessages.orgId))
    .where(and(eq(storeMessages.userId, userId), eq(organizations.sandbox, true)));
  return { sandboxStores: rows.map((r) => r.orgId) };
}

/** 새 문의 또는 내 문의에 이어 쓰기. 닫힌 문의에 이어 쓰면 다시 열린다 */
/** 'YYYY-MM-DD' → '12월 20일' */
const dayLabel = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const itemsLabel = (items: { name: string; quantity: number }[]) =>
  items.length > 1 ? `${items[0]!.name} ${items[0]!.quantity}개 외 ${items.length - 1}건` : `${items[0]!.name} ${items[0]!.quantity}개`;
const reservationLabel: Record<ReservationState, string> = { requested: '접수', confirmed: '매장 확인', completed: '방문 구매 완료', cancelled: '취소' };

export async function sendStoreMessage(db: Db, userId: string, input: SendStoreMessage) {
  const v = sendStoreMessageInput.parse(input);
  const thread = v.threadId
    ? await db.query.storeMessages.findFirst({
        where: and(eq(storeMessages.id, v.threadId), eq(storeMessages.userId, userId)),
        columns: { id: true, orgId: true, kind: true, productName: true, reservation: true },
      })
    : null;
  if (v.threadId && !thread) throw messageNotFound();
  const kind: StoreMessageKind = thread ? (thread.kind as StoreMessageKind) : (v.kind ?? 'question');
  let body = v.body;
  if (kind === 'visit_purchase' && !thread) {
    const today = kstToday();
    const last = kstToday(new Date(Date.now() + VISIT_MAX_DAYS * 86400_000));
    if (v.visitDate! < today || v.visitDate! > last) {
      throw new AppError(400, 'VISIT_DATE', `방문 예정일은 오늘부터 ${VISIT_MAX_DAYS}일 안으로 정해 주세요.`, '방문할 날짜를 다시 정해 보내세요.');
    }
    body ??= `방문 구매 예약: ${v.items!.map((i) => `${i.name} ${i.quantity}개`).join(', ')} · ${dayLabel(v.visitDate!)} 방문`;
  }
  if (v.cancelReservation) {
    if (thread!.kind !== 'visit_purchase') throw new AppError(400, 'NOT_RESERVATION', '방문 구매 예약이 아닙니다.');
    if (thread!.reservation === 'completed' || thread!.reservation === 'cancelled') throw conflict('INVALID_STATE', `이미 ${reservationLabel[thread!.reservation]}된 예약입니다.`);
    body ??= '예약을 취소합니다.';
  }
  const text = body!;
  const names = (v.items ?? []).map((i) => i.name).join(' ');
  if (hasSensitiveNumber(text) || (v.productName && hasSensitiveNumber(v.productName)) || hasSensitiveNumber(names)) throw sensitive();
  const store = await openStore(db, thread ? { orgId: thread.orgId } : { slug: v.storeSlug! }, { userId, sandbox: await viewerSandbox(db, userId), demo: await isDemoUser(db, userId) });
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
    let productName: string | null;
    let reservation: ReservationState | null;
    if (thread) {
      id = thread.id;
      productName = thread.productName;
      reservation = v.cancelReservation ? 'cancelled' : (thread.reservation as ReservationState | null);
      // 취소한 예약은 매장이 더 답할 일이 없어 닫는다. 그 밖의 이어 쓰기는 다시 연다
      await tx
        .update(storeMessages)
        .set(v.cancelReservation ? { reservation: 'cancelled', status: 'closed', lastAuthor: 'customer', lastAt: now } : { status: 'open', lastAuthor: 'customer', lastAt: now })
        .where(eq(storeMessages.id, id));
    } else {
      productName = v.productName ?? null;
      reservation = kind === 'visit_purchase' ? 'requested' : null;
      const visit = kind === 'visit_purchase' ? { items: v.items!, visitDate: v.visitDate!, reservation } : {};
      const [row] = await tx
        .insert(storeMessages)
        .values({ orgId: store.orgId, userId, body: text, kind, productName, lastAt: now, ...visit })
        .returning({ id: storeMessages.id });
      id = row!.id;
    }
    await tx.insert(storeMessageEntries).values({ messageId: id, author: 'customer', authorUserId: userId, body: text, createdAt: now });
    const head = v.cancelReservation
      ? '고객이 방문 구매 예약을 취소했습니다'
      : thread
        ? `고객이 ${kindLabel[kind]}에 이어 썼습니다`
        : kind === 'stock_request'
          ? `상품 구비 요청이 왔습니다(${productName})`
          : kind === 'visit_purchase'
            ? `방문 구매 예약이 왔습니다(${dayLabel(v.visitDate!)} 방문, ${itemsLabel(v.items!)})`
            : '고객 문의가 왔습니다';
    await notify(tx, { orgId: store.orgId, kind: 'message.received', message: `${head}: ${text.slice(0, 60)}`, targetType: 'store_message', targetId: id });
    return {
      id,
      storeName: store.name,
      kind,
      productName,
      reservation,
      status: v.cancelReservation ? ('closed' as const) : ('open' as const),
      followUp: !!thread,
    };
  });
}

/**
 * 매장이 방문 구매 예약을 확인·완료·거절한다. message 가 있으면 매장 글로 남긴다.
 * 완료(complete)는 고객이 매장에 와서 사고 결제까지 끝났다는 매장의 기록이다(O4O 는 결제를 처리하지 않는다).
 * 확인·거절은 고객에게 내 알림·메일로 알린다. 완료·거절하면 대화방을 닫는다.
 */
export async function setVisitReservation(db: Db, scope: OrgScope, id: string, input: { action: ReservationAction; message?: string }) {
  await guardDemoBase(db, scope, 'message', id);
  const { action, message } = z.object({ action: z.enum(reservationActions), message: text.optional() }).parse(input);
  if (message && hasSensitiveNumber(message)) throw sensitive();
  return db.transaction(async (tx) => {
    const t = await tx.query.storeMessages.findFirst({
      where: and(eq(storeMessages.id, id), eq(storeMessages.orgId, scope.org.id)),
      columns: { id: true, userId: true, kind: true, reservation: true, items: true, visitDate: true },
    });
    if (!t) throw messageNotFound();
    if (t.kind !== 'visit_purchase') throw new AppError(400, 'NOT_RESERVATION', '방문 구매 예약이 아닙니다.');
    const from = t.reservation as ReservationState;
    const allowed: Record<ReservationAction, ReservationState[]> = { confirm: ['requested'], complete: ['requested', 'confirmed'], cancel: ['requested', 'confirmed'] };
    if (!allowed[action].includes(from)) throw conflict('INVALID_STATE', `${reservationLabel[from]} 상태의 예약입니다.`);
    const to: ReservationState = action === 'confirm' ? 'confirmed' : action === 'complete' ? 'completed' : 'cancelled';
    const now = new Date();
    if (message) await tx.insert(storeMessageEntries).values({ messageId: id, author: 'store', authorUserId: scope.actor.userId, body: message, createdAt: now });
    await tx
      .update(storeMessages)
      // 매장이 처리했으니 함께 보낼 말이 없어도 다음 차례는 손님이다('답할 차례'에 남지 않게)
      .set({ reservation: to, ...(to === 'confirmed' ? {} : { status: 'closed' }), lastAuthor: 'store', lastAt: now })
      .where(eq(storeMessages.id, id));
    if (to !== 'completed') {
      const what = `${dayLabel(t.visitDate!)} 방문 구매 예약(${itemsLabel(t.items!)})`;
      await noticeUser(tx, {
        userId: t.userId,
        kind: 'store_message.replied',
        message: `${scope.org.name} 매장이 ${what}을 ${to === 'confirmed' ? '확인했습니다. 결제는 매장에서 합니다' : '받을 수 없다고 알렸습니다'}${message ? `: ${message.slice(0, 60)}` : '.'}`,
        orgName: scope.org.name,
        path: '/my/messages',
      });
    }
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: `store_message.reservation_${action}`, targetType: 'store_message', targetId: id });
    return { id, reservation: to };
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
  items: storeMessages.items,
  visitDate: storeMessages.visitDate,
  reservation: storeMessages.reservation,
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
        demoThreadsOnly(db, scope),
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

/**
 * 공용 체험(Demo) 매장은 Demo 계정의 문의만 보고 다룬다. Demo 로 지정하기 전에 받은 일반 계정 문의가
 * 여러 체험자에게 보이지 않게(읽기·답변·처리 모두). 보호가 꺼져 있거나 Demo 매장이 아니면 조건이 없다.
 */
function demoThreadsOnly(db: DbOrTx, scope: OrgScope) {
  if (!scope.org.demo || !demoEnabled()) return undefined;
  return inArray(storeMessages.userId, db.select({ id: user.id }).from(user).where(eq(user.demo, true)));
}

async function threadInOrg(db: DbOrTx, scope: OrgScope, id: string) {
  const t = await db.query.storeMessages.findFirst({
    where: and(eq(storeMessages.id, id), eq(storeMessages.orgId, scope.org.id), demoThreadsOnly(db, scope)),
    columns: { id: true, userId: true, body: true, kind: true, productName: true, createdAt: true },
  });
  if (!t) throw messageNotFound();
  return t;
}

/** 매장 답변(여러 번 가능). 고객에게 내 알림·메일로 알린다 */
export async function replyStoreMessage(db: Db, scope: OrgScope, id: string, input: { reply: string }) {
  await guardDemoBase(db, scope, 'message', id);
  const { reply } = replyStoreMessageInput.parse(input);
  if (hasSensitiveNumber(reply)) throw sensitive();
  return db.transaction(async (tx) => {
    const t = await threadInOrg(tx, scope, id);
    const now = new Date();
    await tx.insert(storeMessageEntries).values({ messageId: id, author: 'store', authorUserId: scope.actor.userId, body: reply, createdAt: now });
    await tx.update(storeMessages).set({ lastAuthor: 'store', lastAt: now }).where(eq(storeMessages.id, id));
    const what = t.kind === 'stock_request' ? `상품 구비 요청(${t.productName})` : kindLabel[t.kind as StoreMessageKind];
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
  await guardDemoBase(db, scope, 'message', id);
  await threadInOrg(db, scope, id);
  await db.update(storeMessages).set({ status: 'closed' }).where(eq(storeMessages.id, id));
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'store_message.close', targetType: 'store_message', targetId: id });
  return { id, status: 'closed' as const };
}

export function storeMessageRoutes(app: FastifyInstance, ctx: RequestContext) {
  app.get('/api/org/store-messages', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.read');
    const q = z.object({ open: z.enum(['1', '0']).optional(), kind: z.enum(allStoreMessageKinds).optional() }).parse(request.query);
    return { items: await listStoreMessages(ctx.db, scope, { open: q.open === '1', kind: q.kind }) };
  });
  app.post('/api/org/store-messages/:id/reply', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.write');
    return replyStoreMessage(ctx.db, scope, z.object({ id: z.uuid() }).parse(request.params).id, z.object({ reply: z.string() }).parse(request.body));
  });
  app.post('/api/org/store-messages/:id/reservation', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.write');
    return setVisitReservation(ctx.db, scope, z.object({ id: z.uuid() }).parse(request.params).id, request.body as { action: ReservationAction; message?: string });
  });
  app.post('/api/org/store-messages/:id/close', async (request) => {
    const scope = await requireOrg(ctx, request, 'messages.write');
    return closeStoreMessage(ctx.db, scope, z.object({ id: z.uuid() }).parse(request.params).id);
  });
  // 고객(로그인한 회원 누구나): 내 문의 보기·이어 쓰기. 새 문의는 매장 홈페이지·AI 대화에서
  /** 홈페이지 '이 매장에 문의하기'로 왔을 때: 문의를 받는 매장인지와 이름(새 문의 작성 화면 제목) */
  app.get('/api/me/store-messages/store', async (request) => {
    const { userId } = await requireActor(ctx, request);
    const { slug } = z.object({ slug: z.string().regex(/^[a-z0-9-]{3,40}$/) }).parse(request.query);
    const store = await openStore(ctx.db, { slug }, { userId, sandbox: await viewerSandbox(ctx.db, userId), demo: await isDemoUser(ctx.db, userId) });
    return { slug, name: store.name };
  });
  app.get('/api/me/store-messages', async (request) => ({ items: await listMyStoreMessages(ctx.db, (await requireActor(ctx, request)).userId) }));
  app.post('/api/me/store-messages', async (request) => {
    const { userId } = await requireActor(ctx, request);
    const body = request.body as SendStoreMessage;
    // 방문 구매 예약은 새로 받지 않는다(대표자 결정 2026-12-20). 이미 받은 예약의 이어 쓰기·취소와 매장 처리는 그대로 된다
    if (body && typeof body === 'object' && !body.threadId && body.kind === 'visit_purchase') {
      throw new AppError(400, 'VISIT_PAUSED', '방문 구매 예약은 새로 받지 않습니다.', '사려는 상품과 방문 시기를 문의로 보내 주세요.');
    }
    return sendStoreMessage(ctx.db, userId, body);
  });
}
