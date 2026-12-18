import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMyStoreMessages } from '../src/modules/store-messages.js';
import { publicDirectory, publicProductSearch } from '../src/modules/public-pages.js';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { DEMO_NAMES, DEMO_PRODUCTS, LEGACY_DEMO_NAMES, fixDemoPasswords, renameLegacyDemo, seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { createTestApp } from './helpers.js';

/** PlayMCP 심사용 시범 매장: 공개 조회에 나오고, 경영자 업무·소비자 문의 자료가 갖춰지며, 다시 실행해도 늘지 않는다 */
const ORIGIN = 'http://localhost:5173';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const accounts = { owner: `demo-owner-${tag}@example.test`, consumer: `demo-consumer-${tag}@example.test` };
const slug = `o4o-demo-${tag}`;
let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedRetailtokDemo>>;

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok' } });
  seeded = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
}, 60_000);
afterAll(async () => {
  await t?.app.close();
});

async function login(email: string) {
  const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  const cookie = ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  return async (url: string) => {
    const res = await t.app.inject({ method: 'GET', url, headers: { cookie, 'x-org-id': seeded.orgs.store } });
    return { status: res.statusCode, body: JSON.parse(res.body) };
  };
}

describe('retailtok 시범 매장', () => {
  it('공개 조회에 나오고 진열 상품을 찾을 수 있다', async () => {
    expect(seeded).toMatchObject({ orgs: { created: true }, listings: DEMO_PRODUCTS.length, messages: 4 });
    expect(await publicDirectory(t.db, ORIGIN, { slug })).toEqual([{ slug, title: 'retailtok 시범매장 홈페이지', url: expect.stringContaining(slug) }]);
    expect((await publicProductSearch(t.db, ORIGIN, slug, '보리차')).map((p) => p.name)).toEqual(['보리차 1L']);
  });

  it('경영자는 진열 상품·발주·소식 초안·고객 문의·처리할 일을 본다', async () => {
    const get = await login(accounts.owner);
    expect((await get('/api/org/listings')).status).toBe(200);
    const orders = await get('/api/org/orders');
    expect(JSON.stringify(orders.body)).toContain('[시범] 보내지 않은 발주 초안');
    expect((await get('/api/org/store-messages?open=1')).body.items).toHaveLength(2);
    const home = await get('/api/org/home');
    expect(JSON.stringify(home.body)).toContain('messages.open');
  });

  it('소비자는 사업체가 없고 자기 문의와 답변을 본다', async () => {
    const mine = await listMyStoreMessages(t.db, seeded.accounts.consumer.userId);
    expect(mine).toHaveLength(4);
    expect(mine.filter((m) => m.reply)).toHaveLength(3);
    expect(mine.find((m) => m.kind === 'visit_purchase')).toMatchObject({ reservation: 'confirmed', items: [{ name: '보리차 1L', quantity: 2 }] });
    const stock = mine.find((m) => m.kind === 'stock_request')!;
    expect(stock).toMatchObject({ productName: '건전지 AAA', status: 'open', storeReplied: false });
    expect(stock.entries.map((e) => e.author)).toEqual(['customer', 'store', 'customer']);
    expect(mine.find((m) => m.status === 'closed')?.storeReplied).toBe(true);
    const get = await login(accounts.consumer);
    const me = await get('/api/me');
    expect(me.status).toBe(200);
    expect(JSON.stringify(me.body.memberships ?? [])).toBe('[]');
  });

  it('옛 이름(O4O 시범매장·o4o-demo)의 시범 자료는 새로 만들지 않고 이름·홈페이지 주소만 바꿔 쓴다', async () => {
    const legacySlug = LEGACY_DEMO_NAMES.slug;
    await t.db.execute(sql`update organizations set name = ${LEGACY_DEMO_NAMES.store} where id = ${seeded.orgs.store}`);
    await t.db.execute(sql`update organizations set name = ${LEGACY_DEMO_NAMES.supplier} where id = ${seeded.orgs.supplier}`);
    await t.db.execute(sql`update store_sites set slug = ${legacySlug}, title = ${`${LEGACY_DEMO_NAMES.store} 홈페이지`} where org_id = ${seeded.orgs.store}`);
    expect(await renameLegacyDemo(t.db, false)).toMatchObject({ orgs: 2, site: 1, conflicts: [], renamed: false });
    const again = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
    expect(again).toMatchObject({ orgs: { store: seeded.orgs.store, supplier: seeded.orgs.supplier, created: false }, listings: 0 });
    const names = (await t.db.execute<{ name: string }>(sql`select name from organizations where id in (${seeded.orgs.store}, ${seeded.orgs.supplier}) order by kind desc`)).rows.map((r) => r.name);
    expect(names.sort()).toEqual([DEMO_NAMES.store, DEMO_NAMES.supplier].sort());
    expect(await publicDirectory(t.db, ORIGIN, { slug: DEMO_NAMES.slug })).toEqual([{ slug: DEMO_NAMES.slug, title: 'retailtok 시범매장 홈페이지', url: expect.stringContaining(DEMO_NAMES.slug) }]);
    // 시험 뒤 원래 주소로 돌려 둔다
    await t.db.execute(sql`update store_sites set slug = ${slug} where org_id = ${seeded.orgs.store}`);
  });

  it('다시 실행해도 계정·매장·자료가 늘지 않는다', async () => {
    const again = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
    expect(again).toMatchObject({ orgs: { store: seeded.orgs.store, created: false }, listings: 0, messages: 0 });
    expect(again.accounts.owner).toEqual({ userId: seeded.accounts.owner.userId, created: false });
    expect(await listMyStoreMessages(t.db, seeded.accounts.consumer.userId)).toHaveLength(4);
  });
});

describe('시범 계정 비밀번호 맞추기(--fix-passwords)', () => {
  it('끝 줄바꿈이 들어간 비밀번호만 다듬은 값으로 바꾸고, 다른 비밀번호 계정은 건드리지 않는다', async () => {
    const raw = `${password}\n`;
    const two = { owner: `fix-owner-${tag}@example.test`, consumer: `fix-consumer-${tag}@example.test` };
    await ensureVerifiedEmailUser(t.db, { email: two.owner, password: raw, name: '시범매장 경영자' });
    await ensureVerifiedEmailUser(t.db, { email: two.consumer, password: 'someone-elses-password', name: '다른 사람' });
    const signIn = async (email: string, pw: string) =>
      (await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password: pw } })).statusCode;
    expect(await signIn(two.owner, password)).not.toBe(200);

    const preview = await fixDemoPasswords(t.db, two, raw, false);
    expect(preview).toEqual({ accounts: { owner: 'fix', consumer: 'mismatch' }, applied: false });
    expect(JSON.stringify(preview)).not.toContain(password);
    expect(await signIn(two.owner, password)).not.toBe(200);

    expect(await fixDemoPasswords(t.db, two, raw, true)).toEqual({ accounts: { owner: 'fix', consumer: 'mismatch' }, applied: true });
    expect(await signIn(two.owner, password)).toBe(200);
    expect(await signIn(two.consumer, 'someone-elses-password')).toBe(200);
    expect((await fixDemoPasswords(t.db, two, raw, true)).accounts.owner).toBe('ok');
    expect((await fixDemoPasswords(t.db, { owner: `none-${tag}@example.test`, consumer: two.consumer }, raw, false)).accounts.owner).toBe('missing');
  });
});
