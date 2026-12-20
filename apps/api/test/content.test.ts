import { PHOTO_RIGHTS_TERMS } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 콘텐츠 자료함·공개 채널 수용시험 (약국 O4O 콘텐츠·QR·태블릿 정책).
 * 정제 · 원본/사본 분리 · 채널별 공개 · QR 410 · 격리 헤더 · 멱등성·판 · 권한·사업체 격리.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

async function org(kind: 'store' | 'supplier', label: string) {
  const owner = await signUp(t, label);
  const id = await activeOrg(admin, owner, kind, `${label} ${kind === 'store' ? '매장' : '공급'}`);
  return { owner, id };
}

const save = (c: Client, orgId: string, body: Record<string, unknown>) =>
  c.request('POST', '/api/org/contents', { org: orgId, body: { requestId: randomUUID(), body: '<p>내용</p>', ...body } });

/** 공개 페이지는 HTML 이라 직접 요청한다 */
const pub = async (url: string) => {
  const r = await t.app.inject({ method: 'GET', url });
  return { status: r.statusCode, headers: r.headers, text: r.body };
};

async function upload(c: Client, orgId: string, bytes = PNG, rights = true) {
  return c.request('POST', '/api/org/content-assets', {
    org: orgId,
    body: { name: 'a.png', dataBase64: bytes.toString('base64'), ...(rights ? { rightsConfirmed: true, rightsTermsVersion: PHOTO_RIGHTS_TERMS.version } : {}) },
  });
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('콘텐츠 본문 정제', () => {
  it('스크립트·이벤트·외부 이미지·다른 사업체 이미지를 지우고 무엇을 지웠는지 알린다', async () => {
    const s = await org('store', 'san');
    const o = await org('store', 'san-other');
    const mine = await upload(s.owner, s.id);
    expect(mine.status).toBe(200);
    const theirs = await upload(o.owner, o.id);
    const res = await save(s.owner, s.id, {
      title: '정제 시험',
      body: `<h2 onclick="steal()">제목</h2><script>fetch('/api/me')</script><p style="color:red;position:fixed">글</p>
        <img src="${mine.body.path}" alt="내 것"><img src="${theirs.body.path}"><img src="https://tracker.example/p.gif">
        <a href="javascript:alert(1)">x</a><a href="https://example.com">링크</a><iframe src="https://example.com"></iframe>`,
    });
    expect(res.status).toBe(200);
    const html: string = res.body.body;
    expect(html).not.toMatch(/script|onclick|iframe|javascript:|position|tracker\.example/);
    expect(html).toContain(`src="${mine.body.path}"`);
    expect(html).not.toContain(theirs.body.path);
    expect(html).toContain('href="https://example.com" rel="noopener noreferrer nofollow"');
    expect(res.body.removed).toEqual(expect.arrayContaining(['<script>', '<iframe>', '이벤트 속성(on…)', '자료함에 없는 이미지']));
    expect(res.body).toMatchObject({ origin: 'own', status: 'draft', version: 1 });
  });

  it('이미지가 아닌 파일·큰 파일은 받지 않고, 본문에서 쓰는 이미지는 지울 수 없다', async () => {
    const s = await org('store', 'asset');
    expect((await upload(s.owner, s.id, Buffer.from('<svg onload=alert(1)>'))).body.error.code).toBe('ASSET_TYPE');
    const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    expect((await upload(s.owner, s.id, big)).body.error.code).toBe('ASSET_TOO_LARGE');
    const a = await upload(s.owner, s.id);
    await save(s.owner, s.id, { title: '이미지', body: `<img src="${a.body.path}">` });
    const del = await s.owner.request('POST', `/api/org/content-assets/${a.body.id}/delete`, { org: s.id });
    expect(del.body.error.code).toBe('ASSET_IN_USE');
    // 초안에서만 쓰는 이미지는 공개하지 않고, 그 사업체 구성원(자료함 화면)만 본다
    expect((await pub(a.body.path)).status).toBe(404);
    const img = await t.app.inject({ method: 'GET', url: a.body.path, headers: { cookie: s.owner.cookies } });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('공급자 원본 · 매장 사본', () => {
  it('공유한 원본만 보이고, 가져온 사본은 원본과 서로 영향을 주지 않는다', async () => {
    const sup = await org('supplier', 'sup');
    const s = await org('store', 'copy');
    // 공급자는 사용 권리 확인·동의 없이 이미지를 올릴 수 없다(동의한 문안 판이 지금 판이어야 한다)
    expect((await upload(sup.owner, sup.id, PNG, false)).body.error.code).toBe('PHOTO_RIGHTS_REQUIRED');
    expect(
      (await sup.owner.request('POST', '/api/org/content-assets', { org: sup.id, body: { name: 'a.png', dataBase64: PNG.toString('base64'), rightsConfirmed: true, rightsTermsVersion: '2000-01-01' } })).body.error.code,
    ).toBe('PHOTO_RIGHTS_REQUIRED');
    const img = await upload(sup.owner, sup.id);
    const supAssets = await sup.owner.request('GET', '/api/org/content-assets', { org: sup.id });
    expect(supAssets.body.rightsTerms.version).toBe(PHOTO_RIGHTS_TERMS.version);
    expect(supAssets.body.items[0]).toMatchObject({ rightsTermsVersion: PHOTO_RIGHTS_TERMS.version, copiedFrom: null });
    const orig = await save(sup.owner, sup.id, { title: '공급 안내', summary: '요약', body: `<p>원본 v1</p><img src="${img.body.path}">` });
    expect(orig.body.origin).toBe('original');
    expect(orig.body.publicKey).toBeNull();

    // 공유 콘텐츠 둘러보기·가져오기는 매장 권한(content.import). 공급자는 403
    expect((await sup.owner.request('GET', '/api/org/shared-contents', { org: sup.id })).status).toBe(403);
    expect((await sup.owner.request('POST', '/api/org/shared-contents/import', { org: sup.id, body: { requestId: randomUUID(), sourceId: randomUUID() } })).status).toBe(403);
    // 초안은 매장에 보이지 않는다
    let shared = await s.owner.request('GET', '/api/org/shared-contents', { org: s.id });
    expect(shared.body.items.some((i: { id: string }) => i.id === orig.body.id)).toBe(false);
    const ready = await sup.owner.request('POST', `/api/org/contents/${orig.body.id}/status`, { org: sup.id, body: { expectedVersion: 1, status: 'ready' } });
    expect(ready.body.status).toBe('ready');
    shared = await s.owner.request('GET', '/api/org/shared-contents', { org: s.id });
    expect(shared.body.items.find((i: { id: string }) => i.id === orig.body.id)).toMatchObject({ supplierName: 'sup 공급', copies: 0 });

    const requestId = randomUUID();
    const copy = await s.owner.request('POST', '/api/org/shared-contents/import', { org: s.id, body: { requestId, sourceId: orig.body.id } });
    expect(copy.status).toBe(200);
    expect(copy.body).toMatchObject({ origin: 'copy', status: 'draft', source: { contentId: orig.body.id, orgName: 'sup 공급', version: 2 } });
    // 이미지는 매장 소유로 복사되고, 공급자의 권리 확인 기록을 이어받는다
    expect(copy.body.body).not.toContain(img.body.path);
    const storeAssets = await s.owner.request('GET', '/api/org/content-assets', { org: s.id });
    expect(storeAssets.body.items[0]).toMatchObject({ rightsTermsVersion: PHOTO_RIGHTS_TERMS.version, copiedFrom: img.body.id });
    expect(copy.body.body).toMatch(/\/pub\/m\/[0-9a-f-]{36}/);
    // 같은 요청 재전송은 같은 사본
    const again = await s.owner.request('POST', '/api/org/shared-contents/import', { org: s.id, body: { requestId, sourceId: orig.body.id } });
    expect(again.body.id).toBe(copy.body.id);

    // 원본을 고쳐도 사본은 그대로, 사본을 고쳐도 원본은 그대로
    await save(sup.owner, sup.id, { contentId: orig.body.id, expectedVersion: 2, title: '공급 안내', body: '<p>원본 v2</p>' });
    await save(s.owner, s.id, { contentId: copy.body.id, expectedVersion: 1, title: '우리 매장판', body: '<p>매장 수정</p>' });
    const copyNow = await s.owner.request('GET', `/api/org/contents/${copy.body.id}`, { org: s.id });
    expect(copyNow.body.body).toBe('<p>매장 수정</p>');
    const origNow = await sup.owner.request('GET', `/api/org/contents/${orig.body.id}`, { org: sup.id });
    expect(origNow.body.body).toBe('<p>원본 v2</p>');
    shared = await s.owner.request('GET', '/api/org/shared-contents', { org: s.id });
    expect(shared.body.items.find((i: { id: string }) => i.id === orig.body.id)).toMatchObject({ copies: 1, newerThanCopy: true });

    // 원본 이미지를 지워도 사본 이미지는 남는다
    await save(sup.owner, sup.id, { contentId: orig.body.id, expectedVersion: 3, title: '공급 안내', body: '<p>이미지 없음</p>' });
    expect((await sup.owner.request('POST', `/api/org/content-assets/${img.body.id}/delete`, { org: sup.id })).status).toBe(200);
    const copiedPath = copy.body.body.match(/\/pub\/m\/[0-9a-f-]{36}/)[0];
    expect((await t.app.inject({ method: 'GET', url: copiedPath, headers: { cookie: s.owner.cookies } })).statusCode).toBe(200);

    // 공급자는 공개 채널을 쓸 수 없다
    expect((await sup.owner.request('GET', '/api/org/qr-codes', { org: sup.id })).status).toBe(403);
  });
});

describe('공개 채널', () => {
  it('등록만으로 공개되지 않고, 채널마다 따로 켜고 끈다 (홈페이지·QR·화면)', async () => {
    const s = await org('store', 'chan');
    const c = await save(s.owner, s.id, { title: '겨울 행사', summary: '이번 주 행사', body: '<p>행사 안내</p>' });
    const key = c.body.publicKey as string;
    expect((await pub(`/pub/c/${key}`)).status).toBe(410);

    // 홈페이지: ready + 홈페이지에 올림 + 홈페이지 켜짐
    await s.owner.request('POST', `/api/org/contents/${c.body.id}/homepage`, { org: s.id, body: { onHomepage: true } });
    const slug = `chan-${randomUUID().slice(0, 6)}`;
    await s.owner.request('POST', '/api/org/site', { org: s.id, body: { slug, title: '채널 매장', intro: '소개', enabled: true } });
    expect((await pub(`/pub/c/${key}`)).status).toBe(410); // 아직 draft
    let home = await pub(`/pub/h/${slug}`);
    expect(home.status).toBe(200);
    expect(home.text).not.toContain('겨울 행사');
    await s.owner.request('POST', `/api/org/contents/${c.body.id}/status`, { org: s.id, body: { expectedVersion: 1, status: 'ready' } });
    home = await pub(`/pub/h/${slug}`);
    expect(home.text).toContain('겨울 행사');
    expect(home.text).toContain(`/pub/c/${key}`);
    const page = await pub(`/pub/c/${key}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain('행사 안내');

    // 격리 헤더
    const csp = page.headers['content-security-policy'] as string;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain('sandbox');
    expect(csp).not.toContain('allow-scripts');
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(page.headers['cache-control']).toBe('no-store');

    // 다른 매장이 같은 주소를 쓸 수 없다
    const o = await org('store', 'chan-other');
    const taken = await o.owner.request('POST', '/api/org/site', { org: o.id, body: { slug, title: 'x', enabled: true } });
    expect(taken.body.error.code).toBe('SITE_SLUG_TAKEN');

    // 홈페이지를 끄면 홈페이지와 그 경로의 콘텐츠가 함께 닫힌다
    await s.owner.request('POST', '/api/org/site', { org: s.id, body: { slug, title: '채널 매장', enabled: false } });
    expect((await pub(`/pub/h/${slug}`)).status).toBe(410);
    expect((await pub(`/pub/c/${key}`)).status).toBe(410);

    // QR: 콘텐츠 연결 → 조회(스캔 수는 세지 않음) → 끄면 410 → 다시 켜면 같은 주소로 다시
    const qr = await s.owner.request('POST', '/api/org/qr-codes', { org: s.id, body: { label: '계산대', targetType: 'content', contentId: c.body.id } });
    expect(qr.status).toBe(200);
    const scan = await pub(qr.body.path);
    expect(scan.status).toBe(200);
    expect(scan.text).toContain('행사 안내');
    await pub(qr.body.path);
    let list = await s.owner.request('GET', '/api/org/qr-codes', { org: s.id });
    expect(list.body.items[0]).not.toHaveProperty('scans');
    const off = await s.owner.request('POST', `/api/org/qr-codes/${qr.body.id}`, {
      org: s.id,
      body: { label: '계산대', targetType: 'content', contentId: c.body.id, active: false },
    });
    expect(off.body.code).toBe(qr.body.code);
    expect((await pub(qr.body.path)).status).toBe(410);
    // 외부 링크로 바꿔도 QR 주소는 같다
    await s.owner.request('POST', `/api/org/qr-codes/${qr.body.id}`, {
      org: s.id,
      body: { label: '계산대', targetType: 'link', url: 'https://example.com/event', active: true },
    });
    const redirect = await pub(qr.body.path);
    expect(redirect.status).toBe(302);
    expect(redirect.headers.location).toBe('https://example.com/event');
    list = await s.owner.request('GET', '/api/org/qr-codes', { org: s.id });
    expect(list.body.items[0].active).toBe(true);

    // 외부 링크는 https 만
    const http = await s.owner.request('POST', `/api/org/qr-codes/${qr.body.id}`, {
      org: s.id,
      body: { label: '계산대', targetType: 'link', url: 'http://example.com/x', active: true },
    });
    expect(http.status).toBe(400);
    // 운영자가 막은 QR 은 매장이 다시 켜도 열리지 않는다
    const blocked = await admin.request('POST', `/api/admin/qr-codes/${qr.body.code}/block`, { body: { reason: '피싱 신고' } });
    expect(blocked.status).toBe(200);
    expect((await pub(qr.body.path)).status).toBe(410);
    expect((await s.owner.request('POST', `/api/admin/qr-codes/${qr.body.code}/unblock`)).status).toBe(403);
    await s.owner.request('POST', `/api/org/qr-codes/${qr.body.id}`, {
      org: s.id,
      body: { label: '계산대', targetType: 'link', url: 'https://example.com/event', active: true },
    });
    expect((await pub(qr.body.path)).status).toBe(410);
    list = await s.owner.request('GET', '/api/org/qr-codes', { org: s.id });
    expect(list.body.items[0].blocked).toMatchObject({ reason: '피싱 신고' });
    await admin.request('POST', `/api/admin/qr-codes/${qr.body.code}/unblock`);
    expect((await pub(qr.body.path)).status).toBe(302);

    // 화면(TV): 켠 화면만, 보관한 콘텐츠는 빠진다
    const c2 = await save(s.owner, s.id, { title: '두 번째', body: '<p>둘</p>' });
    await s.owner.request('POST', `/api/org/contents/${c2.body.id}/status`, { org: s.id, body: { expectedVersion: 1, status: 'ready' } });
    const screen = await s.owner.request('POST', '/api/org/screens', {
      org: s.id,
      body: { name: '입구 TV', enabled: false, items: [{ contentId: c.body.id, seconds: 10 }, { contentId: c2.body.id, seconds: 15 }] },
    });
    expect((await pub(screen.body.path)).status).toBe(410);
    await s.owner.request('POST', `/api/org/screens/${screen.body.id}`, { org: s.id, body: { ...screen.body, enabled: true } });
    const first = await pub(screen.body.path);
    expect(first.status).toBe(200);
    expect(first.text).toContain('content="10;url=?i=1"');
    expect(first.text).toContain('1 / 2');
    expect(first.headers['content-security-policy']).toContain("default-src 'none'");
    const second = await pub(`${screen.body.path}?i=1`);
    expect(second.text).toContain('두 번째');
    expect((await pub(`/pub/c/${c2.body.publicKey}`)).status).toBe(200); // 켠 화면에 있으니 공개
    await s.owner.request('POST', `/api/org/contents/${c2.body.id}/status`, { org: s.id, body: { expectedVersion: 2, status: 'archived' } });
    expect((await pub(screen.body.path)).text).not.toContain('두 번째');
    expect((await pub(`/pub/c/${c2.body.publicKey}`)).status).toBe(410);

    // TV 편성 시간 밖이면 콘텐츠 주소도 닫힌다(화면에 지금 나가는 것만 공개)
    const c3 = await save(s.owner, s.id, { title: '주말 행사', body: '<p>주말만</p>' });
    await s.owner.request('POST', `/api/org/contents/${c3.body.id}/status`, { org: s.id, body: { expectedVersion: 1, status: 'ready' } });
    const today = new Date(Date.now() + 9 * 3_600_000).getUTCDay();
    const tv = { name: '편성 TV', enabled: true, consultEnabled: false, items: [{ contentId: c3.body.id, seconds: 10, days: [(today + 1) % 7] }] };
    const sc = await s.owner.request('POST', '/api/org/screens', { org: s.id, body: tv });
    expect(sc.status).toBe(200);
    expect((await pub(`/pub/c/${c3.body.publicKey}`)).status).toBe(410);
    await s.owner.request('POST', `/api/org/screens/${sc.body.id}`, { org: s.id, body: { ...tv, items: [{ ...tv.items[0], days: [today] }] } });
    expect((await pub(`/pub/c/${c3.body.publicKey}`)).status).toBe(200);

    // 다른 매장 콘텐츠·공급자 원본은 채널에 넣을 수 없다
    const foreign = await o.owner.request('POST', '/api/org/screens', { org: o.id, body: { name: 'x', enabled: true, items: [{ contentId: c.body.id, seconds: 10 }] } });
    expect(foreign.body.error.code).toBe('SCREEN_ITEM');
    const foreignQr = await o.owner.request('POST', '/api/org/qr-codes', { org: o.id, body: { label: 'x', targetType: 'content', contentId: c.body.id } });
    expect(foreignQr.status).toBe(404);
  });

  it('상품 QR 은 매장 판매가와 매장이 연결한 콘텐츠를 보여 준다', async () => {
    const s = await org('store', 'prodqr');
    const p = await s.owner.request('POST', '/api/org/products', { org: s.id, body: { name: `콘텐츠 시험 크림 ${randomUUID().slice(0, 4)}` } });
    const productId = (p.body.product?.id ?? p.body.id) as string;
    // 취급상품이 아니면 QR 을 만들 수 없다
    const notListed = await s.owner.request('POST', '/api/org/qr-codes', { org: s.id, body: { label: '진열대', targetType: 'product', productId } });
    expect(notListed.body.error.code).toBe('QR_TARGET');
    await s.owner.request('POST', '/api/org/listings', { org: s.id, body: { productId, priceWon: 15900 } });
    const qr = await s.owner.request('POST', '/api/org/qr-codes', { org: s.id, body: { label: '진열대', targetType: 'product', productId } });
    let page = await pub(qr.body.path);
    expect(page.status).toBe(200);
    expect(page.text).toContain('15,900원');
    expect(page.text).toContain('준비된 상품 안내가 없습니다');

    const c = await save(s.owner, s.id, { title: '크림 사용법', body: '<p>얇게 펴 바르세요</p>', productIds: [productId] });
    expect(c.body.products.map((x: { id: string }) => x.id)).toEqual([productId]);
    page = await pub(qr.body.path);
    expect(page.text).not.toContain('얇게 펴'); // 초안은 나가지 않는다
    await s.owner.request('POST', `/api/org/contents/${c.body.id}/status`, { org: s.id, body: { expectedVersion: 1, status: 'ready' } });
    page = await pub(qr.body.path);
    expect(page.text).toContain('얇게 펴 바르세요');

    // 연결할 수 없는 상품
    const bad = await save(s.owner, s.id, { title: 'x', productIds: [randomUUID()] });
    expect(bad.body.error.code).toBe('PRODUCT_NOT_LINKABLE');

    // POP 인쇄 페이지: 판매가·QR 포함, 같은 격리
    const pop = await t.app.inject({
      method: 'GET',
      url: `/api/org/contents/${c.body.id}/pop?org=${s.id}&layout=a5&productId=${productId}&qrId=${qr.body.id}`,
      headers: { cookie: s.owner.cookies },
    });
    expect(pop.statusCode).toBe(200);
    expect(pop.body).toContain('15,900원');
    expect(pop.body).toContain('<svg');
    expect(pop.headers['content-security-policy']).toContain('sandbox');
    // 취급하지 않는 상품(다른 사업체 상품 포함)은 POP 에 넣을 수 없다
    const other = await org('store', 'pop-other');
    const op = await other.owner.request('POST', '/api/org/products', { org: other.id, body: { name: `남의 미검수 상품 ${randomUUID().slice(0, 4)}` } });
    const leak = await t.app.inject({
      method: 'GET',
      url: `/api/org/contents/${c.body.id}/pop?org=${s.id}&productId=${op.body.product?.id ?? op.body.id}`,
      headers: { cookie: s.owner.cookies },
    });
    expect(leak.statusCode).toBe(400);
    expect(leak.body).not.toContain('남의 미검수 상품');

    // 가격표 여러 장(5차 보완): 내 취급상품만, 고른 순서대로, 같은 격리. 남의 취급상품 id 는 빠진다
    const mine = (await s.owner.request('GET', '/api/org/listings', { org: s.id })).body as { id: string }[];
    await other.owner.request('POST', '/api/org/products', { org: other.id, body: { name: '남의 가격표 상품' } });
    const otherProducts = (await other.owner.request('GET', '/api/products?q=남의 가격표', { org: other.id })).body as { id: string }[];
    const ol = await other.owner.request('POST', '/api/org/listings', { org: other.id, body: { productId: otherProducts[0]!.id, priceWon: 777 } });
    const tags = (ids: string[], size = 'large') =>
      t.app.inject({ method: 'GET', url: `/api/org/listings/tags?org=${s.id}&size=${size}&ids=${ids.join(',')}`, headers: { cookie: s.owner.cookies } });
    const sheet = await tags([mine[0]!.id, ol.body.id]);
    expect(sheet.statusCode).toBe(200);
    expect(sheet.body).toContain('class="tags large"');
    expect(sheet.body).toContain('15,900원');
    expect(sheet.body).not.toContain('777원');
    expect(sheet.headers['content-security-policy']).toContain('sandbox');
    expect((await tags([ol.body.id])).statusCode).toBe(404);
    expect((await tags(['not-a-uuid'])).statusCode).toBe(400);
  });
});

describe('판·멱등성·권한', () => {
  it('같은 requestId 는 같은 결과, 다른 내용이면 거절, 낡은 판으로는 고칠 수 없다', async () => {
    const s = await org('store', 'idem');
    const requestId = randomUUID();
    const body = { requestId, title: '멱등', body: '<p>a</p>', productIds: [] };
    const a = await s.owner.request('POST', '/api/org/contents', { org: s.id, body });
    const b = await s.owner.request('POST', '/api/org/contents', { org: s.id, body });
    expect(b.body).toMatchObject({ id: a.body.id, replayed: true });
    const c = await s.owner.request('POST', '/api/org/contents', { org: s.id, body: { ...body, title: '다름' } });
    expect(c.body.error.code).toBe('REQUEST_ID_REUSED');
    await save(s.owner, s.id, { contentId: a.body.id, expectedVersion: 1, title: '고침' });
    const stale = await save(s.owner, s.id, { contentId: a.body.id, expectedVersion: 1, title: '낡은 판' });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({ code: 'CONTENT_CONFLICT', details: { currentVersion: 2 } });
    // 사용 중(ready)이면 지울 수 없다
    await s.owner.request('POST', `/api/org/contents/${a.body.id}/status`, { org: s.id, body: { expectedVersion: 2, status: 'ready' } });
    const del = await s.owner.request('POST', `/api/org/contents/${a.body.id}/delete`, { org: s.id, body: { expectedVersion: 3 } });
    expect(del.body.error.code).toBe('CONTENT_IN_USE');
  });

  it('직원은 보기만, 다른 매장은 볼 수도 없다 (미리보기 포함)', async () => {
    const s = await org('store', 'perm');
    const staff = await signUp(t, 'perm-staff');
    const inv = await s.owner.request('POST', '/api/org/invitations', { org: s.id, body: { email: staff.email, role: 'staff' } });
    const acc = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    await s.owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org: s.id });
    const c = await save(s.owner, s.id, { title: '권한' });

    expect((await staff.request('GET', `/api/org/contents/${c.body.id}`, { org: s.id })).status).toBe(200);
    expect((await save(staff, s.id, { title: '직원' })).status).toBe(403);
    expect((await staff.request('POST', '/api/org/qr-codes', { org: s.id, body: { label: 'x', targetType: 'link', url: 'https://example.com' } })).status).toBe(403);

    const o = await org('store', 'perm-other');
    expect((await o.owner.request('GET', `/api/org/contents/${c.body.id}`, { org: o.id })).status).toBe(404);
    expect((await o.owner.request('GET', `/api/org/contents/${c.body.id}`, { org: s.id })).status).toBe(403);
    const preview = await t.app.inject({ method: 'GET', url: `/api/org/contents/${c.body.id}/preview?org=${s.id}`, headers: { cookie: o.owner.cookies } });
    expect(preview.statusCode).toBe(403);
    const own = await t.app.inject({ method: 'GET', url: `/api/org/contents/${c.body.id}/preview?org=${s.id}`, headers: { cookie: s.owner.cookies } });
    expect(own.statusCode).toBe(200);
    expect(own.headers['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(own.headers['content-security-policy']).toContain('sandbox');
    // 로그인 없이 미리보기 불가
    expect((await pub(`/api/org/contents/${c.body.id}/preview?org=${s.id}`)).status).toBe(401);
  });

  it('정지된 매장의 공개 페이지는 닫힌다', async () => {
    const s = await org('store', 'susp');
    const c = await save(s.owner, s.id, { title: '정지 시험' });
    await s.owner.request('POST', `/api/org/contents/${c.body.id}/status`, { org: s.id, body: { expectedVersion: 1, status: 'ready' } });
    const qr = await s.owner.request('POST', '/api/org/qr-codes', { org: s.id, body: { label: 'x', targetType: 'content', contentId: c.body.id } });
    expect((await pub(qr.body.path)).status).toBe(200);
    const suspended = await admin.request('POST', `/api/admin/organizations/${s.id}/suspend`);
    expect(suspended.status).toBe(200);
    expect((await pub(qr.body.path)).status).toBe(410);
    expect((await pub(`/pub/c/${c.body.publicKey}`)).status).toBe(410);
  });
});
