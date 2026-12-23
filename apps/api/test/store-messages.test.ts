import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storeMessages } from '../src/db/schema/index.js';
import { resolveOrgScope } from '../src/http/context.js';
import { runRetention } from '../src/retention.js';
import { kstToday } from '../src/time.js';
import {
  hasSensitiveNumber,
  listMyStoreMessages,
  listStoreMessages,
  MESSAGE_HOURLY_MAX,
  replyStoreMessage,
  sendStoreMessage,
} from '../src/modules/store-messages.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * 소비자 → 매장 문의(모두의 AI 매장 서비스, PlayMCP 문의 도구 4개의 업무 함수).
 * 홈페이지가 켜진 매장만 받음, 긴 숫자(연락처·계좌 등) 거절, 회원별 한도, 매장에는 '고객'만, 답변 한 번, 알림·처리할 일, 탈퇴·보관 정리.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'msg-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t?.app.close();
});

async function store(label: string, enabled = true) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'store', `${label} 시범상회`);
  const slug = `${label}-${randomUUID().slice(0, 6)}`;
  expect((await owner.request('POST', '/api/org/site', { org, body: { slug, title: `${label} 홈페이지`, enabled } })).status).toBe(200);
  return { owner, org, slug };
}
const scopeOf = (c: Client, org: string, p: 'messages.read' | 'messages.write') => resolveOrgScope(t.db, { userId: c.userId } as never, org, p);

describe('고객 문의', () => {
  it('긴 숫자 판별', () => {
    expect(hasSensitiveNumber('010-1234-5678 로 연락 주세요')).toBe(true);
    expect(hasSensitiveNumber('계좌 110 123 456789')).toBe(true);
    expect(hasSensitiveNumber('900101-1234567')).toBe(true);
    expect(hasSensitiveNumber('보리차 2개, 500ml 있나요? 3시쯤 가요')).toBe(false);
    expect(hasSensitiveNumber('2026-12-15 에 가요')).toBe(false);
  });

  it('보내기 → 매장 목록·알림·처리할 일 → 답하기 → 내 목록. 매장에는 고객 정보가 없다', async () => {
    const s = await store('msg-a');
    const consumer = await signUp(t, 'msg-consumer');
    const { id } = await sendStoreMessage(t.db, consumer.userId, { storeSlug: s.slug, body: '보리차 있나요?' });
    await sendStoreMessage(t.db, consumer.userId, { storeSlug: s.slug, body: '주말에도 여나요?' });

    const read = await scopeOf(s.owner, s.org, 'messages.read');
    const open = await listStoreMessages(t.db, read, { open: true });
    expect(open.map((r) => r.body)).toEqual(['주말에도 여나요?', '보리차 있나요?']);
    expect(Object.keys(open[0]!).sort()).toEqual(['awaitingReply', 'body', 'createdAt', 'entries', 'id', 'items', 'kind', 'lastAt', 'productName', 'repliedAt', 'reply', 'reservation', 'status', 'visitDate']);
    expect(JSON.stringify(open)).not.toContain(consumer.userId);

    const web = await s.owner.request('GET', '/api/org/store-messages?open=1', { org: s.org });
    expect(web.body.items).toHaveLength(2);
    const notes = await s.owner.request('GET', '/api/org/notifications', { org: s.org });
    expect(JSON.stringify(notes.body)).toContain('고객 문의가 왔습니다');
    const home = await s.owner.request('GET', '/api/org/home', { org: s.org });
    expect(JSON.stringify(home.body)).toContain('"key":"messages.open"');

    const r = await s.owner.request('POST', `/api/org/store-messages/${id}/reply`, { org: s.org, body: { reply: '네, 있습니다.' } });
    expect(r.status).toBe(200);
    expect(r.body.reply).toBe('네, 있습니다.');
    expect((await listStoreMessages(t.db, read, { open: true })).map((x) => x.body)).toEqual(['주말에도 여나요?']);

    // 고객: 내 알림(매장 답변)과 내 문의 목록
    const notices = await consumer.request('GET', '/api/me/notices');
    expect(notices.body.items[0]).toMatchObject({ kind: 'store_message.replied' });
    expect(notices.body.items[0].message).toContain('msg-a 시범상회 매장이 문의에 답했습니다: 네, 있습니다.');
    const mine = (await consumer.request('GET', '/api/me/store-messages')).body.items as Awaited<ReturnType<typeof listMyStoreMessages>>;
    expect(mine.find((x) => x.id === id)).toMatchObject({ body: '보리차 있나요?', reply: '네, 있습니다.', storeReplied: true, store: { slug: s.slug, name: 'msg-a 시범상회' } });

    // 같은 문의에 이어 쓰기 → 다시 매장이 답할 차례, 매장은 한 번 더 답하고 처리 완료로 닫는다
    const follow = await consumer.request('POST', '/api/me/store-messages', { body: { threadId: id, body: '몇 개 남았나요?' } });
    expect(follow.body).toMatchObject({ id, followUp: true, status: 'open' });
    expect(JSON.stringify((await s.owner.request('GET', '/api/org/notifications', { org: s.org })).body)).toContain('고객이 문의에 이어 썼습니다');
    expect((await listStoreMessages(t.db, read, { open: true })).map((x) => x.body)).toEqual(['보리차 있나요?', '주말에도 여나요?']);
    expect((await s.owner.request('POST', `/api/org/store-messages/${id}/reply`, { org: s.org, body: { reply: '세 개 남았습니다.' } })).status).toBe(200);
    expect((await s.owner.request('POST', `/api/org/store-messages/${id}/close`, { org: s.org })).body).toEqual({ id, status: 'closed' });
    const thread = (await listStoreMessages(t.db, read)).find((x) => x.id === id)!;
    expect(thread).toMatchObject({ status: 'closed', awaitingReply: false, reply: '세 개 남았습니다.' });
    expect(thread.entries.map((e) => `${e.author}:${e.body}`)).toEqual(['customer:보리차 있나요?', 'store:네, 있습니다.', 'customer:몇 개 남았나요?', 'store:세 개 남았습니다.']);
    // 닫힌 문의에 다시 쓰면 열린다
    await sendStoreMessage(t.db, consumer.userId, { threadId: id, body: '내일 갈게요.' });
    expect((await listStoreMessages(t.db, read, { open: true })).some((x) => x.id === id)).toBe(true);
    // 남의 문의에는 이어 쓸 수 없다
    const stranger = await signUp(t, 'msg-stranger');
    await expect(sendStoreMessage(t.db, stranger.userId, { threadId: id, body: '끼어들기' })).rejects.toMatchObject({ code: 'MESSAGE_NOT_FOUND' });

    // 다른 매장은 이 문의에 답할 수 없다
    const other = await store('msg-b');
    await expect(replyStoreMessage(t.db, await scopeOf(other.owner, other.org, 'messages.write'), id, { reply: 'x' })).rejects.toMatchObject({ code: 'MESSAGE_NOT_FOUND' });
    expect((await other.owner.request('POST', `/api/org/store-messages/${id}/close`, { org: other.org })).status).toBe(404);
    // 공급자에게는 권한이 없다
    const sup = await signUp(t, 'msg-sup');
    const supOrg = await activeOrg(admin, sup, 'supplier', '시범 공급');
    expect((await sup.request('GET', '/api/org/store-messages', { org: supOrg })).status).toBe(403);
  });

  it('고객이 실제로 더 쓴 문의만 다시 처리 대상이고, 매장 추가 안내는 미처리로 세지 않는다', async () => {
    const s = await store('msg-count');
    const consumer = await signUp(t, 'msg-count-c');
    const unanswered = async () => ((await s.owner.request('GET', '/api/org/home', { org: s.org })).body.signals as { key: string; count: number }[]).find((x) => x.key === 'messages.open')?.count ?? 0;
    const { id } = await sendStoreMessage(t.db, consumer.userId, { storeSlug: s.slug, kind: 'stock_request', productName: '가상 보리차', body: '들여 주실 수 있나요?' });
    expect(await unanswered()).toBe(1);
    // 매장 답변 뒤 추가 안내를 여러 번 보내도 미처리로 세지 않는다
    await s.owner.request('POST', `/api/org/store-messages/${id}/reply`, { org: s.org, body: { reply: '다음 주에 들어옵니다.' } });
    await s.owner.request('POST', `/api/org/store-messages/${id}/reply`, { org: s.org, body: { reply: '입고되면 다시 알려 드릴게요.' } });
    expect(await unanswered()).toBe(0);
    // 고객이 실제로 더 물으면 다시 처리 대상
    await sendStoreMessage(t.db, consumer.userId, { threadId: id, body: '몇 개 들어오나요?' });
    expect(await unanswered()).toBe(1);
    // 처리 완료로 닫은 뒤 매장이 덧붙인 안내도 미처리로 세지 않고, 닫힌 채로 남는다
    await s.owner.request('POST', `/api/org/store-messages/${id}/reply`, { org: s.org, body: { reply: '열 개 들어옵니다.' } });
    await s.owner.request('POST', `/api/org/store-messages/${id}/close`, { org: s.org });
    await s.owner.request('POST', `/api/org/store-messages/${id}/reply`, { org: s.org, body: { reply: '입고되었습니다.' } });
    expect(await unanswered()).toBe(0);
    const read = await scopeOf(s.owner, s.org, 'messages.read');
    expect((await listStoreMessages(t.db, read)).find((x) => x.id === id)).toMatchObject({ status: 'closed', awaitingReply: false, kind: 'stock_request', productName: '가상 보리차' });
    // 닫힌 문의에 고객이 다시 쓰면 열리고 다시 센다. 지난 대화는 그대로 남는다
    await consumer.request('POST', '/api/me/store-messages', { body: { threadId: id, body: '내일 사러 갈게요.' } });
    expect(await unanswered()).toBe(1);
    const thread = (await listStoreMessages(t.db, read)).find((x) => x.id === id)!;
    expect(thread).toMatchObject({ status: 'open', awaitingReply: true });
    expect(thread.entries.map((e) => e.author)).toEqual(['customer', 'store', 'store', 'customer', 'store', 'store', 'customer']);
  });

  it('상품 구비 요청: 상품명이 필요하고, 종류로 거를 수 있다', async () => {
    const s = await store('msg-stock');
    const u = await signUp(t, 'msg-stocker');
    await expect(sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: '들여 주세요', kind: 'stock_request' })).rejects.toThrow();
    await expect(sendStoreMessage(t.db, u.userId, { body: '어디에?' })).rejects.toThrow();
    const r = await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: '다음 주까지 두 상자 필요해요', kind: 'stock_request', productName: '보리차 1L' });
    expect(r).toMatchObject({ kind: 'stock_request', productName: '보리차 1L', followUp: false });
    await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: '몇 시까지 여나요?' });
    const read = await scopeOf(s.owner, s.org, 'messages.read');
    expect((await listStoreMessages(t.db, read, { kind: 'stock_request' })).map((x) => x.productName)).toEqual(['보리차 1L']);
    const web = await s.owner.request('GET', '/api/org/store-messages?kind=question', { org: s.org });
    expect(web.body.items.map((x: { body: string }) => x.body)).toEqual(['몇 시까지 여나요?']);
    expect(JSON.stringify((await s.owner.request('GET', '/api/org/notifications', { org: s.org })).body)).toContain('상품 구비 요청이 왔습니다(보리차 1L)');
  });

  it('방문 구매 예약: 상품·수량·방문일 → 매장 확인 → 방문 구매 완료. 주문·결제가 아니다', async () => {
    const s = await store('msg-visit');
    const u = await signUp(t, 'msg-visitor');
    const day = (n: number) => kstToday(new Date(Date.now() + n * 86400_000));
    // 방문일은 오늘부터 30일 안, 상품·방문일 필수
    await expect(sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, kind: 'visit_purchase', items: [{ name: '보리차 1L', quantity: 2 }], visitDate: day(-1) })).rejects.toMatchObject({ code: 'VISIT_DATE' });
    await expect(sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, kind: 'visit_purchase', items: [{ name: '보리차 1L', quantity: 2 }], visitDate: day(31) })).rejects.toMatchObject({ code: 'VISIT_DATE' });
    await expect(sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, kind: 'visit_purchase', visitDate: day(2) })).rejects.toThrow();

    const r = await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, kind: 'visit_purchase', items: [{ name: '보리차 1L', quantity: 2 }, { name: '건전지 AAA', quantity: 1 }], visitDate: day(2) });
    expect(r).toMatchObject({ kind: 'visit_purchase', reservation: 'requested', status: 'open' });
    const notes = JSON.stringify((await s.owner.request('GET', '/api/org/notifications', { org: s.org })).body);
    expect(notes).toContain('방문 구매 예약이 왔습니다');
    expect(notes).toContain('보리차 1L 2개 외 1건');

    const read = await scopeOf(s.owner, s.org, 'messages.read');
    const [row] = await listStoreMessages(t.db, read, { kind: 'visit_purchase' });
    expect(row).toMatchObject({ reservation: 'requested', visitDate: day(2), items: [{ name: '보리차 1L', quantity: 2 }, { name: '건전지 AAA', quantity: 1 }], awaitingReply: true });
    expect(row!.body).toContain('보리차 1L 2개, 건전지 AAA 1개');

    // 확인 → 고객 알림(결제는 매장에서)
    const ok = await s.owner.request('POST', `/api/org/store-messages/${r.id}/reservation`, { org: s.org, body: { action: 'confirm', message: '준비해 두겠습니다. 온라인 결제는 https://pay.example.test/shop 에서도 됩니다.' } });
    expect(ok.body).toEqual({ id: r.id, reservation: 'confirmed' });
    const notice = (await u.request('GET', '/api/me/notices')).body.items[0];
    expect(notice.message).toContain('확인했습니다. 결제는 매장에서 합니다');
    expect((await s.owner.request('POST', `/api/org/store-messages/${r.id}/reservation`, { org: s.org, body: { action: 'confirm' } })).status).toBe(409);
    // 완료: 매장 기록, 대화방 닫힘. 다시 바꿀 수 없다
    expect((await s.owner.request('POST', `/api/org/store-messages/${r.id}/reservation`, { org: s.org, body: { action: 'complete' } })).body.reservation).toBe('completed');
    const mine = (await listMyStoreMessages(t.db, u.userId)).find((x) => x.id === r.id)!;
    expect(mine).toMatchObject({ reservation: 'completed', status: 'closed' });
    expect(mine.entries.map((e) => e.author)).toEqual(['customer', 'store']);
    await expect(sendStoreMessage(t.db, u.userId, { threadId: r.id, cancelReservation: true })).rejects.toMatchObject({ code: 'INVALID_STATE' });

    // 고객 취소: 매장 알림, 대화방 닫힘. 다른 종류는 예약 작업이 없다
    const r2 = await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, kind: 'visit_purchase', items: [{ name: '생수 2L', quantity: 6 }], visitDate: day(0) });
    expect(await sendStoreMessage(t.db, u.userId, { threadId: r2.id, cancelReservation: true })).toMatchObject({ reservation: 'cancelled', status: 'closed' });
    expect(JSON.stringify((await s.owner.request('GET', '/api/org/notifications', { org: s.org })).body)).toContain('고객이 방문 구매 예약을 취소했습니다');
    expect((await s.owner.request('POST', `/api/org/store-messages/${r2.id}/reservation`, { org: s.org, body: { action: 'complete' } })).status).toBe(409);
    const q = await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: '몇 시까지 여나요?' });
    expect((await s.owner.request('POST', `/api/org/store-messages/${q.id}/reservation`, { org: s.org, body: { action: 'confirm' } })).body.error.code).toBe('NOT_RESERVATION');
    await expect(sendStoreMessage(t.db, u.userId, { threadId: q.id, cancelReservation: true })).rejects.toMatchObject({ code: 'NOT_RESERVATION' });
    // 함께 보낼 말 없이 확인해도 매장 '답할 차례'에 남지 않는다
    const r3 = await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, kind: 'visit_purchase', items: [{ name: '휴지', quantity: 1 }], visitDate: day(1) });
    expect((await s.owner.request('POST', `/api/org/store-messages/${r3.id}/reservation`, { org: s.org, body: { action: 'confirm' } })).body.reservation).toBe('confirmed');
    expect((await listStoreMessages(t.db, read, { kind: 'visit_purchase' })).find((x) => x.id === r3.id)).toMatchObject({ reservation: 'confirmed', awaitingReply: false });
    // 새 방문 구매 예약은 화면·API 로 받지 않는다(2026-12-20). 이미 받은 예약의 이어 쓰기·취소는 그대로 된다
    const paused = await u.request('POST', '/api/me/store-messages', { body: { storeSlug: s.slug, kind: 'visit_purchase', items: [{ name: '휴지', quantity: 1 }], visitDate: day(2) } });
    expect(paused.status).toBe(400);
    expect(paused.body.error.code).toBe('VISIT_PAUSED');
    expect((await u.request('POST', '/api/me/store-messages', { body: { threadId: r3.id, body: '오후에 갈게요.' } })).body).toMatchObject({ id: r3.id, kind: 'visit_purchase', reservation: 'confirmed', status: 'open' });
    expect((await u.request('POST', '/api/me/store-messages', { body: { threadId: r3.id, cancelReservation: true } })).body).toMatchObject({ reservation: 'cancelled', status: 'closed' });
    // 다른 매장은 예약을 바꿀 수 없다
    const other = await store('msg-visit-b');
    expect((await other.owner.request('POST', `/api/org/store-messages/${r2.id}/reservation`, { org: other.org, body: { action: 'confirm' } })).status).toBe(404);
  });

  it('홈페이지가 꺼진 매장·없는 매장·긴 숫자는 받지 않고, 한도를 넘으면 막는다', async () => {
    const off = await store('msg-off', false);
    const s = await store('msg-limit');
    const u = await signUp(t, 'msg-busy');
    await expect(sendStoreMessage(t.db, u.userId, { storeSlug: off.slug, body: '안녕하세요' })).rejects.toMatchObject({ code: 'STORE_NOT_FOUND' });
    await expect(sendStoreMessage(t.db, u.userId, { storeSlug: 'no-such-store', body: '안녕하세요' })).rejects.toMatchObject({ code: 'STORE_NOT_FOUND' });
    await expect(sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: '010 1234 5678 로 전화 주세요' })).rejects.toMatchObject({ code: 'SENSITIVE_NUMBER' });
    for (let i = 0; i < MESSAGE_HOURLY_MAX; i++) await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: `문의 ${i}` });
    await expect(sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: '하나 더' })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    // 이어 쓰기도 같은 한도에 든다
    const [first] = await listMyStoreMessages(t.db, u.userId);
    await expect(sendStoreMessage(t.db, u.userId, { threadId: first!.id, body: '하나 더' })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('탈퇴하면 문의가 지워지고, 마지막 글 뒤 180일이 지나면 정리된다', async () => {
    const s = await store('msg-keep');
    const u = await signUp(t, 'msg-leaver');
    await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: '탈퇴 전 문의' });
    expect((await u.request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴' } })).status).toBe(200);
    expect(await t.db.select().from(storeMessages).where(eq(storeMessages.userId, u.userId))).toHaveLength(0);

    const v = await signUp(t, 'msg-old');
    const { id } = await sendStoreMessage(t.db, v.userId, { storeSlug: s.slug, body: '오래된 문의' });
    await replyStoreMessage(t.db, await scopeOf(s.owner, s.org, 'messages.write'), id, { reply: '답' });
    await t.db.update(storeMessages).set({ lastAt: new Date(Date.now() - 181 * 86400_000), createdAt: new Date(Date.now() - 200 * 86400_000) }).where(eq(storeMessages.id, id));
    const r = await runRetention(t.db);
    expect(r.counts.storeMessages).toBeGreaterThanOrEqual(1);
    expect(await t.db.select().from(storeMessages).where(eq(storeMessages.id, id))).toHaveLength(0);
  });
});
