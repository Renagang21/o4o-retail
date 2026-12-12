import { orgKindLabel, refundPaymentInput, createSubsidyInput, updateSubsidyInput, PRICE_INCREASE_NOTICE_DAYS, pgReadinessKeys, priceConsentInput, registerCardInput, setPriceInput, type OrgKind, type PgReadinessKey, type PolicyKind } from '@o4o-retail/shared';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { RETRY_DAYS, type Billing } from '../billing/service.js';
import { organizations, payments, subscriptionPrices, subscriptions, subsidyRecords } from '../db/schema/index.js';
import { requireOrg, requireAdminWork, type RequestContext } from '../http/context.js';
import { hasPermission } from '../http/permissions.js';
import { csvRows, kstText, sendCsv } from '../http/csv.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { notify } from '../notify.js';
import { kstToday, livePolicies, phaseOf } from '../policy.js';

/**
 * 단일 기본 SaaS 구독·결제.
 * 화면에 토스 clientKey(공개 키)만 내려주고, 시크릿 키·빌링키는 서버 밖으로 나가지 않는다.
 */
export function billingRoutes(app: FastifyInstance, ctx: RequestContext, billing: Billing, tossClientKey: string | null) {
  const { db } = ctx;

  app.get('/api/org/billing', async (request) => {
    const scope = await requireOrg(ctx, request, 'billing.read');
    const overview = await billing.overview(scope.org.id);
    return {
      ...overview,
      clientKey: tossClientKey,
      // customerKey 는 카드 등록창에 필요하므로 경영자에게만 준다.
      subscription: { ...overview.subscription, customerKey: hasPermission(scope.org.kind, scope.role, 'billing.manage') ? overview.subscription.customerKey : null },
    };
  });

  app.post('/api/org/billing/card', async (request) => {
    const scope = await requireOrg(ctx, request, 'billing.manage');
    const input = registerCardInput.parse(request.body);
    const { payment } = await billing.registerCard(scope.org.id, scope.actor.userId, input);
    return { payment: payment && { status: payment.status, amountWon: payment.amountWon, failureMessage: payment.failureMessage } };
  });

  /** 이용료 인상·유료 전환 동의·거부(경영자). 결제 전 30일 안에만 받는다 */
  app.post('/api/org/billing/price-consent', async (request) => {
    const scope = await requireOrg(ctx, request, 'billing.manage');
    const input = priceConsentInput.parse(request.body);
    const priceConsent = await billing.decidePriceConsent(scope.org.id, scope.actor.userId, input, {
      ip: request.ip ?? null,
      userAgent: String(request.headers['user-agent'] ?? '') || null,
    });
    return { priceConsent };
  });

  app.post('/api/org/billing/:action', async (request) => {
    const scope = await requireOrg(ctx, request, 'billing.manage');
    const { action } = z.object({ action: z.enum(['cancel', 'resume']) }).parse(request.params);
    await billing.setCancelAtPeriodEnd(scope.org.id, scope.actor.userId, action === 'cancel');
    return { ok: true };
  });

  /** 토스 웹훅: 인증 없이 들어오므로 본문을 믿지 않고 결제 조회로 다시 확인한다. */
  app.post('/api/billing/toss/webhook', async (request) => billing.handleWebhook(request.body));

  /**
   * 공개 이용요금 (로그인 없이). PG 심사·가입 전 안내용.
   * 가격은 운영자가 정한 값만 보이고, 정하지 않았으면 null 이다(코드에 금액을 두지 않음).
   */
  app.get('/api/public/pricing', async () => {
    const [price, next] = await Promise.all([billing.currentPrice(), billing.nextPrice()]);
    return {
      planName: '기본 이용료',
      unit: 'store',
      period: 'month',
      priceWon: price?.amountWon ?? null,
      nextPrice: next ? { amountWon: next.amountWon, effectiveFrom: next.effectiveFrom } : null,
      vatIncluded: true,
      retryDays: RETRY_DAYS,
    };
  });

  // ── 운영자 ─────────────────────────────────────────
  /** PG(토스페이먼츠) 신청 전 점검: 공개 화면에 있어야 할 정보가 채워졌는지 */
  app.get('/api/admin/pg-readiness', async (request) => {
    await requireAdminWork(ctx, request, 'admin.billing.pg');
    const [profileRow, published, price] = await Promise.all([
      db.query.legalProfile.findFirst(),
      livePolicies(db, { audience: 'all' }),
      billing.currentPrice(),
    ]);
    const profile = profileRow?.data ?? {};
    // 공개 화면에 지금 시행 중인 판(전체 회원 대상)이 있어야 한다
    const today = kstToday();
    const kinds = new Set(published.filter((p) => phaseOf(p, today) === 'current').map((p) => p.kind));
    const ok: Record<PgReadinessKey, boolean> = Object.fromEntries(
      pgReadinessKeys.map((k) => {
        if (k.startsWith('profile.')) return [k, Boolean(profile[k.slice('profile.'.length)]?.trim())];
        if (k.startsWith('policy.')) return [k, kinds.has(k.slice('policy.'.length) as PolicyKind)];
        if (k === 'price') return [k, price !== null];
        return [k, billing.configured && Boolean(tossClientKey)];
      }),
    ) as Record<PgReadinessKey, boolean>;
    return { items: pgReadinessKeys.map((key) => ({ key, ok: ok[key] })), ready: Object.values(ok).every(Boolean) };
  });


  app.get('/api/admin/billing', async (request) => {
    await requireAdminWork(ctx, request, 'usage.billing');
    const [price, history, subs] = await Promise.all([
      billing.currentPrice(),
      db.query.subscriptionPrices.findMany({ orderBy: desc(subscriptionPrices.effectiveFrom), limit: 20 }),
      billing.adminSubscriptions(),
    ]);
    return { priceWon: price?.amountWon ?? null, priceHistory: history, subscriptions: subs.rows };
  });

  app.get('/api/admin/billing/payments', async (request) => {
    await requireAdminWork(ctx, request, 'usage.billing');
    const { orgId } = z.object({ orgId: z.uuid().optional() }).parse(request.query);
    return billing.adminPayments(orgId);
  });

  app.get('/api/admin/payments/:id/refund-quote', async (request) => {
    await requireAdminWork(ctx, request, 'admin.billing.refund');
    return billing.refundQuote(z.object({ id: z.uuid() }).parse(request.params).id);
  });

  /** 고객센터 환불 요청을 확인한 뒤 실행한다(해지·환불 정책 제6~9조). 결제 대금은 SaaS 이용료만 */
  app.post('/api/admin/payments/:id/refund', async (request) => {
    const admin = await requireAdminWork(ctx, request, 'admin.billing.refund');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return billing.refund(id, admin.userId, refundPaymentInput.parse(request.body));
  });

  app.post('/api/admin/billing/price', async (request, reply) => {
    const actor = await requireAdminWork(ctx, request, 'admin.billing.price');
    const input = setPriceInput.parse(request.body);
    const effectiveFrom = input.effectiveFrom ? new Date(input.effectiveFrom) : new Date();
    const before = await billing.currentPrice(effectiveFrom);
    // 이용 중인 매장(자동결제 대상)에게 알린다. 인상은 30일 전까지 알려야 한다.
    const payers = await db
      .select({ orgId: subscriptions.orgId })
      .from(subscriptions)
      .where(inArray(subscriptions.status, ['active', 'past_due']));
    const increase = before !== null && input.amountWon > before.amountWon;
    if (increase && payers.length) {
      const min = new Date(Date.now() + PRICE_INCREASE_NOTICE_DAYS * 86_400_000);
      if (effectiveFrom < min) {
        throw badRequest(
          'PRICE_NOTICE_PERIOD',
          `이용 중인 매장이 있어 이용료 인상은 ${PRICE_INCREASE_NOTICE_DAYS}일 이상 앞서 알려야 합니다. 적용 시각을 ${kstToday(min)} 이후로 정하세요.`,
        );
      }
    }
    const row = await db.transaction(async (tx) => {
      const [created] = await tx.insert(subscriptionPrices).values({ amountWon: input.amountWon, effectiveFrom, createdBy: actor.userId }).returning();
      if (before && before.amountWon !== input.amountWon) {
        const day = kstToday(effectiveFrom);
        for (const p of payers) {
          await notify(tx, {
            orgId: p.orgId,
            kind: 'billing.price_change',
            audience: 'managers',
            message: `월 이용료가 ${day} 이후 결제분부터 ${before.amountWon.toLocaleString('ko-KR')}원에서 ${input.amountWon.toLocaleString('ko-KR')}원(부가세 포함)으로 바뀝니다.${increase ? ' 오른 금액은 각 매장의 결제일 전 30일 안에 경영자가 ‘구독·결제’에서 동의해야 결제됩니다. 동의하지 않으면 결제되지 않고 그 결제일에 구독이 끝납니다.' : ''}`,
            targetType: 'price',
            targetId: created!.id,
          });
        }
      }
      await audit(tx, { actorUserId: actor.userId, action: 'billing.price_set', targetType: 'price', targetId: created!.id, detail: { amountWon: input.amountWon, previousWon: before?.amountWon ?? null, noticed: payers.length } });
      return created!;
    });
    return reply.status(201).send(row);
  });

  app.get('/api/admin/subsidies', async (request) => {
    await requireAdminWork(ctx, request, 'usage.billing');
    return db
      .select({
        id: subsidyRecords.id,
        orgId: subsidyRecords.orgId,
        orgName: organizations.name,
        programName: subsidyRecords.programName,
        startsOn: subsidyRecords.startsOn,
        endsOn: subsidyRecords.endsOn,
        note: subsidyRecords.note,
        used: sql<number>`(select count(*)::int from ${payments} where ${payments.subsidyRecordId} = ${subsidyRecords.id})`,
      })
      .from(subsidyRecords)
      .innerJoin(organizations, eq(organizations.id, subsidyRecords.orgId))
      .orderBy(desc(subsidyRecords.startsOn))
      .limit(200);
  });

  app.post('/api/admin/subsidies', async (request, reply) => {
    const actor = await requireAdminWork(ctx, request, 'admin.billing.price');
    const input = createSubsidyInput.parse(request.body);
    const org = await db.query.organizations.findFirst({ where: eq(organizations.id, input.orgId) });
    if (!org || org.kind !== 'store') throw notFound('매장');
    return reply.status(201).send(await billing.addSubsidy(actor.userId, input));
  });

  /**
   * 지원사업 기간 고치기·지우기. 이미 지원사업으로 처리한(0원) 이용기간이 있으면
   * 그 기간의 시작일이 새 범위 밖으로 나가게 고칠 수 없고, 지울 수도 없다(증빙이 어긋나므로).
   */
  const idParam = z.object({ id: z.uuid() });
  async function subsidyUse(id: string) {
    const [u] = await db
      .select({
        n: sql<number>`count(*)::int`,
        first: sql<string | null>`min((${payments.periodStart} at time zone 'Asia/Seoul')::date)::text`,
        last: sql<string | null>`max((${payments.periodStart} at time zone 'Asia/Seoul')::date)::text`,
      })
      .from(payments)
      .where(eq(payments.subsidyRecordId, id));
    return { n: u?.n ?? 0, first: u?.first ?? null, last: u?.last ?? null };
  }
  app.patch('/api/admin/subsidies/:id', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.billing.price');
    const { id } = idParam.parse(request.params);
    const input = updateSubsidyInput.parse(request.body);
    const before = await db.query.subsidyRecords.findFirst({ where: eq(subsidyRecords.id, id) });
    if (!before) throw notFound('지원사업 기간');
    const used = await subsidyUse(id);
    if (used.first && (input.startsOn > used.first || input.endsOn < used.last!)) {
      throw conflict('SUBSIDY_IN_USE', `이미 지원사업으로 처리한 이용기간(${used.first}~${used.last} 시작분)이 새 기간 밖으로 나갑니다.`, `시작일은 ${used.first} 이전, 종료일은 ${used.last} 이후로 정하세요.`);
    }
    const [row] = await db
      .update(subsidyRecords)
      .set({ programName: input.programName, startsOn: input.startsOn, endsOn: input.endsOn, note: input.note ?? null })
      .where(eq(subsidyRecords.id, id))
      .returning();
    await audit(db, {
      actorUserId: actor.userId,
      orgId: before.orgId,
      action: 'billing.subsidy_update',
      targetType: 'subsidy',
      targetId: id,
      detail: { before: { programName: before.programName, startsOn: before.startsOn, endsOn: before.endsOn }, after: { programName: input.programName, startsOn: input.startsOn, endsOn: input.endsOn } },
    });
    return row!;
  });
  app.delete('/api/admin/subsidies/:id', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.billing.price');
    const { id } = idParam.parse(request.params);
    const before = await db.query.subsidyRecords.findFirst({ where: eq(subsidyRecords.id, id) });
    if (!before) throw notFound('지원사업 기간');
    if ((await subsidyUse(id)).n > 0) throw conflict('SUBSIDY_IN_USE', '이미 지원사업으로 처리한 이용기간이 있어 지울 수 없습니다.', '종료일을 앞당겨 남은 기간만 줄이세요.');
    await db.delete(subsidyRecords).where(eq(subsidyRecords.id, id));
    await audit(db, { actorUserId: actor.userId, orgId: before.orgId, action: 'billing.subsidy_delete', targetType: 'subsidy', targetId: id, detail: { programName: before.programName, startsOn: before.startsOn, endsOn: before.endsOn } });
    return { ok: true };
  });

  /**
   * 이용실적: 감사로그 기준 사업체별 업무 기록 수·이용 일수·마지막 이용일, 내장 AI 요청 수, 완료한 PC 업무 수.
   * 지원사업 실사용 증빙의 기초 자료이며, 가공·추정 값은 넣지 않는다.
   */
  /**
   * 사업체별 이용 실적(스마트상점·지원사업 증빙). 기간: days(최근 N일) 또는 from~to(한국 날짜).
   * 업무 기록(감사로그)을 기능별로 나눠 세고, 내장 AI 요청·PC 업무·QR 조회수를 더한다. 모두 실제 기록이다.
   * 외부 AI 의 조회 호출은 기록하지 않아 세지 않는다(쓰기 호출은 mcpWrites).
   */
  app.get('/api/admin/usage', async (request, reply) => {
    await requireAdminWork(ctx, request, 'usage.report');
    const q = z
      .object({
        days: z.coerce.number().int().min(1).max(365).default(30),
        from: z.iso.date().optional(),
        to: z.iso.date().optional(),
        format: z.enum(['json', 'csv']).default('json'),
      })
      .refine((v) => !v.from || !v.to || v.from <= v.to, { message: '시작일이 종료일보다 늦습니다.' })
      .parse(request.query);
    const to = q.to ?? kstToday();
    const from = q.from ?? kstToday(new Date(Date.now() - (q.days - 1) * 86_400_000));
    const res = await db.execute<UsageRow>(sql`
      with r as (select (${from}::date)::timestamp at time zone 'Asia/Seoul' as s, (${to}::date + 1)::timestamp at time zone 'Asia/Seoul' as e),
      a as (
        select org_id, count(*)::int as actions,
          count(distinct date_trunc('day', created_at at time zone 'Asia/Seoul'))::int as active_days,
          max(created_at) as last_at,
          count(*) filter (where split_part(action, '.', 1) in ('order', 'supplier_order'))::int as orders,
          count(*) filter (where split_part(action, '.', 1) in ('listing', 'offer', 'product', 'product_info', 'supplier'))::int as products,
          count(*) filter (where split_part(action, '.', 1) = 'trade_document')::int as ledger,
          count(*) filter (where split_part(action, '.', 1) in ('content', 'content_asset', 'qr', 'screen', 'site', 'product_guide'))::int as content,
          count(*) filter (where split_part(action, '.', 1) in ('recruitment', 'funding', 'campaign', 'cooperative', 'coop_notice'))::int as cooperation,
          count(*) filter (where action = 'mcp.write')::int as mcp_writes
        from audit_logs, r where org_id is not null and created_at >= r.s and created_at < r.e group by org_id),
      ai as (select org_id, count(*)::int as n from ai_usage_logs, r where created_at >= r.s and created_at < r.e group by org_id),
      pc as (select org_id, count(*)::int as n from pc_jobs, r where status = 'completed' and finished_at >= r.s and finished_at < r.e group by org_id)
      select o.id as org_id, o.name, o.kind,
        coalesce(a.actions, 0) as actions, coalesce(a.active_days, 0) as active_days, a.last_at,
        coalesce(a.orders, 0) as orders, coalesce(a.products, 0) as products, coalesce(a.ledger, 0) as ledger,
        coalesce(a.content, 0) as content, coalesce(a.cooperation, 0) as cooperation, coalesce(a.mcp_writes, 0) as mcp_writes,
        coalesce(ai.n, 0) as ai_requests, coalesce(pc.n, 0) as pc_tasks
      from organizations o
      left join a on a.org_id = o.id
      left join ai on ai.org_id = o.id
      left join pc on pc.org_id = o.id
      -- 시험·심사용 사업체는 지원사업 증빙 실적에 넣지 않는다
      where not o.sandbox and (a.org_id is not null or ai.org_id is not null or pc.org_id is not null)
      order by coalesce(a.actions, 0) desc
      limit 2000`);
    if (q.format === 'csv') {
      return sendCsv(
        reply,
        `usage-${from}-${to}.csv`,
        csvRows(
          ['사업체', '종류', '업무 기록', '이용한 날', '마지막 이용', '발주', '상품', '거래장', '콘텐츠·QR', '협력', '외부 AI 쓰기', '업무 AI 요청', 'PC 업무'],
          res.rows.map((r) => [r.name, orgKindLabel[r.kind as OrgKind] ?? r.kind, r.actions, r.active_days, r.last_at ? kstText(new Date(r.last_at)) : '', r.orders, r.products, r.ledger, r.content, r.cooperation, r.mcp_writes, r.ai_requests, r.pc_tasks]),
        ),
      );
    }
    return { days: q.days, from, to, rows: res.rows };
  });
}

interface UsageRow {
  [k: string]: unknown;
  org_id: string;
  name: string;
  kind: string;
  actions: number;
  active_days: number;
  last_at: string | null;
  orders: number;
  products: number;
  ledger: number;
  content: number;
  cooperation: number;
  mcp_writes: number;
  ai_requests: number;
  pc_tasks: number;
}
