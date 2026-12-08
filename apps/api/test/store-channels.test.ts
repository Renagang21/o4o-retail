import { CONSULT_OPEN_MAX } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 업무 04-3 수용시험: 언어별 상품 안내·영상 링크(QR 상품 페이지), QR 스캔 통계, 태블릿 직원 호출.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

const pub = async (url: string, headers: Record<string, string> = {}) => {
  const r = await t.app.inject({ method: 'GET', url, headers });
  return { status: r.statusCode, headers: r.headers, text: r.body };
};
const call = (key: string, topic: string) =>
  t.app.inject({ method: 'POST', url: `/pub/s/${key}/call`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: `topic=${topic}` });

async function storeWithProduct(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'store', `${label} 매장`);
  const p = await owner.request('POST', '/api/org/products', { org, body: { name: `${label} 수분크림 ${randomUUID().slice(0, 4)}` } });
  const productId = (p.body.product?.id ?? p.body.id) as string;
  await owner.request('POST', '/api/org/listings', { org, body: { productId, priceWon: 12000 } });
  return { owner, org, productId };
}
async function staffOf(owner: Client, org: string) {
  const u = await signUp(t, 'staff');
  const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: u.email, role: 'staff' } });
  const acc = await u.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
  return u;
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('언어별 상품 안내·영상', () => {
  it('언어별 안내와 영상 링크가 QR 상품 페이지에 언어를 골라 보인다', async () => {
    const s = await storeWithProduct('guide');
    const staff = await staffOf(s.owner, s.org);
    const g = (lang: string, body: string, c = s.owner) => c.request('POST', `/api/org/listings/${s.productId}/guide`, { org: s.org, body: { lang, body } });

    expect((await g('en', 'Apply a thin layer.', staff)).status).toBe(403);
    expect((await g('fr', 'x')).status).toBe(400);
    expect((await g('ko', '세안 후 얇게 펴 바르세요.\n<script>x</script>')).status).toBe(200);
    const saved = await g('en', 'Apply a thin layer after washing.');
    expect(saved.body.guides.map((x: { lang: string }) => x.lang).sort()).toEqual(['en', 'ko']);

    // 영상: 허용된 https 영상 사이트만
    const video = (videoUrl: string | null) => s.owner.request('POST', `/api/org/listings/${s.productId}/video`, { org: s.org, body: { videoUrl } });
    expect((await video('http://www.youtube.com/watch?v=abc')).status).toBe(400);
    expect((await video('https://evil.example.com/v')).status).toBe(400);
    expect((await video('https://youtu.be/abc123')).body.videoUrl).toBe('https://youtu.be/abc123');

    // 다른 매장은 이 상품 안내를 고치거나 볼 수 없다
    const other = await storeWithProduct('guide-other');
    expect((await other.owner.request('GET', `/api/org/listings/${s.productId}/guide`, { org: other.org })).status).toBe(404);
    expect((await other.owner.request('POST', `/api/org/listings/${s.productId}/guide`, { org: other.org, body: { lang: 'ko', body: '가로채기' } })).status).toBe(404);

    const qr = await s.owner.request('POST', '/api/org/qr-codes', { org: s.org, body: { label: '진열대', targetType: 'product', productId: s.productId } });
    const ko = await pub(qr.body.path);
    expect(ko.text).toContain('세안 후 얇게 펴 바르세요.');
    expect(ko.text).toContain('&lt;script&gt;'); // 일반 글로만 보인다
    expect(ko.text).toContain('href="?lang=en"');
    expect(ko.text).not.toContain('href="?lang=ja"'); // 안내가 없는 언어는 고를 수 없다
    expect(ko.text).toContain('href="https://youtu.be/abc123"');
    expect(ko.text).toContain('상품 영상 보기');
    const en = await pub(`${qr.body.path}?lang=en`);
    expect(en.text).toContain('<html lang="en">');
    expect(en.text).toContain('Apply a thin layer after washing.');
    expect(en.text).toContain('Watch video');
    // 브라우저 언어로 고른다, 없는 언어는 한국어
    expect((await pub(qr.body.path, { 'accept-language': 'en-US,en;q=0.9' })).text).toContain('Apply a thin layer');
    expect((await pub(`${qr.body.path}?lang=ja`)).text).toContain('세안 후 얇게');

    // 지우기
    const removed = await g('en', '');
    expect(removed.body.guides.map((x: { lang: string }) => x.lang)).toEqual(['ko']);
    expect((await pub(`${qr.body.path}?lang=en`)).text).not.toContain('Apply a thin layer');
    expect((await video(null)).body.videoUrl).toBeNull();
    expect((await pub(qr.body.path)).text).not.toContain('youtu.be');
  });
});

describe('QR 스캔 통계', () => {
  it('최근 기간 날짜별 합계와 많이 찍힌 QR, 다른 매장 스캔은 섞이지 않는다', async () => {
    const s = await storeWithProduct('qrstat');
    const a = await s.owner.request('POST', '/api/org/qr-codes', { org: s.org, body: { label: '계산대', targetType: 'link', url: 'https://example.com/a' } });
    const b = await s.owner.request('POST', '/api/org/qr-codes', { org: s.org, body: { label: '진열대', targetType: 'product', productId: s.productId } });
    for (let i = 0; i < 3; i++) await pub(a.body.path);
    await pub(b.body.path);
    const other = await storeWithProduct('qrstat-other');
    const o = await other.owner.request('POST', '/api/org/qr-codes', { org: other.org, body: { label: '남의 QR', targetType: 'link', url: 'https://example.com/o' } });
    await pub(o.body.path);

    const st = await s.owner.request('GET', '/api/org/qr-stats?days=7', { org: s.org });
    expect(st.status).toBe(200);
    expect(st.body.days).toBe(7);
    expect(st.body.daily).toHaveLength(7);
    expect(st.body.total).toBe(4);
    expect(st.body.daily.at(-1).count).toBe(4);
    expect(st.body.top.map((x: { label: string; count: number }) => [x.label, x.count])).toEqual([
      ['계산대', 3],
      ['진열대', 1],
    ]);
    expect((await s.owner.request('GET', '/api/org/qr-stats?days=5', { org: s.org })).status).toBe(400);
    expect((await s.owner.request('GET', '/api/org/qr-stats', { org: s.org })).body.daily).toHaveLength(30);
  });
});

describe('태블릿 직원 호출', () => {
  it('켜진 화면에서만 부를 수 있고, 알림이 가고, 연달아 누르면 하나로 처리한다', async () => {
    const s = await storeWithProduct('consult');
    const staff = await staffOf(s.owner, s.org);
    const screen = await s.owner.request('POST', '/api/org/screens', { org: s.org, body: { name: '입구 태블릿', enabled: true, items: [] } });
    expect(screen.body.consultEnabled).toBe(false);
    const key = (screen.body.path as string).split('/').pop()!;

    // 호출 버튼이 꺼져 있으면 버튼도 없고 요청도 받지 않는다
    let page = await pub(screen.body.path);
    expect(page.text).not.toContain('/call');
    expect(page.headers['content-security-policy']).toContain("form-action 'none'");
    expect((await call(key, 'find')).statusCode).toBe(410);

    await s.owner.request('POST', `/api/org/screens/${screen.body.id}`, { org: s.org, body: { name: '입구 태블릿', enabled: true, items: [], consultEnabled: true } });
    page = await pub(screen.body.path);
    expect(page.text).toContain(`action="/pub/s/${key}/call"`);
    expect(page.text).toContain('상품 찾기');
    expect(page.headers['content-security-policy']).toContain("form-action 'self'");
    expect(page.headers['content-security-policy']).toContain("default-src 'none'"); // 스크립트는 여전히 막힘

    const first = await call(key, 'find');
    expect(first.statusCode).toBe(303);
    expect(first.headers.location).toBe(`/pub/s/${key}?called=1`);
    expect((await pub(first.headers.location as string)).text).toContain('직원을 불렀습니다');
    // 바로 다시 눌러도 하나만
    expect((await call(key, 'ask')).statusCode).toBe(303);
    // 잘못된 버튼 값은 ‘종료’가 아니라 화면으로 돌려보낸다
    const nope = await call(key, 'nope');
    expect(nope.statusCode).toBe(303);
    expect(nope.headers.location).toBe(`/pub/s/${key}`);
    expect((await call('unknown-key-123', 'find')).statusCode).toBe(410);

    const open = await staff.request('GET', '/api/org/consult-requests?status=open', { org: s.org });
    expect(open.status).toBe(200);
    expect(open.body).toHaveLength(1);
    expect(open.body[0]).toMatchObject({ topic: 'find', status: 'open', screenName: '입구 태블릿' });
    const bell = await staff.request('GET', '/api/org/notifications', { org: s.org });
    expect(bell.body.items.some((i: { kind: string; message: string }) => i.kind === 'consult.requested' && i.message.includes('상품 찾기'))).toBe(true);

    // 직원이 처리, 두 번은 안 됨, 다른 매장은 못 건드림
    const other = await storeWithProduct('consult-other');
    expect((await other.owner.request('POST', `/api/org/consult-requests/${open.body[0].id}/done`, { org: other.org })).status).toBe(404);
    expect((await staff.request('POST', `/api/org/consult-requests/${open.body[0].id}/done`, { org: s.org })).status).toBe(200);
    expect((await staff.request('POST', `/api/org/consult-requests/${open.body[0].id}/done`, { org: s.org })).status).toBe(409);
    expect((await staff.request('GET', '/api/org/consult-requests?status=open', { org: s.org })).body).toHaveLength(0);

    // 처리 대기 상한: 쌓이면 더 만들지 않는다
    const s2 = await s.owner.request('POST', '/api/org/screens', { org: s.org, body: { name: '계산대 태블릿', enabled: true, items: [], consultEnabled: true } });
    const key2 = (s2.body.path as string).split('/').pop()!;
    await t.db.execute(sql`insert into consult_requests (org_id, topic, created_at) select ${s.org}, 'other', now() - interval '1 hour' from generate_series(1, ${CONSULT_OPEN_MAX})`);
    expect((await call(key2, 'checkout')).statusCode).toBe(303);
    const after = await staff.request('GET', '/api/org/consult-requests?status=open', { org: s.org });
    expect(after.body.some((x: { topic: string }) => x.topic === 'checkout')).toBe(false);

    // 화면을 끄면 호출도 닫힌다
    await s.owner.request('POST', `/api/org/screens/${s2.body.id}`, { org: s.org, body: { name: '계산대 태블릿', enabled: false, items: [], consultEnabled: true } });
    expect((await call(key2, 'checkout')).statusCode).toBe(410);
    // 꺼진 화면도 5분마다 다시 확인한다(다시 켜면 사람 손 없이 돌아옴)
    const off = await pub(s2.body.path);
    expect(off.status).toBe(410);
    expect(off.text).toContain('http-equiv="refresh" content="300"');
  });
});
