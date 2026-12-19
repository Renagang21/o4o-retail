import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { organizations, products, storeListings } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 공동 매장 찾기(WO-O4O-RETAIL-JOINT-STORE-SEARCH-V1, IR 2안) 수용시험.
 * 자기 서비스 공개 매장 찾기(/api/public/stores), 상대 서비스 결과 합치기(/api/public/find),
 * 상대 지연·장애·이상한 응답, 같은 홈페이지 주소(slug)의 두 서비스 매장 구분, 비공개 매장·상품 노출 방지.
 */

type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let admin: Client;
const tag = randomUUID().slice(0, 6);
const word = (w: string) => `${w}${tag}`; // 다른 시험 자료와 섞이지 않게 낱말마다 꼬리표

async function store(label: string, opts: { intro?: string; address?: string; products?: string[]; productsBlock?: boolean; enabled?: boolean } = {}) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'store', `${label} 상회`);
  await owner.request('POST', '/api/org/profile', { org, body: { phone: '02-000-0000', address: opts.address ?? '서울시 가상구 시험로 1' } });
  const slug = `${label}-${randomUUID().slice(0, 6)}`;
  expect((await owner.request('POST', '/api/org/site', { org, body: { slug, title: `${label} 홈페이지`, intro: opts.intro ?? '', enabled: opts.enabled ?? true } })).status).toBe(200);
  if (opts.products?.length) {
    const rows = await t.db
      .insert(products)
      .values(opts.products.map((name) => ({ name, status: 'verified' as const, submittedByOrgId: org, submittedBy: owner.userId })))
      .returning({ id: products.id });
    await t.db.insert(storeListings).values(rows.map((r) => ({ storeOrgId: org, productId: r.id, priceWon: 1000, createdBy: owner.userId })));
  }
  const html = opts.productsBlock ? '<h1>{{store.name}}</h1>{{block:products}}' : '<h1>{{store.name}}</h1>';
  const d = await owner.request('POST', '/api/org/site/draft', { org, body: { pages: [{ path: '', title: '홈', html }] } });
  expect((await owner.request('POST', '/api/org/site/publish', { org, body: { confirmed: true, expectedVersion: d.body.version } })).status).toBe(200);
  return { owner, org, slug, name: `${label} 상회` };
}

const get = async (app: App, url: string) => {
  const r = await app.app.inject({ method: 'GET', url });
  return { status: r.statusCode, body: r.json() as any, headers: r.headers };
};
const names = (b: { stores: { name: string }[] }) => b.stores.map((s) => s.name);

let a: Awaited<ReturnType<typeof store>>;
let b: Awaited<ReturnType<typeof store>>;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
  // a: 상품 목록을 게시한 매장, 여러 줄 소개
  a = await store(`garam${tag}`, { intro: `${word('유기농')} 채소 전문\n${word('제철')} 과일 · 배달 상담`, address: `부산시 ${word('해운대')}구 가상로 2`, products: [`${word('보리차')} 1L`, `${word('보리차')} 티백`, '생수 2L'], productsBlock: true });
  // b: 같은 상품을 팔지만 홈페이지에 상품 목록을 게시하지 않음 → 상품명으로는 찾지 않는다
  b = await store(`nuri${tag}`, { intro: `${word('유기농')} 반찬`, products: [`${word('보리차')} 2L`] });
});
afterAll(async () => {
  await t.app.close();
});

describe('자기 서비스 공개 매장 찾기 /api/public/stores', () => {
  it('공개 상품명으로 찾는다: 상품 목록을 게시한 홈페이지만, 맞은 상품 이름만 보인다', async () => {
    const r = await get(t, `/api/public/stores?q=${encodeURIComponent(word('보리차'))}`);
    expect(r.status).toBe(200);
    expect(names(r.body)).toEqual([a.name]);
    const hit = r.body.stores[0];
    expect([...hit.products].sort()).toEqual([`${word('보리차')} 1L`, `${word('보리차')} 티백`].sort()); // 순서는 DB 정렬 규칙(collation)에 따름
    expect(hit.homeUrl).toMatch(new RegExp(`/pub/h/${a.slug}$`));
    expect(hit.inquiryUrl).toMatch(new RegExp(`/my/messages\\?store=${a.slug}$`));
    expect(hit.service).toBe('O4O Retail');
    // 공개 값만: 내부 ID·전화·회원 정보 없음
    expect(Object.keys(hit).sort()).toEqual(['address', 'homeUrl', 'inquiryUrl', 'intro', 'name', 'products', 'service', 'title']);
    expect(JSON.stringify(r.body)).not.toContain(a.org);
    expect(JSON.stringify(r.body)).not.toContain('02-000-0000');
  });

  it('매장명·홈페이지 제목·여러 줄 소개·공개 주소로 찾고, 띄어 쓴 낱말은 모두 맞아야 한다', async () => {
    expect(names((await get(t, `/api/public/stores?q=${encodeURIComponent(`garam${tag} 상회`)}`)).body)).toEqual([a.name]);
    expect(names((await get(t, `/api/public/stores?q=${encodeURIComponent(`nuri${tag} 홈페이지`)}`)).body)).toEqual([b.name]);
    expect(names((await get(t, `/api/public/stores?q=${encodeURIComponent(word('제철'))}`)).body)).toEqual([a.name]);
    expect(names((await get(t, `/api/public/stores?q=${encodeURIComponent(word('해운대'))}`)).body)).toEqual([a.name]);
    expect(names((await get(t, `/api/public/stores?q=${encodeURIComponent(word('유기농'))}`)).body).sort()).toEqual([a.name, b.name].sort());
    expect(names((await get(t, `/api/public/stores?q=${encodeURIComponent(`${word('유기농')} ${word('해운대')}`)}`)).body)).toEqual([a.name]);
    expect(names((await get(t, `/api/public/stores?q=${encodeURIComponent(`${word('유기농')} 없는낱말${tag}`)}`)).body)).toEqual([]);
  });

  it('검색어는 2~50자', async () => {
    expect((await get(t, '/api/public/stores?q=a')).status).toBe(400);
    expect((await get(t, `/api/public/stores?q=${'가'.repeat(51)}`)).status).toBe(400);
    expect((await get(t, '/api/public/find')).status).toBe(400);
  });

  it('비공개·운영 중지·시험 사업체 매장은 나오지 않는다', async () => {
    const off = await store(`off${tag}`, { intro: word('감춤'), enabled: false });
    const sandbox = await store(`sbx${tag}`, { intro: word('감춤') });
    await t.db.update(organizations).set({ sandbox: true }).where(eq(organizations.id, sandbox.org));
    const stopped = await store(`stop${tag}`, { intro: word('감춤') });
    await t.db.update(organizations).set({ status: 'suspended' }).where(eq(organizations.id, stopped.org));
    const shown = await store(`shown${tag}`, { intro: word('감춤') });
    expect(names((await get(t, `/api/public/stores?q=${encodeURIComponent(word('감춤'))}`)).body)).toEqual([shown.name]);
    expect(off.slug).toBeTruthy();
  });

  it('구독 제한을 쓰는 서비스에서는 이용 제한 매장(구독 없음)이 나오지 않는다', async () => {
    const gated = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on' } });
    try {
      expect(names((await get(gated, `/api/public/stores?q=${encodeURIComponent(word('유기농'))}`)).body)).toEqual([]);
    } finally {
      await gated.app.close();
    }
  });

  it('매장 홈페이지에서 공동 매장 찾기로 간다', async () => {
    const r = await t.app.inject({ method: 'GET', url: `/pub/h/${a.slug}` });
    expect(r.body).toContain('href="http://localhost:5173/find">다른 매장 찾기</a>');
    const plain = await t.app.inject({ method: 'GET', url: `/pub/h/${b.slug}` });
    expect(plain.body).toContain('/find">다른 매장 찾기</a>');
  });
});

describe('공동 결과 합치기 /api/public/find', () => {
  it('상대 서비스 주소가 없으면 자기 서비스 결과만(안내 없음)', async () => {
    const r = await get(t, `/api/public/find?q=${encodeURIComponent(word('보리차'))}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ peerFailed: false });
    expect(names(r.body)).toEqual([a.name]);
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('실제 두 서비스: o4o-retail 의 찾기가 retailtok 서버의 자기 매장 찾기를 한 번 불러 합친다(retailtok 쪽은 다시 부르지 않는다)', async () => {
    const rt = await createTestApp({ env: { APP_SERVICE: 'retailtok', PEER_SERVICE_ORIGIN: 'http://127.0.0.1:9' } });
    const calls: string[] = [];
    await rt.app.listen({ port: 0, host: '127.0.0.1' });
    rt.app.server.on('request', (req) => void calls.push(req.url ?? ''));
    const rtOrigin = `http://127.0.0.1:${(rt.app.server.address() as AddressInfo).port}`;
    const o4o = await createTestApp({ env: { PEER_SERVICE_ORIGIN: rtOrigin } });
    try {
      const r = await get(o4o, `/api/public/find?q=${encodeURIComponent(word('보리차'))}`);
      expect(r.status).toBe(200);
      expect(r.body.peerFailed).toBe(false);
      // 시험은 DB 하나를 같이 쓰므로 같은 매장이 두 서비스 이름으로 하나씩 나온다
      expect(r.body.stores.map((s: { service: string }) => s.service).sort()).toEqual(['O4O Retail', 'retailtok']);
      expect(calls).toEqual([`/api/public/stores?q=${encodeURIComponent(word('보리차'))}`]);
    } finally {
      await o4o.app.close();
      await rt.app.close();
    }
  });

  describe('상대 서비스 응답(가짜 상대 서버)', () => {
    let peer: Server;
    let mode: 'ok' | 'slow' | 'error' | 'junk' = 'ok';
    let o4o: App;
    const peerHit = (over: Record<string, unknown> = {}) => ({
      service: 'retailtok',
      name: `${a.name.replace('상회', '마트')}`,
      title: '같은 주소 다른 매장',
      intro: '리테일톡 매장',
      address: '서울시 가상구',
      products: [],
      // 같은 홈페이지 주소(slug)지만 상대 서비스 주소
      homeUrl: `https://peer.example.test/pub/h/${a.slug}`,
      inquiryUrl: `https://peer.example.test/my/messages?store=${a.slug}`,
      ...over,
    });
    beforeAll(async () => {
      peer = createServer((req, res) => {
        if (!req.url?.startsWith('/api/public/stores?q=')) return void res.writeHead(404).end();
        if (mode === 'error') return void res.writeHead(500).end('{}');
        if (mode === 'junk') return void res.writeHead(200, { 'content-type': 'application/json' }).end('<html>');
        const send = () => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ stores: [peerHit(), peerHit({ name: '나쁜 링크', homeUrl: 'javascript:alert(1)' }), peerHit({ name: '전화 끼움', phone: '010-0000-0000', orgId: 'x' })] }));
        if (mode === 'slow') setTimeout(send, 3000);
        else send();
      });
      await new Promise<void>((ok) => peer.listen(0, '127.0.0.1', ok));
      o4o = await createTestApp({ env: { PEER_SERVICE_ORIGIN: `http://127.0.0.1:${(peer.address() as AddressInfo).port}` } });
    });
    afterAll(async () => {
      await o4o.app.close();
      peer.closeAllConnections();
      await new Promise((ok) => peer.close(ok));
    });
    const find = () => get(o4o, `/api/public/find?q=${encodeURIComponent(word('보리차'))}`);

    it('같은 홈페이지 주소(slug)가 두 서비스에 있어도 각 결과는 자기 서비스 주소로 간다. 위험한 링크 줄은 버리고 모르는 값은 넘기지 않는다', async () => {
      mode = 'ok';
      const r = await find();
      expect(r.body.peerFailed).toBe(false);
      const own = r.body.stores.find((s: any) => s.service === 'O4O Retail');
      const other = r.body.stores.find((s: any) => s.service === 'retailtok' && s.name !== '전화 끼움');
      expect(own.homeUrl).toBe(`http://localhost:5173/pub/h/${a.slug}`);
      expect(other.homeUrl).toBe(`https://peer.example.test/pub/h/${a.slug}`);
      expect(other.inquiryUrl).toBe(`https://peer.example.test/my/messages?store=${a.slug}`);
      expect(names(r.body)).not.toContain('나쁜 링크');
      const extra = r.body.stores.find((s: any) => s.name === '전화 끼움');
      expect(extra).toBeTruthy();
      expect(extra.phone).toBeUndefined();
      expect(extra.orgId).toBeUndefined();
    });

    it('상대가 1.5초 안에 답하지 않으면 자기 결과만 내고 peerFailed 로 알린다', async () => {
      mode = 'slow';
      const started = Date.now();
      const r = await find();
      expect(Date.now() - started).toBeLessThan(2500);
      expect(r.status).toBe(200);
      expect(r.body.peerFailed).toBe(true);
      expect(names(r.body)).toEqual([a.name]);
    });

    it('상대 오류·이상한 응답이어도 자기 검색은 그대로', async () => {
      for (const m of ['error', 'junk'] as const) {
        mode = m;
        const r = await find();
        expect(r.status).toBe(200);
        expect(r.body.peerFailed).toBe(true);
        expect(names(r.body)).toEqual([a.name]);
      }
    });
  });
});
