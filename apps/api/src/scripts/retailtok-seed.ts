import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client.js';
import { withdrawAccount } from '../account.js';
import { account, memberships, organizations, platformAdmins, user } from '../db/schema/index.js';
import { deleteSandboxOrgs, planSandboxOrgs } from '../purge.js';
import { kstToday } from '../time.js';
import { closeStoreMessage, replyStoreMessage, sendStoreMessage, setVisitReservation } from '../modules/store-messages.js';
import { resolveOrgScope } from '../http/context.js';
import { accountSession, REVIEW_INTERNAL_DOMAIN, reviewGtin, type Session } from './review-seed.js';

/*
 * PlayMCP 심사용 시범 매장 (retailtok 서비스 전용, 대표자 지시 2026-12-15).
 * - retailtok DB 에만 만든다(APP_SERVICE=retailtok 이 아니면 멈춤). 구독제 SaaS 운영 자료와 섞이지 않는다.
 * - 공개 조회(find_stores 등)에 나와야 하므로 시험·심사용(sandbox) 표시를 하지 않는다. 대신 이름에 '시범'을 드러낸다.
 * - 만드는 것: 시범 매장(홈페이지 게시, 상품 블록 포함)·진열 상품 8개(판매가)·시범 공급자와 공급 상품·보낸 발주 1건·발주 초안 1건·
 *   소식 초안 1건, 경영자 계정(이메일+비밀번호 로그인), 소비자 계정(사업체 없음)과 그 문의 3건(답변 1건).
 * - 공급자 계정은 로그인하지 않는 내부 계정이다. 승인·검수는 임시 운영 보조 계정으로 하고 끝에 권한을 회수한다.
 * - 다시 실행해도 계정·사업체·자료를 새로 만들지 않는다(있는 것을 쓴다). 이미 있던 계정은 받은 비밀번호가 맞아야 쓴다.
 * - 비밀번호는 환경변수(RETAILTOK_SEED_PASSWORD, Secret Manager)로만 받고 출력하지 않는다.
 * 상품 이름·가격은 시범용 일반 상품이다(브랜드·실존 인물 없음). 대표자가 정한 값이 있으면 DEMO_PRODUCTS 를 바꾼다.
 */

export const DEMO_NAMES = { store: 'O4O 시범매장', supplier: 'O4O 시범 공급자', slug: 'o4o-demo' } as const;

export const DEMO_PRODUCTS = [
  { name: '국산 현미 누룽지 200g', supplyPriceWon: 2800, priceWon: 4500 },
  { name: '볶은 옥수수차 20티백', supplyPriceWon: 3100, priceWon: 4900 },
  { name: '보리차 1L', supplyPriceWon: 900, priceWon: 1500 },
  { name: '생수 2L', supplyPriceWon: 500, priceWon: 900 },
  { name: '대나무 칫솔 2입', supplyPriceWon: 1900, priceWon: 3200 },
  { name: '주방 수세미 3입', supplyPriceWon: 1200, priceWon: 2000 },
  { name: '종이컵 50개입', supplyPriceWon: 1500, priceWon: 2500 },
  { name: '건전지 AA 4입', supplyPriceWon: 2600, priceWon: 4200 },
] as const;

/** 시범 문의 대화방: 답하고 처리 완료한 문의, 답할 차례인 문의, 답한 뒤 고객이 이어 쓴 상품 구비 요청 */
const DEMO_MESSAGES: { body?: string; kind?: 'stock_request' | 'visit_purchase'; productName?: string; items?: { name: string; quantity: number }[]; visitInDays?: number; confirm?: string; reply?: string; followUp?: string; close?: boolean }[] = [
  { body: '보리차 1L 지금 매장에 있나요?', reply: '네, 진열대에 있습니다. 방문 전 품절될 수 있어요.', close: true },
  { body: '주말에도 문을 여나요?' },
  { kind: 'visit_purchase', items: [{ name: '보리차 1L', quantity: 2 }], visitInDays: 3, confirm: '준비해 두겠습니다. 결제는 매장에서 해 주세요.' },
  { body: '건전지 AAA 도 들여 주실 수 있나요?', kind: 'stock_request', productName: '건전지 AAA', reply: '다음 주에 들여 놓겠습니다.', followUp: '들어오면 두 개 사러 갈게요.' },
];

export interface DemoAccounts {
  owner: string;
  consumer: string;
}

export interface DemoSeedResult {
  accounts: Record<keyof DemoAccounts, { userId: string; created: boolean }>;
  orgs: { store: string; supplier: string; created: boolean };
  slug: string;
  listings: number;
  messages: number;
}

export async function seedRetailtokDemo(
  app: FastifyInstance,
  db: Db,
  opts: { accounts: DemoAccounts; password: string; origin: string; /** 시험에서만 바꾼다 */ slug?: string },
): Promise<DemoSeedResult> {
  const slug = opts.slug ?? DEMO_NAMES.slug;
  if (opts.password.length < 10) throw new Error('RETAILTOK_SEED_PASSWORD 는 10자 이상이어야 합니다.');
  if (opts.accounts.owner.trim().toLowerCase() === opts.accounts.consumer.trim().toLowerCase()) throw new Error('경영자와 소비자 이메일은 달라야 합니다.');
  const host = new URL(opts.origin).host;
  const login = (email: string, password: string, name: string) => accountSession(app, db, { email, password, name, origin: opts.origin, host });
  const owner = await login(opts.accounts.owner, opts.password, '시범매장 경영자');
  const consumer = await login(opts.accounts.consumer, opts.password, '시범 소비자');

  // 매장은 이 경영자가 가진 시범매장, 공급자는 이름으로 찾는다(공급자 계정은 내부 계정이라 매번 다르다)
  const owned = async (kind: 'store' | 'supplier', name: string, userId?: string) => {
    const [row] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .innerJoin(memberships, eq(memberships.orgId, organizations.id))
      .where(and(eq(memberships.role, 'owner'), userId ? eq(memberships.userId, userId) : undefined, eq(organizations.kind, kind), eq(organizations.name, name), eq(organizations.sandbox, false)))
      .limit(1);
    return row?.id;
  };
  let store = await owned('store', DEMO_NAMES.store, owner.userId);
  let supplierOrg = await owned('supplier', DEMO_NAMES.supplier);
  const created = !store;

  const internal = () => login(`review-${randomUUID().slice(0, 8)}@${REVIEW_INTERNAL_DOMAIN}`, randomBytes(24).toString('base64url'), '시범 준비');
  const setup = await internal();
  await db.insert(platformAdmins).values({ userId: setup.userId }).onConflictDoNothing();
  let listings = 0;
  let messages = 0;
  try {
    const org = async (who: Session, kind: 'store' | 'supplier', name: string) => {
      const docs = (await who.call('GET', `/api/public/participation-policies/${kind}`)) as { id: string }[];
      const made = await who.call('POST', '/api/organizations', { body: { kind, name, policyDocumentIds: docs.map((d) => d.id) } });
      await setup.call('POST', `/api/admin/organizations/${made.id}/approve`);
      return made.id as string;
    };
    if (!supplierOrg) {
      const supplier = await internal();
      supplierOrg = await org(supplier, 'supplier', DEMO_NAMES.supplier);
      const imported = await supplier.call('POST', '/api/org/supplier-import/submit', {
        org: supplierOrg,
        body: { requestId: randomUUID(), rows: DEMO_PRODUCTS.map((p, i) => ({ name: p.name, barcode: reviewGtin(501 + i), supplierCode: `DEMO-${i + 1}`, supplyPriceWon: p.supplyPriceWon })) },
      });
      for (const r of (imported.rows as { productId?: string; outcome: string }[]).filter((x) => x.productId)) {
        await setup.call('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
      }
    }
    if (!store) {
      store = await org(owner, 'store', DEMO_NAMES.store);
      // 진열 상품(판매가)
      const ids = await demoProductIds(db);
      for (const p of DEMO_PRODUCTS) {
        const productId = ids.get(p.name);
        if (!productId) throw new Error(`시범 상품을 찾지 못했습니다: ${p.name}`);
        await owner.call('POST', '/api/org/listings', { org: store, body: { productId, priceWon: p.priceWon } });
        listings++;
      }
      // 홈페이지: 기본 틀(상품 블록 포함)로 게시
      await owner.call('POST', '/api/org/site', { org: store, body: { slug, title: `${DEMO_NAMES.store} 홈페이지`, intro: 'AI 대화 매장 서비스를 보여 주는 시범 매장입니다. 실제 판매·배송은 하지 않습니다.', enabled: true } });
      const templates = (await owner.call('GET', '/api/org/site/templates', { org: store })) as { items: { id: string; doc: unknown }[] };
      const basic = templates.items.find((x) => x.id === 'basic');
      if (!basic) throw new Error('홈페이지 기본 틀이 없습니다.');
      const draft = await owner.call('POST', '/api/org/site/draft', { org: store, body: basic.doc });
      await owner.call('POST', '/api/org/site/publish', { org: store, body: { confirmed: true, expectedVersion: draft.version } });
      // 발주: 보낸 것 1건, 초안 1건
      const order = (memo: string, items: { productId: string; quantity: number }[]) =>
        owner.call('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supplierOrg, memo, items } });
      const first = [...ids.values()];
      const sent = await order('[시범] 보낸 발주', [{ productId: first[0]!, quantity: 10 }, { productId: first[2]!, quantity: 24 }]);
      await owner.call('POST', `/api/org/orders/${sent.id}/submit`, { org: store, body: {} });
      await order('[시범] 보내지 않은 발주 초안', [{ productId: first[3]!, quantity: 12 }]);
      // 매장 소식 초안
      await owner.call('POST', '/api/org/contents', {
        org: store,
        body: { requestId: randomUUID(), title: '[시범] 이번 주 매장 소식', summary: '시범 매장 소식 초안입니다.', body: '<p>보리차·생수를 새로 들였습니다.</p>', productIds: [] },
      });
      // 소비자 문의 대화방 4개(구비 요청·이어 쓰기·처리 완료·방문 구매 예약 포함)
      const scope = await resolveOrgScope(db, { userId: owner.userId } as never, store, 'messages.write');
      for (const m of DEMO_MESSAGES) {
        const visitDate = m.visitInDays === undefined ? undefined : kstToday(new Date(Date.now() + m.visitInDays * 86400_000));
        const { id } = await sendStoreMessage(db, consumer.userId, { storeSlug: slug, body: m.body, kind: m.kind, productName: m.productName, items: m.items, visitDate });
        if (m.confirm) await setVisitReservation(db, scope, id, { action: 'confirm', message: m.confirm });
        if (m.reply) await replyStoreMessage(db, scope, id, { reply: m.reply });
        if (m.followUp) await sendStoreMessage(db, consumer.userId, { threadId: id, body: m.followUp });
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

/** 시범 공급자의 공급 상품: 상품 이름 → 상품 ID */
async function demoProductIds(db: Db) {
  // 시범 공급자가 공급하는 상품만(같은 이름의 다른 상품과 섞이지 않게)
  const rows = await db.execute<{ id: string; name: string }>(
    sql`select p.id, p.name from products p join supplier_offers o on o.product_id = p.id join organizations s on s.id = o.supplier_org_id where s.name = ${DEMO_NAMES.supplier} and not s.sandbox`,
  );
  return new Map(rows.rows.map((r) => [r.name, r.id]));
}

/**
 * 시범 계정 두 개의 비밀번호를 앞뒤 공백·줄바꿈을 뺀 값으로 맞춘다(2026-12-17: 비밀값 끝 줄바꿈이 비밀번호에 들어가 로그인이 안 되던 일).
 * 지금 비밀번호가 받은 원래 값(raw, 다듬기 전)과 맞는 계정만 바꾼다. 그래야 이 비밀값으로 만든 시범 계정만 고치고 남의 계정은 건드리지 않는다.
 * 결과는 계정별 상태만(ok: 이미 맞음, fix: 바꿀 것/바꿈, mismatch: 다른 비밀번호라 손대지 않음, missing: 계정·비밀번호 없음). 비밀번호는 내지 않는다.
 */
export async function fixDemoPasswords(db: Db, accounts: DemoAccounts, raw: string, apply: boolean) {
  const password = raw.trim();
  if (password.length < 10) throw new Error('RETAILTOK_SEED_PASSWORD 는 10자 이상이어야 합니다.');
  const out: Record<keyof DemoAccounts, 'ok' | 'fix' | 'mismatch' | 'missing'> = { owner: 'missing', consumer: 'missing' };
  for (const who of ['owner', 'consumer'] as const) {
    const [row] = await db
      .select({ id: account.id, hash: account.password })
      .from(account)
      .innerJoin(user, eq(user.id, account.userId))
      .where(and(eq(user.email, accounts[who].trim().toLowerCase()), eq(account.providerId, 'credential')))
      .limit(1);
    if (!row?.hash) continue;
    if (await verifyPassword({ hash: row.hash, password })) out[who] = 'ok';
    else if (raw !== password && (await verifyPassword({ hash: row.hash, password: raw }))) {
      out[who] = 'fix';
      if (apply) await db.update(account).set({ password: await hashPassword(password), updatedAt: new Date() }).where(eq(account.id, row.id));
    } else out[who] = 'mismatch';
  }
  return { accounts: out, applied: apply };
}

/**
 * 시범 자료 처음부터 다시(--reset, 대표자 결정 2026-12-18: retailtok 심사를 새로 시작).
 * 지우는 것: 이름이 시범매장·시범 공급자인 사업체와 그 자료(발주·상품·문의·홈페이지 등, purge.ts 의 시험 사업체 삭제와 같은 방식).
 * 탈퇴 처리(익명화)하는 계정: 그 사업체 구성원, 내부 '시범 준비' 계정, 받은 이메일(경영자·소비자·--remove).
 *   탈퇴 처리가 로그인·세션·외부 AI 동의·토큰을 지운다. 운영자 계정과 다른 사업체 구성원은 남긴다.
 * OAuth 클라이언트(PlayMCP 등록)는 건드리지 않는다. 출력은 ID·건수만(이메일 없음).
 */
export async function planDemoReset(db: Db, emails: string[]) {
  const orgs = (
    await db.execute<{ id: string; name: string; kind: string }>(
      sql`select id, name, kind::text from organizations where not sandbox and ((kind = 'store' and name = ${DEMO_NAMES.store}) or (kind = 'supplier' and name = ${DEMO_NAMES.supplier})) order by created_at`,
    )
  ).rows;
  const ids = orgs.map((o) => o.id);
  const plan = ids.length ? await planSandboxOrgs(db, ids) : { rows: {}, detached: {}, products: 0, blocks: [] };
  const named = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const candidates = (
    await db.execute<{ id: string }>(sql`
      select u.id from auth_user u where u.withdrawn_at is null and (
        (right(u.email, ${REVIEW_INTERNAL_DOMAIN.length + 1}) = ${`@${REVIEW_INTERNAL_DOMAIN}`} and u.name = '시범 준비')
        ${named.length ? sql`or u.email in (${sql.join(named.map((e) => sql`${e}`), sql`, `)})` : sql``}
        ${ids.length ? sql`or u.id in (select user_id from memberships where org_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}))` : sql``}
      ) order by u.created_at`)
  ).rows;
  const users: string[] = [];
  const kept: { id: string; reason: string }[] = [];
  for (const { id } of candidates) {
    if (await db.query.platformAdmins.findFirst({ where: eq(platformAdmins.userId, id), columns: { userId: true } })) {
      kept.push({ id, reason: '운영자 계정' });
      continue;
    }
    const elsewhere = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from memberships where user_id = ${id} and status = 'active' ${ids.length ? sql`and org_id not in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})` : sql``}`,
    );
    if (Number(elsewhere.rows[0]?.n ?? 0) > 0) kept.push({ id, reason: '시범이 아닌 사업체의 구성원' });
    else users.push(id);
  }
  return { orgs, rows: plan.rows, products: plan.products, users, kept, blocks: plan.blocks };
}

export async function applyDemoReset(db: Db, emails: string[]) {
  const plan = await planDemoReset(db, emails);
  if (plan.blocks.length) throw new Error(`지울 수 없는 사정이 있습니다:\n${plan.blocks.map((b) => `- ${b.message}`).join('\n')}`);
  if (plan.orgs.length) await db.transaction((tx) => deleteSandboxOrgs(tx, plan.orgs.map((o) => o.id)));
  for (const id of plan.users) await withdrawAccount(db, id, { reason: '시범 자료 다시 만들기', processedBy: 'retailtok-seed-reset', actorUserId: id });
  return plan;
}

function argValue(args: string[], name: string) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const accounts = { owner: argValue(args, '--owner'), consumer: argValue(args, '--consumer') };
  const emailOk = (e?: string) => !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  if (!emailOk(accounts.owner) || !emailOk(accounts.consumer)) {
    console.error('사용법: RETAILTOK_SEED_PASSWORD=... node dist/scripts/retailtok-seed.js --owner <이메일> --consumer <이메일> [--fix-passwords | --reset [--remove <이메일> ...]] [--apply]');
    process.exit(1);
  }
  const { loadEnv } = await import('../env.js');
  const env = loadEnv({ ...process.env, SPACES_ENABLED: 'false', RATE_LIMITS: 'off' });
  if (env.APP_SERVICE !== 'retailtok') throw new Error('retailtok 서비스(APP_SERVICE=retailtok)의 DB 에서만 실행합니다.');
  if (args.includes('--fix-passwords')) {
    const raw = process.env.RETAILTOK_SEED_PASSWORD;
    if (!raw) throw new Error('RETAILTOK_SEED_PASSWORD 가 없습니다(Secret Manager 로 넘기세요).');
    const { createDb } = await import('../db/client.js');
    const { db, pool } = createDb(env.DATABASE_URL);
    try {
      const result = await fixDemoPasswords(db, accounts as DemoAccounts, raw, args.includes('--apply'));
      console.log(JSON.stringify(result.applied ? result : { ...result, note: '--apply 를 붙이면 fix 인 계정만 바꿉니다' }, null, 2));
    } finally {
      await pool.end();
    }
    return;
  }
  const reset = args.includes('--reset');
  const removeEmails = args.flatMap((v, i) => (args[i - 1] === '--remove' ? [v] : []));
  if (reset && !args.includes('--apply')) {
    const { createDb } = await import('../db/client.js');
    const { db, pool } = createDb(env.DATABASE_URL);
    try {
      const plan = await planDemoReset(db, [accounts.owner!, accounts.consumer!, ...removeEmails]);
      console.log(JSON.stringify({ preview: true, reset: plan, note: '--apply 를 붙이면 위 사업체를 지우고 계정을 탈퇴 처리한 뒤 시범 자료를 새로 만듭니다' }, null, 2));
      if (plan.blocks.length) process.exitCode = 2;
    } finally {
      await pool.end();
    }
    return;
  }
  if (!args.includes('--apply')) {
    console.log(JSON.stringify({ preview: true, create: { ...DEMO_NAMES, products: DEMO_PRODUCTS.length, messages: DEMO_MESSAGES.length }, note: '--apply 를 붙이면 만듭니다(있는 계정·사업체는 그대로 씁니다)' }, null, 2));
    return;
  }
  // 비밀값을 echo 로 만들면 끝에 줄바꿈이 붙는다. 사람이 입력하는 값과 같도록 다듬어 쓴다
  const password = process.env.RETAILTOK_SEED_PASSWORD?.trim();
  if (!password) throw new Error('RETAILTOK_SEED_PASSWORD 가 없습니다(Secret Manager 로 넘기세요).');
  const { buildApp } = await import('../app.js');
  const { siteInfo } = await import('../http/spaces.js');
  // 메일·카카오·AI·파일 저장은 쓰지 않는다
  const built = await buildApp(env, { logger: false, mailer: null, kakao: null, gemini: null, voice: null, files: null });
  try {
    await built.app.ready();
    const removed = reset ? await applyDemoReset(built.db, [accounts.owner!, accounts.consumer!, ...removeEmails]) : undefined;
    const result = await seedRetailtokDemo(built.app, built.db, { accounts: accounts as DemoAccounts, password, origin: siteInfo(env).apex });
    // 계정 ID·사업체 ID·건수만 출력한다(이메일·비밀번호 없음)
    console.log(JSON.stringify(removed ? { reset: { orgs: removed.orgs.length, users: removed.users.length, kept: removed.kept }, ...result } : result, null, 2));
  } finally {
    await built.app.close();
  }
}

if (process.argv[1]?.match(/retailtok-seed\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
