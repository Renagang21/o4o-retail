import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { withdrawAccount } from '../account.js';
import type { Db } from '../db/client.js';
import { memberships, organizations, platformAdmins, storeMessageEntries, storeMessages, subscriptions, user } from '../db/schema/index.js';
import { serviceNames } from '@o4o-retail/shared';
import { serviceName } from '../service-name.js';
import { kstToday } from '../time.js';
import { closeStoreMessage, replyStoreMessage, setVisitReservation } from '../modules/store-messages.js';
import { resolveOrgScope } from '../http/context.js';
import { deleteSandboxOrgs, planSandboxOrgs } from '../purge.js';
import { accountSession, assertSandboxSupported, REVIEW_INTERNAL_DOMAIN, reviewGtin, type Session } from './review-seed.js';

/*
 * Muse 심사 전용 계정·합성 시험 자료 (retailtok 서비스, docs/operations/MUSE-REVIEW-SEED-V1.md).
 *
 * 다른 심사(카카오 PlayMCP 시범매장, OpenAI [심사용] 자료)와 섞이지 않게 따로 만든다.
 * - 사업체는 모두 시험·심사용(organizations.sandbox)으로 승인 전에 지정한다: 실제 회원의 매장 찾기·공용 목록·공개 색인에 나오지 않고,
 *   카카오 시범매장·실제 매장과도 서로 보이지 않는다(db/sandbox.ts). 이름은 [Muse 심사]로 시작한다.
 * - 계정 둘(시험용 계정 표시, 이메일+비밀번호 로그인):
 *     경영자(owner) ─ [Muse 심사] 시범매장의 경영자. 매장 경영자라 pc.use 권한이 있어 PC 연결 코드를 만들고 PC 를 지정할 수 있다.
 *     소비자(consumer) ─ 사업체 없음. [Muse 심사] 시범매장에 남긴 본인 문의 3건(답변·방문 구매 예약 포함).
 *   본인 문의 첫 기록은 이 시드가 직접 남긴다(seedCustomerMessage). 이 기록이 소비자의 지정 매장이 되어, 그 뒤로는 운영의 문의 보내기
 *   (웹·send_store_message)로 이 매장에만 새 문의·이어 쓰기를 할 수 있다(매장 쪽 답변·예약 확인·닫기는 운영 업무 함수를 쓴다).
 * - 계정: 새 이메일로 이 시드가 만든 Muse 계정만 쓴다. 실제 회원·다른 심사 계정은 쓰지 않고 정리하지도 않는다(isMuseAccount).
 * - 공급자는 로그인하지 않는 내부 계정. 승인·검수는 임시 운영 보조 계정으로 하고 끝에 권한을 회수한다.
 * - 매장 자료: 진열 상품 4(판매가), 홈페이지(시험 매장이라 공개 목록에는 안 나옴), 보낸 발주 1·초안 1, 소식 초안 1, 고객 문의 3.
 * - PC 는 연결하지 않는다(실제 PC 없음). get_pc_connection 은 지정 PC 없음과 연결 안내를 돌려준다.
 * - 다시 실행해도 늘지 않는다(경영자가 가진 [Muse 심사] 시범매장이 있으면 그대로 쓴다). 이미 있던 계정은 받은 비밀번호가 맞아야 쓴다.
 * - 비밀번호는 환경변수 MUSE_SEED_PASSWORD 로만 받고, 출력은 계정·사업체 ID와 건수뿐이다(이메일·비밀번호·토큰 없음).
 *
 * 사용법(로컬 격리 DB 또는, 대표자 승인 뒤 병합·배포 세션이 retailtok DB 백업 뒤 실행):
 *   MUSE_SEED_PASSWORD=... node dist/scripts/muse-seed.js --service retailtok --owner <이메일> --consumer <이메일> [--apply]
 *   node dist/scripts/muse-seed.js --service retailtok --check            (남아 있는 Muse 자료 수만, 읽기 전용)
 *   node dist/scripts/muse-seed.js --service retailtok --cleanup --owner <이메일> --consumer <이메일> [--apply]
 *     [Muse 심사] 사업체와 그 자료를 지우고 두 계정과 내부 계정을 탈퇴 처리(익명화)한다. 다른 심사 자료는 건드리지 않는다.
 *
 * O4O Retail 심사 시험 자료(같은 생성·정리 로직, 프로필 RETAIL_REVIEW, #45 12/22 결정):
 *   O4O Retail 서비스(APP_SERVICE=o4o-retail) DB 에만 [Retail 심사] 매장·공급자·경영자·소비자를 만든다. 진입점은 retail-review-seed.ts,
 *   비밀번호는 RETAIL_REVIEW_SEED_PASSWORD. 구독제라 매장 구독을 결제 없이 1년 활성·자동결제 없음으로 켠다(role-test-seed 와 같음). 프로필마다 이름·내부 계정 접두·바코드·주소가 달라 서로의 계정·자료를 쓰거나 지우지 않는다.
 * 서비스 확인: CLI 는 --service 값이 APP_SERVICE 와 프로필 서비스 둘 다와 같아야 하고, 시드 함수도 서버의 서비스가 프로필과 다르면 멈춘다.
 * 문의 격리(modules/store-messages.ts): 시험용 계정은 시드가 문의를 남겨 지정한 시험·심사용 매장에만 문의·이어 쓰기를 할 수 있다.
 */

/** 심사 시험 자료 한 벌의 이름표. 이름·계정·바코드·주소가 프로필마다 달라 서로 섞이지 않는다 */
export interface ReviewDemoProfile {
  /** 화면에 쓰는 이름(Muse·Retail) */
  label: string;
  /** 이 자료를 만들 수 있는 서비스(그 서비스 DB 에서만) */
  service: 'retailtok' | 'o4o-retail';
  prefix: string;
  names: { store: string; supplier: string; slug: string };
  accountNames: { owner: string; consumer: string };
  /** 내부 계정 접두: <접두>xxxxxxxx@<심사 내부 도메인>(OpenAI 심사 정리 대상인 review-… 와 겹치지 않는다) */
  internalPrefix: string;
  gtinBase: number;
  supplierCode: string;
  passwordEnv: string;
  script: string;
}

const profile = (o: { label: string; service: ReviewDemoProfile['service']; slug: string; internalPrefix: string; gtinBase: number; supplierCode: string; passwordEnv: string; script: string }): ReviewDemoProfile => {
  const prefix = `[${o.label} 심사]`;
  return {
    ...o,
    prefix,
    names: { store: `${prefix} 시범매장`, supplier: `${prefix} 시범 공급자`, slug: o.slug },
    accountNames: { owner: `${o.label} 심사 경영자`, consumer: `${o.label} 심사 소비자` },
  };
};

export const MUSE_REVIEW = profile({ label: 'Muse', service: 'retailtok', slug: 'muse-review', internalPrefix: 'muse-', gtinBase: 601, supplierCode: 'MUSE', passwordEnv: 'MUSE_SEED_PASSWORD', script: 'muse-seed' });
export const RETAIL_REVIEW = profile({ label: 'Retail', service: 'o4o-retail', slug: 'retail-review', internalPrefix: 'rtrv-', gtinBase: 621, supplierCode: 'RTRV', passwordEnv: 'RETAIL_REVIEW_SEED_PASSWORD', script: 'retail-review-seed' });
export const REVIEW_DEMOS = [MUSE_REVIEW, RETAIL_REVIEW] as const;

export const MUSE_PREFIX = MUSE_REVIEW.prefix;
export const MUSE_NAMES = MUSE_REVIEW.names;

const productsOf = (p: ReviewDemoProfile) =>
  [
    { name: `${p.prefix} 현미 누룽지 200g`, supplyPriceWon: 2800, priceWon: 4500 },
    { name: `${p.prefix} 보리차 1L`, supplyPriceWon: 900, priceWon: 1500 },
    { name: `${p.prefix} 대나무 칫솔 2입`, supplyPriceWon: 1900, priceWon: 3200 },
    { name: `${p.prefix} 건전지 AA 4입`, supplyPriceWon: 2600, priceWon: 4200 },
  ] as const;
export const MUSE_PRODUCTS = productsOf(MUSE_REVIEW);

type DemoMessage = { body?: string; kind?: 'visit_purchase'; items?: { name: string; quantity: number }[]; visitInDays?: number; confirm?: string; reply?: string; close?: boolean };
/** 소비자 본인 문의: 답하고 닫은 문의, 답할 차례인 문의, 매장이 확인한 방문 구매 예약 */
const messagesOf = (p: ReviewDemoProfile): DemoMessage[] => [
  { body: `${p.prefix} 보리차 1L 매장에 있나요?`, reply: `${p.prefix} 네, 진열대에 있습니다.`, close: true },
  { body: `${p.prefix} 주말에도 문을 여나요?` },
  { kind: 'visit_purchase', items: [{ name: productsOf(p)[1].name, quantity: 2 }], visitInDays: 3, confirm: `${p.prefix} 준비해 두겠습니다.` },
];

/** 프로필마다 같은 건수 */
export const REVIEW_DEMO_COUNTS = { listings: 4, orders: 2, submittedOrders: 1, draftOrders: 1, contentDrafts: 1, messages: 3, openMessages: 1 } as const;
export const MUSE_COUNTS = REVIEW_DEMO_COUNTS;

export interface ReviewDemoAccounts {
  owner: string;
  consumer: string;
}

export type MuseAccounts = ReviewDemoAccounts;

export interface ReviewDemoSeedResult {
  accounts: Record<keyof ReviewDemoAccounts, { userId: string; created: boolean }>;
  orgs: { store: string; supplier: string; created: boolean };
  slug: string;
  listings: number;
  messages: number;
}

export type MuseSeedResult = ReviewDemoSeedResult;
type SeedOpts = { accounts: ReviewDemoAccounts; password: string; origin: string; /** 시험에서만 바꾼다 */ slug?: string };

/** 서버(buildApp)가 이 프로필의 서비스로 떠 있는지. 다른 서비스 DB 에 만들지 않는다 */
export function assertReviewService(p: ReviewDemoProfile) {
  if (serviceName() !== serviceNames[p.service]) {
    throw new Error(`${p.prefix} 자료는 ${serviceNames[p.service]} 서비스(APP_SERVICE=${p.service})에서만 만들고 지웁니다.`);
  }
}

export const seedMuseReview = (app: FastifyInstance, db: Db, opts: SeedOpts) => seedReviewDemo(MUSE_REVIEW, app, db, opts);

export async function seedReviewDemo(p: ReviewDemoProfile, app: FastifyInstance, db: Db, opts: SeedOpts): Promise<ReviewDemoSeedResult> {
  assertReviewService(p);
  const slug = opts.slug ?? p.names.slug;
  const PRODUCTS = productsOf(p);
  if (opts.password.length < 16) throw new Error(`${p.passwordEnv} 는 16자 이상이어야 합니다.`);
  const emails = [opts.accounts.owner, opts.accounts.consumer].map((e) => e.trim().toLowerCase());
  if (emails[0] === emails[1]) throw new Error('경영자와 소비자 이메일은 달라야 합니다.');
  await assertSandboxSupported(db);
  // 이미 있는 이메일은 이 시드가 만든 Muse 계정일 때만 다시 쓴다(실제 회원·다른 심사 계정은 쓰지 않는다)
  for (const [i, email] of emails.entries()) {
    const row = await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true } });
    if (row && !(await isReviewDemoAccount(p, db, row.id, i === 0 ? 'owner' : 'consumer'))) {
      throw new Error(`이 이메일은 이미 다른 계정(실제 회원 또는 다른 심사 계정)이 씁니다. ${p.label} 전용 새 이메일을 쓰세요.`);
    }
  }

  const host = new URL(opts.origin).host;
  const login = (email: string, password: string, name: string) => accountSession(app, db, { email, password, name, origin: opts.origin, host, sandbox: true });
  const owner = await login(opts.accounts.owner, opts.password, p.accountNames.owner);
  const consumer = await login(opts.accounts.consumer, opts.password, p.accountNames.consumer);

  const owned = async (kind: 'store' | 'supplier', name: string, userId?: string) => {
    const [row] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .innerJoin(memberships, eq(memberships.orgId, organizations.id))
      .where(and(eq(memberships.role, 'owner'), userId ? eq(memberships.userId, userId) : undefined, eq(organizations.kind, kind), eq(organizations.name, name), eq(organizations.sandbox, true)))
      .limit(1);
    return row?.id;
  };
  let store = await owned('store', p.names.store, owner.userId);
  let supplierOrg = await owned('supplier', p.names.supplier);
  const created = !store;

  const internal = () => login(`${p.internalPrefix}${randomUUID().slice(0, 8)}@${REVIEW_INTERNAL_DOMAIN}`, randomBytes(24).toString('base64url'), `${p.label} 심사 준비`);
  const setup = await internal();
  await db.insert(platformAdmins).values({ userId: setup.userId }).onConflictDoNothing();
  let listings = 0;
  let messages = 0;
  try {
    const org = async (who: Session, kind: 'store' | 'supplier', name: string) => {
      const docs = (await who.call('GET', `/api/public/participation-policies/${kind}`)) as { id: string }[];
      const made = await who.call('POST', '/api/organizations', { body: { kind, name, policyDocumentIds: docs.map((d) => d.id) } });
      // 승인 전에 시험·심사용으로 지정한다: 승인된 순간부터 실제 회원·다른 심사 자료와 서로 보이지 않는다
      await setup.call('POST', `/api/admin/organizations/${made.id}/sandbox`, { body: { sandbox: true } });
      await setup.call('POST', `/api/admin/organizations/${made.id}/approve`);
      return made.id as string;
    };
    if (!supplierOrg) {
      const supplier = await internal();
      supplierOrg = await org(supplier, 'supplier', p.names.supplier);
      const imported = await supplier.call('POST', '/api/org/supplier-import/submit', {
        org: supplierOrg,
        body: { requestId: randomUUID(), rows: PRODUCTS.map((x, i) => ({ name: x.name, barcode: reviewGtin(p.gtinBase + i), supplierCode: `${p.supplierCode}-${i + 1}`, supplyPriceWon: x.supplyPriceWon })) },
      });
      for (const r of (imported.rows as { productId?: string; outcome: string }[]).filter((x) => x.outcome === 'created' && x.productId)) {
        await setup.call('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
      }
    }
    const subscribe = async (orgId: string) => {
      // O4O Retail(구독제)에서는 업무를 하려면 구독이 있어야 한다: 결제 없이 1년 활성, 자동결제 없음(role-test-seed 와 같다). 다시 실행하면 기간을 늘린다
      if (p.service !== 'o4o-retail') return;
      const end = new Date(Date.now() + 365 * 86_400_000);
      await db
        .insert(subscriptions)
        .values({ orgId, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: end, cancelAtPeriodEnd: true })
        .onConflictDoUpdate({ target: subscriptions.orgId, set: { status: 'active', currentPeriodEnd: end, cancelAtPeriodEnd: true, updatedAt: new Date() } });
    };
    if (store) await subscribe(store);
    if (!store) {
      store = await org(owner, 'store', p.names.store);
      await subscribe(store);
      const ids = await demoProductIds(p, db);
      for (const x of PRODUCTS) {
        const productId = ids.get(x.name);
        if (!productId) throw new Error(`${p.label} 시험 상품을 찾지 못했습니다: ${x.name}`);
        await owner.call('POST', '/api/org/listings', { org: store, body: { productId, priceWon: x.priceWon } });
        listings++;
      }
      // 홈페이지(문의를 받으려면 켜져 있어야 한다). 시험·심사용 매장이라 실제 회원의 매장 찾기·공개 색인에는 나오지 않는다
      await owner.call('POST', '/api/org/site', { org: store, body: { slug, title: `${p.names.store} 홈페이지`, intro: `${p.label} 심사용 가상 매장입니다. 실제 판매·배송은 하지 않습니다.`, enabled: true } });
      const templates = (await owner.call('GET', '/api/org/site/templates', { org: store })) as { items: { id: string; doc: unknown }[] };
      const basic = templates.items.find((x) => x.id === 'basic');
      if (!basic) throw new Error('홈페이지 기본 틀이 없습니다.');
      const draft = await owner.call('POST', '/api/org/site/draft', { org: store, body: basic.doc });
      await owner.call('POST', '/api/org/site/publish', { org: store, body: { confirmed: true, expectedVersion: draft.version } });
      const order = (memo: string, items: { productId: string; quantity: number }[]) =>
        owner.call('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supplierOrg, memo, items } });
      const pid = [...ids.values()];
      const sent = await order(`${p.prefix} 보낸 발주`, [{ productId: pid[0]!, quantity: 10 }, { productId: pid[1]!, quantity: 24 }]);
      await owner.call('POST', `/api/org/orders/${sent.id}/submit`, { org: store, body: {} });
      await order(`${p.prefix} 보내지 않은 발주 초안`, [{ productId: pid[3]!, quantity: 12 }]);
      await owner.call('POST', '/api/org/contents', {
        org: store,
        body: { requestId: randomUUID(), title: `${p.prefix} 이번 주 매장 소식`, summary: `${p.label} 심사용 소식 초안입니다.`, body: '<p>보리차를 새로 들였습니다.</p>', productIds: [] },
      });
      const scope = await resolveOrgScope(db, { userId: owner.userId } as never, store, 'messages.write');
      for (const m of messagesOf(p)) {
        const visitDate = m.visitInDays === undefined ? undefined : kstToday(new Date(Date.now() + m.visitInDays * 86400_000));
        const id = await seedCustomerMessage(p, db, store, consumer.userId, { body: m.body, kind: m.kind, items: m.items, visitDate });
        if (m.confirm) await setVisitReservation(db, scope, id, { action: 'confirm', message: m.confirm });
        if (m.reply) await replyStoreMessage(db, scope, id, { reply: m.reply });
        if (m.close) await closeStoreMessage(db, scope, id);
        messages++;
      }
    }
  } finally {
    await db.delete(platformAdmins).where(inArray(platformAdmins.userId, [setup.userId]));
  }
  const acc = (s: Session & { created: boolean }) => ({ userId: s.userId, created: s.created });
  return { accounts: { owner: acc(owner), consumer: acc(consumer) }, orgs: { store: store!, supplier: supplierOrg!, created }, slug, listings, messages };
}

/** 이 시드가 만드는 계정 이름(다시 쓰기·정리 대상을 가르는 값) */
export const MUSE_ACCOUNT_NAMES = MUSE_REVIEW.accountNames;

/**
 * 이 시드가 이 프로필로 만든 계정인가: 시험용 계정 표시 + 프로필이 붙인 이름 + 이 프로필 사업체 밖의 활성 구성원 아님.
 * 실제 회원(시험용 표시 없음)과 다른 심사 계정(이름·사업체가 다름)은 걸러진다.
 */
export async function isReviewDemoAccount(p: ReviewDemoProfile, db: Db, userId: string, role?: keyof ReviewDemoAccounts) {
  const u = await db.query.user.findFirst({ where: eq(user.id, userId), columns: { sandbox: true, name: true, withdrawnAt: true } });
  if (!u?.sandbox || u.withdrawnAt) return false;
  const names: string[] = role ? [p.accountNames[role]] : Object.values(p.accountNames);
  if (!names.includes(u.name)) return false;
  const [other] = (
    await db.execute<{ n: number }>(
      sql`select count(*)::int as n from memberships m join organizations o on o.id = m.org_id where m.user_id = ${userId} and m.status = 'active' and (left(o.name, ${p.prefix.length}) <> ${p.prefix} or not o.sandbox)`,
    )
  ).rows;
  return Number(other?.n ?? 0) === 0;
}
export const isMuseAccount = (db: Db, userId: string, role?: keyof ReviewDemoAccounts) => isReviewDemoAccount(MUSE_REVIEW, db, userId, role);

/**
 * 시드 전용: 소비자 본인 문의를 이 프로필의 시험·심사용 매장에 직접 기록한다.
 * 이 첫 문의가 그 소비자의 '지정 매장'이 된다. 그 뒤로는 운영의 문의 보내기(sendStoreMessage)로 이 매장에만 새 문의·이어 쓰기를 할 수 있다.
 */
async function seedCustomerMessage(
  p: ReviewDemoProfile,
  db: Db,
  storeOrgId: string,
  userId: string,
  m: { body?: string; kind?: 'visit_purchase'; items?: { name: string; quantity: number }[]; visitDate?: string },
) {
  const [org] = await db.select({ sandbox: organizations.sandbox, name: organizations.name }).from(organizations).where(eq(organizations.id, storeOrgId));
  if (!org?.sandbox || !org.name.startsWith(p.prefix)) throw new Error(`${p.label} 시험·심사용 매장에만 기록합니다.`);
  const kind = m.kind ?? 'question';
  const body = m.body ?? `방문 구매 예약: ${m.items!.map((i) => `${i.name} ${i.quantity}개`).join(', ')}`;
  const now = new Date();
  return db.transaction(async (tx) => {
    const visit = kind === 'visit_purchase' ? { items: m.items!, visitDate: m.visitDate!, reservation: 'requested' as const } : {};
    const [row] = await tx.insert(storeMessages).values({ orgId: storeOrgId, userId, body, kind, productName: null, lastAt: now, ...visit }).returning({ id: storeMessages.id });
    await tx.insert(storeMessageEntries).values({ messageId: row!.id, author: 'customer', authorUserId: userId, body, createdAt: now });
    return row!.id;
  });
}

/** 이 프로필 시범 공급자의 공급 상품: 상품 이름 → 상품 ID */
async function demoProductIds(p: ReviewDemoProfile, db: Db) {
  const rows = await db.execute<{ id: string; name: string }>(
    sql`select p.id, p.name from products p join supplier_offers o on o.product_id = p.id join organizations s on s.id = o.supplier_org_id where s.name = ${p.names.supplier} and s.sandbox`,
  );
  return new Map(rows.rows.map((r) => [r.name, r.id]));
}

async function demoOrgs(p: ReviewDemoProfile, db: Db) {
  return (
    await db.execute<{ id: string; kind: string; sandbox: boolean }>(
      sql`select id, kind::text, sandbox from organizations where left(name, ${p.prefix.length}) = ${p.prefix} order by created_at, id`,
    )
  ).rows;
}

export const checkMuseReview = (db: Db, accounts?: Partial<ReviewDemoAccounts>) => checkReviewDemo(MUSE_REVIEW, db, accounts);

/** 남은 이 프로필 자료(읽기 전용). 사업체·딸린 행 수와 계정 수만 */
export async function checkReviewDemo(p: ReviewDemoProfile, db: Db, accounts?: Partial<ReviewDemoAccounts>) {
  const orgs = await demoOrgs(p, db);
  const plan = await planSandboxOrgs(db, orgs.map((o) => o.id));
  const users = await demoUsers(p, db, accounts);
  return { orgs: orgs.length, notSandbox: orgs.filter((o) => !o.sandbox).length, rows: plan.rows, products: plan.products, users: users.ids.length, keptUsers: users.kept.length, blocks: plan.blocks };
}

/** 정리 대상 계정: 이 프로필 내부 계정(<접두>…@심사 내부 도메인) + 이름을 준 계정 중 이 시드가 이 프로필로 만든 계정만 */
async function demoUsers(p: ReviewDemoProfile, db: Db, accounts?: Partial<ReviewDemoAccounts>) {
  const INTERNAL_LOCAL_PREFIX = p.internalPrefix;
  const domain = `@${REVIEW_INTERNAL_DOMAIN}`;
  const internal = (
    await db.execute<{ id: string }>(sql`
      select id from auth_user where withdrawn_at is null and sandbox
        and left(email, ${INTERNAL_LOCAL_PREFIX.length}) = ${INTERNAL_LOCAL_PREFIX} and right(email, ${domain.length}) = ${domain}`)
  ).rows.map((r) => r.id);
  const named: string[] = [];
  const kept: string[] = [];
  for (const role of ['owner', 'consumer'] as const) {
    const email = accounts?.[role]?.trim().toLowerCase();
    if (!email) continue;
    const row = await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true } });
    if (!row) continue;
    if (await isReviewDemoAccount(p, db, row.id, role)) named.push(row.id);
    else kept.push(row.id);
  }
  return { ids: [...new Set([...internal, ...named])], kept };
}

export const cleanupMuseReview = (db: Db, opts: { accounts?: Partial<ReviewDemoAccounts>; apply?: boolean } = {}) => cleanupReviewDemo(MUSE_REVIEW, db, opts);

/** 이 프로필 자료 정리: [<이름> 심사] 사업체와 그 자료를 지우고 이 프로필 계정을 탈퇴 처리한다. apply 가 없으면 미리 보기 */
export async function cleanupReviewDemo(p: ReviewDemoProfile, db: Db, opts: { accounts?: Partial<ReviewDemoAccounts>; apply?: boolean } = {}) {
  const report = await checkReviewDemo(p, db, opts.accounts);
  if (!opts.apply) return { mode: 'preview' as const, ...report };
  if (report.notSandbox) throw new Error(`${p.prefix} 이름인데 시험·심사용이 아닌 사업체가 있습니다. 손으로 확인하세요.`);
  if (report.blocks.length) throw new Error(`지울 수 없는 사정이 있습니다:\n${report.blocks.map((b) => `- ${b.message}`).join('\n')}`);
  const ids = (await demoOrgs(p, db)).map((o) => o.id);
  if (ids.length) await db.transaction((tx) => deleteSandboxOrgs(tx, ids));
  const users = (await demoUsers(p, db, opts.accounts)).ids;
  for (const id of users) await withdrawAccount(db, id, { reason: `${p.label} 심사 환경 정리`, processedBy: `${p.script}-cleanup`, actorUserId: id });
  return { mode: 'applied' as const, ...report, withdrawn: users.length };
}

function argValue(args: string[], name: string) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

/** 명령줄의 --service 와 APP_SERVICE 가 둘 다 프로필 서비스와 같은지. 다르면 멈출 까닭을 돌려준다 */
export function cliServiceError(p: ReviewDemoProfile, service: string | undefined, appService: string) {
  if (service === p.service && appService === p.service) return null;
  return `${p.prefix} 자료는 ${p.service} 서비스 DB 에서만 다룹니다: --service ${p.service} 를 적고 APP_SERVICE=${p.service} 에서 실행하세요(지금 --service=${service ?? '없음'}, APP_SERVICE=${appService}).`;
}

/**
 * 명령줄 실행. --service 는 꼭 적어야 하고 APP_SERVICE·프로필 서비스와 같아야 한다(다른 서비스 DB 에 잘못 실행하지 않게).
 * 출력은 ID·건수뿐이다(이메일·비밀번호 없음).
 */
export async function runReviewDemoCli(p: ReviewDemoProfile, args: string[]) {
  const accounts = { owner: argValue(args, '--owner'), consumer: argValue(args, '--consumer') };
  const { loadEnv } = await import('../env.js');
  const env = loadEnv({ ...process.env, SPACES_ENABLED: 'false', RATE_LIMITS: 'off' });
  const wrong = cliServiceError(p, argValue(args, '--service'), env.APP_SERVICE);
  if (wrong) throw new Error(wrong);
  const usage = `사용법: ${p.passwordEnv}=... node dist/scripts/${p.script}.js --service ${p.service} --owner <이메일> --consumer <이메일> [--apply] | --check | --cleanup [--apply]`;
  const { createDb } = await import('../db/client.js');
  if (args.includes('--check') || args.includes('--cleanup')) {
    const { db, pool } = createDb(env.DATABASE_URL);
    try {
      const out = args.includes('--check') ? await checkReviewDemo(p, db, accounts) : await cleanupReviewDemo(p, db, { accounts, apply: args.includes('--apply') });
      console.log(JSON.stringify(out, null, 2));
    } finally {
      await pool.end();
    }
    return;
  }
  const emailOk = (e?: string) => !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  if (!emailOk(accounts.owner) || !emailOk(accounts.consumer)) {
    console.error(usage);
    process.exit(1);
  }
  if (!args.includes('--apply')) {
    console.log(JSON.stringify({ preview: true, service: p.service, create: { ...p.names, ...REVIEW_DEMO_COUNTS }, note: '--apply 를 붙이면 만듭니다(있는 계정·사업체는 그대로 씁니다)' }, null, 2));
    return;
  }
  const password = process.env[p.passwordEnv]?.trim();
  if (!password) throw new Error(`${p.passwordEnv} 가 없습니다.`);
  const { buildApp } = await import('../app.js');
  const { siteInfo } = await import('../http/spaces.js');
  const built = await buildApp(env, { logger: false, mailer: null, kakao: null, gemini: null, voice: null, files: null });
  try {
    await built.app.ready();
    const result = await seedReviewDemo(p, built.app, built.db, { accounts: accounts as ReviewDemoAccounts, password, origin: siteInfo(env).apex });
    // 계정 ID·사업체 ID·건수만(이메일·비밀번호 없음)
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await built.app.close();
  }
}

if (process.argv[1]?.match(/muse-seed\.(js|ts)$/)) {
  runReviewDemoCli(MUSE_REVIEW, process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
