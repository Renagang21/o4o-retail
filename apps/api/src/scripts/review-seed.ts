import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { ORG_HEADER } from '@o4o-retail/shared';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client.js';
import { cooperativeProfiles, platformAdmins, subscriptions, user } from '../db/schema/index.js';

/*
 * ChatGPT(OpenAI) 플러그인 심사용 환경 (docs/operations/CHATGPT-APP-SUBMISSION-V1.md 5장).
 *
 * 모두 가상 자료다. 실제 고객 자료와 섞이지 않게 이름에 [심사용]을 붙이고, 협업체는 만든 뒤 조합 찾기에서 감춘다.
 *
 *   심사 계정(reviewer) ─ 경영자: [심사용] 매장 · [심사용] 공급자 · [심사용] 협업체 A
 *   운영 보조 계정(로그인 안 함) ─ 경영자: [심사용] 협업체 B  → 심사 계정이 B 의 비공개 자료에 접근하면 막히는 것을 시험
 *   매장은 A·B 둘 다 가입, 공급자는 A·B 에 서로 다른 조합가로 공급 조건 승인, 매장 구독은 심사 기간 활성
 *
 * 사용법(병합·배포 세션이 운영 DB 백업 뒤 Cloud Run 작업으로 실행, 비밀번호는 Secret Manager 로 넘긴다):
 *   REVIEW_PASSWORD=... node dist/scripts/review-seed.js --reviewer <심사 계정 이메일> [--apply]
 *   --apply 가 없으면 미리 보기만 한다. 같은 이메일이 이미 있으면 아무것도 만들지 않는다(다시 만들려면 db:cleanup 뒤 실행).
 * 비밀번호·토큰은 출력하지 않는다.
 */

export const REVIEW_NAMES = {
  coopA: '[심사용] 가온 협동조합 (협업체 A)',
  coopB: '[심사용] 나래 상인회 (협업체 B)',
  store: '[심사용] 다온 생활잡화점',
  supplier: '[심사용] 라온 유통',
} as const;

/** GS1 사내용 접두(200~299) 바코드: 실제 판매 상품 바코드와 겹치지 않는다 */
export function reviewGtin(n: number) {
  const body = `2009000${String(n).padStart(5, '0')}`;
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return body + String((10 - (sum % 10)) % 10);
}

const PRODUCTS = [
  { name: '[심사용] 국산 쌀과자 120g', supplierCode: 'RV-001', supplyPriceWon: 1800 },
  { name: '[심사용] 유기농 보리차 30티백', supplierCode: 'RV-002', supplyPriceWon: 3200 },
  { name: '[심사용] 천연 수세미 2입', supplierCode: 'RV-003', supplyPriceWon: 2500 },
  { name: '[심사용] 생활 물티슈 100매', supplierCode: 'RV-004', supplyPriceWon: 1200 },
];

export interface ReviewSeedResult {
  reviewerEmail: string;
  orgs: { coopA: string; coopB: string; store: string; supplier: string };
  products: number;
}

interface Session {
  userId: string;
  call: (method: 'GET' | 'POST' | 'PATCH', url: string, opts?: { body?: unknown; org?: string }) => Promise<any>;
}

/** 같은 서버 코드(업무 규칙·감사 기록)를 그대로 거쳐 만든다. 운영자 승인만 임시 운영 보조 계정으로 하고 그 권한은 끝에 회수한다 */
export async function seedReviewEnvironment(
  app: FastifyInstance,
  db: Db,
  opts: { reviewerEmail: string; reviewerPassword: string; origin: string; internalDomain?: string },
): Promise<ReviewSeedResult> {
  const reviewerEmail = opts.reviewerEmail.trim().toLowerCase();
  if (opts.reviewerPassword.length < 16) throw new Error('REVIEW_PASSWORD 는 16자 이상이어야 합니다.');
  if (await db.query.user.findFirst({ where: eq(user.email, reviewerEmail), columns: { id: true } })) {
    throw new Error('이미 같은 이메일의 계정이 있습니다. 다시 만들려면 기존 심사 사업체를 db:cleanup 으로 정리한 뒤 실행하세요.');
  }
  const domain = opts.internalDomain ?? 'review.o4o-retail.invalid';

  const signUp = async (email: string, password: string, name: string): Promise<Session> => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/sign-up/email', headers: { origin: opts.origin }, payload: { email, password, name } });
    if (res.statusCode !== 200) throw new Error(`계정 만들기 실패(${res.statusCode})`);
    const set = res.headers['set-cookie'];
    const cookie = (Array.isArray(set) ? set : [set ?? '']).map((c) => c.split(';')[0]).join('; ');
    const userId = JSON.parse(res.body).user.id as string;
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, userId));
    return {
      userId,
      async call(method, url, o = {}) {
        const r = await app.inject({
          method,
          url,
          headers: { cookie, origin: opts.origin, ...(o.org ? { [ORG_HEADER]: o.org } : {}) },
          ...(o.body !== undefined ? { payload: o.body as object } : {}),
        });
        const body = r.body ? JSON.parse(r.body) : null;
        if (r.statusCode >= 300) throw new Error(`${method} ${url} 실패(${r.statusCode}): ${body?.error?.code ?? ''} ${body?.error?.message ?? ''}`);
        return body;
      },
    };
  };
  const internal = () => `review-${randomUUID().slice(0, 8)}@${domain}`;
  const throwaway = () => randomBytes(24).toString('base64url');

  const setup = await signUp(internal(), throwaway(), '심사 환경 준비');
  await db.insert(platformAdmins).values({ userId: setup.userId }).onConflictDoNothing();
  try {
    const reviewer = await signUp(reviewerEmail, opts.reviewerPassword, 'OpenAI 심사');
    const opB = await signUp(internal(), throwaway(), '협업체 B 운영 보조');

    const org = async (owner: Session, kind: 'store' | 'supplier' | 'cooperative', name: string) => {
      const created = await owner.call('POST', '/api/organizations', { body: { kind, name } });
      await setup.call('POST', `/api/admin/organizations/${created.id}/approve`);
      return created.id as string;
    };
    const ids = {
      coopA: await org(reviewer, 'cooperative', REVIEW_NAMES.coopA),
      coopB: await org(opB, 'cooperative', REVIEW_NAMES.coopB),
      store: await org(reviewer, 'store', REVIEW_NAMES.store),
      supplier: await org(reviewer, 'supplier', REVIEW_NAMES.supplier),
    };

    // 심사 기간 매장 구독: 결제 없이 180일 활성, 자동결제 없음(기간이 끝나면 만료)
    const end = new Date(Date.now() + 180 * 86_400_000);
    await db
      .insert(subscriptions)
      .values({ orgId: ids.store, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: end, cancelAtPeriodEnd: true })
      .onConflictDoUpdate({ target: subscriptions.orgId, set: { status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: end, cancelAtPeriodEnd: true, updatedAt: new Date() } });

    // 협업체 소개(유형이 다른 두 협업체: 협동조합·상인회)
    const profile = (owner: Session, orgId: string, slug: string, collabType: string, intro: string) =>
      owner.call('POST', '/api/org/coop-profile', {
        org: orgId,
        body: {
          slug,
          collabType,
          industry: 'living',
          region: '서울',
          intro,
          eligibility: '심사용 가상 매장',
          features: { notices: true, activities: true, materials: true, community: false, recruitments: true, supply: true },
          published: true,
        },
      });
    const suffix = randomUUID().slice(0, 6);
    await profile(reviewer, ids.coopA, `review-a-${suffix}`, 'cooperative', 'OpenAI 심사용 가상 협동조합입니다.');
    await profile(opB, ids.coopB, `review-b-${suffix}`, 'merchant_association', 'OpenAI 심사용 가상 상인회입니다. 심사 계정은 이 협업체의 운영진이 아닙니다.');

    // 공급자 상품(가상 바코드) → 운영자 검수 → A·B 에 서로 다른 조합가 제안 → 각 협업체 승인
    const imported = await reviewer.call('POST', '/api/org/supplier-import/submit', {
      org: ids.supplier,
      body: { requestId: randomUUID(), rows: PRODUCTS.map((p, i) => ({ ...p, barcode: reviewGtin(i + 1) })) },
    });
    for (const r of imported.rows as { productId: string }[]) {
      await setup.call('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
    }
    const offers = (await reviewer.call('GET', '/api/org/offers', { org: ids.supplier })) as { id: string; supplyPriceWon: number; product: { id: string } }[];
    const proposed = await reviewer.call('POST', '/api/org/supply-proposals', {
      org: ids.supplier,
      body: {
        requestKey: randomUUID(),
        items: offers.map((o) => ({ offerId: o.id, unitPriceWon: Math.round(o.supplyPriceWon * 0.95) })),
        terms: { minOrderWon: 0, shippingFeeWon: 3000, freeShippingOverWon: 30000 },
        cooperatives: [
          { cooperativeOrgId: ids.coopA },
          { cooperativeOrgId: ids.coopB, prices: Object.fromEntries(offers.map((o) => [o.id, Math.round(o.supplyPriceWon * 0.9)])) },
        ],
      },
    });
    for (const r of proposed.results as { cooperativeOrgId: string; proposalId: string }[]) {
      const owner = r.cooperativeOrgId === ids.coopA ? reviewer : opB;
      await owner.call('POST', `/api/org/coop-proposals/${r.proposalId}/approve`, { org: r.cooperativeOrgId });
    }

    // 매장: A·B 가입(가입기준 동의) → 각 협업체 승인
    for (const [coop, owner] of [[ids.coopA, reviewer], [ids.coopB, opB]] as const) {
      const p = await reviewer.call('GET', `/api/coop-directory/${coop}`);
      await reviewer.call('POST', '/api/org/cooperatives', { org: ids.store, body: { cooperativeOrgId: coop, agreedVersion: p.version } });
      await owner.call('POST', `/api/org/cooperative-members/${ids.store}/approve`, { org: coop });
    }
    // 협업체 공지(각 협업체 회원만 보는 자료)
    await reviewer.call('POST', '/api/org/coop-notices', { org: ids.coopA, body: { title: '[심사용] A 조합 12월 공동구매 안내', body: '가온 협동조합 회원 매장만 보는 가상 공지입니다.' } });
    await opB.call('POST', '/api/org/coop-notices', { org: ids.coopB, body: { title: '[심사용] B 상인회 연말 행사 안내', body: '나래 상인회 회원 매장만 보는 가상 공지입니다.' } });

    // 매장 업무 자료: 취급상품 2개, A 조합가로 보낸 발주 1건, 비공개 콘텐츠 초안 1건
    for (const o of offers.slice(0, 2)) {
      await reviewer.call('POST', '/api/org/listings', { org: ids.store, body: { productId: o.product.id, priceWon: o.supplyPriceWon * 2 } });
    }
    const draft = await reviewer.call('POST', '/api/org/orders', {
      org: ids.store,
      body: { requestId: randomUUID(), supplierOrgId: ids.supplier, items: offers.slice(0, 2).map((o) => ({ productId: o.product.id, quantity: 5 })) },
    });
    await reviewer.call('POST', `/api/org/orders/${draft.id}/submit`, { org: ids.store, body: { cooperativeOrgId: ids.coopA } });
    await reviewer.call('POST', '/api/org/contents', {
      org: ids.store,
      body: {
        requestId: randomUUID(),
        title: '[심사용] 쌀과자 매장 안내문',
        summary: '심사용 가상 콘텐츠 초안',
        body: '<p>국산 쌀로 만든 가벼운 간식입니다. (심사용 가상 문구)</p>',
        productIds: [offers[0]!.product.id],
      },
    });

    // 실제 회원이 조합 찾기에서 심사용 협업체를 보지 않게 감춘다(이미 맺은 가입·공급 조건은 그대로 동작)
    await db.update(cooperativeProfiles).set({ published: false }).where(inArray(cooperativeProfiles.orgId, [ids.coopA, ids.coopB]));

    return { reviewerEmail, orgs: ids, products: offers.length };
  } finally {
    await db.delete(platformAdmins).where(and(eq(platformAdmins.userId, setup.userId)));
  }
}

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf('--reviewer');
  const reviewerEmail = at >= 0 ? args[at + 1] : undefined;
  const apply = args.includes('--apply');
  if (!reviewerEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(reviewerEmail)) {
    console.error('사용법: REVIEW_PASSWORD=... node dist/scripts/review-seed.js --reviewer <이메일> [--apply]');
    process.exit(1);
  }
  const { loadEnv } = await import('../env.js');
  const { buildApp } = await import('../app.js');
  const env = loadEnv({ ...process.env, SPACES_ENABLED: 'false', RATE_LIMITS: 'off' });
  const origin = (env.WEB_ORIGINS ?? env.BETTER_AUTH_URL).split(',')[0]!.trim();
  if (!apply) {
    console.log(JSON.stringify({ preview: true, reviewerEmail: reviewerEmail.toLowerCase(), create: REVIEW_NAMES, products: PRODUCTS.length, note: '--apply 를 붙이면 만듭니다' }, null, 2));
    return;
  }
  const password = process.env.REVIEW_PASSWORD;
  if (!password) throw new Error('REVIEW_PASSWORD 가 없습니다(Secret Manager 로 넘기세요).');
  // 메일·카카오·AI·파일 저장은 쓰지 않는다(가상 계정에 메일을 보내지 않음)
  const built = await buildApp(env, { logger: false, mailer: null, kakao: null, gemini: null, voice: null, files: null });
  try {
    await built.app.ready();
    const result = await seedReviewEnvironment(built.app, built.db, { reviewerEmail, reviewerPassword: password, origin });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await built.app.close();
  }
}

if (process.argv[1]?.match(/review-seed\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
