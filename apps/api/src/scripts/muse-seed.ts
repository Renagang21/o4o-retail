import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { withdrawAccount } from '../account.js';
import type { Db } from '../db/client.js';
import { memberships, organizations, platformAdmins, storeMessageEntries, storeMessages, user } from '../db/schema/index.js';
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
 *   본인 문의는 이 시드가 직접 기록한다(seedCustomerMessage). 운영의 문의 보내기 경로는 시험·심사용 매장을 받지 않으며 그대로 둔다.
 *   그래서 send_store_message 로 Muse 매장에 실제로 보내는 것은 확인하지 않는다(매장 쪽 답변·예약 확인·닫기는 운영 업무 함수를 쓴다).
 * - 계정: 새 이메일로 이 시드가 만든 Muse 계정만 쓴다. 실제 회원·다른 심사 계정은 쓰지 않고 정리하지도 않는다(isMuseAccount).
 * - 공급자는 로그인하지 않는 내부 계정. 승인·검수는 임시 운영 보조 계정으로 하고 끝에 권한을 회수한다.
 * - 매장 자료: 진열 상품 4(판매가), 홈페이지(시험 매장이라 공개 목록에는 안 나옴), 보낸 발주 1·초안 1, 소식 초안 1, 고객 문의 3.
 * - PC 는 연결하지 않는다(실제 PC 없음). get_pc_connection 은 지정 PC 없음과 연결 안내를 돌려준다.
 * - 다시 실행해도 늘지 않는다(경영자가 가진 [Muse 심사] 시범매장이 있으면 그대로 쓴다). 이미 있던 계정은 받은 비밀번호가 맞아야 쓴다.
 * - 비밀번호는 환경변수 MUSE_SEED_PASSWORD 로만 받고, 출력은 계정·사업체 ID와 건수뿐이다(이메일·비밀번호·토큰 없음).
 *
 * 사용법(로컬 격리 DB 또는, 대표자 승인 뒤 병합·배포 세션이 retailtok DB 백업 뒤 실행):
 *   MUSE_SEED_PASSWORD=... node dist/scripts/muse-seed.js --owner <이메일> --consumer <이메일> [--apply]
 *   node dist/scripts/muse-seed.js --check            (남아 있는 Muse 자료 수만, 읽기 전용)
 *   node dist/scripts/muse-seed.js --cleanup --owner <이메일> --consumer <이메일> [--apply]
 *     [Muse 심사] 사업체와 그 자료를 지우고 두 계정과 내부 계정을 탈퇴 처리(익명화)한다. 다른 심사 자료는 건드리지 않는다.
 */

export const MUSE_PREFIX = '[Muse 심사]';
export const MUSE_NAMES = { store: `${MUSE_PREFIX} 시범매장`, supplier: `${MUSE_PREFIX} 시범 공급자`, slug: 'muse-review' } as const;
/** Muse 내부 계정: muse-xxxxxxxx@<심사 내부 도메인> (OpenAI 심사 정리 대상인 review-… 와 겹치지 않는다) */
const INTERNAL_LOCAL_PREFIX = 'muse-';

export const MUSE_PRODUCTS = [
  { name: `${MUSE_PREFIX} 현미 누룽지 200g`, supplyPriceWon: 2800, priceWon: 4500 },
  { name: `${MUSE_PREFIX} 보리차 1L`, supplyPriceWon: 900, priceWon: 1500 },
  { name: `${MUSE_PREFIX} 대나무 칫솔 2입`, supplyPriceWon: 1900, priceWon: 3200 },
  { name: `${MUSE_PREFIX} 건전지 AA 4입`, supplyPriceWon: 2600, priceWon: 4200 },
] as const;

/** 소비자 본인 문의: 답하고 닫은 문의, 답할 차례인 문의, 매장이 확인한 방문 구매 예약 */
const MUSE_MESSAGES: { body?: string; kind?: 'visit_purchase'; items?: { name: string; quantity: number }[]; visitInDays?: number; confirm?: string; reply?: string; close?: boolean }[] = [
  { body: '[Muse 심사] 보리차 1L 매장에 있나요?', reply: '[Muse 심사] 네, 진열대에 있습니다.', close: true },
  { body: '[Muse 심사] 주말에도 문을 여나요?' },
  { kind: 'visit_purchase', items: [{ name: MUSE_PRODUCTS[1].name, quantity: 2 }], visitInDays: 3, confirm: '[Muse 심사] 준비해 두겠습니다.' },
];

export const MUSE_COUNTS = { listings: MUSE_PRODUCTS.length, orders: 2, submittedOrders: 1, draftOrders: 1, contentDrafts: 1, messages: MUSE_MESSAGES.length, openMessages: 1 } as const;

export interface MuseAccounts {
  owner: string;
  consumer: string;
}

export interface MuseSeedResult {
  accounts: Record<keyof MuseAccounts, { userId: string; created: boolean }>;
  orgs: { store: string; supplier: string; created: boolean };
  slug: string;
  listings: number;
  messages: number;
}

export async function seedMuseReview(
  app: FastifyInstance,
  db: Db,
  opts: { accounts: MuseAccounts; password: string; origin: string; /** 시험에서만 바꾼다 */ slug?: string },
): Promise<MuseSeedResult> {
  const slug = opts.slug ?? MUSE_NAMES.slug;
  if (opts.password.length < 16) throw new Error('MUSE_SEED_PASSWORD 는 16자 이상이어야 합니다.');
  const emails = [opts.accounts.owner, opts.accounts.consumer].map((e) => e.trim().toLowerCase());
  if (emails[0] === emails[1]) throw new Error('경영자와 소비자 이메일은 달라야 합니다.');
  await assertSandboxSupported(db);
  // 이미 있는 이메일은 이 시드가 만든 Muse 계정일 때만 다시 쓴다(실제 회원·다른 심사 계정은 쓰지 않는다)
  for (const [i, email] of emails.entries()) {
    const row = await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true } });
    if (row && !(await isMuseAccount(db, row.id, i === 0 ? 'owner' : 'consumer'))) {
      throw new Error('이 이메일은 이미 다른 계정(실제 회원 또는 다른 심사 계정)이 씁니다. Muse 전용 새 이메일을 쓰세요.');
    }
  }

  const host = new URL(opts.origin).host;
  const login = (email: string, password: string, name: string) => accountSession(app, db, { email, password, name, origin: opts.origin, host, sandbox: true });
  const owner = await login(opts.accounts.owner, opts.password, MUSE_ACCOUNT_NAMES.owner);
  const consumer = await login(opts.accounts.consumer, opts.password, MUSE_ACCOUNT_NAMES.consumer);

  const owned = async (kind: 'store' | 'supplier', name: string, userId?: string) => {
    const [row] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .innerJoin(memberships, eq(memberships.orgId, organizations.id))
      .where(and(eq(memberships.role, 'owner'), userId ? eq(memberships.userId, userId) : undefined, eq(organizations.kind, kind), eq(organizations.name, name), eq(organizations.sandbox, true)))
      .limit(1);
    return row?.id;
  };
  let store = await owned('store', MUSE_NAMES.store, owner.userId);
  let supplierOrg = await owned('supplier', MUSE_NAMES.supplier);
  const created = !store;

  const internal = () => login(`${INTERNAL_LOCAL_PREFIX}${randomUUID().slice(0, 8)}@${REVIEW_INTERNAL_DOMAIN}`, randomBytes(24).toString('base64url'), 'Muse 심사 준비');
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
      supplierOrg = await org(supplier, 'supplier', MUSE_NAMES.supplier);
      const imported = await supplier.call('POST', '/api/org/supplier-import/submit', {
        org: supplierOrg,
        body: { requestId: randomUUID(), rows: MUSE_PRODUCTS.map((p, i) => ({ name: p.name, barcode: reviewGtin(601 + i), supplierCode: `MUSE-${i + 1}`, supplyPriceWon: p.supplyPriceWon })) },
      });
      for (const r of (imported.rows as { productId?: string; outcome: string }[]).filter((x) => x.outcome === 'created' && x.productId)) {
        await setup.call('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
      }
    }
    if (!store) {
      store = await org(owner, 'store', MUSE_NAMES.store);
      const ids = await museProductIds(db);
      for (const p of MUSE_PRODUCTS) {
        const productId = ids.get(p.name);
        if (!productId) throw new Error(`Muse 시험 상품을 찾지 못했습니다: ${p.name}`);
        await owner.call('POST', '/api/org/listings', { org: store, body: { productId, priceWon: p.priceWon } });
        listings++;
      }
      // 홈페이지(문의를 받으려면 켜져 있어야 한다). 시험·심사용 매장이라 실제 회원의 매장 찾기·공개 색인에는 나오지 않는다
      await owner.call('POST', '/api/org/site', { org: store, body: { slug, title: `${MUSE_NAMES.store} 홈페이지`, intro: 'Muse 심사용 가상 매장입니다. 실제 판매·배송은 하지 않습니다.', enabled: true } });
      const templates = (await owner.call('GET', '/api/org/site/templates', { org: store })) as { items: { id: string; doc: unknown }[] };
      const basic = templates.items.find((x) => x.id === 'basic');
      if (!basic) throw new Error('홈페이지 기본 틀이 없습니다.');
      const draft = await owner.call('POST', '/api/org/site/draft', { org: store, body: basic.doc });
      await owner.call('POST', '/api/org/site/publish', { org: store, body: { confirmed: true, expectedVersion: draft.version } });
      const order = (memo: string, items: { productId: string; quantity: number }[]) =>
        owner.call('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supplierOrg, memo, items } });
      const p = [...ids.values()];
      const sent = await order(`${MUSE_PREFIX} 보낸 발주`, [{ productId: p[0]!, quantity: 10 }, { productId: p[1]!, quantity: 24 }]);
      await owner.call('POST', `/api/org/orders/${sent.id}/submit`, { org: store, body: {} });
      await order(`${MUSE_PREFIX} 보내지 않은 발주 초안`, [{ productId: p[3]!, quantity: 12 }]);
      await owner.call('POST', '/api/org/contents', {
        org: store,
        body: { requestId: randomUUID(), title: `${MUSE_PREFIX} 이번 주 매장 소식`, summary: 'Muse 심사용 소식 초안입니다.', body: '<p>보리차를 새로 들였습니다.</p>', productIds: [] },
      });
      const scope = await resolveOrgScope(db, { userId: owner.userId } as never, store, 'messages.write');
      for (const m of MUSE_MESSAGES) {
        const visitDate = m.visitInDays === undefined ? undefined : kstToday(new Date(Date.now() + m.visitInDays * 86400_000));
        const id = await seedCustomerMessage(db, store, consumer.userId, { body: m.body, kind: m.kind, items: m.items, visitDate });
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
export const MUSE_ACCOUNT_NAMES = { owner: 'Muse 심사 경영자', consumer: 'Muse 심사 소비자' } as const;

/**
 * 이 시드가 만든 Muse 계정인가: 시험용 계정 표시 + 시드가 붙인 이름 + Muse 사업체 밖의 활성 구성원 아님.
 * 실제 회원(시험용 표시 없음)과 다른 심사 계정(이름·사업체가 다름)은 걸러진다.
 */
export async function isMuseAccount(db: Db, userId: string, role?: keyof MuseAccounts) {
  const u = await db.query.user.findFirst({ where: eq(user.id, userId), columns: { sandbox: true, name: true, withdrawnAt: true } });
  if (!u?.sandbox || u.withdrawnAt) return false;
  const names: string[] = role ? [MUSE_ACCOUNT_NAMES[role]] : Object.values(MUSE_ACCOUNT_NAMES);
  if (!names.includes(u.name)) return false;
  const [other] = (
    await db.execute<{ n: number }>(
      sql`select count(*)::int as n from memberships m join organizations o on o.id = m.org_id where m.user_id = ${userId} and m.status = 'active' and (left(o.name, ${MUSE_PREFIX.length}) <> ${MUSE_PREFIX} or not o.sandbox)`,
    )
  ).rows;
  return Number(other?.n ?? 0) === 0;
}

/**
 * 시드 전용: 소비자 본인 문의를 Muse 매장(시험·심사용)에 직접 기록한다.
 * 운영의 문의 보내기(sendStoreMessage)는 시험·심사용 매장을 받지 않으므로 그 경로를 넓히지 않고 여기서만 만든다.
 */
async function seedCustomerMessage(
  db: Db,
  storeOrgId: string,
  userId: string,
  m: { body?: string; kind?: 'visit_purchase'; items?: { name: string; quantity: number }[]; visitDate?: string },
) {
  const [org] = await db.select({ sandbox: organizations.sandbox, name: organizations.name }).from(organizations).where(eq(organizations.id, storeOrgId));
  if (!org?.sandbox || !org.name.startsWith(MUSE_PREFIX)) throw new Error('Muse 시험·심사용 매장에만 기록합니다.');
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

/** Muse 시범 공급자의 공급 상품: 상품 이름 → 상품 ID */
async function museProductIds(db: Db) {
  const rows = await db.execute<{ id: string; name: string }>(
    sql`select p.id, p.name from products p join supplier_offers o on o.product_id = p.id join organizations s on s.id = o.supplier_org_id where s.name = ${MUSE_NAMES.supplier} and s.sandbox`,
  );
  return new Map(rows.rows.map((r) => [r.name, r.id]));
}

async function museOrgs(db: Db) {
  return (
    await db.execute<{ id: string; kind: string; sandbox: boolean }>(
      sql`select id, kind::text, sandbox from organizations where left(name, ${MUSE_PREFIX.length}) = ${MUSE_PREFIX} order by created_at, id`,
    )
  ).rows;
}

/** 남은 Muse 자료(읽기 전용). 사업체·딸린 행 수와 Muse 계정 수만 */
export async function checkMuseReview(db: Db, accounts?: Partial<MuseAccounts>) {
  const orgs = await museOrgs(db);
  const plan = await planSandboxOrgs(db, orgs.map((o) => o.id));
  const users = await museUsers(db, accounts);
  return { orgs: orgs.length, notSandbox: orgs.filter((o) => !o.sandbox).length, rows: plan.rows, products: plan.products, users: users.ids.length, keptUsers: users.kept.length, blocks: plan.blocks };
}

/** 정리 대상 계정: Muse 내부 계정(muse-…@심사 내부 도메인) + 이름을 준 계정 중 이 시드가 만든 Muse 계정만 */
async function museUsers(db: Db, accounts?: Partial<MuseAccounts>) {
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
    if (await isMuseAccount(db, row.id, role)) named.push(row.id);
    else kept.push(row.id);
  }
  return { ids: [...new Set([...internal, ...named])], kept };
}

/** Muse 자료 정리: [Muse 심사] 사업체와 그 자료를 지우고 Muse 계정을 탈퇴 처리한다. apply 가 없으면 미리 보기 */
export async function cleanupMuseReview(db: Db, opts: { accounts?: Partial<MuseAccounts>; apply?: boolean } = {}) {
  const report = await checkMuseReview(db, opts.accounts);
  if (!opts.apply) return { mode: 'preview' as const, ...report };
  if (report.notSandbox) throw new Error('[Muse 심사] 이름인데 시험·심사용이 아닌 사업체가 있습니다. 손으로 확인하세요.');
  if (report.blocks.length) throw new Error(`지울 수 없는 사정이 있습니다:\n${report.blocks.map((b) => `- ${b.message}`).join('\n')}`);
  const ids = (await museOrgs(db)).map((o) => o.id);
  if (ids.length) await db.transaction((tx) => deleteSandboxOrgs(tx, ids));
  const users = (await museUsers(db, opts.accounts)).ids;
  for (const id of users) await withdrawAccount(db, id, { reason: 'Muse 심사 환경 정리', processedBy: 'muse-cleanup', actorUserId: id });
  return { mode: 'applied' as const, ...report, withdrawn: users.length };
}

function argValue(args: string[], name: string) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const accounts = { owner: argValue(args, '--owner'), consumer: argValue(args, '--consumer') };
  const { loadEnv } = await import('../env.js');
  const env = loadEnv({ ...process.env, SPACES_ENABLED: 'false', RATE_LIMITS: 'off' });
  if (env.APP_SERVICE !== 'retailtok') throw new Error('retailtok 서비스(APP_SERVICE=retailtok)의 DB 에서만 실행합니다.');
  const { createDb } = await import('../db/client.js');
  if (args.includes('--check') || args.includes('--cleanup')) {
    const { db, pool } = createDb(env.DATABASE_URL);
    try {
      const out = args.includes('--check') ? await checkMuseReview(db, accounts) : await cleanupMuseReview(db, { accounts, apply: args.includes('--apply') });
      console.log(JSON.stringify(out, null, 2));
    } finally {
      await pool.end();
    }
    return;
  }
  const emailOk = (e?: string) => !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  if (!emailOk(accounts.owner) || !emailOk(accounts.consumer)) {
    console.error('사용법: MUSE_SEED_PASSWORD=... node dist/scripts/muse-seed.js --owner <이메일> --consumer <이메일> [--apply] | --check | --cleanup [--apply]');
    process.exit(1);
  }
  if (!args.includes('--apply')) {
    console.log(JSON.stringify({ preview: true, create: { ...MUSE_NAMES, ...MUSE_COUNTS }, note: '--apply 를 붙이면 만듭니다(있는 계정·사업체는 그대로 씁니다)' }, null, 2));
    return;
  }
  const password = process.env.MUSE_SEED_PASSWORD?.trim();
  if (!password) throw new Error('MUSE_SEED_PASSWORD 가 없습니다.');
  const { buildApp } = await import('../app.js');
  const { siteInfo } = await import('../http/spaces.js');
  const built = await buildApp(env, { logger: false, mailer: null, kakao: null, gemini: null, voice: null, files: null });
  try {
    await built.app.ready();
    const result = await seedMuseReview(built.app, built.db, { accounts: accounts as MuseAccounts, password, origin: siteInfo(env).apex });
    // 계정 ID·사업체 ID·건수만(이메일·비밀번호 없음)
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await built.app.close();
  }
}

if (process.argv[1]?.match(/muse-seed\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
