import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client.js';
import { memberships, organizations, platformAdmins, subscriptions } from '../db/schema/index.js';
import { accountSession, assertSandboxSupported, REVIEW_INTERNAL_DOMAIN, reviewGtin, type Session } from './review-seed.js';

/*
 * 직역 시험 계정(WO-O4O-RETAIL-SIGNUP-AND-ROLE-TEST-ENVIRONMENT-V1).
 * 매장 경영자·공급자·매장 직원·일반 회원 네 계정과 시험 매장·시험 공급자 하나씩을 만든다.
 * - 심사 환경 만들기(review-seed)와 같은 길: 인증을 마친 계정 → 로그인 → 첫 동의, 사업체는 승인 전에 시험·심사용(sandbox)으로 지정.
 * - 네 계정은 시험용 계정(auth_user.sandbox)으로 표시한다: 시험 쪽 목록만 보고, 메일을 받지 않으며, 집계에서 빠진다.
 * - 직원은 초대 메일 없이 같은 매장 구성원으로 넣는다. 결제 없이 매장 구독을 켠다(자동결제 없음).
 * - 다시 실행해도 계정·사업체를 새로 만들지 않는다(있는 것을 쓴다). 이미 있던 계정은 받은 비밀번호가 맞아야 쓴다.
 * - 비밀번호는 환경변수(ROLE_TEST_PASSWORD, Secret Manager)로만 받고 출력하지 않는다.
 */

export const ROLE_NAMES = { store: '[시험] 직역 시험 매장', supplier: '[시험] 직역 시험 공급' } as const;

const ROLE_PRODUCTS = [
  { name: '[시험] 국산 현미 누룽지 200g', supplierCode: 'RT-001', supplyPriceWon: 2800 },
  { name: '[시험] 볶은 옥수수차 20티백', supplierCode: 'RT-002', supplyPriceWon: 3100 },
  { name: '[시험] 대나무 칫솔 2입', supplierCode: 'RT-003', supplyPriceWon: 1900 },
];

export interface RoleAccounts {
  owner: string;
  supplier: string;
  staff: string;
  member: string;
}

export interface RoleSeedResult {
  accounts: Record<keyof RoleAccounts, { userId: string; created: boolean }>;
  orgs: { store: string; supplier: string; created: boolean };
  products: number;
  orders: { submitted: string; draft: string } | null;
}

export async function seedRoleTestEnvironment(
  app: FastifyInstance,
  db: Db,
  opts: { accounts: RoleAccounts; password: string; origin: string },
): Promise<RoleSeedResult> {
  if (opts.password.length < 10) throw new Error('ROLE_TEST_PASSWORD 는 10자 이상이어야 합니다.');
  const emails = Object.values(opts.accounts).map((e) => e.trim().toLowerCase());
  if (new Set(emails).size !== emails.length) throw new Error('네 계정의 이메일은 서로 달라야 합니다.');
  await assertSandboxSupported(db);

  const host = new URL(opts.origin).host;
  const login = (email: string, password: string, name: string, sandbox: boolean) => accountSession(app, db, { email, password, name, origin: opts.origin, host, sandbox });
  const owner = await login(opts.accounts.owner, opts.password, '시험 매장 경영자', true);
  const supplier = await login(opts.accounts.supplier, opts.password, '시험 공급자', true);
  const staff = await login(opts.accounts.staff, opts.password, '시험 매장 직원', true);
  const member = await login(opts.accounts.member, opts.password, '시험 일반 회원', true);

  // 이미 만든 시험 사업체(같은 경영자·같은 이름)를 쓴다
  const existing = async (userId: string, kind: 'store' | 'supplier', name: string) => {
    const [row] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .innerJoin(memberships, eq(memberships.orgId, organizations.id))
      .where(and(eq(memberships.userId, userId), eq(memberships.role, 'owner'), eq(organizations.kind, kind), eq(organizations.name, name), eq(organizations.sandbox, true)))
      .limit(1);
    return row?.id;
  };
  let store = await existing(owner.userId, 'store', ROLE_NAMES.store);
  let supplierOrg = await existing(supplier.userId, 'supplier', ROLE_NAMES.supplier);
  const created = !store || !supplierOrg;

  // 승인·상품 검수만 임시 운영 보조 계정으로 하고 그 권한은 끝에 회수한다
  const setup = await login(`review-${randomUUID().slice(0, 8)}@${REVIEW_INTERNAL_DOMAIN}`, randomBytes(24).toString('base64url'), '직역 시험 준비', true);
  await db.insert(platformAdmins).values({ userId: setup.userId }).onConflictDoNothing();
  let orders: RoleSeedResult['orders'] = null;
  let products = 0;
  try {
    const org = async (who: Session, kind: 'store' | 'supplier', name: string) => {
      const docs = (await who.call('GET', `/api/public/participation-policies/${kind}`)) as { id: string }[];
      const made = await who.call('POST', '/api/organizations', { body: { kind, name, policyDocumentIds: docs.map((d) => d.id) } });
      await setup.call('POST', `/api/admin/organizations/${made.id}/sandbox`, { body: { sandbox: true } });
      await setup.call('POST', `/api/admin/organizations/${made.id}/approve`);
      return made.id as string;
    };
    store ??= await org(owner, 'store', ROLE_NAMES.store);
    supplierOrg ??= await org(supplier, 'supplier', ROLE_NAMES.supplier);

    // 직원: 초대 메일 없이 같은 매장의 직원으로(이미 있으면 그대로)
    await db
      .insert(memberships)
      .values({ orgId: store, userId: staff.userId, role: 'staff', status: 'active', approvedBy: owner.userId, approvedAt: new Date() })
      .onConflictDoUpdate({ target: [memberships.orgId, memberships.userId], set: { role: 'staff', status: 'active', revokedAt: null } });

    // 매장 구독: 결제 없이 1년 활성, 자동결제 없음. 다시 실행하면 기간을 늘린다
    const end = new Date(Date.now() + 365 * 86_400_000);
    await db
      .insert(subscriptions)
      .values({ orgId: store, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: end, cancelAtPeriodEnd: true })
      .onConflictDoUpdate({ target: subscriptions.orgId, set: { status: 'active', currentPeriodEnd: end, cancelAtPeriodEnd: true, updatedAt: new Date() } });

    // 기본 업무 자료는 사업체를 처음 만들 때만 넣는다(다시 실행해도 늘지 않는다)
    if (created) {
      const imported = await supplier.call('POST', '/api/org/supplier-import/submit', {
        org: supplierOrg,
        body: { requestId: randomUUID(), rows: ROLE_PRODUCTS.map((p, i) => ({ ...p, barcode: reviewGtin(101 + i) })) },
      });
      for (const r of (imported.rows as { productId?: string; outcome: string }[]).filter((x) => x.outcome === 'created' && x.productId)) {
        await setup.call('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
      }
      const offers = (await supplier.call('GET', '/api/org/offers', { org: supplierOrg })) as { id: string; supplyPriceWon: number; product: { id: string; name: string } }[];
      const mine = offers.filter((o) => ROLE_PRODUCTS.some((p) => p.name === o.product.name));
      if (mine.length !== ROLE_PRODUCTS.length) throw new Error('시험 공급 상품을 모두 만들지 못했습니다.');
      for (const o of mine.slice(0, 2)) await owner.call('POST', '/api/org/listings', { org: store, body: { productId: o.product.id, priceWon: o.supplyPriceWon * 2 } });
      const draftOf = (memo: string, items: { productId: string; quantity: number }[]) =>
        owner.call('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supplierOrg, memo, items } });
      const sent = await draftOf('[시험] 보낸 발주', [{ productId: mine[0]!.product.id, quantity: 5 }, { productId: mine[1]!.product.id, quantity: 3 }]);
      await owner.call('POST', `/api/org/orders/${sent.id}/submit`, { org: store, body: {} });
      const draft = await draftOf('[시험] 보내지 않은 발주 초안', [{ productId: mine[2]!.product.id, quantity: 4 }]);
      orders = { submitted: sent.id, draft: draft.id };
      products = mine.length;
    }
  } finally {
    await db.delete(platformAdmins).where(inArray(platformAdmins.userId, [setup.userId]));
  }

  const acc = (s: Session & { created: boolean }) => ({ userId: s.userId, created: s.created });
  return {
    accounts: { owner: acc(owner), supplier: acc(supplier), staff: acc(staff), member: acc(member) },
    orgs: { store: store!, supplier: supplierOrg!, created },
    products,
    orders,
  };
}

function argValue(args: string[], name: string) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const accounts = { owner: argValue(args, '--owner'), supplier: argValue(args, '--supplier'), staff: argValue(args, '--staff'), member: argValue(args, '--member') };
  const emailOk = (e?: string) => !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  if (!Object.values(accounts).every(emailOk)) {
    console.error('사용법: ROLE_TEST_PASSWORD=... node dist/scripts/role-test-seed.js --owner <이메일> --supplier <이메일> --staff <이메일> --member <이메일> [--apply]');
    process.exit(1);
  }
  if (!args.includes('--apply')) {
    console.log(JSON.stringify({ preview: true, create: { ...ROLE_NAMES, products: ROLE_PRODUCTS.length, orders: 2 }, note: '--apply 를 붙이면 만듭니다(있는 계정·사업체는 그대로 씁니다)' }, null, 2));
    return;
  }
  const password = process.env.ROLE_TEST_PASSWORD;
  if (!password) throw new Error('ROLE_TEST_PASSWORD 가 없습니다(Secret Manager 로 넘기세요).');
  const { loadEnv } = await import('../env.js');
  const { buildApp } = await import('../app.js');
  const { siteInfo } = await import('../http/spaces.js');
  const env = loadEnv({ ...process.env, SPACES_ENABLED: 'false', RATE_LIMITS: 'off' });
  // 메일·카카오·AI·파일 저장은 쓰지 않는다
  const built = await buildApp(env, { logger: false, mailer: null, kakao: null, gemini: null, voice: null, files: null });
  try {
    await built.app.ready();
    const result = await seedRoleTestEnvironment(built.app, built.db, { accounts: accounts as RoleAccounts, password, origin: siteInfo(env).apex });
    // 계정 ID·사업체 ID·건수만 출력한다(이메일·비밀번호 없음)
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await built.app.close();
  }
}

if (process.argv[1]?.match(/role-test-seed\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
