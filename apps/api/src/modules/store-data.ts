import {
  normalizeGtin,
  pcSourceStale,
  storeDataExportQuery,
  storeDataImportInput,
  storeDataRecommendQuery,
  storeDataSettingsInput,
  storeDataSummaryQuery,
  storeItemKey,
  type StoreDataImportInput,
  type StoreDataKind,
} from '@o4o-retail/shared';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db } from '../db/client.js';
import { sameSandboxAsOrg, verifiedProductForOrg } from '../db/sandbox.js';
import {
  pcJobs,
  pcProcedureRuns,
  products,
  storeDataImports,
  storeDataSettings,
  storeListings,
  storeSalesDaily,
  storeStockSnapshots,
  supplierOffers,
  organizations,
} from '../db/schema/index.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { csvRows, sendCsv } from '../http/csv.js';
import { AppError, notFound } from '../http/errors.js';
import { kstToday } from '../time.js';

/*
 * 매장 판매·재고 수집 (대표자 결정 12 A). POS 가 원본이고, 여기는 POS 가 내보낸 자료의 날짜별 사본이다.
 * - 경영자가 수집을 켜야 가져올 수 있다. 판매 금액은 경영자가 허용했을 때만 받는다.
 * - 같은 기간을 다시 가져오면 그 기간 기록을 바꾼다(재고는 그날 기준 재고를 바꾼다).
 * - 상품은 표준 바코드 → 매장 취급상품 바코드·상품명 순으로 공통 상품에 이어 두고, 못 이으면 이름 그대로 둔다.
 * - 발주 추천은 '평균 판매량 × 갖출 일수 − 현재 재고' 계산값일 뿐이다. 발주는 사람이 발주 화면에서 한다.
 */

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const nameKeySql = sql`regexp_replace(lower(${products.name}), '\\s+', '', 'g')`;
const lockKey = (orgId: string) => sql`select pg_advisory_xact_lock(hashtext(${`store-data:${orgId}`}))`;

export async function storeDataSettingsOf(db: Db, orgId: string) {
  const [s] = await db.select().from(storeDataSettings).where(eq(storeDataSettings.orgId, orgId));
  return { enabled: s?.enabled ?? false, collectAmount: s?.collectAmount ?? false, updatedAt: s?.updatedAt ?? null };
}

const notEnabled = () =>
  new AppError(409, 'STORE_DATA_DISABLED', '판매·재고 수집이 꺼져 있습니다.', "경영자가 '판매·재고' 화면에서 수집을 켜야 가져올 수 있습니다.");

/** 바코드·상품명으로 공통 상품 찾기(매장 취급상품 우선, 그다음 검수된 표준 바코드) */
async function matchProducts(db: Db, storeOrgId: string, gtins: string[], codes: string[], names: string[]) {
  const barcodes = [...new Set([...gtins, ...codes])];
  const keys = [...new Set(names)];
  const listed = barcodes.length || keys.length
    ? await db
        .select({ id: products.id, barcode: products.barcode, key: sql<string>`${nameKeySql}` })
        .from(storeListings)
        .innerJoin(products, eq(products.id, storeListings.productId))
        .where(
          and(
            eq(storeListings.storeOrgId, storeOrgId),
            sql`(${barcodes.length ? inArray(products.barcode, barcodes) : sql`false`} or ${keys.length ? sql`${nameKeySql} in ${keys}` : sql`false`})`,
          ),
        )
    : [];
  const verified = gtins.length
    ? await db.select({ id: products.id, barcode: products.barcode }).from(products).where(and(verifiedProductForOrg(storeOrgId), inArray(products.barcode, gtins)))
    : [];
  const byBarcode = new Map<string, string>();
  for (const p of verified) if (p.barcode) byBarcode.set(p.barcode, p.id);
  for (const p of listed) if (p.barcode) byBarcode.set(p.barcode, p.id);
  // 같은 이름의 취급상품이 둘이면 잇지 않는다
  const nameHits = new Map<string, string | null>();
  for (const p of listed) nameHits.set(p.key, nameHits.has(p.key) && nameHits.get(p.key) !== p.id ? null : p.id);
  return { byBarcode, byName: nameHits };
}

/** 매장 PC 엑셀 읽기 결과가 파일 끝까지 읽었는지(연결 프로그램이 센 전체 줄 수 기준) */
function sheetReadOf(result: unknown) {
  const r = (result ?? {}) as { rows?: unknown; totalRows?: unknown; truncated?: unknown };
  const rows = Array.isArray(r.rows) ? r.rows.length : 0;
  const total = typeof r.totalRows === 'number' ? r.totalRows : rows;
  return { rows, total, truncated: r.truncated === true || total > rows };
}
const truncatedSource = (rows: number, total: number) =>
  new AppError(
    400,
    'STORE_DATA_SOURCE_TRUNCATED',
    `파일 ${total}줄 중 앞 ${rows}줄만 읽어 저장하지 않았습니다. 기존 기록은 그대로입니다.`,
    '매장 PC 화면에서 읽을 줄 수를 늘려 파일 전체를 다시 읽거나, POS 에서 기간을 줄여 다시 내보낸 파일을 읽으세요.',
  );

export async function importStoreData(db: Db, scope: OrgScope, input: StoreDataImportInput) {
  const settings = await storeDataSettingsOf(db, scope.org.id);
  if (!settings.enabled) throw notEnabled();
  if (input.kind === 'sales' && !settings.collectAmount && input.rows.some((r) => r.amountWon !== undefined)) {
    throw new AppError(400, 'STORE_DATA_FIELD_NOT_ALLOWED', '판매 금액은 받지 않도록 설정되어 있습니다.', '금액 열을 고르지 않거나, 경영자가 설정에서 금액 수집을 켜세요.');
  }
  if (input.kind === 'stock' && input.rows.some((r) => r.amountWon !== undefined || (r.day && r.day !== input.from))) {
    throw new AppError(400, 'VALIDATION_ERROR', '재고 자료에는 금액·다른 날짜를 넣지 않습니다.');
  }
  if (input.pcJobId) {
    const [job] = await db
      .select({ id: pcJobs.id, result: pcJobs.result, runId: pcJobs.runId, stepIndex: pcJobs.stepIndex })
      .from(pcJobs)
      .where(and(eq(pcJobs.id, input.pcJobId), eq(pcJobs.orgId, scope.org.id), eq(pcJobs.kind, 'excel.read'), eq(pcJobs.status, 'completed')));
    if (!job) throw new AppError(400, 'PC_JOB_NOT_FOUND', '이 사업체에서 완료된 매장 PC 엑셀 읽기 업무가 아닙니다.');
    // 파일 끝까지 읽지 못한 표로 기간 기록을 바꾸면 마지막 날 판매가 빠진 채 저장된다(화면을 거치지 않은 요청도 막는다)
    const read = sheetReadOf(job.result);
    if (read.truncated) throw truncatedSource(read.rows, read.total);
    // 화면에서 내보내는 절차인데 실행 전에 고친 파일을 읽었으면 지난 자료다(새 파일이 만들어지지 않은 채 다음 단계로 간 경우)
    const run = job.runId ? await db.query.pcProcedureRuns.findFirst({ where: eq(pcProcedureRuns.id, job.runId), columns: { createdAt: true, steps: true } }) : null;
    if (pcSourceStale(job.result, run, job.stepIndex))
      throw new AppError(
        400,
        'STORE_DATA_SOURCE_STALE',
        '이번 절차를 시작하기 전에 만들어진 파일이라 저장하지 않았습니다. 기존 기록은 그대로입니다.',
        'POS 에서 이번에 내보낸 파일이 같은 이름으로 저장됐는지 확인하고, 매장 PC 화면에서 읽기 단계를 다시 하세요.',
      );
  }

  // 줄 정리: 날짜 채우기·기간 확인·같은 날 같은 상품 합치기
  const bad: { index: number; reason: string }[] = [];
  type Item = { day: string; key: string; gtin: string | null; code?: string; name?: string; qty: number; amountWon: number | null };
  const items = new Map<string, Item>();
  input.rows.forEach((r, index) => {
    const day = r.day ?? (input.from === input.to ? input.from : undefined);
    if (!day) return bad.push({ index, reason: '날짜가 없습니다(기간이 하루가 아니면 날짜 열이 필요합니다)' });
    if (day < input.from || day > input.to) return bad.push({ index, reason: `날짜(${day})가 가져올 기간 밖입니다` });
    const gtin = r.barcode ? normalizeGtin(r.barcode) : null;
    const code = gtin ? undefined : r.barcode;
    const key = storeItemKey(gtin, code, r.name);
    if (key === 'n:') return bad.push({ index, reason: '상품명이 비어 있습니다' });
    const id = `${day}|${key}`;
    const cur = items.get(id);
    if (cur) {
      cur.qty += r.qty;
      if (r.amountWon !== undefined) cur.amountWon = (cur.amountWon ?? 0) + r.amountWon;
      cur.name ??= r.name;
    } else items.set(id, { day, key, gtin, code, name: r.name, qty: r.qty, amountWon: r.amountWon ?? null });
  });
  if (bad.length) {
    throw new AppError(400, 'STORE_DATA_ROWS_INVALID', `확인이 필요한 줄이 ${bad.length}개 있습니다.`, '표시된 줄을 고치거나 빼고 다시 가져오세요.', { rows: bad.slice(0, 50) });
  }
  const list = [...items.values()];
  const { byBarcode, byName } = await matchProducts(
    db,
    scope.org.id,
    list.flatMap((i) => (i.gtin ? [i.gtin] : [])),
    list.flatMap((i) => (i.code ? [i.code] : [])),
    list.flatMap((i) => (i.name ? [i.name.toLowerCase().replace(/\s+/g, '')] : [])),
  );
  const productOf = (i: Item) =>
    (i.gtin && byBarcode.get(i.gtin)) || (i.code && byBarcode.get(i.code)) || (i.name && byName.get(i.name.toLowerCase().replace(/\s+/g, ''))) || null;

  const table = input.kind === 'sales' ? storeSalesDaily : storeStockSnapshots;
  return db.transaction(async (tx) => {
    await tx.execute(lockKey(scope.org.id));
    const removed = await tx
      .delete(table)
      .where(and(eq(table.orgId, scope.org.id), gte(table.day, input.from), lte(table.day, input.to)))
      .returning({ day: table.day });
    let matched = 0;
    const [imp] = await tx
      .insert(storeDataImports)
      .values({
        orgId: scope.org.id,
        kind: input.kind,
        source: input.pcJobId ? 'pc' : 'excel',
        fileName: input.fileName,
        pcJobId: input.pcJobId ?? null,
        fromDay: input.from,
        toDay: input.to,
        rowCount: input.rows.length,
        itemCount: list.length,
        matchedCount: 0,
        replacedCount: removed.length,
        createdBy: scope.actor.userId,
      })
      .returning({ id: storeDataImports.id });
    const values = list.map((i) => {
      const productId = productOf(i);
      if (productId) matched++;
      return {
        orgId: scope.org.id,
        day: i.day,
        itemKey: i.key,
        productId,
        barcode: i.gtin ?? i.code ?? null,
        name: i.name ?? null,
        qty: i.qty,
        importId: imp!.id,
        ...(input.kind === 'sales' ? { amountWon: i.amountWon } : {}),
      };
    });
    for (let k = 0; k < values.length; k += 500) await tx.insert(table).values(values.slice(k, k + 500));
    await tx.update(storeDataImports).set({ matchedCount: matched }).where(eq(storeDataImports.id, imp!.id));
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: `store_data.import`,
      targetType: 'store_data_import',
      targetId: imp!.id,
      detail: { kind: input.kind, from: input.from, to: input.to, items: list.length, replaced: removed.length, source: input.pcJobId ? 'pc' : 'excel' },
    });
    return { id: imp!.id, kind: input.kind, from: input.from, to: input.to, items: list.length, matched, replaced: removed.length };
  });
}

export async function storeDataSummary(db: Db, orgId: string, days: number) {
  const to = kstToday();
  const from = addDays(to, -(days - 1));
  const inRange = and(eq(storeSalesDaily.orgId, orgId), gte(storeSalesDaily.day, from), lte(storeSalesDaily.day, to));
  const [daily, top, latest] = await Promise.all([
    db
      .select({ day: storeSalesDaily.day, qty: sql<number>`sum(${storeSalesDaily.qty})::float8`, amountWon: sql<number | null>`sum(${storeSalesDaily.amountWon})::float8`, items: sql<number>`count(*)::int` })
      .from(storeSalesDaily)
      .where(inRange)
      .groupBy(storeSalesDaily.day)
      .orderBy(storeSalesDaily.day),
    db
      .select({
        itemKey: storeSalesDaily.itemKey,
        name: sql<string | null>`max(${storeSalesDaily.name})`,
        barcode: sql<string | null>`max(${storeSalesDaily.barcode})`,
        productId: sql<string | null>`(array_agg(${storeSalesDaily.productId}) filter (where ${storeSalesDaily.productId} is not null))[1]`,
        qty: sql<number>`sum(${storeSalesDaily.qty})::float8`,
        amountWon: sql<number | null>`sum(${storeSalesDaily.amountWon})::float8`,
      })
      .from(storeSalesDaily)
      .where(inRange)
      .groupBy(storeSalesDaily.itemKey)
      .orderBy(sql`sum(${storeSalesDaily.amountWon}) desc nulls last`, sql`sum(${storeSalesDaily.qty}) desc`)
      .limit(20),
    Promise.all([
      db.select({ day: sql<string | null>`max(${storeSalesDaily.day})` }).from(storeSalesDaily).where(eq(storeSalesDaily.orgId, orgId)),
      db.select({ day: sql<string | null>`max(${storeStockSnapshots.day})` }).from(storeStockSnapshots).where(eq(storeStockSnapshots.orgId, orgId)),
    ]),
  ]);
  const total = daily.reduce((a, d) => ({ qty: a.qty + d.qty, amountWon: d.amountWon === null ? a.amountWon : (a.amountWon ?? 0) + d.amountWon }), { qty: 0, amountWon: null as number | null });
  return {
    from,
    to,
    days,
    daysWithData: daily.length,
    total,
    daily,
    top,
    latestSalesDay: latest[0][0]?.day ?? null,
    latestStockDay: latest[1][0]?.day ?? null,
  };
}

export async function storeDataRecommendations(db: Db, orgId: string, q: { days: number; coverDays: number }) {
  const [[stockDay], [salesDay]] = await Promise.all([
    db.select({ day: sql<string | null>`max(${storeStockSnapshots.day})` }).from(storeStockSnapshots).where(eq(storeStockSnapshots.orgId, orgId)),
    db.select({ day: sql<string | null>`max(${storeSalesDaily.day})` }).from(storeSalesDaily).where(eq(storeSalesDaily.orgId, orgId)),
  ]);
  const base = { days: q.days, coverDays: q.coverDays, stockDay: stockDay?.day ?? null, salesTo: salesDay?.day ?? null, notes: [] as string[], items: [] as unknown[] };
  if (!base.stockDay || !base.salesTo) {
    base.notes.push(!base.stockDay ? '재고 자료가 없습니다. POS 재고 현황을 가져오면 계산합니다.' : '판매 자료가 없습니다. POS 판매 자료를 가져오면 계산합니다.');
    return base;
  }
  const salesFrom = addDays(base.salesTo, -(q.days - 1));
  if (base.stockDay < addDays(kstToday(), -7)) base.notes.push(`재고 기준일(${base.stockDay})이 일주일 넘게 지났습니다. 최근 재고를 가져오면 더 정확합니다.`);
  // 평균은 판매 자료를 가져온 날 수로 나눈다(자료가 없는 날을 판매 0으로 세지 않는다)
  const [counted] = await db
    .select({ n: sql<number>`count(distinct ${storeSalesDaily.day})::int` })
    .from(storeSalesDaily)
    .where(and(eq(storeSalesDaily.orgId, orgId), gte(storeSalesDaily.day, salesFrom), lte(storeSalesDaily.day, base.salesTo)));
  const salesDays = Math.max(1, counted?.n ?? 0); // salesTo 가 있으므로 최소 1일
  if (salesDays < q.days) base.notes.push(`최근 ${q.days}일 가운데 판매 자료가 있는 날은 ${salesDays}일입니다. 그 ${salesDays}일의 평균으로 계산했습니다.`);
  const sales = db
    .select({
      itemKey: storeSalesDaily.itemKey,
      qty: sql<number>`sum(${storeSalesDaily.qty})`.as('sold'),
      name: sql<string | null>`max(${storeSalesDaily.name})`.as('sold_name'),
      productId: sql<string | null>`(array_agg(${storeSalesDaily.productId}) filter (where ${storeSalesDaily.productId} is not null))[1]`.as('sold_product'),
    })
    .from(storeSalesDaily)
    .where(and(eq(storeSalesDaily.orgId, orgId), gte(storeSalesDaily.day, salesFrom), lte(storeSalesDaily.day, base.salesTo)))
    .groupBy(storeSalesDaily.itemKey)
    .as('s');
  const rows = await db
    .select({
      itemKey: storeStockSnapshots.itemKey,
      name: sql<string | null>`coalesce(${storeStockSnapshots.name}, ${sales.name})`,
      barcode: storeStockSnapshots.barcode,
      productId: sql<string | null>`coalesce(${storeStockSnapshots.productId}, ${sales.productId})`,
      stock: storeStockSnapshots.qty,
      sold: sql<number>`coalesce(${sales.qty}, 0)::float8`,
    })
    .from(storeStockSnapshots)
    .leftJoin(sales, eq(sales.itemKey, storeStockSnapshots.itemKey))
    .where(and(eq(storeStockSnapshots.orgId, orgId), eq(storeStockSnapshots.day, base.stockDay)));
  const items = rows
    .map((r) => {
      const avgDaily = Math.max(0, r.sold) / salesDays;
      const suggestQty = Math.max(0, Math.ceil(avgDaily * q.coverDays - Math.max(0, r.stock)));
      return { ...r, avgDaily: Math.round(avgDaily * 100) / 100, daysLeft: avgDaily > 0 ? Math.round((Math.max(0, r.stock) / avgDaily) * 10) / 10 : null, suggestQty };
    })
    .filter((r) => r.suggestQty > 0)
    .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0))
    .slice(0, 200);
  // 바로 발주할 수 있는 공급 상품(검수된 상품·이용 중 공급자), 공급가 낮은 순 5곳까지
  const ids = [...new Set(items.flatMap((i) => (i.productId ? [i.productId] : [])))];
  const offered = ids.length
    ? await db
        .select({
          productId: supplierOffers.productId,
          supplierOrgId: supplierOffers.supplierOrgId,
          supplierName: organizations.name,
          supplyPriceWon: supplierOffers.supplyPriceWon,
        })
        .from(supplierOffers)
        .innerJoin(organizations, eq(organizations.id, supplierOffers.supplierOrgId))
        .innerJoin(products, eq(products.id, supplierOffers.productId))
        .where(
          and(
            inArray(supplierOffers.productId, ids),
            eq(supplierOffers.active, true),
            verifiedProductForOrg(orgId),
            eq(organizations.status, 'active'),
            eq(organizations.kind, 'supplier'),
            sameSandboxAsOrg(orgId),
          ),
        )
        .orderBy(supplierOffers.supplyPriceWon, organizations.name)
    : [];
  const offersBy = new Map<string, { supplierOrgId: string; supplierName: string; supplyPriceWon: number }[]>();
  for (const { productId, ...o } of offered) {
    const list = offersBy.get(productId) ?? [];
    if (list.length < 5) list.push(o);
    offersBy.set(productId, list);
  }
  return {
    ...base,
    salesFrom,
    items: items.map((i) => {
      const offers = (i.productId && offersBy.get(i.productId)) || [];
      return { ...i, supplyOffers: offers.length, offers };
    }),
  };
}

export async function listStoreDataImports(db: Db, orgId: string) {
  return db
    .select({
      id: storeDataImports.id,
      kind: storeDataImports.kind,
      source: storeDataImports.source,
      fileName: storeDataImports.fileName,
      from: storeDataImports.fromDay,
      to: storeDataImports.toDay,
      items: storeDataImports.itemCount,
      matched: storeDataImports.matchedCount,
      replaced: storeDataImports.replacedCount,
      /** 뒤 가져오기로 바뀌지 않고 남아 있는 줄 */
      remaining: sql<number>`(case when ${storeDataImports.kind} = 'sales'
        then (select count(*) from ${storeSalesDaily} where ${storeSalesDaily.importId} = ${storeDataImports.id})
        else (select count(*) from ${storeStockSnapshots} where ${storeStockSnapshots.importId} = ${storeDataImports.id}) end)::int`,
      createdAt: storeDataImports.createdAt,
    })
    .from(storeDataImports)
    .where(eq(storeDataImports.orgId, orgId))
    .orderBy(desc(storeDataImports.createdAt))
    .limit(50);
}

export function storeDataRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  app.get('/api/org/store-data/settings', async (request) => {
    const scope = await requireOrg(ctx, request, 'sales.read');
    return storeDataSettingsOf(db, scope.org.id);
  });
  app.post('/api/org/store-data/settings', async (request) => {
    const scope = await requireOrg(ctx, request, 'sales.settings');
    const input = storeDataSettingsInput.parse(request.body);
    return db.transaction(async (tx) => {
      await tx
        .insert(storeDataSettings)
        .values({ orgId: scope.org.id, ...input, updatedBy: scope.actor.userId })
        .onConflictDoUpdate({ target: storeDataSettings.orgId, set: { ...input, updatedBy: scope.actor.userId, updatedAt: new Date() } });
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'store_data.settings', targetType: 'org', targetId: scope.org.id, detail: { changed: Object.keys(input) } });
      return input;
    });
  });

  app.post('/api/org/store-data/import', async (request) => {
    const scope = await requireOrg(ctx, request, 'sales.write');
    return importStoreData(db, scope, storeDataImportInput.parse(request.body));
  });
  app.get('/api/org/store-data/imports', async (request) => {
    const scope = await requireOrg(ctx, request, 'sales.read');
    return listStoreDataImports(db, scope.org.id);
  });
  app.delete('/api/org/store-data/imports/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'sales.write');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return db.transaction(async (tx) => {
      const [gone] = await tx
        .delete(storeDataImports)
        .where(and(eq(storeDataImports.id, id), eq(storeDataImports.orgId, scope.org.id)))
        .returning({ id: storeDataImports.id, kind: storeDataImports.kind, from: storeDataImports.fromDay, to: storeDataImports.toDay });
      if (!gone) throw notFound('가져오기 기록');
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'store_data.import_delete', targetType: 'store_data_import', targetId: id, detail: gone });
      return { deleted: true };
    });
  });

  app.get('/api/org/store-data/summary', async (request) => {
    const scope = await requireOrg(ctx, request, 'sales.read');
    return storeDataSummary(db, scope.org.id, storeDataSummaryQuery.parse(request.query).days);
  });
  app.get('/api/org/store-data/recommendations', async (request) => {
    const scope = await requireOrg(ctx, request, 'sales.read');
    return storeDataRecommendations(db, scope.org.id, storeDataRecommendQuery.parse(request.query));
  });
  app.get('/api/org/store-data/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'sales.read');
    const q = storeDataExportQuery.parse(request.query);
    const body = await storeDataCsv(db, scope.org.id, q.kind, q.from, q.to);
    return sendCsv(reply, `${q.kind}-${q.from}-${q.to}.csv`, body);
  });
}

/** 판매·재고 기록 CSV(화면 내려받기·자료 묶음 ZIP 이 같이 쓴다). 기간이 없으면 전부(최대 10만 줄) */
export async function storeDataCsv(db: Db, orgId: string, kind: StoreDataKind, from?: string, to?: string) {
  const t = kind === 'sales' ? storeSalesDaily : storeStockSnapshots;
  const rows = await db
    .select({
      day: t.day,
      barcode: t.barcode,
      name: t.name,
      qty: t.qty,
      amountWon: kind === 'sales' ? storeSalesDaily.amountWon : sql<null>`null`,
      productName: products.name,
    })
    .from(t)
    .leftJoin(products, eq(products.id, t.productId))
    .where(and(eq(t.orgId, orgId), from ? gte(t.day, from) : undefined, to ? lte(t.day, to) : undefined))
    .orderBy(t.day, t.itemKey)
    .limit(100_000);
  const head = kind === 'sales' ? ['날짜', '바코드/코드', '상품명', '수량', '금액(원)', '연결된 공통 상품'] : ['기준일', '바코드/코드', '상품명', '재고', '연결된 공통 상품'];
  return csvRows(head, rows.map((r) => (kind === 'sales' ? [r.day, r.barcode, r.name, r.qty, r.amountWon, r.productName] : [r.day, r.barcode, r.name, r.qty, r.productName])));
}
