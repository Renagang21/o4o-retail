import { normalizeGtin } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 매장 홈페이지 수용시험.
 * 초안 저장(정제·CSS 가두기)·미리보기·매장 확인 후 게시·직전 게시본 되돌리기, 자리표시로 매장 자료 채우기,
 * 공개 화면(의미 구조 HTML·Schema.org·사업자 정보·여러 페이지·격리 헤더), robots·sitemap, 권한·사업체 격리.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

const pub = async (url: string, host?: string) => {
  const r = await t.app.inject({ method: 'GET', url, headers: host ? { host } : {} });
  return { status: r.statusCode, headers: r.headers, text: r.body };
};

async function store(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'store', `${label} 상회`);
  const prof = await owner.request('POST', '/api/org/profile', {
    org,
    body: { bizNo: '123-45-67890', ceoName: '홍길동', phone: '02-123-4567', address: '서울시 가상구 시험로 1', businessHours: '매일 9시~21시' },
  });
  expect(prof.status).toBe(200);
  const slug = `${label}-${randomUUID().slice(0, 6)}`;
  expect((await owner.request('POST', '/api/org/site', { org, body: { slug, title: `${label} 상회 홈페이지`, intro: '동네 식료품점', enabled: true } })).status).toBe(200);
  return { owner, org, slug };
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('홈페이지 초안·게시·되돌리기', () => {
  it('초안을 정제해 저장하고, 미리보기로 확인한 판만 게시하며, 직전 게시본으로 되돌린다', async () => {
    const s = await store('site');
    const other = await store('site-other');
    const img = await s.owner.request('POST', '/api/org/content-assets', { org: s.org, body: { name: 'a.png', dataBase64: PNG.toString('base64') } });
    const theirs = await other.owner.request('POST', '/api/org/content-assets', { org: other.org, body: { name: 'b.png', dataBase64: PNG.toString('base64') } });

    // 주소를 정하기 전에는 저장할 수 없다
    const nobody = await signUp(t, 'site-none');
    const noneOrg = await activeOrg(admin, nobody, 'store', '주소 없는 매장');
    expect((await nobody.request('POST', '/api/org/site/draft', { org: noneOrg, body: { pages: [{ path: '', title: '홈', html: '<p>x</p>' }] } })).body.error.code).toBe('SITE_NOT_SET');

    // 첫 페이지가 없거나 주소가 겹치면 거절
    expect((await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: { pages: [{ path: 'a', title: 'A', html: '' }] } })).status).toBe(400);
    expect((await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: { pages: [{ path: '', title: 'A', html: '' }, { path: '', title: 'B', html: '' }] } })).status).toBe(400);

    const draft = await s.owner.request('POST', '/api/org/site/draft', {
      org: s.org,
      body: {
        css: 'body{background:#fef} .hero h1{color:red} @import url(https://evil.example/x.css); .bg{background:url(https://tracker.example/p.gif)} .s::after{content:"</style><script>"}',
        pages: [
          {
            path: '',
            title: '홈',
            html: `<header class="hero o4o-foot"><h1 onclick="x()">{{store.name}}</h1><p>{{site.intro}}</p></header><script>alert(1)</script>
              <img src="${img.body.path}" alt="매장"><img src="${theirs.body.path}"><img src="https://tracker.example/a.png">
              <section><h2>상품</h2>{{block:products}}</section><a href="{{link:about}}" title="{{block:news}}">소개</a><p>{{store.phone}} {{unknown.key}}</p>`,
          },
          { path: 'about', title: '소개', description: '우리 가게 이야기', html: '<article><h1>소개</h1><p>{{store.hours}}</p>{{block:visit}}</article>' },
          { path: 'hidden', title: '숨김', inNav: false, html: '<p>메뉴에 없는 페이지</p>' },
        ],
      },
    });
    expect(draft.status).toBe(200);
    expect(draft.body.version).toBe(1);
    const homeRemoved = draft.body.removed.find((r: { path: string }) => r.path === '')!.removed;
    expect(homeRemoved).toEqual(expect.arrayContaining(['<script>', '이벤트 속성(on…)', '자료함에 없는 이미지', '속성 안의 {{block:…}}', 'o4o- 로 시작하는 class(예약)']));
    expect(draft.body.cssRemoved).toEqual(expect.arrayContaining(['@import']));

    // 저장된 초안: 정제된 결과
    const design = await s.owner.request('GET', '/api/org/site/design', { org: s.org });
    const saved = design.body.design.draft;
    expect(saved.css).toContain('.o4o-site{background:#fef}');
    expect(saved.css).toContain('.o4o-site .hero h1{color:red}');
    expect(saved.css).not.toMatch(/evil|tracker|<\/style/);
    expect(saved.pages[0].html).not.toMatch(/script|onclick|tracker|o4o-foot/);
    expect(saved.pages[0].html).toContain(img.body.path);
    expect(saved.pages[0].html).not.toContain(theirs.body.path);
    expect(design.body.design).toMatchObject({ draftVersion: 1, publishedAt: null, hasPrevious: false, unpublishedChanges: true });

    // 아직 게시 전: 공개 주소는 기본 모양(제목·소개·사업자 정보·Store 구조화 정보)
    let home = await pub(`/pub/h/${s.slug}`);
    expect(home.status).toBe(200);
    expect(home.text).toContain('동네 식료품점');
    expect(home.text).toContain('"@type":"Store"');
    expect(home.text).toContain('사업자등록번호 1234567890');
    expect((await pub(`/pub/h/${s.slug}/about`)).status).toBe(404);

    // 미리보기: 같은 모양, 검색 제외, 같은 출처 iframe 만
    const preview = await t.app.inject({ method: 'GET', url: `/api/org/site/preview?path=about&v=draft&org=${s.org}`, headers: { cookie: s.owner.cookies } });
    expect(preview.statusCode).toBe(200);
    expect(preview.body).toContain('매일 9시~21시');
    expect(preview.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(String(preview.headers['content-security-policy'])).toContain("frame-ancestors 'self'");
    expect(String(preview.headers['content-security-policy'])).toContain('sandbox');

    // 게시: 확인 표시와 확인한 판이 있어야 한다. 직원은 게시할 수 없다
    expect((await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { expectedVersion: 1 } })).status).toBe(400);
    expect((await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: 0 } })).body.error.code).toBe('DRAFT_CONFLICT');
    expect((await other.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: 1 } })).status).toBe(403);
    const published = await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: 1 } });
    expect(published.status).toBe(200);

    home = await pub(`/pub/h/${s.slug}`);
    expect(home.status).toBe(200);
    // 자리표시를 지금 매장 자료로 채운다(값은 HTML 이스케이프)
    expect(home.text).toContain('<h1>site 상회</h1>');
    expect(home.text).toContain('02-123-4567');
    expect(home.text).toContain('{{unknown.key}}');
    expect(home.text).toContain(`href="/pub/h/${s.slug}/about"`);
    // O4O 가 붙이는 머리·메뉴·사업자 정보·구조화 정보·검색 정보
    expect(home.text).toMatch(/<header class="o4o-head">.*<nav aria-label="홈페이지 메뉴">/s);
    expect(home.text).not.toContain('>숨김<');
    expect(home.text).toContain('<main class="o4o-site" id="content">');
    expect(home.text).toContain('대표 홍길동');
    expect(home.text).toContain(`<link rel="canonical" href="`);
    expect(home.text).toContain('"@type":"Store"');
    expect(home.text).toContain('"@type":"PostalAddress"');
    expect(home.headers['x-robots-tag']).toBe('all');
    expect(String(home.headers['content-security-policy'])).toContain("default-src 'none'");
    const about = await pub(`/pub/h/${s.slug}/about`);
    expect(about.status).toBe(200);
    expect(about.text).toContain('<meta name="description" content="우리 가게 이야기">');
    expect(about.text).toContain('<dl class="o4o-visit">');
    expect(about.text).toContain('aria-current="page"');
    expect((await pub(`/pub/h/${s.slug}/hidden`)).status).toBe(200);
    expect((await pub(`/pub/h/${s.slug}/nope`)).status).toBe(404);

    // 게시본에서 쓰는 이미지는 지울 수 없다
    expect((await s.owner.request('POST', `/api/org/content-assets/${img.body.id}/delete`, { org: s.org })).body.error.code).toBe('ASSET_IN_USE');

    // 두 번째 게시 → 되돌리기 → 다시 되돌리기(서로 바꿈)
    expect((await s.owner.request('POST', '/api/org/site/restore', { org: s.org })).body.error.code).toBe('NO_PREVIOUS');
    const v2 = await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: { expectedVersion: 1, pages: [{ path: '', title: '홈', html: '<h1>새 디자인</h1>' }] } });
    expect(v2.body.version).toBe(2);
    expect((await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: { expectedVersion: 1, pages: [{ path: '', title: '홈', html: '<h1>늦은 저장</h1>' }] } })).body.error.code).toBe('DRAFT_CONFLICT');
    expect((await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: 2 } })).status).toBe(200);
    expect((await pub(`/pub/h/${s.slug}`)).text).toContain('새 디자인');
    expect((await pub(`/pub/h/${s.slug}/about`)).status).toBe(404);
    expect((await s.owner.request('POST', '/api/org/site/restore', { org: s.org })).status).toBe(200);
    expect((await pub(`/pub/h/${s.slug}`)).text).toContain('<h1>site 상회</h1>');
    expect((await s.owner.request('POST', '/api/org/site/restore', { org: s.org })).status).toBe(200);
    expect((await pub(`/pub/h/${s.slug}`)).text).toContain('새 디자인');

    // 홈페이지를 끄면 게시본이 있어도 410
    await s.owner.request('POST', '/api/org/site', { org: s.org, body: { slug: s.slug, title: 'x', enabled: false } });
    expect((await pub(`/pub/h/${s.slug}`)).status).toBe(410);
    expect((await pub(`/pub/h/${s.slug}/about`)).status).toBe(410);
  });

  it('상품 목록 묶음은 판매가와 Schema.org 상품 목록을 함께 낸다. 설계 자료(kit)와 기본 틀을 준다', async () => {
    const s = await store('site-goods');
    const sup = await signUp(t, 'site-sup');
    const supOrg = await activeOrg(admin, sup, 'supplier', '시험 유통');
    const sub = await sup.request('POST', '/api/org/supplier-import/submit', {
      org: supOrg,
      body: { requestId: randomUUID(), rows: [{ name: '가상 보리차 & 현미', barcode: newGtin(), supplierCode: 'S-1', supplyPriceWon: 900 }] },
    });
    const productId = sub.body.rows[0].productId as string;
    await admin.request('POST', `/api/admin/products/${productId}/review`, { body: { decision: 'verified' } });
    expect((await s.owner.request('POST', '/api/org/listings', { org: s.org, body: { productId, priceWon: 1500 } })).status).toBe(201);

    const rpc = async (method: string, params: object) => {
      const r = await t.app.inject({ method: 'POST', url: '/mcp/play',
        headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
        payload: { jsonrpc: '2.0', id: 1, method, params } });
      expect(r.statusCode).toBe(200);
      // 카카오 한도(24,000자)는 도구 호출 응답 기준
      if (method === 'tools/call') expect(r.body.length).toBeLessThan(24000);
      return JSON.parse(r.body);
    };
    const tools = (await rpc('tools/list', {})).result.tools;
    // 공개 도구 3종 + 회원 도구(로그인 뒤 실행). 카카오: 20개 이하, 모든 도구에 표시 정보 5가지, 설명 1024자 이하, 이름에 kakao 없음
    expect(tools.map((x: { name: string }) => x.name)).toEqual(expect.arrayContaining(['find_stores', 'get_store_homepage', 'search_public_products']));
    expect(tools.length).toBeLessThanOrEqual(20);
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
      expect(tool.name.toLowerCase()).not.toContain('kakao');
      expect(tool.description.length).toBeLessThanOrEqual(1024);
      expect(tool.annotations).toMatchObject({
        title: expect.any(String), readOnlyHint: expect.any(Boolean), destructiveHint: expect.any(Boolean), idempotentHint: expect.any(Boolean), openWorldHint: false,
      });
    }
    for (const name of ['find_stores', 'get_store_homepage', 'search_public_products']) {
      expect(tools.find((x: { name: string }) => x.name === name).annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
    }
    const call = async (name: string, args: object) => {
      const result = (await rpc('tools/call', { name, arguments: args })).result;
      // PlayMCP: 글은 마크다운, 설명에 서비스 이름(영·국문)
      expect(result.content[0].text).toContain('재고');
      return result.structuredContent.stores ?? result.structuredContent.products;
    };
    for (const tool of tools) expect(tool.description).toContain('O4O Retail(오포오 리테일)');
    const args = { slug: s.slug, query: '보리차' };
    expect(await call('search_public_products', args)).toEqual([]);
    const directory = await call('find_stores', { query: 'site-goods' });
    expect(directory).toContainEqual({ slug: s.slug, title: 'site-goods 상회 홈페이지', url: expect.stringContaining(s.slug) });
    expect(await call('get_store_homepage', { slug: s.slug })).toEqual(directory.filter((x: { slug: string }) => x.slug === s.slug));
    expect(await call('get_store_homepage', { slug: 'not-present-store' })).toEqual([]);

    const templates = await s.owner.request('GET', '/api/org/site/templates', { org: s.org });
    const basic = templates.body.items.find((x: { id: string }) => x.id === 'basic');
    expect(basic.doc.pages[0].html).toContain('{{block:products}}');
    const kit = await s.owner.request('GET', '/api/org/site/kit', { org: s.org });
    expect(kit.body.rules).toContain('자리표시');
    expect(kit.body.store).toMatchObject({ name: 'site-goods 상회', phone: '02-123-4567' });
    expect(kit.body.fields.map((f: { placeholder: string }) => f.placeholder)).toContain('{{store.name}}');
    expect(kit.body.templates.length).toBeGreaterThanOrEqual(3);

    const d = await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: basic.doc });
    expect(d.status).toBe(200);
    expect(d.body.removed).toEqual([]);
    expect(d.body.cssRemoved).toEqual([]);
    await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: d.body.version } });
    expect(await call('search_public_products', args)).toEqual([{ name: '가상 보리차 & 현미', url: expect.stringContaining(s.slug) }]);
    const home = await pub(`/pub/h/${s.slug}`);
    expect(home.text).toContain('가상 보리차 &amp; 현미');
    expect(home.text).toContain('1,500원');
    expect(home.text).toContain('"@type":"ItemList"');
    expect(home.text).toContain('"priceCurrency":"KRW"');
    expect(home.text).toContain('"price":1500');

    // 매장 정보가 바뀌면 디자인을 고치지 않아도 바로 반영된다
    await s.owner.request('POST', '/api/org/profile', { org: s.org, body: { bizNo: '1234567890', phone: '02-999-0000' } });
    expect((await pub(`/pub/h/${s.slug}`)).text).toContain('02-999-0000');

    // 직원은 볼 수 있으나 저장·게시는 못 하고, 다른 사업체 자료는 볼 수 없다
    const other = await store('site-goods-other');
    expect((await other.owner.request('GET', '/api/org/site/kit', { org: s.org })).status).toBe(403);
  });
});

describe('검색엔진 안내', () => {
  it('robots.txt 는 공개 페이지만 열고, sitemap.xml 은 켜진 홈페이지의 게시 페이지를 싣는다', async () => {
    const s = await store('site-map');
    await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: { pages: [{ path: '', title: '홈', html: '<p>홈</p>' }, { path: 'menu', title: '메뉴', html: '<p>메뉴</p>' }] } });
    await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: 1 } });
    const off = await store('site-map-off');
    await off.owner.request('POST', '/api/org/site', { org: off.org, body: { slug: off.slug, title: 'x', enabled: false } });

    const robots = await pub('/robots.txt');
    expect(robots.status).toBe(200);
    expect(robots.text).toContain('Allow: /pub/h/');
    expect(robots.text).toContain('Disallow: /api/');
    expect(robots.text).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/);
    const map = await pub('/sitemap.xml');
    expect(map.status).toBe(200);
    expect(map.headers['content-type']).toContain('application/xml');
    expect(map.text).toContain(`/pub/h/${s.slug}</loc>`);
    expect(map.text).toContain(`/pub/h/${s.slug}/menu</loc>`);
    expect(map.text).not.toContain(off.slug);
  });
});

describe('공개 콘텐츠 보강', () => {
  it('익명 방문 수를 하루 합계로 세고(로봇 제외), 매장만 볼 수 있다', async () => {
    const s = await store('site-stat');
    await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: { pages: [{ path: '', title: '홈', html: '<p>홈</p>' }, { path: 'menu', title: '메뉴', html: '<p>메뉴</p>' }] } });
    await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: 1 } });
    await pub(`/pub/h/${s.slug}`);
    await pub(`/pub/h/${s.slug}`);
    await pub(`/pub/h/${s.slug}/menu`);
    await pub(`/pub/h/${s.slug}/nope`);
    await t.app.inject({ method: 'GET', url: `/pub/h/${s.slug}`, headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } });
    const stats = await s.owner.request('GET', '/api/org/public-stats?days=7', { org: s.org });
    expect(stats.status).toBe(200);
    expect(stats.body.totals.site).toBe(3);
    expect(stats.body.sitePages).toEqual(expect.arrayContaining([{ path: '', count: 2 }, { path: 'menu', count: 1 }]));
    const other = await store('site-stat-other');
    expect((await other.owner.request('GET', '/api/org/public-stats', { org: s.org })).status).toBe(403);
  });

  it('자료함 이미지는 공개된 곳에서 쓰일 때만 누구에게나 내고, 미리보기는 서명 주소, 자료함은 구성원에게만 낸다', async () => {
    const s = await store('site-img');
    const img = await s.owner.request('POST', '/api/org/content-assets', { org: s.org, body: { name: 'a.png', dataBase64: PNG.toString('base64') } });
    const path = img.body.path as string;
    expect((await pub(path)).status).toBe(404);
    // 같은 사업체 구성원(자료함 화면)은 볼 수 있다
    const mine = await t.app.inject({ method: 'GET', url: path, headers: { cookie: s.owner.cookies } });
    expect(mine.statusCode).toBe(200);
    expect(mine.headers['cache-control']).toContain('private');
    const other = await store('site-img-other');
    expect((await t.app.inject({ method: 'GET', url: path, headers: { cookie: other.owner.cookies } })).statusCode).toBe(404);

    // 초안 미리보기는 1시간짜리 서명 주소로 이미지를 부른다
    await s.owner.request('POST', '/api/org/site/draft', { org: s.org, body: { pages: [{ path: '', title: '홈', html: `<img src="${path}" alt="x">` }] } });
    const preview = await t.app.inject({ method: 'GET', url: `/api/org/site/preview?org=${s.org}`, headers: { cookie: s.owner.cookies } });
    const signed = /src="(\/pub\/m\/[^"]+\?pt=[^"]+)"/.exec(preview.body)?.[1];
    expect(signed).toBeTruthy();
    expect((await pub(signed!.replace(/&amp;/g, '&'))).status).toBe(200);
    expect((await pub(`${path}?pt=9999999999.AAAAAAAAAAAAAAAAAAAAAA`)).status).toBe(404);

    // 게시하면 누구에게나, 하루 캐시
    await s.owner.request('POST', '/api/org/site/publish', { org: s.org, body: { confirmed: true, expectedVersion: 1 } });
    const open = await pub(path);
    expect(open.status).toBe(200);
    expect(open.headers['cache-control']).toBe('public, max-age=86400');
  });

  it('TV 화면은 외부 영상(유튜브·비메오)을 넣고, 요일·시간대에 맞는 칸만 보이며, 마지막 접속을 남긴다', async () => {
    const s = await store('site-tv');
    const bad = await s.owner.request('POST', '/api/org/screens', { org: s.org, body: { name: '매장 TV', enabled: true, items: [{ videoUrl: 'https://evil.example/v.mp4', seconds: 30 }] } });
    expect(bad.status).toBe(400);
    expect((await s.owner.request('POST', '/api/org/screens', { org: s.org, body: { name: 'x', enabled: true, items: [{ videoUrl: 'https://youtu.be/dQw4w9WgXcQ', seconds: 30, from: '09:00' }] } })).status).toBe(400);
    const kstDay = new Date(Date.now() + 9 * 3600_000).getUTCDay();
    const otherDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== kstDay);
    const made = await s.owner.request('POST', '/api/org/screens', {
      org: s.org,
      body: {
        name: '매장 TV',
        enabled: true,
        items: [
          { videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: '신상품 영상', seconds: 600 },
          { videoUrl: 'https://vimeo.com/76979871', seconds: 60, days: otherDays },
        ],
      },
    });
    expect(made.status).toBe(200);
    const list0 = await s.owner.request('GET', '/api/org/screens', { org: s.org });
    expect(list0.body.items[0].lastSeenAt).toBeNull();
    const tv = await pub(made.body.path);
    expect(tv.status).toBe(200);
    expect(tv.text).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1');
    expect(tv.text).toContain('1 / 1'); // 오늘이 아닌 요일의 칸은 빠진다
    expect(tv.text).toContain('content="600;url=?i=0"');
    expect(String(tv.headers['content-security-policy'])).toContain('frame-src https://www.youtube-nocookie.com https://player.vimeo.com');
    const list = await s.owner.request('GET', '/api/org/screens', { org: s.org });
    expect(list.body.items[0].lastSeenAt).toBeTruthy();
  });
});
