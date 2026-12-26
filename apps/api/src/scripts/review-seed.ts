import { randomBytes, randomUUID } from 'node:crypto';
import { verifyPassword } from 'better-auth/crypto';
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { ORG_HEADER } from '@o4o-retail/shared';
import type { FastifyInstance } from 'fastify';
import { ensureVerifiedEmailUser, withdrawAccount } from '../account.js';
import type { Db } from '../db/client.js';
import { account, cooperativeProfiles, platformAdmins, subscriptions, user } from '../db/schema/index.js';
import { kstToday } from '../time.js';
import { audit } from '../audit.js';
import { deleteSandboxOrgs, planSandboxOrgs, type ReviewBlock } from '../purge.js';
export type { ReviewBlock };

/*
 * ChatGPT(OpenAI) 플러그인 심사용 환경 (docs/operations/CHATGPT-APP-SUBMISSION-V1.md 5장).
 *
 * 모두 가상 자료다. 실제 고객 자료와 섞이지 않게 이름에 [심사용]을 붙이고, 협업체는 만든 뒤 조합 찾기에서 감춘다.
 *
 *   심사 계정(reviewer) ─ 경영자: [심사용] 매장 · [심사용] 공급자 · [심사용] 협업체 A
 *   운영 보조 계정(로그인 안 함) ─ 경영자: [심사용] 협업체 B  → 심사 계정이 B 의 비공개 자료에 접근하면 막히는 것을 시험
 *   격리 확인 계정(선택, --isolation) ─ 경영자: [심사용] B 전용 매장(협업체 B 에만 가입) → A·심사 매장·공급자 자료가 막히는 것을 시험
 *   매장은 A·B 둘 다 가입, 공급자는 A·B 에 서로 다른 조합가로 공급 조건 승인, 매장 구독은 심사 기간 활성
 *
 * 심사 매장 자료(제출 양식 plugin.json 의 심사 사례와 맞춘다):
 *   취급상품 2 · 보낸 발주 1(A 조건) · 보내지 않은 발주 초안 1(라온 유통, 보리차 포함) · 비공개 콘텐츠 초안 1
 *   최근 30일 POS 판매 기록 + 오늘 재고 · 거래명세서 3(확정 전 2, 확정 1) · 홈페이지 주소(공개 꺼짐)
 *   QR 1 · 직원 호출 켠 매장 화면 1 + 처리 전 직원 호출 1
 *   공급자 공유 콘텐츠 1(사용 가능) · 공급자 판매 매장 모집 1(모집 중, 매장 신청 1 대기) · 협업체 공지 A·B 각 1
 *   공유 콘텐츠·모집 목록은 보는 사업체와 같은 쪽(시험·심사용) 자료만 보이므로(db/sandbox.ts) 실제 회원에게 나오지 않는다.
 *   담배·전문의약품 같은 판매 제한 상품은 넣지 않는다.
 * 약관이 게시돼 있으면 가입 약관·사업 참여 약관에 동의한 기록을 화면과 같은 경로로 남긴다.
 *
 * 사용법(병합·배포 세션이 운영 DB 백업 뒤 Cloud Run 작업으로 실행, 비밀번호는 Secret Manager 로 넘긴다):
 *   REVIEW_PASSWORD=... [REVIEW_ISOLATION_PASSWORD=...] node dist/scripts/review-seed.js --reviewer <심사 계정 이메일> [--isolation <격리 확인 계정 이메일>] [--apply]
 *     --apply 가 없으면 미리 보기만 한다. 같은 이메일이 이미 있으면 아무것도 만들지 않는다(다시 만들려면 --cleanup 뒤 실행).
 *   node dist/scripts/review-seed.js --check [--reviewer <이메일>] [--isolation <이메일>]
 *   node dist/scripts/review-seed.js --isolation-check   (읽기 전용: 실제↔심사 섞인 자료 수, 0 이 아니면 종료 코드 1)
 *     남아 있는 심사 자료(이름이 [심사용]으로 시작하는 사업체와 딸린 자료 수, 심사·내부 계정 수)를 보여 준다.
 *   node dist/scripts/review-seed.js --reset [--apply]
 *     심사 사례를 해 본 뒤 심어 둔 상태로 되돌린다(초안 수량·더 만든 초안·처리한 직원 호출·모집 신청 등). --apply 가 없으면 미리 보기.
 *   node dist/scripts/review-seed.js --cleanup [--reviewer <이메일>] [--isolation <이메일>] [--apply]
 *     지울 것을 미리 보여 주고, --apply 를 붙이면 한 트랜잭션으로 지운 뒤 심사·내부 계정을 탈퇴 처리(익명화)한다.
 *     지우는 것은 이름이 [심사용]으로 시작하는 사업체와 그 사업체 자료·그 사업체가 낀 발주·그 사업체가 제출한 상품뿐이다.
 *     OAuth 클라이언트 등록 정보(oauth_client)와 약관 동의 기록은 지우지 않는다.
 * 비밀번호·토큰은 출력하지 않는다.
 */

export const REVIEW_PREFIX = '[심사용]';
export const REVIEW_INTERNAL_DOMAIN = 'review.o4o-retail.invalid';
/** 내부 계정(운영 보조·준비 계정) 이메일의 앞부분: review-xxxxxxxx@<내부 도메인> */
const INTERNAL_LOCAL_PREFIX = 'review-';

export const REVIEW_NAMES = {
  coopA: '[심사용] 가온 협동조합 (협업체 A)',
  coopB: '[심사용] 나래 상인회 (협업체 B)',
  store: '[심사용] 다온 생활잡화점',
  supplier: '[심사용] 라온 유통',
  isolationStore: '[심사용] 마루 문구점 (협업체 B 전용)',
} as const;

/** 심사 매장 홈페이지 주소(영문): 사업체 ID 앞 8자리로 겹치지 않게 */
export const reviewSiteSlug = (storeOrgId: string) => `review-${storeOrgId.slice(0, 8)}`;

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

/** 심사 사례가 기대는 자료 수(시험과 미리 보기 출력이 같은 값을 쓴다) */
export const REVIEW_COUNTS = {
  products: PRODUCTS.length,
  listings: 2,
  /** 보낸 발주 1 + 보내지 않은 초안 1 */
  orders: 2,
  submittedOrders: 1,
  draftOrders: 1,
  contentDrafts: 1,
  /** 공급자 공유 콘텐츠(사용 가능). 시험·심사용 매장에만 보인다(db/sandbox.ts) */
  supplierSharedContents: 1,
  /** 거래명세서: 확정 전 2 + 확정 1 */
  tradeDocuments: 3,
  draftTradeDocuments: 2,
  confirmedTradeDocuments: 1,
  /** 협업체마다 1 */
  coopNotices: 2,
  /** 모집 중(열림). 시험·심사용 매장에만 보인다 */
  recruitments: 1,
  /** 매장 신청 1(대기): 공급자 승인·거절 사례(decide_recruitment_application) */
  recruitmentApplications: 1,
  /** 매장 홈페이지 주소(공개는 꺼 둔다): save_site_draft 사례가 SITE_NOT_SET 으로 막히지 않게 */
  sites: 1,
  qrCodes: 1,
  screens: 1,
  openStaffCalls: 1,
  salesDays: 30,
} as const;

export interface ReviewSeedResult {
  reviewerEmail: string;
  orgs: { coopA: string; coopB: string; store: string; supplier: string };
  products: number;
  /** 보내지 않은 발주 초안(심사 사례 3: 보리차 수량 바꾸기) */
  draftOrderId: string;
  submittedOrderId: string;
  consultRequestId: string;
  recruitmentId: string;
  isolation?: { email: string; store: string };
  counts: typeof REVIEW_COUNTS;
}

export interface Session {
  userId: string;
  call: (method: 'GET' | 'POST' | 'PATCH', url: string, opts?: { body?: unknown; org?: string }) => Promise<any>;
}

/**
 * 시험·심사용 사업체 격리(organizations.sandbox)가 있는 DB 에서만 만든다.
 * 없으면 가상 상품·공급자가 실제 회원의 공용 목록에 나오므로 실행을 거절한다.
 */
export async function assertSandboxSupported(db: Db) {
  const { rows } = await db.execute(
    sql`select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'organizations' and column_name = 'sandbox'`,
  );
  if (!rows.length) throw new Error('이 DB 에는 시험·심사용 사업체 격리(organizations.sandbox)가 없습니다. 마이그레이션 0034 를 적용한 뒤 실행하세요.');
}

/**
 * 시험·심사용 계정 세션: 인증을 마친 계정을 만들거나(이미 있으면 그대로 쓴다) 로그인하고, 화면과 같은 첫 동의를 마친다.
 * 회원가입 경로를 쓰지 않으므로 인증 메일이 나가지 않는다.
 */
export async function accountSession(
  app: FastifyInstance,
  db: Db,
  o: { email: string; password: string; name: string; origin: string; host: string; /** 시험용 계정으로 표시(메일 없음·시험 쪽) */ sandbox?: boolean },
): Promise<Session & { created: boolean }> {
  const made = await ensureVerifiedEmailUser(db, { email: o.email, password: o.password, name: o.name });
  if (!made.created) {
    // 이미 있던 계정은 받은 비밀번호가 맞을 때만 쓴다(남의 계정을 시험 계정으로 바꾸지 않는다)
    const cred = await db.query.account.findFirst({ where: and(eq(account.userId, made.userId), eq(account.providerId, 'credential')), columns: { password: true } });
    if (!cred?.password || !(await verifyPassword({ hash: cred.password, password: o.password }))) {
      throw new Error('기존 계정의 비밀번호가 받은 값과 다릅니다. 계정 주인이 맞는지, 받은 비밀번호가 맞는지 확인하세요.');
    }
  }
  // 이미 있던 계정이 인증 전이면 시험용 계정 만들기 절차로 인증을 마친 것으로 둔다
  if (!made.emailVerified || o.sandbox) {
    await db.update(user).set({ emailVerified: true, ...(o.sandbox ? { sandbox: true } : {}), updatedAt: new Date() }).where(eq(user.id, made.userId));
  }
  const inject = (method: 'GET' | 'POST' | 'PATCH', url: string, headers: Record<string, string>, body?: unknown) =>
    app.inject({ method, url, headers: { host: o.host, ...headers }, ...(body !== undefined ? { payload: body as object } : {}) });
  const res = await inject('POST', '/api/auth/sign-in/email', { origin: o.origin }, { email: o.email.trim().toLowerCase(), password: o.password });
  if (res.statusCode !== 200) {
    throw new Error(made.created ? `로그인 실패(${res.statusCode})` : `기존 계정에 로그인하지 못했습니다(${res.statusCode}). 받은 비밀번호가 그 계정의 비밀번호와 같은지 확인하세요.`);
  }
  const set = res.headers['set-cookie'];
  const cookie = (Array.isArray(set) ? set : [set ?? '']).map((c) => c.split(';')[0]).join('; ');
  const s: Session & { created: boolean } = {
    userId: made.userId,
    created: made.created,
    async call(method, url, c = {}) {
      const r = await inject(method, url, { cookie, origin: o.origin, ...(c.org ? { [ORG_HEADER]: c.org } : {}) }, c.body);
      const body = r.body ? JSON.parse(r.body) : null;
      if (r.statusCode >= 300) throw new Error(`${method} ${url} 실패(${r.statusCode}): ${body?.error?.code ?? ''} ${body?.error?.message ?? ''}`);
      return body;
    },
  };
  const state = (await s.call('GET', '/api/me/policies')) as { required: { id: string }[]; ageConfirmRequired: boolean };
  if (state.required.length || state.ageConfirmRequired) {
    await s.call('POST', '/api/me/policy-acceptances', { body: { documentIds: state.required.map((d) => d.id), ageConfirmed: true } });
  }
  return s;
}

/** 같은 서버 코드(업무 규칙·감사 기록)를 그대로 거쳐 만든다. 운영자 승인만 임시 운영 보조 계정으로 하고 그 권한은 끝에 회수한다 */
export async function seedReviewEnvironment(
  app: FastifyInstance,
  db: Db,
  opts: {
    reviewerEmail: string;
    reviewerPassword: string;
    /** 대표 주소(앱 출처). 서버 안 요청도 이 호스트로 보낸다(호스트별 요청 나누기가 그 밖의 호스트를 404 로 막음) */
    origin: string;
    /** 공개 주소(손님 화면 직원 호출). 없으면 대표 주소 */
    publicOrigin?: string;
    internalDomain?: string;
    /** B 전용 매장만 가진 격리 확인 계정(선택) */
    isolationEmail?: string;
    isolationPassword?: string;
  },
): Promise<ReviewSeedResult> {
  const reviewerEmail = opts.reviewerEmail.trim().toLowerCase();
  const isolationEmail = opts.isolationEmail?.trim().toLowerCase();
  if (opts.reviewerPassword.length < 16) throw new Error('REVIEW_PASSWORD 는 16자 이상이어야 합니다.');
  if (isolationEmail) {
    if (isolationEmail === reviewerEmail) throw new Error('격리 확인 계정은 심사 계정과 다른 이메일이어야 합니다.');
    if (!opts.isolationPassword || opts.isolationPassword.length < 16) throw new Error('REVIEW_ISOLATION_PASSWORD 는 16자 이상이어야 합니다.');
  }
  for (const email of [reviewerEmail, isolationEmail]) {
    if (email && (await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true } }))) {
      throw new Error('이미 같은 이메일의 계정이 있습니다. 다시 만들려면 기존 심사 자료를 --cleanup 으로 정리한 뒤 실행하세요.');
    }
  }
  const domain = opts.internalDomain ?? REVIEW_INTERNAL_DOMAIN;
  await assertSandboxSupported(db);

  const appHost = new URL(opts.origin).host;
  const publicHost = new URL(opts.publicOrigin ?? opts.origin).host;
  const inject = (method: 'GET' | 'POST' | 'PATCH', url: string, headers: Record<string, string>, body?: unknown) =>
    app.inject({ method, url, headers: { host: appHost, ...headers }, ...(body !== undefined ? { payload: body as object } : {}) });

  /** 인증을 마친 계정 만들기(메일 없음) → 로그인 → 화면과 같은 첫 동의(가입 약관·만 14세 이상 확인) */
  const signUp = (email: string, password: string, name: string) => accountSession(app, db, { email, password, name, origin: opts.origin, host: appHost });
  const internal = () => `${INTERNAL_LOCAL_PREFIX}${randomUUID().slice(0, 8)}@${domain}`;
  const throwaway = () => randomBytes(24).toString('base64url');

  const setup = await signUp(internal(), throwaway(), '심사 환경 준비');
  await db.insert(platformAdmins).values({ userId: setup.userId }).onConflictDoNothing();
  try {
    const reviewer = await signUp(reviewerEmail, opts.reviewerPassword, 'OpenAI 심사');
    const opB = await signUp(internal(), throwaway(), '협업체 B 운영 보조');

    // 사업 참여 신청: 그 유형의 사업 참여 약관(시행 중·예정)이 게시돼 있으면 화면처럼 그 판에 동의한다
    const org = async (owner: Session, kind: 'store' | 'supplier' | 'cooperative', name: string) => {
      const docs = (await owner.call('GET', `/api/public/participation-policies/${kind}`)) as { id: string }[];
      const created = await owner.call('POST', '/api/organizations', { body: { kind, name, policyDocumentIds: docs.map((d) => d.id) } });
      // 승인 전에 시험·심사용으로 지정한다: 승인된 순간부터 실제 회원의 공용 목록·찾기·공개 색인에 나오지 않는다
      await setup.call('POST', `/api/admin/organizations/${created.id}/sandbox`, { body: { sandbox: true } });
      await setup.call('POST', `/api/admin/organizations/${created.id}/approve`);
      return created.id as string;
    };
    const ids = {
      coopA: await org(reviewer, 'cooperative', REVIEW_NAMES.coopA),
      coopB: await org(opB, 'cooperative', REVIEW_NAMES.coopB),
      store: await org(reviewer, 'store', REVIEW_NAMES.store),
      supplier: await org(reviewer, 'supplier', REVIEW_NAMES.supplier),
    };

    // 심사 기간 매장 구독: 결제 없이 180일 활성, 자동결제 없음(기간이 끝나면 만료). 결제 경로가 없어 직접 기록한다
    const reviewSubscription = async (orgId: string) => {
      const end = new Date(Date.now() + 180 * 86_400_000);
      await db
        .insert(subscriptions)
        .values({ orgId, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: end, cancelAtPeriodEnd: true })
        .onConflictDoUpdate({ target: subscriptions.orgId, set: { status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: end, cancelAtPeriodEnd: true, updatedAt: new Date() } });
    };
    await reviewSubscription(ids.store);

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
          features: { notices: true, materials: true, community: false, supply: true },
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
    // 새로 만든 상품만 검수한다(같은 가상 바코드 상품이 이미 검수돼 있으면 그 상품에 연결된다)
    for (const r of (imported.rows as { productId?: string; outcome: string }[]).filter((x) => x.outcome === 'created' && x.productId)) {
      await setup.call('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
    }
    const offers = (await reviewer.call('GET', '/api/org/offers', { org: ids.supplier })) as { id: string; supplyPriceWon: number; product: { id: string; name: string } }[];
    const offerOf = (i: number) => {
      const o = offers.find((x) => x.product.name === PRODUCTS[i]!.name);
      if (!o) throw new Error(`공급 상품을 찾지 못했습니다: ${PRODUCTS[i]!.name}`);
      return o;
    };
    const [rice, barley, scrubber] = [offerOf(0), offerOf(1), offerOf(2)];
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

    // 매장 가입(가입기준 동의) → 협업체 승인
    const join = async (member: Session, storeOrgId: string, coop: string, owner: Session) => {
      const p = await member.call('GET', `/api/coop-directory/${coop}`);
      await member.call('POST', '/api/org/cooperatives', { org: storeOrgId, body: { cooperativeOrgId: coop, agreedVersion: p.version } });
      await owner.call('POST', `/api/org/cooperative-members/${storeOrgId}/approve`, { org: coop });
    };
    await join(reviewer, ids.store, ids.coopA, reviewer);
    await join(reviewer, ids.store, ids.coopB, opB);

    // 격리 확인 계정: B 에만 가입한 별도 매장의 경영자. 심사 매장·공급자·협업체 A 와는 아무 관계가 없다
    let isolation: ReviewSeedResult['isolation'];
    if (isolationEmail) {
      const iso = await signUp(isolationEmail, opts.isolationPassword!, 'OpenAI 심사 격리 확인');
      const isoStore = await org(iso, 'store', REVIEW_NAMES.isolationStore);
      await reviewSubscription(isoStore);
      await join(iso, isoStore, ids.coopB, opB);
      isolation = { email: isolationEmail, store: isoStore };
    }

    // 협업체 공지(각 협업체 회원만 보는 자료)
    await reviewer.call('POST', '/api/org/coop-notices', { org: ids.coopA, body: { title: '[심사용] A 조합 12월 공동구매 안내', body: '가온 협동조합 회원 매장만 보는 가상 공지입니다.' } });
    await opB.call('POST', '/api/org/coop-notices', { org: ids.coopB, body: { title: '[심사용] B 상인회 연말 행사 안내', body: '나래 상인회 회원 매장만 보는 가상 공지입니다.' } });

    // 매장 취급상품 2개(쌀과자·보리차)
    for (const o of [rice, barley]) {
      await reviewer.call('POST', '/api/org/listings', { org: ids.store, body: { productId: o.product.id, priceWon: o.supplyPriceWon * 2 } });
    }
    // 보낸 발주 1건(A 조합가): 협업체 A 집계·공급자 분석에 잡히는 유일한 발주
    const sent = await reviewer.call('POST', '/api/org/orders', {
      org: ids.store,
      body: { requestId: randomUUID(), supplierOrgId: ids.supplier, items: [rice, barley].map((o) => ({ productId: o.product.id, quantity: 5 })) },
    });
    await reviewer.call('POST', `/api/org/orders/${sent.id}/submit`, { org: ids.store, body: { cooperativeOrgId: ids.coopA } });
    // 보내지 않은 발주 초안 1건(라온 유통, 보리차 포함): 심사 사례 3 에서 보리차 수량을 바꾼다. 보내기는 사람이 화면에서 한다
    const draft = await reviewer.call('POST', '/api/org/orders', {
      org: ids.store,
      body: {
        requestId: randomUUID(),
        supplierOrgId: ids.supplier,
        memo: '[심사용] 다음 주 보충 발주 초안',
        items: [
          { productId: barley.product.id, quantity: 4 },
          { productId: rice.product.id, quantity: 6 },
        ],
      },
    });
    // 비공개 콘텐츠 초안
    await reviewer.call('POST', '/api/org/contents', {
      org: ids.store,
      body: {
        requestId: randomUUID(),
        title: '[심사용] 쌀과자 매장 안내문',
        summary: '심사용 가상 콘텐츠 초안',
        body: '<p>국산 쌀로 만든 가벼운 간식입니다. (심사용 가상 문구)</p>',
        productIds: [rice.product.id],
      },
    });

    // 최근 30일 POS 판매 기록 + 오늘 재고(화면의 POS 파일 가져오기와 같은 경로). 경영자가 수집을 켠 뒤 가져온다
    await reviewer.call('POST', '/api/org/store-data/settings', { org: ids.store, body: { enabled: true, collectAmount: true } });
    const today = kstToday();
    const dayOf = (back: number) => new Date(Date.parse(`${today}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
    const ownItem = { barcode: 'RV-S01', name: '[심사용] 매장 포장 볶음 땅콩 80g', priceWon: 3000 };
    const salesRows = [];
    for (let back = REVIEW_COUNTS.salesDays - 1; back >= 0; back--) {
      const day = dayOf(back);
      const riceQty = 3 + (back % 4);
      const barleyQty = 1 + (back % 3);
      const ownQty = 2 + (back % 2);
      salesRows.push(
        { day, barcode: reviewGtin(1), name: rice.product.name, qty: riceQty, amountWon: riceQty * rice.supplyPriceWon * 2 },
        { day, barcode: reviewGtin(2), name: barley.product.name, qty: barleyQty, amountWon: barleyQty * barley.supplyPriceWon * 2 },
        { day, barcode: ownItem.barcode, name: ownItem.name, qty: ownQty, amountWon: ownQty * ownItem.priceWon },
      );
    }
    await reviewer.call('POST', '/api/org/store-data/import', {
      org: ids.store,
      body: { kind: 'sales', fileName: '[심사용] POS 판매 30일.csv', from: dayOf(REVIEW_COUNTS.salesDays - 1), to: today, rows: salesRows },
    });
    await reviewer.call('POST', '/api/org/store-data/import', {
      org: ids.store,
      body: {
        kind: 'stock',
        fileName: '[심사용] POS 재고.csv',
        from: today,
        to: today,
        rows: [
          { barcode: reviewGtin(1), name: rice.product.name, qty: 6 },
          { barcode: reviewGtin(2), name: barley.product.name, qty: 2 },
          { barcode: ownItem.barcode, name: ownItem.name, qty: 10 },
        ],
      },
    });

    // 확정 전 거래명세서 2건(거래장 초안) + 확정한 거래명세서 1건(거래 통계)
    const tradeDoc = (no: number, issuedOn: string, rows: { productName: string; quantity: number; unitPrice: number }[]) =>
      reviewer.call('POST', '/api/org/trade-documents', {
        org: ids.store,
        body: {
          requestId: randomUUID(),
          document: {
            documentType: 'purchase',
            sellerName: REVIEW_NAMES.supplier,
            documentNumber: `RV-INV-${String(no).padStart(3, '0')}`,
            issuedOn,
            taxTreatment: 'excluded',
            statedLineTotal: String(rows.reduce((s, r) => s + r.quantity * r.unitPrice, 0)),
            rows: rows.map((r, i) => ({ id: `r${i + 1}`, productName: r.productName, quantity: String(r.quantity), unit: '개', unitPrice: String(r.unitPrice), amount: String(r.quantity * r.unitPrice) })),
          },
        },
      });
    await tradeDoc(1, dayOf(10), [
      { productName: rice.product.name, quantity: 10, unitPrice: rice.supplyPriceWon },
      { productName: barley.product.name, quantity: 5, unitPrice: barley.supplyPriceWon },
    ]);
    await tradeDoc(2, dayOf(3), [{ productName: scrubber.product.name, quantity: 8, unitPrice: scrubber.supplyPriceWon }]);
    const toConfirm = (await tradeDoc(3, dayOf(20), [{ productName: rice.product.name, quantity: 20, unitPrice: rice.supplyPriceWon }])) as { id: string; version: number; revision: string };
    await reviewer.call('POST', `/api/org/trade-documents/${toConfirm.id}/confirm`, {
      org: ids.store,
      body: { expectedVersion: toConfirm.version, expectedRevision: toConfirm.revision, acknowledgeMissingOriginal: true },
    });

    // 매장 홈페이지 주소(영문)와 제목. 공개는 꺼 둔다(공개 주소로 열리지 않음). 초안 저장·미리 보기는 된다
    await reviewer.call('POST', '/api/org/site', {
      org: ids.store,
      body: { slug: reviewSiteSlug(ids.store), title: REVIEW_NAMES.store, intro: '[심사용] 가상 매장 홈페이지입니다.', enabled: false },
    });

    // 공급자 공유 콘텐츠 1건(사용 가능). 공유 목록은 보는 매장과 같은 쪽(시험·심사용) 공급자 자료만 보이므로 실제 회원에게는 나오지 않는다
    const supplierContent = await reviewer.call('POST', '/api/org/contents', {
      org: ids.supplier,
      body: {
        requestId: randomUUID(),
        title: '[심사용] 유기농 보리차 진열 안내',
        summary: '공급자 심사용 가상 자료',
        body: '<p>보리차는 따뜻한 음료 진열대 옆에 두면 찾기 쉽습니다. (심사용 가상 문구)</p>',
        productIds: [barley.product.id],
        rights: { commercialUse: true, attributionRequired: true, attributionText: REVIEW_NAMES.supplier },
      },
    });

    await reviewer.call('POST', `/api/org/contents/${supplierContent.id}/status`, { org: ids.supplier, body: { expectedVersion: supplierContent.version, status: 'ready' } });

    // 판매 매장 모집(공급자, 모집 중) → 매장 신청(대기). 모집 목록도 같은 쪽 사업체만 보이므로 열어 둔다
    const recruitment = await reviewer.call('POST', '/api/org/recruitments', {
      org: ids.supplier,
      body: {
        productId: scrubber.product.id,
        title: '[심사용] 천연 수세미 판매 매장 모집',
        description: '심사용 가상 모집입니다.',
        supplyPriceWon: scrubber.supplyPriceWon,
        consumerPriceWon: scrubber.supplyPriceWon * 2,
        conditions: '심사용 가상 조건',
      },
    });
    await reviewer.call('POST', `/api/org/recruitments/${recruitment.id}/apply`, { org: ids.store, body: { message: '[심사용] 생활잡화 코너에 진열하겠습니다.' } });

    // QR 1개(취급상품 안내)
    await reviewer.call('POST', '/api/org/qr-codes', { org: ids.store, body: { label: '[심사용] 쌀과자 안내 QR', targetType: 'product', productId: rice.product.id } });

    // 직원 호출을 켠 매장 화면 → 손님 화면의 호출 버튼(공개 경로)으로 처리 전 직원 호출 1건
    const screen = await reviewer.call('POST', '/api/org/screens', { org: ids.store, body: { name: '[심사용] 입구 태블릿', items: [], enabled: true, consultEnabled: true } });
    const called = await app.inject({ method: 'POST', url: `${screen.path}/call`, headers: { host: publicHost, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'topic=find' });
    if (called.statusCode !== 303) throw new Error(`직원 호출 만들기 실패(${called.statusCode})`);
    const consults = (await reviewer.call('GET', '/api/org/consult-requests?status=open', { org: ids.store })) as { id: string }[];
    if (consults.length !== 1) throw new Error('직원 호출이 만들어지지 않았습니다.');

    // 실제 회원이 조합 찾기에서 심사용 협업체를 보지 않게 감춘다(이미 맺은 가입·공급 조건은 그대로 동작)
    await db.update(cooperativeProfiles).set({ published: false }).where(inArray(cooperativeProfiles.orgId, [ids.coopA, ids.coopB]));

    return {
      reviewerEmail,
      orgs: ids,
      products: offers.length,
      draftOrderId: draft.id,
      submittedOrderId: sent.id,
      consultRequestId: consults[0]!.id,
      recruitmentId: recruitment.id,
      ...(isolation ? { isolation } : {}),
      counts: REVIEW_COUNTS,
    };
  } finally {
    await db.delete(platformAdmins).where(and(eq(platformAdmins.userId, setup.userId)));
  }
}

// ── 남은 심사 자료 확인·정리 ─────────────────────────────

export interface ReviewCleanupOptions {
  /** 심사·격리 확인 계정 이메일(명시한 것만 계정 정리 대상) */
  emails?: string[];
  /** 내부 계정 도메인(기본 review.o4o-retail.invalid). review-…@도메인 계정만 대상 */
  internalDomain?: string;
}

export interface ReviewReport {
  orgs: { id: string; name: string; kind: string; status: string; sandbox: boolean }[];
  /** [심사용] 이름인데 시험·심사용 지정이 꺼진 사업체 수(0 이어야 실제 회원에게 보이지 않는다) */
  notSandbox: number;
  /** 지울 행 수(사업체를 가리키는 표별, cleanup-test-data 의 planCleanup 과 같은 셈) */
  rows: Record<string, number>;
  /** 남기되 사업체 칸이 비워지는 행 수(감사 기록 등) */
  detached: Record<string, number>;
  /** 심사 사업체가 제출한 상품 수(함께 지운다) */
  products: number;
  /** 탈퇴 처리(익명화)할 계정. 이메일은 출력하지 않는다 */
  users: { id: string; source: 'internal' | 'named' }[];
  /** 지우지 않고 남길 계정과 이유 */
  keptUsers: { id: string; reason: string }[];
  /** 지우면 안 되는 사정(있으면 --apply 를 거절한다) */
  blocks: ReviewBlock[];
  /** 그대로 두는 OAuth 클라이언트 등록 수(참고) */
  oauthClients: number;
}

const idList = (ids: string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
const countOf = async (db: Db, q: SQL) => Number((await db.execute<{ n: number }>(q)).rows[0]?.n ?? 0);

/** 이름이 [심사용]으로 시작하는 사업체 */
async function reviewOrgs(db: Db) {
  return (
    await db.execute<{ id: string; name: string; kind: string; status: string; sandbox: boolean }>(
      sql`select id, name, kind::text, status::text, sandbox from organizations where left(name, ${REVIEW_PREFIX.length}) = ${REVIEW_PREFIX} order by created_at, id`,
    )
  ).rows;
}

/** 정리 대상 계정: 내부 도메인의 review-… 계정 + 명시한 이메일. 탈퇴한 계정은 이미 익명화되어 빠진다 */
async function reviewUsers(db: Db, opts: ReviewCleanupOptions) {
  const domain = `@${(opts.internalDomain ?? REVIEW_INTERNAL_DOMAIN).toLowerCase()}`;
  const emails = [...new Set((opts.emails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const rows = (
    await db.execute<{ id: string; email: string }>(sql`
      select id, email from auth_user
      where withdrawn_at is null and (
        (left(email, ${INTERNAL_LOCAL_PREFIX.length}) = ${INTERNAL_LOCAL_PREFIX} and right(email, ${domain.length}) = ${domain})
        ${emails.length ? sql`or email in (${sql.join(emails.map((e) => sql`${e}`), sql`, `)})` : sql``}
      ) order by created_at, id`)
  ).rows;
  return rows.map((r) => ({ id: r.id, source: (emails.includes(r.email) ? 'named' : 'internal') as 'internal' | 'named' }));
}

/** 미리 보기와 확인에 같이 쓰는 계획 */
async function planReview(db: Db, opts: ReviewCleanupOptions): Promise<ReviewReport> {
  const orgs = await reviewOrgs(db);
  const ids = orgs.map((o) => o.id);
  const oauthClients = await countOf(db, sql`select count(*)::int as n from oauth_client`);
  const blocks: ReviewBlock[] = [];
  let rows: Record<string, number> = {};
  let detached: Record<string, number> = {};
  let products = 0;
  if (ids.length) {
    const plan = await planSandboxOrgs(db, ids);
    rows = plan.rows;
    detached = plan.detached;
    products = plan.products;
    blocks.push(...plan.blocks);
  }
  const users: ReviewReport['users'] = [];
  const keptUsers: ReviewReport['keptUsers'] = [];
  for (const u of await reviewUsers(db, opts)) {
    if (await db.query.platformAdmins.findFirst({ where: eq(platformAdmins.userId, u.id), columns: { userId: true } })) {
      keptUsers.push({ id: u.id, reason: '운영자 계정' });
      continue;
    }
    const elsewhere = await countOf(
      db,
      sql`select count(*)::int as n from memberships where user_id = ${u.id} and status = 'active' ${ids.length ? sql`and org_id not in (${idList(ids)})` : sql``}`,
    );
    if (elsewhere) keptUsers.push({ id: u.id, reason: `심사용이 아닌 사업체 ${elsewhere}곳의 구성원` });
    else users.push(u);
  }
  return { orgs, notSandbox: orgs.filter((o) => !o.sandbox).length, rows, detached, products, users, keptUsers, blocks, oauthClients };
}

/** 남아 있는 심사 자료 보기(아무것도 바꾸지 않는다) */
export async function checkReviewEnvironment(db: Db, opts: ReviewCleanupOptions = {}): Promise<ReviewReport> {
  return planReview(db, opts);
}

/**
 * 심사 자료 정리. apply 가 없으면 미리 보기만 한다.
 * 지우는 것: 이름이 [심사용]으로 시작하는 사업체, 그 사업체 자료(외래키 CASCADE), 그 사업체끼리의 발주, 그 사업체가 제출한 상품.
 * 계정은 지우지 않고 탈퇴 처리(익명화)한다: 약관 동의 기록은 고칠 수 없는 증빙이고, 계정을 지우면 그 계정이 등록한
 * OAuth 클라이언트까지 CASCADE 로 지워지기 때문이다. oauth_client 는 건드리지 않는다.
 */
export async function cleanupReviewEnvironment(db: Db, opts: ReviewCleanupOptions & { apply?: boolean } = {}) {
  const plan = await planReview(db, opts);
  if (!opts.apply) return { mode: 'preview' as const, ...plan };
  if (plan.blocks.length) throw new Error(`지울 수 없는 사정이 있습니다:\n${plan.blocks.map((b) => `- ${b.message}`).join('\n')}`);
  const ids = plan.orgs.map((o) => o.id);
  if (ids.length) {
    await db.transaction((tx) => deleteSandboxOrgs(tx, ids));
  }
  // 사업체를 지운 뒤 계정 탈퇴 처리(로그인·세션·외부 AI 연결 해제, 동의 증빙·감사 기록은 남김)
  const withdrawn: string[] = [];
  for (const u of plan.users) {
    await withdrawAccount(db, u.id, { reason: '심사 환경 정리', processedBy: 'review-cleanup', actorUserId: u.id });
    withdrawn.push(u.id);
  }
  return { mode: 'applied' as const, ...plan, withdrawn };
}

// ── 심사 자료 되돌리기(--reset) ─────────────────────────────

/** 심어 둔 자료를 알아보는 값(만들 때와 같은 값) */
const SEEDED = {
  draftMemo: '[심사용] 다음 주 보충 발주 초안',
  /** 보내지 않은 초안의 처음 수량: 보리차 4 · 쌀과자 6 */
  draftItems: [
    { product: PRODUCTS[1]!.name, quantity: 4 },
    { product: PRODUCTS[0]!.name, quantity: 6 },
  ],
  /** 매장 취급상품: 쌀과자·보리차 */
  listings: [PRODUCTS[0]!.name, PRODUCTS[1]!.name],
  storeContent: '[심사용] 쌀과자 매장 안내문',
  supplierContent: '[심사용] 유기농 보리차 진열 안내',
  tradeDocumentNumbers: ['RV-INV-001', 'RV-INV-002', 'RV-INV-003'],
} as const;

export interface ReviewResetReport {
  mode: 'reset-preview' | 'reset-applied';
  /** 되돌릴 것(건수) */
  changes: {
    draftItemsRestored: number;
    extraDraftOrdersDeleted: number;
    extraListingsDeleted: number;
    extraContentsDeleted: number;
    supplierContentReady: number;
    extraTradeDocumentsDeleted: number;
    recruitmentsReopened: number;
    applicationsToPending: number;
    staffCallsReopened: number;
    pendingActionsDeleted: number;
    siteDraftCleared: number;
  };
  /** 자동으로 되돌리지 않는 것(사람이 확인): 보낸 발주, 사진이 붙은 거래명세서, 심어 둔 명세서의 확정 여부 바뀜 등 */
  notReset: string[];
}

/**
 * 심사 사례(8개)를 해 본 뒤 심어 둔 상태로 되돌린다. --apply 가 없으면 미리 보기만 한다.
 * 시험·심사용(sandbox) 지정이 켜진 [심사용] 매장·공급자 자료만 고친다. 실제 사업체 자료는 건드리지 않는다.
 * 되돌리는 것: 보내지 않은 초안 수량, 사례로 더 만든 발주 초안·취급상품·콘텐츠·거래명세서 초안, 모집(모집 중)·신청(대기),
 *   처리한 직원 호출(처리 전), 외부 AI 확인 대기, 홈페이지 초안.
 * 보낸 발주·확정한 명세서는 되돌리지 않고 알린다(공급자 쪽 기록과 통계가 함께 바뀌므로).
 */
export async function resetReviewEnvironment(
  db: Db,
  opts: { apply?: boolean; /** 시험용: 여러 벌이 있을 때 이 심사 매장·공급자만 */ orgs?: { store: string; supplier: string } } = {},
): Promise<ReviewResetReport> {
  const orgs = (await reviewOrgs(db)).filter((o) => o.sandbox);
  const pick = (name: string, id?: string) => {
    const found = orgs.filter((o) => o.name === name && (!id || o.id === id));
    if (found.length > 1) throw new Error(`'${name}' 이 ${found.length}곳입니다. 심사 자료가 여러 벌이면 --cleanup 뒤 다시 만드세요.`);
    return found[0];
  };
  const store = pick(REVIEW_NAMES.store, opts.orgs?.store);
  const supplier = pick(REVIEW_NAMES.supplier, opts.orgs?.supplier);
  if (!store || !supplier) throw new Error('시험·심사용 지정이 켜진 심사 매장·공급자가 없습니다. 먼저 --apply 로 만드세요.');
  // 확인 대기는 이 심사 사업체들(매장·공급자·협업체)만: 같은 심사 계정이 경영자인 시험·심사용 사업체
  const orgIds = (
    await db.execute<{ id: string }>(sql`
      select distinct m2.org_id as id from memberships m1 join memberships m2 on m2.user_id = m1.user_id
      join organizations o on o.id = m2.org_id
      where m1.org_id = ${store.id} and m1.status = 'active' and m2.status = 'active' and o.sandbox`)
  ).rows.map((r) => r.id);

  return db.transaction(async (tx) => {
    const notReset: string[] = [];
    const rows = async <T,>(q: SQL) => (await tx.execute(q)).rows as T[];
    const productIds = new Map(
      (
        await rows<{ id: string; name: string }>(
          sql`select id, name from products where submitted_by_org_id = ${supplier.id} and name in (${sql.join(PRODUCTS.map((p) => sql`${p.name}`), sql`, `)})`,
        )
      ).map((r) => [r.name, r.id]),
    );
    const pid = (name: string) => {
      const id = productIds.get(name);
      if (!id) throw new Error(`심사 상품을 찾지 못했습니다: ${name}`);
      return id;
    };

    // 발주: 심어 둔 초안(메모로 알아본다, 가장 먼저 만든 것)만 남기고 수량을 처음대로
    const drafts = await rows<{ id: string; memo: string | null }>(
      sql`select id, memo from orders where store_org_id = ${store.id} and status = 'draft' order by created_at, id`,
    );
    const kept = drafts.find((d) => d.memo === SEEDED.draftMemo);
    if (!kept) notReset.push('심어 둔 발주 초안이 없습니다(보냈거나 지웠음). 다시 만들려면 --cleanup 뒤 --apply.');
    const extraDrafts = drafts.filter((d) => d !== kept).map((d) => d.id);
    const want = SEEDED.draftItems.map((i) => ({ productId: pid(i.product), quantity: i.quantity }));
    let draftItemsRestored = 0;
    if (kept) {
      const cur = await rows<{ product_id: string; quantity: number }>(sql`select product_id, quantity from order_items where order_id = ${kept.id}`);
      const same = cur.length === want.length && want.every((w) => cur.some((c) => c.product_id === w.productId && Number(c.quantity) === w.quantity));
      if (!same) draftItemsRestored = 1;
    }
    const submitted = await countOf(tx as unknown as Db, sql`select count(*)::int as n from orders where store_org_id = ${store.id} and status <> 'draft'`);
    if (submitted !== REVIEW_COUNTS.submittedOrders) notReset.push(`보낸 발주가 ${submitted}건입니다(처음 ${REVIEW_COUNTS.submittedOrders}건). 보낸 발주는 되돌리지 않습니다.`);

    // 취급상품: 쌀과자·보리차 말고 사례로 더한 것(add_listings·모집 승인)
    const keepListings = SEEDED.listings.map(pid);
    const extraListings = await countOf(
      tx as unknown as Db,
      sql`select count(*)::int as n from store_listings where store_org_id = ${store.id} and product_id not in (${idList(keepListings)})`,
    );

    // 콘텐츠: 매장·공급자의 심어 둔 1건씩 말고(가져온 사본·새 초안) 지운다
    const contents = await rows<{ id: string; org_id: string; title: string; status: string; created_at: Date }>(
      sql`select id, org_id, title, status::text, created_at from content_items where org_id in (${idList([store.id, supplier.id])}) order by created_at, id`,
    );
    const seededContent = (orgId: string, title: string) => contents.find((c) => c.org_id === orgId && c.title === title);
    const keepStore = seededContent(store.id, SEEDED.storeContent);
    const keepSupplier = seededContent(supplier.id, SEEDED.supplierContent);
    const extraContents = contents.filter((c) => c !== keepStore && c !== keepSupplier).map((c) => c.id);
    if (!keepSupplier) notReset.push('공급자 공유 콘텐츠가 없습니다. 다시 만들려면 --cleanup 뒤 --apply.');
    const supplierContentReady = keepSupplier && keepSupplier.status !== 'ready' ? 1 : 0;

    // 거래명세서: 심어 둔 번호 말고 사례로 만든 초안. 사진이 붙은 것과 확정한 것은 그대로 두고 알린다
    const docs = await rows<{ id: string; state: string; no: string | null; photos: number }>(sql`
      select d.id, d.state::text, d.document->>'documentNumber' as no,
        (select count(*)::int from trade_document_photos p where p.document_id = d.id) as photos
      from trade_documents d where d.org_id = ${store.id} order by d.created_at, d.id`);
    const seededNos: readonly string[] = SEEDED.tradeDocumentNumbers;
    const extraDocs = docs.filter((d) => !seededNos.includes(d.no ?? '') && d.state === 'draft' && d.photos === 0).map((d) => d.id);
    for (const d of docs.filter((x) => !seededNos.includes(x.no ?? '') && (x.state !== 'draft' || x.photos > 0))) {
      notReset.push(`사례로 만든 거래명세서 ${d.id}: ${d.state !== 'draft' ? '확정됨' : '사진 있음'} — 그대로 둡니다.`);
    }
    const confirmedSeeded = docs.filter((d) => seededNos.includes(d.no ?? '') && d.state !== 'draft').length;
    if (confirmedSeeded !== REVIEW_COUNTS.confirmedTradeDocuments) {
      notReset.push(`심어 둔 거래명세서 중 확정 ${confirmedSeeded}건(처음 ${REVIEW_COUNTS.confirmedTradeDocuments}건). 확정은 되돌리지 않습니다.`);
    }

    // 모집·신청
    const recruitmentsReopened = await countOf(
      tx as unknown as Db,
      sql`select count(*)::int as n from recruitments where supplier_org_id = ${supplier.id} and status <> 'recruiting'`,
    );
    const applicationsToPending = await countOf(
      tx as unknown as Db,
      sql`select count(*)::int as n from recruitment_applications a join recruitments r on r.id = a.recruitment_id
          where r.supplier_org_id = ${supplier.id} and a.store_org_id = ${store.id} and a.status <> 'pending'`,
    );

    // 직원 호출: 처리한 호출을 처리 전으로(가장 먼저 만든 1건), 확인 대기·홈페이지 초안
    const calls = await rows<{ id: string; status: string }>(sql`select id, status from consult_requests where org_id = ${store.id} order by created_at, id`);
    const firstCall = calls[0];
    const staffCallsReopened = firstCall && firstCall.status !== 'open' ? 1 : 0;
    const pendingActionsDeleted = await countOf(tx as unknown as Db, sql`select count(*)::int as n from ai_pending_actions where org_id in (${idList(orgIds)})`);
    const siteDraftCleared = await countOf(tx as unknown as Db, sql`select count(*)::int as n from store_sites where org_id = ${store.id} and draft is not null`);

    const changes: ReviewResetReport['changes'] = {
      draftItemsRestored,
      extraDraftOrdersDeleted: extraDrafts.length,
      extraListingsDeleted: extraListings,
      extraContentsDeleted: extraContents.length,
      supplierContentReady,
      extraTradeDocumentsDeleted: extraDocs.length,
      recruitmentsReopened,
      applicationsToPending,
      staffCallsReopened,
      pendingActionsDeleted,
      siteDraftCleared,
    };
    if (!opts.apply) return { mode: 'reset-preview' as const, changes, notReset };

    if (kept && draftItemsRestored) {
      await tx.execute(sql`delete from order_items where order_id = ${kept.id}`);
      for (const w of want) await tx.execute(sql`insert into order_items (order_id, product_id, quantity) values (${kept.id}, ${w.productId}, ${w.quantity})`);
      await tx.execute(sql`update orders set updated_at = now() where id = ${kept.id}`);
    }
    if (extraDrafts.length) await tx.execute(sql`delete from orders where id in (${idList(extraDrafts)}) and status = 'draft'`);
    await tx.execute(sql`delete from store_listings where store_org_id = ${store.id} and product_id not in (${idList(keepListings)})`);
    if (extraContents.length) await tx.execute(sql`delete from content_items where id in (${idList(extraContents)})`);
    if (keepSupplier && supplierContentReady) await tx.execute(sql`update content_items set status = 'ready', updated_at = now() where id = ${keepSupplier.id}`);
    if (extraDocs.length) await tx.execute(sql`delete from trade_documents where id in (${idList(extraDocs)}) and state = 'draft'`);
    await tx.execute(sql`update recruitments set status = 'recruiting', updated_at = now() where supplier_org_id = ${supplier.id} and status <> 'recruiting'`);
    await tx.execute(sql`
      update recruitment_applications a set status = 'pending', decision_reason = null, decided_by = null, decided_at = null, updated_at = now()
      from recruitments r where r.id = a.recruitment_id and r.supplier_org_id = ${supplier.id} and a.store_org_id = ${store.id} and a.status <> 'pending'`);
    if (firstCall && staffCallsReopened) await tx.execute(sql`update consult_requests set status = 'open', done_by = null, done_at = null where id = ${firstCall.id}`);
    await tx.execute(sql`delete from ai_pending_actions where org_id in (${idList(orgIds)})`);
    await tx.execute(sql`update store_sites set draft = null, draft_updated_at = null where org_id = ${store.id} and draft is not null`);
    await audit(tx, { actorUserId: null, orgId: store.id, action: 'review.reset', targetType: 'organization', targetId: store.id, detail: changes });
    return { mode: 'reset-applied' as const, changes, notReset };
  });
}

// ── 운영 격리 점검(읽기 전용) ─────────────────────────────

/**
 * 실제 회원 쪽과 시험·심사용 쪽이 섞인 자료가 있는지 센다. 아무것도 바꾸지 않는다.
 * 목록 화면은 보는 사람의 쪽으로 거르므로(db/sandbox.ts), 섞인 연결 행과 실제 사업체 소유의 [심사용] 자료가 0 이면
 * 실제 회원 화면에 [심사용] 자료가 나오지 않는다. 이메일·이름은 출력하지 않는다.
 */
export async function checkIsolation(db: Db) {
  const side = (orgCol: SQL) => sql`coalesce((select o.sandbox from organizations o where o.id = ${orgCol}), false)`;
  const userSide = (userCol: SQL) =>
    sql`exists (select 1 from memberships m join organizations o on o.id = m.org_id where m.user_id = ${userCol} and m.status = 'active' and o.sandbox)`;
  const n = (q: SQL) => countOf(db, sql`select count(*)::int as n from ${q}`);
  const prefix = `${REVIEW_PREFIX}%`;
  const leaks = {
    reviewOrgsNotSandbox: await n(sql`organizations where left(name, ${REVIEW_PREFIX.length}) = ${REVIEW_PREFIX} and not sandbox`),
    usersOnBothSides: await n(sql`(
      select m.user_id from memberships m join organizations o on o.id = m.org_id where m.status = 'active'
      group by m.user_id having bool_or(o.sandbox) and bool_or(not o.sandbox)) x`),
    listings: await n(sql`store_listings x join products p on p.id = x.product_id where ${side(sql`x.store_org_id`)} <> ${side(sql`p.submitted_by_org_id`)}`),
    offers: await n(sql`supplier_offers x join products p on p.id = x.product_id where ${side(sql`x.supplier_org_id`)} <> ${side(sql`p.submitted_by_org_id`)}`),
    orders: await n(sql`orders x where ${side(sql`x.store_org_id`)} <> ${side(sql`x.supplier_org_id`)}`),
    cooperativeMemberships: await n(sql`cooperative_memberships x where ${side(sql`x.cooperative_org_id`)} <> ${side(sql`x.store_org_id`)}`),
    supplyProposals: await n(sql`coop_supply_proposals x where ${side(sql`x.cooperative_org_id`)} <> ${side(sql`x.supplier_org_id`)}`),
    recruitmentApplications: await n(
      sql`recruitment_applications x join recruitments r on r.id = x.recruitment_id where ${side(sql`x.store_org_id`)} <> ${side(sql`r.supplier_org_id`)}`,
    ),
    fundingParticipants: await n(
      sql`funding_participants x join fundings f on f.id = x.funding_id where ${side(sql`x.store_org_id`)} <> ${side(sql`f.supplier_org_id`)}`,
    ),
    campaignParticipations: await n(
      sql`campaign_participations x join campaigns c on c.id = x.campaign_id where ${userSide(sql`x.user_id`)} <> ${side(sql`c.supplier_org_id`)}`,
    ),
    importedContents: await n(sql`content_items x where x.source_org_id is not null and ${side(sql`x.org_id`)} <> ${side(sql`x.source_org_id`)}`),
    openForumPostsBySandbox: await n(
      sql`community_posts x join community_forums f on f.id = x.forum_id where f.kind = 'open' and ${userSide(sql`x.author_id`)}`,
    ),
    openForumCommentsBySandbox: await n(
      sql`community_comments x join community_posts p on p.id = x.post_id join community_forums f on f.id = p.forum_id where f.kind = 'open' and ${userSide(sql`x.author_id`)}`,
    ),
    // 시험·심사용 매장에 실제 회원이 남긴 문의(시험 매장 문의는 시험·심사용 회원만 보낼 수 있다).
    // 공용 체험(Demo) 계정이 Demo 매장에 남긴 문의는 허용된 경로라 세지 않는다(demo.ts, Demo 매장은 시험·심사용 사업체)
    storeMessagesFromReal: await n(
      sql`store_messages x where ${side(sql`x.org_id`)} and not exists (select 1 from auth_user u where u.id = x.user_id and u.sandbox) and not ${userSide(sql`x.user_id`)}
        and not (coalesce((select o.demo from organizations o where o.id = x.org_id), false) and exists (select 1 from auth_user u where u.id = x.user_id and u.demo))`,
    ),
    privateForumsMixed: await n(sql`(
      select fm.forum_id from community_forum_members fm group by fm.forum_id
      having bool_or(${userSide(sql`fm.user_id`)}) and bool_or(not ${userSide(sql`fm.user_id`)})) x`),
    reviewNamedOwnedByReal: await n(sql`(
      select id from products where name like ${prefix} and not ${side(sql`submitted_by_org_id`)}
      union all select id from recruitments where title like ${prefix} and not ${side(sql`supplier_org_id`)}
      union all select id from fundings where title like ${prefix} and not ${side(sql`supplier_org_id`)}
      union all select id from campaigns where title like ${prefix} and not ${side(sql`supplier_org_id`)}
      union all select id from content_items where title like ${prefix} and not ${side(sql`org_id`)}) x`),
  };
  const info = {
    sandboxOrgs: await n(sql`organizations where sandbox`),
    sandboxOrgsWithoutReviewName: await n(sql`organizations where sandbox and left(name, ${REVIEW_PREFIX.length}) <> ${REVIEW_PREFIX}`),
  };
  const total = Object.values(leaks).reduce((a, b) => a + b, 0);
  return { mode: 'isolation-check' as const, ok: total === 0, total, leaks, info };
}

function argValue(args: string[], name: string) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const reviewerEmail = argValue(args, '--reviewer');
  const isolationEmail = argValue(args, '--isolation');
  const internalDomain = argValue(args, '--internal-domain');
  const apply = args.includes('--apply');
  const emailOk = (e?: string) => !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  const usage =
    '사용법: REVIEW_PASSWORD=... [REVIEW_ISOLATION_PASSWORD=...] node dist/scripts/review-seed.js --reviewer <이메일> [--isolation <이메일>] [--apply]\n' +
    '       node dist/scripts/review-seed.js --check | --isolation-check | --reset [--apply] | --cleanup [--apply] [--reviewer <이메일>] [--isolation <이메일>]';
  if ((reviewerEmail && !emailOk(reviewerEmail)) || (isolationEmail && !emailOk(isolationEmail))) {
    console.error(usage);
    process.exit(1);
  }

  if (args.includes('--check') || args.includes('--cleanup') || args.includes('--isolation-check') || args.includes('--reset')) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL 이 없습니다.');
    const { createDb } = await import('../db/client.js');
    const { db, pool } = createDb(url, { max: 2 });
    try {
      const opts = { emails: [reviewerEmail, isolationEmail].filter((e): e is string => !!e), internalDomain };
      // 사업체 이름·건수·계정 ID 만 출력한다(이메일·비밀값 없음)
      if (args.includes('--reset')) {
        const out = await resetReviewEnvironment(db, { apply });
        console.log(JSON.stringify(out, null, 2));
        return;
      }
      if (args.includes('--isolation-check')) {
        const out = await checkIsolation(db);
        console.log(JSON.stringify(out, null, 2));
        if (!out.ok) process.exitCode = 1;
        return;
      }
      const out = args.includes('--check') ? { mode: 'check', ...(await checkReviewEnvironment(db, opts)) } : await cleanupReviewEnvironment(db, { ...opts, apply });
      console.log(JSON.stringify(out, null, 2));
      if (args.includes('--check') && 'notSandbox' in out && out.notSandbox > 0) process.exitCode = 1;
      if (!apply && 'blocks' in out && out.blocks.length) process.exitCode = 2;
    } finally {
      await pool.end();
    }
    return;
  }

  if (!reviewerEmail) {
    console.error(usage);
    process.exit(1);
  }
  const { loadEnv } = await import('../env.js');
  const { buildApp } = await import('../app.js');
  const { siteInfo } = await import('../http/spaces.js');
  const env = loadEnv({ ...process.env, SPACES_ENABLED: 'false', RATE_LIMITS: 'off' });
  // 운영 서비스와 같은 호스트 나누기를 거치므로 서버 안 요청도 대표 주소·공개 주소 호스트로 보낸다
  const site = siteInfo(env);
  const origin = site.apex;
  if (!apply) {
    console.log(
      JSON.stringify(
        { preview: true, reviewerEmail: reviewerEmail.toLowerCase(), isolation: isolationEmail?.toLowerCase() ?? null, create: REVIEW_NAMES, counts: REVIEW_COUNTS, note: '--apply 를 붙이면 만듭니다' },
        null,
        2,
      ),
    );
    return;
  }
  const password = process.env.REVIEW_PASSWORD;
  if (!password) throw new Error('REVIEW_PASSWORD 가 없습니다(Secret Manager 로 넘기세요).');
  const isolationPassword = process.env.REVIEW_ISOLATION_PASSWORD;
  if (isolationEmail && !isolationPassword) throw new Error('REVIEW_ISOLATION_PASSWORD 가 없습니다(Secret Manager 로 넘기세요).');
  // 메일·카카오·AI·파일 저장은 쓰지 않는다(가상 계정에 메일을 보내지 않음)
  const built = await buildApp(env, { logger: false, mailer: null, kakao: null, gemini: null, voice: null, files: null });
  try {
    await built.app.ready();
    const result = await seedReviewEnvironment(built.app, built.db, {
      reviewerEmail,
      reviewerPassword: password,
      origin,
      publicOrigin: site.publicOrigin,
      ...(isolationEmail ? { isolationEmail, isolationPassword } : {}),
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await built.app.close();
  }
}

// 경로 구분자까지 본다: retail-review-seed 처럼 이름이 review-seed 로 끝나는 다른 스크립트에서 이 명령이 함께 실행되지 않게
if (process.argv[1]?.match(/(^|[\\/])review-seed\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
