import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storeMessages } from '../src/db/schema/index.js';
import { resolveOrgScope } from '../src/http/context.js';
import { runRetention } from '../src/retention.js';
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
    expect(Object.keys(open[0]!).sort()).toEqual(['body', 'createdAt', 'id', 'repliedAt', 'reply']);

    const web = await s.owner.request('GET', '/api/org/store-messages?open=1', { org: s.org });
    expect(web.body.items).toHaveLength(2);
    const notes = await s.owner.request('GET', '/api/org/notifications', { org: s.org });
    expect(JSON.stringify(notes.body)).toContain('고객 문의가 왔습니다');
    const home = await s.owner.request('GET', '/api/org/home', { org: s.org });
    expect(JSON.stringify(home.body)).toContain('"key":"messages.open"');

    const r = await s.owner.request('POST', `/api/org/store-messages/${id}/reply`, { org: s.org, body: { reply: '네, 있습니다.' } });
    expect(r.status).toBe(200);
    expect(r.body.reply).toBe('네, 있습니다.');
    expect((await s.owner.request('POST', `/api/org/store-messages/${id}/reply`, { org: s.org, body: { reply: '다시' } })).status).toBe(409);
    expect((await listStoreMessages(t.db, read, { open: true })).map((x) => x.body)).toEqual(['주말에도 여나요?']);

    const mine = await listMyStoreMessages(t.db, consumer.userId);
    expect(mine.find((x) => x.id === id)).toMatchObject({ body: '보리차 있나요?', reply: '네, 있습니다.', store: { slug: s.slug, name: 'msg-a 시범상회' } });

    // 다른 매장은 이 문의에 답할 수 없다
    const other = await store('msg-b');
    await expect(replyStoreMessage(t.db, await scopeOf(other.owner, other.org, 'messages.write'), id, { reply: 'x' })).rejects.toMatchObject({ code: 'MESSAGE_NOT_FOUND' });
    // 공급자에게는 권한이 없다
    const sup = await signUp(t, 'msg-sup');
    const supOrg = await activeOrg(admin, sup, 'supplier', '시범 공급');
    expect((await sup.request('GET', '/api/org/store-messages', { org: supOrg })).status).toBe(403);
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
  });

  it('탈퇴하면 문의가 지워지고, 답변 뒤 180일이 지나면 정리된다', async () => {
    const s = await store('msg-keep');
    const u = await signUp(t, 'msg-leaver');
    await sendStoreMessage(t.db, u.userId, { storeSlug: s.slug, body: '탈퇴 전 문의' });
    expect((await u.request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴' } })).status).toBe(200);
    expect(await t.db.select().from(storeMessages).where(eq(storeMessages.userId, u.userId))).toHaveLength(0);

    const v = await signUp(t, 'msg-old');
    const { id } = await sendStoreMessage(t.db, v.userId, { storeSlug: s.slug, body: '오래된 문의' });
    await replyStoreMessage(t.db, await scopeOf(s.owner, s.org, 'messages.write'), id, { reply: '답' });
    await t.db.update(storeMessages).set({ repliedAt: new Date(Date.now() - 181 * 86400_000), createdAt: new Date(Date.now() - 200 * 86400_000) }).where(eq(storeMessages.id, id));
    const r = await runRetention(t.db);
    expect(r.counts.storeMessages).toBeGreaterThanOrEqual(1);
    expect(await t.db.select().from(storeMessages).where(eq(storeMessages.id, id))).toHaveLength(0);
  });
});
