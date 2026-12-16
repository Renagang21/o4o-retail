import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products, storeListings } from '../src/db/schema/index.js';
import { announceStore, configureIndexNow, flushIndexNow, indexNowKeyOf } from '../src/indexnow.js';
import { AI_TRAINING_BOTS, publicProductSearch, SITE_PRODUCTS_PER_PAGE } from '../src/modules/public-pages.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * AI 검색 최적화(WO-O4O-RETAIL-AI-SEARCH-OPTIMIZATION-V1) 수용시험.
 * 상품 300개 넘는 매장(쪽 나눔·MCP 상품 검색), 재고를 단정하지 않는 구조화 정보, 홈페이지 → 매장 문의 연결,
 * 공개 콘텐츠 canonical·Article·공급자 사본 noindex, robots AI 학습 수집 구분, sitemap lastmod, llms.txt, IndexNow, 공개 화면 파비콘.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

const pub = async (url: string) => {
  const r = await t.app.inject({ method: 'GET', url });
  return { status: r.statusCode, headers: r.headers, text: r.body };
};
const ldOf = (html: string) =>
  [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]!) as Record<string, any>);

async function store(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'store', `${label} 상회`);
  await owner.request('POST', '/api/org/profile', { org, body: { bizNo: '123-45-67890', ceoName: '홍길동', phone: '02-123-4567', address: '서울시 가상구 시험로 1' } });
  const slug = `${label}-${randomUUID().slice(0, 6)}`;
  expect((await owner.request('POST', '/api/org/site', { org, body: { slug, title: `${label} 상회 홈페이지`, intro: '동네 식료품점', enabled: true } })).status).toBe(200);
  return { owner, org, slug };
}

async function publish(s: { owner: Client; org: string }, pages: { path: string; title: string; html: string }[]) {
  const d = await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: { pages } });
  expect(d.status).toBe(200);
  const p = await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: d.body.version } });
  expect(p.status).toBe(200);
}

/** 상품 n 개를 한 번에 넣는다(가상 상품명, 이름순으로 '상품 001'…) */
async function listProducts(s: { owner: Client; org: string }, n: number, prefix = '상품') {
  const rows = await t.db
    .insert(products)
    .values(Array.from({ length: n }, (_, i) => ({ name: `${prefix} ${String(i + 1).padStart(3, '0')}`, brand: i === 0 ? '가상브랜드' : null, status: 'verified' as const, submittedByOrgId: s.org, submittedBy: s.owner.userId })))
    .returning({ id: products.id });
  await t.db.insert(storeListings).values(rows.map((r, i) => ({ storeOrgId: s.org, productId: r.id, priceWon: 1000 + i, createdBy: s.owner.userId })));
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  configureIndexNow({ db: t.db, secret: 'x', publicOrigin: 'http://localhost', enabled: false, log: console });
  await t.app.close();
});

describe('상품이 많은 매장', () => {
  it('홈페이지 상품 목록을 쪽으로 나누고(로봇이 따라갈 링크), 300번째 뒤 상품도 MCP 상품 검색에 나온다', async () => {
    const s = await store('many');
    await listProducts(s, 350);
    await publish(s, [{ path: '', title: '홈', html: '<h1>{{store.name}}</h1>{{block:products}}' }]);

    const first = await pub(`/pub/h/${s.slug}`);
    expect(first.status).toBe(200);
    expect(first.text.match(/class="o4o-product"/g)).toHaveLength(SITE_PRODUCTS_PER_PAGE);
    expect(first.text).toContain(`href="/pub/h/${s.slug}?p=2" rel="next"`);
    expect(first.text).toContain(`href="/pub/h/${s.slug}?p=6"`);
    expect(first.text).toContain('재고·품절은 매장에 문의해 주세요.');

    const last = await pub(`/pub/h/${s.slug}?p=6`);
    expect(last.status).toBe(200);
    expect(last.text).toContain('상품 350');
    expect(last.text).not.toContain('상품 001<');
    expect(last.text.match(/class="o4o-product"/g)).toHaveLength(350 - 5 * SITE_PRODUCTS_PER_PAGE);
    expect(last.text).toMatch(new RegExp(`<link rel="canonical" href="[^"]+/pub/h/${s.slug}\\?p=6">`));
    expect(last.text).toContain('(상품 6쪽)');
    expect(last.headers['x-robots-tag']).toBe('all');
    expect((await pub(`/pub/h/${s.slug}?p=7`)).status).toBe(404);
    expect((await pub(`/pub/h/${s.slug}?p=abc`)).status).toBe(200); // 잘못된 값은 첫 쪽

    // 구조화 정보: 전체 수·이어지는 순번, 가격은 내되 재고(availability)는 단정하지 않는다
    const list = ldOf(last.text).find((d) => d['@type'] === 'ItemList')!;
    expect(list.numberOfItems).toBe(350);
    expect(list.itemListElement[0].position).toBe(5 * SITE_PRODUCTS_PER_PAGE + 1);
    expect(list.itemListElement[0].item.offers).toMatchObject({ '@type': 'Offer', priceCurrency: 'KRW' });
    expect(JSON.stringify(list)).not.toContain('availability');
    const storeLd = ldOf(first.text).find((d) => d['@type'] === 'Store')!;
    expect(storeLd['@id']).toMatch(new RegExp(`/pub/h/${s.slug}#store$`));
    const firstList = ldOf(first.text).find((d) => d['@type'] === 'ItemList')!;
    expect(firstList.itemListElement[0].item.brand).toEqual({ '@type': 'Brand', name: '가상브랜드' });
    expect(firstList.itemListElement[0].item.offers.seller['@id']).toBe(storeLd['@id']);

    // MCP 공개 상품 검색(search_public_products 내부): 이름순 340번째 상품도 찾는다. 결과 모양은 그대로
    const origin = 'https://pub.example.test';
    const found = await publicProductSearch(t.db, origin, s.slug, '상품 340');
    expect(found).toEqual([{ name: '상품 340', url: `${origin}/pub/h/${s.slug}` }]);
    expect(await publicProductSearch(t.db, origin, s.slug, '상품')).toHaveLength(12);
    expect(await publicProductSearch(t.db, origin, s.slug, '없는것')).toEqual([]);
  });
});

describe('홈페이지 → 매장 문의', () => {
  it('홈페이지 바닥글·상품마다 문의 링크를 달고, 링크로 온 회원이 기존 문의 체계로 문의한다', async () => {
    const s = await store('ask');
    await listProducts(s, 2, '두부');
    await publish(s, [{ path: '', title: '홈', html: '{{block:products}}' }]);
    const home = await pub(`/pub/h/${s.slug}`);
    expect(home.text).toMatch(new RegExp(`class="o4o-ask-store" href="[^"]+/my/messages\\?store=${s.slug}"`));
    expect(home.text).toContain(`/my/messages?store=${s.slug}&amp;product=${encodeURIComponent('두부 001')}`);
    expect(home.text).toContain('이 홈페이지는 O4O Retail 에서 운영합니다.');

    const buyer = await signUp(t, 'ask-buyer');
    const target = await buyer.request('GET', `/api/me/store-messages/store?slug=${s.slug}`);
    expect(target).toMatchObject({ status: 200, body: { slug: s.slug, name: 'ask 상회' } });
    expect((await buyer.request('GET', '/api/me/store-messages/store?slug=no-such-store')).body.error.code).toBe('STORE_NOT_FOUND');
    const sent = await buyer.request('POST', '/api/me/store-messages', { body: { storeSlug: s.slug, kind: 'stock_request', productName: '두부 001', body: '두부 001 있나요?' } });
    expect(sent.status).toBe(200);
    const inbox = await s.owner.request('GET', '/api/org/store-messages', { org: s.org });
    expect(JSON.stringify(inbox.body)).toContain('두부 001 있나요?');

    // 로그인하지 않으면 매장 조회도 막힌다(화면이 로그인으로 보낸 뒤 돌아온다)
    expect((await t.app.inject({ method: 'GET', url: `/api/me/store-messages/store?slug=${s.slug}` })).statusCode).toBe(401);
  });

  it('시험(sandbox) 매장 홈페이지에는 문의 링크를 달지 않는다', async () => {
    const s = await store('ask-sbx');
    await t.db.execute(`update organizations set sandbox = true where id = '${s.org}'`);
    await publish(s, [{ path: '', title: '홈', html: '<p>안녕하세요</p>' }]);
    const home = await pub(`/pub/h/${s.slug}`);
    expect(home.status).toBe(200);
    expect(home.text).not.toContain('/my/messages');
    expect(home.headers['x-robots-tag']).toBe('noindex, nofollow');
  });
});

describe('공개 콘텐츠', () => {
  it('매장 자체 글은 canonical·Article·매장 링크와 함께 색인하고, 공급자 글의 매장 사본은 보이되 색인하지 않는다', async () => {
    const s = await store('news');
    const save = (body: Record<string, unknown>) => s.owner.request('POST', '/api/org/contents', { org: s.org, body: { requestId: randomUUID(), body: '<p>내용</p>', ...body } });
    const own = await save({ title: '이번 주 행사', summary: '두부 할인' });
    await s.owner.request('POST', `/api/org/contents/${own.body.id}/status`, { org: s.org, body: { expectedVersion: 1, status: 'ready' } });
    await s.owner.request('POST', `/api/org/contents/${own.body.id}/homepage`, { org: s.org, body: { onHomepage: true } });
    const page = await pub(`/pub/c/${own.body.publicKey}`);
    expect(page.status).toBe(200);
    expect(page.headers['x-robots-tag']).toBe('all');
    expect(page.text).toMatch(new RegExp(`<link rel="canonical" href="[^"]+/pub/c/${own.body.publicKey}">`));
    expect(page.text).toContain('<meta name="description" content="두부 할인">');
    expect(page.text).toContain(`<a href="/pub/h/${s.slug}">news 상회</a>`);
    const article = ldOf(page.text).find((d) => d['@type'] === 'Article')!;
    expect(article).toMatchObject({ headline: '이번 주 행사', description: '두부 할인', publisher: { '@type': 'Store', name: 'news 상회' } });
    expect(article.publisher['@id']).toMatch(new RegExp(`/pub/h/${s.slug}#store$`));
    expect(article.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // 사본(origin=copy)을 흉내 낸다: 같은 공급자 글이 매장마다 있으므로 색인하지 않는다
    await t.db.execute(`update content_items set origin = 'copy' where id = '${own.body.id}'`);
    const copy = await pub(`/pub/c/${own.body.publicKey}`);
    expect(copy.status).toBe(200);
    expect(copy.headers['x-robots-tag']).toBe('noindex, nofollow');
    const map = await pub('/sitemap.xml');
    expect(map.text).not.toContain(`/pub/c/${own.body.publicKey}`);
  });
});

describe('검색엔진·AI 안내', () => {
  it('robots.txt 는 AI 학습 전용 수집기만 막고 검색 수집은 그대로 연다', async () => {
    const robots = await pub('/robots.txt');
    for (const bot of AI_TRAINING_BOTS) expect(robots.text).toContain(`User-agent: ${bot}\n`);
    const [training, rest] = robots.text.split('\n\n');
    expect(training).toContain('Disallow: /');
    expect(rest).toContain('User-agent: *');
    expect(rest).toContain('Allow: /pub/h/');
    expect(robots.text).not.toMatch(/OAI-SearchBot|PerplexityBot|Yeti/);
  });

  it('sitemap lastmod 는 상품 변경을 반영하고, 상품 쪽(?p=)도 싣는다', async () => {
    const s = await store('lastmod');
    await listProducts(s, 70);
    await publish(s, [
      { path: '', title: '홈', html: '{{block:products}}' },
      { path: 'about', title: '소개', html: '<p>소개</p>' },
    ]);
    const later = new Date(Date.now() + 3_600_000);
    await t.db.execute(`update store_listings set updated_at = '${later.toISOString()}' where store_org_id = '${s.org}'`);
    const map = (await pub('/sitemap.xml')).text;
    const entry = (loc: string) => map.split('\n').find((l) => l.includes(`<loc>`) && l.includes(loc));
    expect(entry(`/pub/h/${s.slug}</loc>`)).toContain(`<lastmod>${later.toISOString()}</lastmod>`);
    expect(entry(`/pub/h/${s.slug}?p=2</loc>`)).toBeTruthy();
    expect(entry(`/pub/h/${s.slug}/about</loc>`)).not.toContain(later.toISOString());
  });

  it('llms.txt 는 공개 매장 홈페이지·문의 방법·사이트맵만 담는다(시험 매장 제외)', async () => {
    const s = await store('llms');
    const sbx = await store('llms-sbx');
    await t.db.execute(`update organizations set sandbox = true where id = '${sbx.org}'`);
    const r = await pub('/llms.txt');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/plain');
    expect(r.text).toMatch(/^# O4O Retail\n/);
    expect(r.text).toContain(`/pub/h/${s.slug})`);
    expect(r.text).not.toContain(sbx.slug);
    expect(r.text).toContain('/sitemap.xml');
    expect(r.text).toContain('/my/messages?store=');
  });

  it('IndexNow: 꺼져 있으면 키 파일이 없고, 켜면 키 파일을 내고 변경을 모아 한 번에 보낸다(실패해도 업무는 그대로)', async () => {
    const secret = 'test-secret-value';
    const key = indexNowKeyOf(secret);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect((await pub(`/${key}.txt`)).text).not.toBe(key);

    const sent: { url: string; body: any }[] = [];
    const warned: unknown[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(null, { status: 202 });
    }) as typeof fetch;
    configureIndexNow({ db: t.db, secret, publicOrigin: 'https://pub.example.test', enabled: true, log: { warn: (o) => warned.push(o) }, fetch: fake, batchMs: 60_000 });
    const keyFile = await pub(`/${key}.txt`);
    expect(keyFile.status).toBe(200);
    expect(keyFile.text).toBe(key);

    const s = await store('indexnow'); // 홈페이지 설정 저장이 알림을 예약한다
    await publish(s, [{ path: '', title: '홈', html: '{{block:products}}' }, { path: 'about', title: '소개', html: '<p>x</p>' }]);
    const sbx = await store('indexnow-sbx');
    await t.db.execute(`update organizations set sandbox = true where id = '${sbx.org}'`);
    announceStore(sbx.org);
    await flushIndexNow();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('https://api.indexnow.org/indexnow');
    expect(sent[0]!.body).toMatchObject({ host: 'pub.example.test', key, keyLocation: `https://pub.example.test/${key}.txt` });
    expect(sent[0]!.body.urlList).toEqual(expect.arrayContaining([`https://pub.example.test/pub/h/${s.slug}`, `https://pub.example.test/pub/h/${s.slug}/about`]));
    expect(sent[0]!.body.urlList.join(' ')).not.toContain(sbx.slug);

    // 보낼 곳이 실패해도 업무 응답은 그대로고 로그만 남는다
    configureIndexNow({ db: t.db, secret, publicOrigin: 'https://pub.example.test', enabled: true, log: { warn: (o) => warned.push(o) }, fetch: (async () => { throw new Error('down'); }) as typeof fetch });
    expect((await s.owner.request('POST', '/api/org/site', { org: s.org, body: { slug: s.slug, title: '새 제목', intro: '소개', enabled: true } })).status).toBe(200);
    await flushIndexNow();
    expect(warned).toHaveLength(1);
    configureIndexNow({ db: t.db, secret, publicOrigin: 'https://pub.example.test', enabled: false, log: console });
  });

  it('O4O Retail 공개 매장 페이지는 매장 자체 브랜드라 O4O 파비콘을 쓰지 않는다(retailtok 은 retailtok-service.test)', async () => {
    const s = await store('icon');
    const home = await pub(`/pub/h/${s.slug}`);
    expect(home.text).toContain('<link rel="icon" href="data:,">');
    expect(home.text).not.toContain('/brand/');
  });
});
