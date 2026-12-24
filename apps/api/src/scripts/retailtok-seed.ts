import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client.js';
import { account, memberships, organizations, platformAdmins, user } from '../db/schema/index.js';
import { kstToday } from '../time.js';
import { closeStoreMessage, replyStoreMessage, sendStoreMessage, setVisitReservation } from '../modules/store-messages.js';
import { resolveOrgScope } from '../http/context.js';
import { accountSession, REVIEW_INTERNAL_DOMAIN, reviewGtin, type Session } from './review-seed.js';

/*
 * PlayMCP 심사용 시범 매장 (retailtok 서비스 전용, 대표자 지시 2026-12-15).
 * - retailtok DB 에만 만든다(APP_SERVICE=retailtok 이 아니면 멈춤). 구독제 SaaS 운영 자료와 섞이지 않는다.
 * - 공개 조회(find_stores 등)에 나와야 하므로 시험·심사용(sandbox) 표시를 하지 않는다. 대신 이름에 '시범'을 드러낸다.
 * - 만드는 것: 시범 매장(홈페이지 게시, 상품 블록 포함)·진열 상품 8개(판매가)·시범 공급자와 공급 상품·보낸 발주 1건·발주 초안 1건·
 *   소식 초안 1건, 표준 시연 글 4건(상품 설명·블로그·홍보 예시·AI 이용 안내, 홈페이지 게시)과 체험 안내 소개, 경영자 계정(이메일+비밀번호 로그인), 소비자 계정(사업체 없음)과 그 문의 3건(답변 1건).
 * - 공급자 계정은 로그인하지 않는 내부 계정이다. 승인·검수는 임시 운영 보조 계정으로 하고 끝에 권한을 회수한다.
 * - 다시 실행해도 계정·사업체·자료를 새로 만들지 않는다(있는 것을 쓴다). 이미 있던 계정은 받은 비밀번호가 맞아야 쓴다.
 * - 비밀번호는 환경변수(RETAILTOK_SEED_PASSWORD, Secret Manager)로만 받고 출력하지 않는다.
 * 상품 이름·가격은 시범용 일반 상품이다(브랜드·실존 인물 없음). 대표자가 정한 값이 있으면 DEMO_PRODUCTS 를 바꾼다.
 */

export const DEMO_NAMES = { store: 'retailtok 시범매장', supplier: 'retailtok 시범 공급자', slug: 'retailtok-demo' } as const;
/** 2026-12-18 전 이름. 남아 있으면 새 이름으로 바꿔 그대로 쓴다(대표자 결정: 자료는 그대로, 이름만 retailtok) */
export const LEGACY_DEMO_NAMES = { store: 'O4O 시범매장', supplier: 'O4O 시범 공급자', slug: 'o4o-demo' } as const;

/**
 * 옛 이름(O4O 시범매장·O4O 시범 공급자·o4o-demo)의 시범 자료를 새 이름으로 바꾼다. 사업체·계정·자료는 그대로다.
 * 새 이름이 이미 있으면 바꾸지 않고 알린다. 결과는 바꿀(바꾼) 건수만.
 */
export async function renameLegacyDemo(db: Db, apply: boolean) {
  const rows = (
    await db.execute<{ id: string; name: string }>(
      sql`select id, name from organizations where not sandbox and ((kind = 'store' and name = ${LEGACY_DEMO_NAMES.store}) or (kind = 'supplier' and name = ${LEGACY_DEMO_NAMES.supplier}))`,
    )
  ).rows;
  const legacy = rows;
  // 운영에는 한 벌만 있다. 새 이름이 이미 있으면 알리기만 한다(사업체 이름은 겹쳐도 되지만 홈페이지 주소는 하나여야 한다)
  const conflicts: string[] = [];
  const [site] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from store_sites where slug = ${LEGACY_DEMO_NAMES.slug}`)).rows;
  const [slugTaken] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from store_sites where slug = ${DEMO_NAMES.slug}`)).rows;
  const plan = { orgs: legacy.length, site: Number(site?.n ?? 0), conflicts: [...conflicts, ...(Number(slugTaken?.n ?? 0) && Number(site?.n ?? 0) ? ['slug'] : [])] };
  if (!apply || plan.conflicts.length) return { ...plan, renamed: false };
  await db.transaction(async (tx) => {
    for (const kind of ['store', 'supplier'] as const) {
      await tx.update(organizations).set({ name: DEMO_NAMES[kind] }).where(and(eq(organizations.kind, kind), eq(organizations.name, LEGACY_DEMO_NAMES[kind]), eq(organizations.sandbox, false)));
    }
    await tx.execute(
      sql`update store_sites set slug = ${DEMO_NAMES.slug}, title = replace(title, ${LEGACY_DEMO_NAMES.store}, ${DEMO_NAMES.store}), updated_at = now() where slug = ${LEGACY_DEMO_NAMES.slug}`,
    );
  });
  return { ...plan, renamed: plan.orgs + plan.site > 0 };
}

/** 체험 표시(홈페이지 소개): 실제 판매가 없고, 문의 체험에 실제 개인정보를 적지 않게 안내한다 */
export const DEMO_INTRO = '체험용 시범 매장입니다. 실제 판매·배송·결제는 하지 않습니다. 문의를 체험할 때 실제 이름·연락처·주소·주문 정보는 적지 마세요.';

/**
 * 표준 시연 글(o4o-management #36 12/24 2번): 상품 설명·블로그·홍보 예시·AI 이용 안내. 모두 홈페이지 '매장 소식'에 게시한다.
 * 제목으로 찾아 이미 있으면 다시 만들지 않는다. 연결 상품은 DEMO_PRODUCTS 이름으로 고른다.
 */
export const DEMO_SHOWCASE: { title: string; summary: string; body: string; products: string[] }[] = [
  {
    title: '[체험] 상품 설명 예시: 보리차 1L·볶은 옥수수차',
    summary: '매장이 상품을 소개하는 글의 예시입니다.',
    body: '<h2>보리차 1L</h2><p>볶은 보리로 우린 차입니다. 차게 두었다가 바로 마시기 좋습니다.</p><h2>볶은 옥수수차 20티백</h2><p>티백 하나를 물 1L 에 넣고 5분쯤 우리면 됩니다.</p><p><small>체험용 예시 글입니다. 가격·재고는 실제와 다를 수 있습니다.</small></p>',
    products: ['보리차 1L', '볶은 옥수수차 20티백'],
  },
  {
    title: '[체험] 블로그 예시: 집에서 누룽지 끓이는 법',
    summary: '매장이 쓰는 생활 정보 글(블로그)의 예시입니다.',
    body: '<p>누룽지 한 줌에 물 세 컵을 붓고 끓기 시작하면 약한 불에서 5분 더 끓입니다.</p><ul><li>보리차로 끓이면 구수함이 더해집니다.</li><li>남은 누룽지는 밀봉해 서늘한 곳에 둡니다.</li></ul><p><small>체험용 예시 글입니다.</small></p>',
    products: ['국산 현미 누룽지 200g'],
  },
  {
    title: '[체험] 홍보 예시: 이번 주 추천 생활용품',
    summary: '행사·추천 상품을 알리는 홍보 글의 예시입니다.',
    body: '<p>이번 주는 주방 수세미 3입과 종이컵 50개입을 추천합니다.</p><p>매장에 오시기 전에 재고를 문의해 주세요.</p><p><small>체험용 예시 글입니다. 실제 행사가 아닙니다.</small></p>',
    products: ['주방 수세미 3입', '종이컵 50개입'],
  },
  {
    title: '[체험] AI 로 이 매장을 이용해 보세요',
    summary: '외부 AI 에서 매장 찾기·상품 보기·문의를 해 보는 방법입니다.',
    body: '<p>외부 AI 에 이 서비스를 연결하면 대화로 매장을 찾고 상품을 보고 문의할 수 있습니다. 연결할 수 있는 AI 와 방법은 서비스 홈의 \'AI 연결\' 안내를 보세요.</p><ol><li>"시범매장 찾아 줘" — 매장 찾기</li><li>"이 매장에 보리차 있어?" — 홈페이지에 올린 상품 보기(재고는 매장에 문의)</li><li>"보리차 있는지 매장에 물어봐 줘" — 문의 보내기(보내기 전에 내용을 확인합니다)</li><li>"내 문의에 답이 왔어?" — 내 문의와 답변 다시 보기</li></ol><p><strong>체험 매장입니다.</strong> 실제 이름·연락처·주소·주문 정보는 적지 마세요. 실제 판매·배송·결제는 하지 않습니다.</p>',
    products: [],
  },
];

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
  /** 이번 실행에서 새로 게시한 시연 글 수, 체험 안내로 소개를 바꿨는지 */
  showcase: { posts: number; intro: boolean };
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

  // 옛 이름으로 만든 시범 자료가 있으면 새 이름으로 바꿔 그대로 쓴다(새로 만들지 않게)
  const renamed = await renameLegacyDemo(db, true);
  if (renamed.conflicts.length) throw new Error(`옛 이름과 새 이름의 시범 자료가 함께 있습니다(${renamed.conflicts.join(', ')}). 하나만 남긴 뒤 다시 실행하세요.`);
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
  let showcase = { posts: 0, intro: false };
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
      await owner.call('POST', '/api/org/site', { org: store, body: { slug, title: `${DEMO_NAMES.store} 홈페이지`, intro: DEMO_INTRO, enabled: true } });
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
    showcase = await seedShowcase(db, owner, store!, slug);
  } finally {
    await db.delete(platformAdmins).where(inArray(platformAdmins.userId, [setup.userId]));
  }
  const acc = (s: Session & { created: boolean }) => ({ userId: s.userId, created: s.created });
  return { accounts: { owner: acc(owner), consumer: acc(consumer) }, orgs: { store: store!, supplier: supplierOrg!, created }, slug, listings, messages, showcase };
}

/**
 * 표준 시연 화면(#36): 홈페이지 소개를 체험 안내로 맞추고, 시연 글(DEMO_SHOWCASE)을 게시해 홈페이지 '매장 소식'에 올린다.
 * 기존 화면 업무(API)만 쓴다. 이미 있는 글(같은 제목)·같은 소개는 그대로 둔다. 문의는 시범 소비자 계정의 자료(DEMO_MESSAGES)만 쓴다.
 */
async function seedShowcase(db: Db, owner: Session, store: string, slug: string) {
  const site = (await db.execute<{ title: string; intro: string }>(sql`select title, intro from store_sites where org_id = ${store}`)).rows[0];
  let intro = false;
  if (site && site.intro !== DEMO_INTRO) {
    await owner.call('POST', '/api/org/site', { org: store, body: { slug, title: site.title, intro: DEMO_INTRO, enabled: true } });
    intro = true;
  }
  const have = new Set(((await owner.call('GET', '/api/org/contents', { org: store })) as { items: { title: string }[] }).items.map((x) => x.title));
  const ids = await demoProductIds(db);
  let posts = 0;
  for (const post of DEMO_SHOWCASE.filter((x) => !have.has(x.title))) {
    const productIds = post.products.map((n) => ids.get(n)).filter((x): x is string => Boolean(x));
    const saved = await owner.call('POST', '/api/org/contents', { org: store, body: { requestId: randomUUID(), title: post.title, summary: post.summary, body: post.body, productIds } });
    await owner.call('POST', `/api/org/contents/${saved.id}/status`, { org: store, body: { expectedVersion: saved.version, status: 'ready' } });
    await owner.call('POST', `/api/org/contents/${saved.id}/homepage`, { org: store, body: { onHomepage: true } });
    posts++;
  }
  return { posts, intro };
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

function argValue(args: string[], name: string) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const accounts = { owner: argValue(args, '--owner'), consumer: argValue(args, '--consumer') };
  const emailOk = (e?: string) => !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  if (!args.includes('--rename') && (!emailOk(accounts.owner) || !emailOk(accounts.consumer))) {
    console.error('사용법: RETAILTOK_SEED_PASSWORD=... node dist/scripts/retailtok-seed.js --owner <이메일> --consumer <이메일> [--fix-passwords | --rename] [--apply]');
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
  if (args.includes('--rename')) {
    const { createDb } = await import('../db/client.js');
    const { db, pool } = createDb(env.DATABASE_URL);
    try {
      const result = await renameLegacyDemo(db, args.includes('--apply'));
      console.log(JSON.stringify(args.includes('--apply') ? result : { ...result, note: '--apply 를 붙이면 이름·홈페이지 주소만 바꿉니다' }, null, 2));
      if (result.conflicts.length) process.exitCode = 2;
    } finally {
      await pool.end();
    }
    return;
  }
  if (!args.includes('--apply')) {
    console.log(JSON.stringify({ preview: true, create: { ...DEMO_NAMES, products: DEMO_PRODUCTS.length, messages: DEMO_MESSAGES.length, showcasePosts: DEMO_SHOWCASE.length }, note: '--apply 를 붙이면 만듭니다(있는 계정·사업체는 그대로 씁니다)' }, null, 2));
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
    const result = await seedRetailtokDemo(built.app, built.db, { accounts: accounts as DemoAccounts, password, origin: siteInfo(env).apex });
    // 계정 ID·사업체 ID·건수만 출력한다(이메일·비밀번호 없음)
    console.log(JSON.stringify(result, null, 2));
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
