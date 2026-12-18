import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMyStoreMessages } from '../src/modules/store-messages.js';
import { publicDirectory, publicProductSearch } from '../src/modules/public-pages.js';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { eq } from 'drizzle-orm';
import { organizations, platformAdmins, user } from '../src/db/schema/index.js';
import { DEMO_PRODUCTS, applyDemoReset, fixDemoPasswords, planDemoReset, seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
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
    expect(await publicDirectory(t.db, ORIGIN, { slug })).toEqual([{ slug, title: 'O4O 시범매장 홈페이지', url: expect.stringContaining(slug) }]);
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

describe('시범 자료 처음부터 다시(--reset)', () => {
  it('시범 사업체를 지우고 시범 계정·옛 소비자를 탈퇴 처리한 뒤 새로 만들고, 운영자·다른 계정은 남긴다', async () => {
    const oldConsumer = `old-consumer-${tag}@example.test`;
    const old = await ensureVerifiedEmailUser(t.db, { email: oldConsumer, password, name: '옛 시범 소비자' });
    const admin = await ensureVerifiedEmailUser(t.db, { email: `admin-${tag}@example.test`, password, name: '운영자' });
    await t.db.insert(platformAdmins).values({ userId: admin.userId });
    const bystander = await ensureVerifiedEmailUser(t.db, { email: `other-${tag}@example.test`, password, name: '다른 회원' });
    const emails = [accounts.owner, accounts.consumer, oldConsumer, `admin-${tag}@example.test`];

    const plan = await planDemoReset(t.db, emails);
    expect(plan.blocks).toEqual([]);
    // 같은 이름의 시범 사업체는 모두 대상(다른 시험 파일이 만든 것이 같은 DB 에 있을 수 있다)
    expect(plan.orgs.map((o) => o.id)).toEqual(expect.arrayContaining([seeded.orgs.store, seeded.orgs.supplier]));
    expect(plan.users).toEqual(expect.arrayContaining([seeded.accounts.owner.userId, seeded.accounts.consumer.userId, old.userId]));
    expect(plan.users).not.toContain(admin.userId);
    expect(plan.kept).toContainEqual({ id: admin.userId, reason: '운영자 계정' });
    expect(JSON.stringify(plan)).not.toContain('@example.test');
    // 미리보기는 아무것도 바꾸지 않는다
    expect(await t.db.query.organizations.findFirst({ where: eq(organizations.id, seeded.orgs.store) })).toBeTruthy();

    await applyDemoReset(t.db, emails);
    expect(await t.db.query.organizations.findFirst({ where: eq(organizations.id, seeded.orgs.store) })).toBeUndefined();
    const status = async (id: string) => (await t.db.query.user.findFirst({ where: eq(user.id, id) }))?.withdrawnAt;
    expect(await status(seeded.accounts.owner.userId)).toBeTruthy();
    expect(await status(old.userId)).toBeTruthy();
    expect(await status(admin.userId)).toBeNull();
    expect(await status(bystander.userId)).toBeNull();

    // 같은 이메일로 새로 만든다(새 계정·새 매장)
    const fresh = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
    expect(fresh).toMatchObject({ orgs: { created: true }, listings: DEMO_PRODUCTS.length, messages: 4 });
    expect(fresh.accounts.owner.created).toBe(true);
    expect(fresh.accounts.owner.userId).not.toBe(seeded.accounts.owner.userId);
    expect(await publicDirectory(t.db, ORIGIN, { slug })).toHaveLength(1);
  }, 60_000);
});
