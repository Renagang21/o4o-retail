import { assertNotDemoUpload } from '../demo.js';
import { announceStore } from '../indexnow.js';
import {
  CONTENT_ASSET_BYTES_MAX,
  PHOTO_RIGHTS_TERMS,
  CONTENT_ASSET_QUOTA_BYTES,
  QR_CODES_MAX,
  SCREENS_MAX,
  importContentInput,
  listContentsInput,
  saveContentInput,
  saveQrInput,
  screenInput,
  setContentStatusInput,
  setHomepageInput,
  siteInput,
  type ContentStatus,
  type SaveContentInput,
  type SaveQrInput,
  type ScreenInput,
} from '@o4o-retail/shared';
import { and, desc, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { audit } from '../audit.js';
import { assetIdsIn, sanitizeContentHtml } from '../content/sanitize.js';
import type { Db, DbOrTx } from '../db/client.js';
import { sameSandboxAsOrg, verifiedProductForOrg } from '../db/sandbox.js';
import {
  contentAssets,
  contentItems,
  contentProducts,
  organizations,
  products,
  qrCodes,
  screens,
  storeListings,
  storeSites,
} from '../db/schema/index.js';
import { orgFromQuery, requireOrg, requireAdminWork, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError, badRequest, conflict, notFound } from '../http/errors.js';
import { isMemberCoop } from '../http/coop-access.js';
import { contentAssetKey, putThenRecord, readAssetBytes, sniffImage, storageUnavailable, type FileStore } from '../storage.js';
import { priorRequest, recordRequest, requestFingerprint } from '../http/idempotency.js';
import { guardDemoBase } from '../demo-data.js';

/*
 * 콘텐츠 자료함·채널 (업무 02, IR 2장·5장).
 * - 공급자는 원본(original)을 만들고 ready 로 두면 매장에 공유된다.
 * - 매장은 원본을 가져와 사본(copy)을 만들거나 직접 만든다(own). 사본은 원본과 끊긴 독립 자료다.
 * - 외부 AI(save_content_draft)는 draft 만 만들고 고친다. ready·공개 채널은 사람이 화면에서 정한다.
 * - 공개 채널: 홈페이지(onHomepage + 홈페이지 켜짐), QR(active), 화면(enabled). 하나를 켠다고 다른 채널에 나가지 않는다.
 */

const sha = (v: unknown) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');
const lock = (orgId: string) => sql`select pg_advisory_xact_lock(hashtext(${`content:${orgId}`}))`;
const token = (bytes: number) => randomBytes(bytes).toString('base64url');

type Row = typeof contentItems.$inferSelect;

async function productsOf(db: DbOrTx, ids: string[]) {
  if (!ids.length) return new Map<string, string[]>();
  const rows = await db
    .select({ contentId: contentProducts.contentId, productId: contentProducts.productId })
    .from(contentProducts)
    .where(inArray(contentProducts.contentId, ids));
  const map = new Map<string, string[]>();
  for (const r of rows) map.set(r.contentId, [...(map.get(r.contentId) ?? []), r.productId]);
  return map;
}

/** 연결할 수 있는 상품: 검수된 상품이거나 이 사업체가 등록 요청한 상품 */
async function assertProducts(db: DbOrTx, orgId: string, ids: string[]) {
  if (!ids.length) return;
  const rows = await db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        inArray(products.id, ids),
        or(verifiedProductForOrg(orgId), and(eq(products.status, 'unverified'), eq(products.submittedByOrgId, orgId))),
      ),
    );
  const ok = new Set(rows.map((r) => r.id));
  const missing = ids.filter((id) => !ok.has(id));
  if (missing.length) {
    throw new AppError(400, 'PRODUCT_NOT_LINKABLE', '연결할 수 없는 상품이 있습니다.', '상품 검색으로 상품 ID를 다시 확인하세요.', {
      productIds: missing,
    });
  }
}

export async function ownedAssets(db: DbOrTx, orgId: string, html: string) {
  const ids = assetIdsIn(html);
  if (!ids.length) return new Set<string>();
  const rows = await db
    .select({ id: contentAssets.id })
    .from(contentAssets)
    .where(and(eq(contentAssets.orgId, orgId), inArray(contentAssets.id, ids)));
  return new Set(rows.map((r) => r.id));
}

function originFor(scope: OrgScope) {
  if (scope.org.kind === 'supplier' || scope.org.kind === 'cooperative') return 'original' as const;
  if (scope.org.kind === 'store') return 'own' as const;
  throw new AppError(403, 'FORBIDDEN', '이 사업체 종류에서는 콘텐츠를 만들 수 없습니다.');
}

async function load(db: DbOrTx, orgId: string, id: string, forUpdate = false) {
  const q = db
    .select()
    .from(contentItems)
    .where(and(eq(contentItems.id, id), eq(contentItems.orgId, orgId)));
  const [row] = forUpdate ? await q.for('update') : await q;
  if (!row) throw notFound('콘텐츠');
  return row;
}

function assertVersion(row: Row, expected: number | undefined) {
  if (row.version !== expected) {
    throw new AppError(409, 'CONTENT_CONFLICT', '그 사이에 다른 곳에서 콘텐츠가 바뀌었습니다.', '최신 내용을 다시 불러온 뒤 고치세요.', {
      currentVersion: row.version,
    });
  }
}

function summaryView(row: Row, productIds: string[]) {
  return {
    id: row.id,
    origin: row.origin,
    status: row.status,
    version: row.version,
    title: row.title,
    summary: row.summary,
    onHomepage: row.onHomepage,
    productIds,
    rights: { commercialUse: row.commercialUse, attributionRequired: row.attributionRequired, attributionText: row.attributionText },
    source: row.sourceContentId
      ? { contentId: row.sourceContentId, orgName: row.sourceOrgName, version: row.sourceVersion }
      : null,
    channel: row.channel,
    updatedAt: row.updatedAt,
  };
}

/** 이 콘텐츠가 지금 어느 채널에 나가 있는지 */
async function usage(db: DbOrTx, orgId: string, id: string) {
  const qr = await db
    .select({ id: qrCodes.id, label: qrCodes.label, active: qrCodes.active })
    .from(qrCodes)
    .where(and(eq(qrCodes.orgId, orgId), eq(qrCodes.contentId, id)));
  const sc = await db
    .select({ id: screens.id, name: screens.name, enabled: screens.enabled })
    .from(screens)
    .where(and(eq(screens.orgId, orgId), sql`${screens.items} @> ${JSON.stringify([{ contentId: id }])}::jsonb`));
  return { qrCodes: qr, screens: sc };
}

export async function listContents(db: Db, scope: OrgScope, q: z.infer<typeof listContentsInput>) {
  const where = [eq(contentItems.orgId, scope.org.id)];
  if (q.status) where.push(eq(contentItems.status, q.status));
  if (q.origin) where.push(eq(contentItems.origin, q.origin));
  if (q.productId) {
    where.push(
      inArray(
        contentItems.id,
        db.select({ id: contentProducts.contentId }).from(contentProducts).where(eq(contentProducts.productId, q.productId)),
      ),
    );
  }
  const rows = await db
    .select()
    .from(contentItems)
    .where(and(...where))
    .orderBy(desc(contentItems.updatedAt))
    .limit(500);
  const links = await productsOf(
    db,
    rows.map((r) => r.id),
  );
  return { items: rows.map((r) => summaryView(r, links.get(r.id) ?? [])) };
}

export async function getContent(db: DbOrTx, scope: OrgScope, id: string) {
  const row = await load(db, scope.org.id, id);
  const ids = (await productsOf(db, [id])).get(id) ?? [];
  const named = ids.length
    ? await db.select({ id: products.id, name: products.name, barcode: products.barcode }).from(products).where(inArray(products.id, ids))
    : [];
  return {
    ...summaryView(row, ids),
    body: row.body,
    products: named,
    publicKey: row.origin === 'original' ? null : row.publicKey,
    usage: await usage(db, scope.org.id, id),
  };
}

const replay = (tx: DbOrTx, scope: OrgScope, requestId: string, fp: string) => priorRequest<{ id: string; removed: string[] }>(tx, scope.org.id, requestId, fp);

/** 만들기·고치기. 외부 AI 경로(mcp:*)는 draft 만 고칠 수 있다. */
export async function saveContent(db: DbOrTx, scope: OrgScope, input: SaveContentInput, channel: string) {
  if (input.contentId) await guardDemoBase(db, scope, 'content', input.contentId);
  const fp = requestFingerprint('content.save', input);
  const result = await db.transaction(async (tx) => {
    await tx.execute(lock(scope.org.id));
    const prior = await replay(tx, scope, input.requestId, fp);
    if (prior) return { ...prior, replayed: true };

    const productIds = [...new Set(input.productIds)];
    await assertProducts(tx, scope.org.id, productIds);
    const { html, removed } = sanitizeContentHtml(input.body, await ownedAssets(tx, scope.org.id, input.body));
    const userId = scope.actor.userId;
    const rights =
      input.rights && originFor(scope) === 'original'
        ? { commercialUse: input.rights.commercialUse, attributionRequired: input.rights.attributionRequired, attributionText: input.rights.attributionRequired ? (input.rights.attributionText ?? null) : null }
        : {};
    const fields = { title: input.title, summary: input.summary || null, body: html, ...rights, updatedBy: userId, updatedAt: new Date() };

    let row: Row;
    if (input.contentId) {
      const current = await load(tx, scope.org.id, input.contentId, true);
      assertVersion(current, input.expectedVersion);
      if (channel !== 'web' && current.status !== 'draft') {
        throw new AppError(409, 'CONTENT_NOT_DRAFT', '사용 중인 콘텐츠는 외부 AI 로 고칠 수 없습니다.', '사용자에게 화면에서 초안으로 되돌리거나 새 초안을 만들도록 안내하세요.');
      }
      [row] = (await tx
        .update(contentItems)
        .set({ ...fields, version: current.version + 1 })
        .where(eq(contentItems.id, current.id))
        .returning()) as [Row];
      await tx.delete(contentProducts).where(eq(contentProducts.contentId, row.id));
    } else {
      [row] = (await tx
        .insert(contentItems)
        .values({ ...fields, orgId: scope.org.id, origin: originFor(scope), publicKey: token(16), channel, createdBy: userId })
        .returning()) as [Row];
    }
    if (productIds.length) await tx.insert(contentProducts).values(productIds.map((productId) => ({ contentId: row.id, productId })));

    const out = { id: row.id, version: row.version, removed };
    await recordRequest(tx, { orgId: scope.org.id, requestId: input.requestId, fingerprint: fp, result: out, userId });
    await audit(tx, {
      actorUserId: userId,
      orgId: scope.org.id,
      action: input.contentId ? 'content.update' : 'content.create',
      targetType: 'content',
      targetId: row.id,
      detail: { version: row.version, channel, removed },
    });
    return { ...out, replayed: false };
  });
  return { ...(await getContent(db, scope, result.id)), removed: result.removed, replayed: result.replayed };
}

export async function setContentStatus(db: Db, scope: OrgScope, id: string, expectedVersion: number, status: ContentStatus) {
  await guardDemoBase(db, scope, 'content', id);
  await db.transaction(async (tx) => {
    const row = await load(tx, scope.org.id, id, true);
    assertVersion(row, expectedVersion);
    await tx
      .update(contentItems)
      .set({ status, version: row.version + 1, updatedBy: scope.actor.userId, updatedAt: new Date() })
      .where(eq(contentItems.id, id));
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'content.status',
      targetType: 'content',
      targetId: id,
      detail: { from: row.status, to: status },
    });
  });
  return getContent(db, scope, id);
}

// ── 공급자·협업체 원본 → 매장 사본 ──────────────────────

/**
 * 매장이 볼 수 있는 원본: 공급자 원본(모든 매장), 협업체 자료(그 협업체에 승인된 회원 매장만).
 * 다른 협업체 자료나 탈퇴·제명 뒤의 자료, 자료 공유를 끈 협업체 자료는 보이지 않는다.
 */
const sharedWhere = (storeOrgId: string) =>
  and(
    eq(contentItems.origin, 'original'),
    eq(contentItems.status, 'ready'),
    eq(organizations.status, 'active'),
    sameSandboxAsOrg(storeOrgId),
    or(
      eq(organizations.kind, 'supplier'),
      and(
        eq(organizations.kind, 'cooperative'),
        isMemberCoop(organizations.id, storeOrgId, 'materials'),
      ),
    ),
  );

export async function listSharedContents(db: Db, scope: OrgScope) {
  const rows = await db
    .select({ c: contentItems, supplierName: organizations.name, sourceKind: organizations.kind })
    .from(contentItems)
    .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
    .where(sharedWhere(scope.org.id))
    .orderBy(desc(contentItems.updatedAt))
    .limit(500);
  const links = await productsOf(
    db,
    rows.map((r) => r.c.id),
  );
  const copied = rows.length
    ? await db
        .select({ sourceId: contentItems.sourceContentId, version: contentItems.sourceVersion })
        .from(contentItems)
        .where(
          and(
            eq(contentItems.orgId, scope.org.id),
            inArray(
              contentItems.sourceContentId,
              rows.map((r) => r.c.id),
            ),
          ),
        )
    : [];
  return {
    items: rows.map(({ c, supplierName, sourceKind }) => {
      const mine = copied.filter((x) => x.sourceId === c.id);
      return {
        id: c.id,
        title: c.title,
        summary: c.summary,
        supplierName,
        /** supplier: 공급자 자료 · cooperative: 내가 회원인 협업체 자료 */
        sourceKind,
        rights: { commercialUse: c.commercialUse, attributionRequired: c.attributionRequired, attributionText: c.attributionText },
        version: c.version,
        productIds: links.get(c.id) ?? [],
        updatedAt: c.updatedAt,
        copies: mine.length,
        // 가져간 뒤 원본이 바뀌었는지 (사본은 자동으로 바뀌지 않는다)
        newerThanCopy: mine.length > 0 && mine.every((x) => (x.version ?? 0) < c.version),
      };
    }),
  };
}

export async function getSharedContent(db: DbOrTx, id: string, storeOrgId: string) {
  const [row] = await db
    .select({ c: contentItems, supplierName: organizations.name })
    .from(contentItems)
    .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
    .where(and(eq(contentItems.id, id), sharedWhere(storeOrgId)));
  if (!row) throw notFound('공급자·협업체 콘텐츠');
  return row;
}

export async function importContent(db: Db, files: FileStore | null, scope: OrgScope, input: z.infer<typeof importContentInput>, channel: string) {
  const fp = requestFingerprint('content.import', input);
  // 저장소에 새로 쓴 사본 키. 기록이 실패하면 지운다.
  const written: string[] = [];
  const id = await db.transaction(async (tx) => {
    await tx.execute(lock(scope.org.id));
    const prior = await replay(tx, scope, input.requestId, fp);
    if (prior) return prior.id;
    const { c: src, supplierName } = await getSharedContent(tx, input.sourceId, scope.org.id);
    if (!src.commercialUse) {
      throw conflict('CONTENT_NOT_COMMERCIAL', '이 자료는 상업적 이용(매장 홍보)이 허용되지 않아 가져갈 수 없습니다.', '미리보기로 참고만 하거나, 자료를 올린 곳에 이용 허락을 문의하세요.');
    }
    const userId = scope.actor.userId;

    // 이미지도 이 매장 소유로 복사한다. 원본 쪽 이미지가 지워져도 사본은 그대로다.
    let body = src.body;
    const assetIds = assetIdsIn(body);
    if (assetIds.length) {
      const assets = await tx
        .select()
        .from(contentAssets)
        .where(and(eq(contentAssets.orgId, src.orgId), inArray(contentAssets.id, assetIds)));
      await assertQuota(tx, scope.org.id, assets.reduce((n, a) => n + a.size, 0));
      for (const a of assets) {
        // 원본과 사본은 서로 다른 파일이다. 공급자가 원본을 지워도 매장 사본은 남는다.
        const bytes = await readAssetBytes(files, a);
        if (!bytes) throw conflict('ASSET_MISSING', '원본 이미지 파일을 찾을 수 없습니다.', '공급자에게 이미지를 다시 올려 달라고 요청하세요.');
        const copyId = randomUUID();
        let storageKey: string | null = null;
        if (files) {
          storageKey = contentAssetKey(scope.org.id, copyId);
          await files.put('public', storageKey, bytes, { contentType: a.mimeType, metadata: { orgId: scope.org.id, assetId: copyId, copiedFrom: a.id } });
          written.push(storageKey);
        }
        await tx.insert(contentAssets).values({
          id: copyId,
          orgId: scope.org.id,
          name: a.name,
          mimeType: a.mimeType,
          size: a.size,
          sha256: a.sha256,
          bytes: files ? null : bytes,
          storageKey,
          createdBy: userId,
          // 권리 확인 기록은 원본(공급자) 것을 그대로 이어받는다
          rightsConfirmedBy: a.rightsConfirmedBy,
          rightsConfirmedAt: a.rightsConfirmedAt,
          rightsTermsVersion: a.rightsTermsVersion,
          copiedFromAssetId: a.id,
        });
        body = body.split(`/pub/m/${a.id}`).join(`/pub/m/${copyId}`);
      }
    }
    const [row] = await tx
      .insert(contentItems)
      .values({
        orgId: scope.org.id,
        origin: 'copy',
        status: 'draft',
        title: src.title,
        summary: src.summary,
        body,
        publicKey: token(16),
        sourceContentId: src.id,
        sourceOrgId: src.orgId,
        sourceOrgName: supplierName,
        sourceVersion: src.version,
        // 이용 권리는 원본을 그대로 이어받는다
        commercialUse: src.commercialUse,
        attributionRequired: src.attributionRequired,
        attributionText: src.attributionText,
        channel,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning({ id: contentItems.id });
    const productIds = (await productsOf(tx, [src.id])).get(src.id) ?? [];
    if (productIds.length) await tx.insert(contentProducts).values(productIds.map((productId) => ({ contentId: row!.id, productId })));
    await recordRequest(tx, { orgId: scope.org.id, requestId: input.requestId, fingerprint: fp, result: { id: row!.id, removed: [] }, userId });
    await audit(tx, {
      actorUserId: userId,
      orgId: scope.org.id,
      action: 'content.import',
      targetType: 'content',
      targetId: row!.id,
      detail: { sourceId: src.id, sourceVersion: src.version },
    });
    return row!.id;
  }).catch(async (e) => {
    if (files) for (const k of written) await files.remove('public', k).catch(() => undefined);
    throw e;
  });
  return getContent(db, scope, id);
}

// ── 이미지 ───────────────────────────────────────

async function assertQuota(db: DbOrTx, orgId: string, adding: number) {
  const [used] = await db
    .select({ bytes: sql<number>`coalesce(sum(${contentAssets.size}), 0)::float8` })
    .from(contentAssets)
    .where(eq(contentAssets.orgId, orgId));
  if ((used?.bytes ?? 0) + adding > CONTENT_ASSET_QUOTA_BYTES) {
    throw badRequest('ASSET_QUOTA', `이미지 저장 한도(${CONTENT_ASSET_QUOTA_BYTES / 1024 / 1024}MB)를 넘습니다.`, '쓰지 않는 이미지를 지운 뒤 다시 올려 주세요.');
  }
}

const uploadAssetInput = z.object({
  name: z.string().trim().min(1).max(120),
  dataBase64: z.string().min(1),
  /** 사용 권리 확인·동의(공급자 필수). 동의한 문안 판을 함께 보낸다 */
  rightsConfirmed: z.boolean().optional(),
  rightsTermsVersion: z.string().max(20).optional(),
});

// ── QR ───────────────────────────────────────────

async function assertQrTarget(db: DbOrTx, scope: OrgScope, v: SaveQrInput) {
  if (v.targetType === 'content') {
    const row = await load(db, scope.org.id, v.contentId!);
    if (row.origin === 'original') throw badRequest('QR_TARGET', '공급자 원본은 QR 로 연결할 수 없습니다.');
    return { contentId: row.id, productId: null, url: null };
  }
  if (v.targetType === 'product') {
    const [listed] = await db
      .select({ id: storeListings.id })
      .from(storeListings)
      .where(and(eq(storeListings.storeOrgId, scope.org.id), eq(storeListings.productId, v.productId!)));
    if (!listed) throw badRequest('QR_TARGET', '매장 취급상품만 QR 로 연결할 수 있습니다.', '먼저 상품을 매장 취급상품에 추가하세요.');
    return { contentId: null, productId: v.productId!, url: null };
  }
  return { contentId: null, productId: null, url: v.url! };
}

export async function listQr(db: Db, scope: OrgScope) {
  const rows = await db
    .select({ q: qrCodes })
    .from(qrCodes)
    .where(eq(qrCodes.orgId, scope.org.id))
    .orderBy(desc(qrCodes.createdAt));
  return rows.map(({ q }) => ({
    id: q.id,
    code: q.code,
    path: `/pub/q/${q.code}`,
    label: q.label,
    targetType: q.targetType,
    contentId: q.contentId,
    productId: q.productId,
    url: q.url,
    active: q.active,
    blocked: q.blockedAt ? { at: q.blockedAt, reason: q.blockedReason } : null,
    createdAt: q.createdAt,
  }));
}

// ── 화면 ─────────────────────────────────────────

/** 매장 화면(TV·태블릿) 목록. 화면 주소(path)에는 화면 키가 들어 있다 */
export async function listScreens(db: Db, scope: OrgScope) {
  const rows = await db.select().from(screens).where(eq(screens.orgId, scope.org.id)).orderBy(screens.createdAt);
  return rows.map((s) => ({ id: s.id, name: s.name, items: s.items, enabled: s.enabled, consultEnabled: s.consultEnabled, lastSeenAt: s.lastSeenAt, path: `/pub/s/${s.key}` }));
}

async function assertScreenItems(db: DbOrTx, scope: OrgScope, v: ScreenInput) {
  const ids = [...new Set(v.items.flatMap((i) => (i.contentId ? [i.contentId] : [])))];
  if (!ids.length) return;
  const rows = await db
    .select({ id: contentItems.id })
    .from(contentItems)
    .where(and(eq(contentItems.orgId, scope.org.id), inArray(contentItems.id, ids), ne(contentItems.origin, 'original')));
  const ok = new Set(rows.map((r) => r.id));
  const missing = ids.filter((id) => !ok.has(id));
  if (missing.length) throw new AppError(400, 'SCREEN_ITEM', '이 매장 콘텐츠만 화면에 넣을 수 있습니다.', undefined, { contentIds: missing });
}

// ── 라우트 ───────────────────────────────────────

export function contentRoutes(app: FastifyInstance, ctx: RequestContext, opts: { publicOrigin: string; renderPreview: RenderPreview }) {
  const { db } = ctx;
  const idParam = z.object({ id: z.uuid() });
  const version = z.object({ expectedVersion: z.number().int().min(1) });

  app.get('/api/org/contents', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.read');
    return listContents(db, scope, listContentsInput.parse(request.query));
  });
  app.get('/api/org/contents/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.read');
    // 공개 주소(/pub/c/…)를 화면에 보여 주려고 공개 출처를 함께 준다
    return { ...(await getContent(db, scope, idParam.parse(request.params).id)), publicOrigin: opts.publicOrigin };
  });
  app.post('/api/org/contents', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.write');
    return saveContent(db, scope, saveContentInput.parse(request.body), 'web');
  });
  app.post('/api/org/contents/:id/status', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.write');
    const { expectedVersion, status } = setContentStatusInput.parse(request.body);
    return setContentStatus(db, scope, idParam.parse(request.params).id, expectedVersion, status);
  });
  app.post('/api/org/contents/:id/homepage', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const { id } = idParam.parse(request.params);
    const { onHomepage } = setHomepageInput.parse(request.body);
    const row = await load(db, scope.org.id, id);
    if (row.origin === 'original') throw badRequest('CHANNEL_TARGET', '공급자 원본은 홈페이지에 올릴 수 없습니다.');
    await db.update(contentItems).set({ onHomepage }).where(eq(contentItems.id, id));
    announceStore(scope.org.id);
    await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'content.homepage', targetType: 'content', targetId: id, detail: { onHomepage } });
    return getContent(db, scope, id);
  });
  app.post('/api/org/contents/:id/delete', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.write');
    const { id } = idParam.parse(request.params);
    const { expectedVersion } = version.parse(request.body);
    await guardDemoBase(db, scope, 'content', id);
    await db.transaction(async (tx) => {
      const row = await load(tx, scope.org.id, id, true);
      assertVersion(row, expectedVersion);
      if (row.status === 'ready') throw conflict('CONTENT_IN_USE', '사용 중인 콘텐츠는 지울 수 없습니다.', '공개만 멈추려면 공개 중단(archived)으로 바꾸세요. 지우려면 먼저 공개 중단하거나 초안으로 되돌리세요.');
      await tx.delete(contentItems).where(eq(contentItems.id, id));
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'content.delete', targetType: 'content', targetId: id });
    });
    return { id, deleted: true };
  });

  /** 화면 미리보기: 공개 페이지와 같은 렌더러·격리 헤더 (iframe 으로만 띄운다) */
  app.get('/api/org/contents/:id/preview', async (request, reply) => {
    const scope = await orgFromQuery(ctx, request, 'content.read');
    const row = await load(db, scope.org.id, idParam.parse(request.params).id);
    return opts.renderPreview(reply, { title: row.title, summary: row.summary, body: row.body, kind: 'preview' });
  });
  /** POP 인쇄용 페이지 (새 창에서 브라우저 인쇄) */
  app.get('/api/org/contents/:id/pop', async (request, reply) => {
    const scope = await orgFromQuery(ctx, request, 'content.read');
    const { id } = idParam.parse(request.params);
    const q = z
      .object({ layout: z.enum(['a4', 'a5', 'card']).default('a4'), productId: z.uuid().optional(), qrId: z.uuid().optional() })
      .parse(request.query);
    const row = await load(db, scope.org.id, id);
    let price: { name: string; priceWon: number | null } | undefined;
    if (q.productId) {
      // 이 매장 취급상품만 (다른 사업체의 미검수 상품명이 새지 않도록)
      const [p] = await db
        .select({ name: products.name, priceWon: storeListings.priceWon })
        .from(storeListings)
        .innerJoin(products, eq(products.id, storeListings.productId))
        .where(and(eq(storeListings.productId, q.productId), eq(storeListings.storeOrgId, scope.org.id)));
      if (!p) throw badRequest('POP_PRODUCT', '매장 취급상품만 POP 에 넣을 수 있습니다.', '먼저 상품을 취급상품에 추가하세요.');
      price = p;
    }
    let qrSvg: string | undefined;
    if (q.qrId) {
      const [qr] = await db.select().from(qrCodes).where(and(eq(qrCodes.id, q.qrId), eq(qrCodes.orgId, scope.org.id)));
      if (!qr) throw notFound('QR');
      qrSvg = await QRCode.toString(`${opts.publicOrigin}/pub/q/${qr.code}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    }
    return opts.renderPreview(reply, { title: row.title, summary: row.summary, body: row.body, kind: 'pop', layout: q.layout, price, qrSvg });
  });

  /** 취급상품 가격표 여러 장 인쇄(새 창). ids 는 취급상품 id, 쉼표로 최대 120개 */
  app.get('/api/org/listings/tags', async (request, reply) => {
    const scope = await orgFromQuery(ctx, request, 'listings.read');
    const q = z
      .object({
        size: z.enum(['small', 'large']).default('small'),
        ids: z
          .string()
          .transform((v) => [...new Set(v.split(',').filter(Boolean))])
          .pipe(z.array(z.uuid()).min(1).max(120)),
      })
      .parse(request.query);
    const rows = await db
      .select({ id: storeListings.id, name: products.name, brand: products.brand, spec: products.spec, priceWon: storeListings.priceWon })
      .from(storeListings)
      .innerJoin(products, eq(products.id, storeListings.productId))
      .where(and(eq(storeListings.storeOrgId, scope.org.id), inArray(storeListings.id, q.ids)));
    if (!rows.length) throw notFound('취급상품');
    // 고른 순서대로
    const order = new Map(q.ids.map((id, i) => [id, i]));
    rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    return opts.renderPreview(reply, { title: `가격표 ${rows.length}장`, summary: null, body: '', kind: 'tags', layout: q.size, tags: rows });
  });

  // 공급자 원본 둘러보기·가져오기 (매장)
  app.get('/api/org/shared-contents', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.import');
    return listSharedContents(db, scope);
  });
  app.get('/api/org/shared-contents/:id/preview', async (request, reply) => {
    const scope = await orgFromQuery(ctx, request, 'content.import');
    const { c } = await getSharedContent(db, idParam.parse(request.params).id, scope.org.id);
    return opts.renderPreview(reply, { title: c.title, summary: c.summary, body: c.body, kind: 'preview' });
  });
  app.post('/api/org/shared-contents/import', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.import');
    return importContent(db, ctx.files, scope, importContentInput.parse(request.body), 'web');
  });

  // 이미지
  app.get('/api/org/content-assets', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.read');
    const rows = await db
      .select({ id: contentAssets.id, name: contentAssets.name, mimeType: contentAssets.mimeType, size: contentAssets.size, createdAt: contentAssets.createdAt, rightsTermsVersion: contentAssets.rightsTermsVersion, rightsConfirmedAt: contentAssets.rightsConfirmedAt, copiedFrom: contentAssets.copiedFromAssetId })
      .from(contentAssets)
      .where(eq(contentAssets.orgId, scope.org.id))
      .orderBy(desc(contentAssets.createdAt))
      .limit(500);
    const [used] = (await db
      .select({ n: sql<number>`coalesce(sum(${contentAssets.size}), 0)::bigint` })
      .from(contentAssets)
      .where(eq(contentAssets.orgId, scope.org.id))) as [{ n: number | string }];
    return {
      rightsTerms: PHOTO_RIGHTS_TERMS,
      items: rows.map((r) => ({ ...r, path: `/pub/m/${r.id}` })),
      usedBytes: Number(used.n),
      quotaBytes: CONTENT_ASSET_QUOTA_BYTES,
    };
  });
  app.post('/api/org/content-assets', { bodyLimit: Math.ceil((CONTENT_ASSET_BYTES_MAX * 4) / 3) + 64 * 1024 }, async (request) => {
    const scope = await requireOrg(ctx, request, 'content.write');
    // 공용 체험(Demo)에는 파일을 올리지 않는다(실제 사진·개인정보가 여러 사람이 보는 곳에 남지 않게)
    await assertNotDemoUpload(db, scope);
    const input = uploadAssetInput.parse(request.body);
    const rightsOk = input.rightsConfirmed === true && input.rightsTermsVersion === PHOTO_RIGHTS_TERMS.version;
    if ((scope.org.kind === 'supplier' || scope.org.kind === 'cooperative') && !rightsOk) {
      throw badRequest('PHOTO_RIGHTS_REQUIRED', '이미지 사용 권리 확인과 사용 동의가 필요합니다.', `화면에서 권리 확인·동의(${PHOTO_RIGHTS_TERMS.version} 판)에 표시한 뒤 다시 올려 주세요.`);
    }
    const rights = rightsOk ? { rightsConfirmedBy: scope.actor.userId, rightsConfirmedAt: new Date(), rightsTermsVersion: PHOTO_RIGHTS_TERMS.version } : {};
    const bytes = Buffer.from(input.dataBase64, 'base64');
    if (bytes.length > CONTENT_ASSET_BYTES_MAX) throw badRequest('ASSET_TOO_LARGE', '이미지는 2MB 이하여야 합니다.', '이미지 크기를 줄여 다시 올려 주세요.');
    const mimeType = sniffImage(bytes);
    if (!mimeType) throw badRequest('ASSET_TYPE', 'JPEG·PNG·WebP 이미지만 올릴 수 있습니다.');
    const assetId = randomUUID();
    const sha256 = sha(bytes.toString('base64'));
    const record = (storageKey: string | null) =>
      db.transaction(async (tx) => {
        await tx.execute(lock(scope.org.id));
        await assertQuota(tx, scope.org.id, bytes.length);
        await tx
          .insert(contentAssets)
          .values({ id: assetId, orgId: scope.org.id, name: input.name, mimeType, size: bytes.length, sha256, bytes: storageKey ? null : bytes, storageKey, createdBy: scope.actor.userId, ...rights });
        await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'content_asset.upload', targetType: 'content_asset', targetId: assetId, detail: { size: bytes.length, stored: storageKey ? 'gcs' : 'db', rightsTermsVersion: rightsOk ? PHOTO_RIGHTS_TERMS.version : null } });
        return { id: assetId };
      });
    const files = ctx.files;
    const row = files
      ? await putThenRecord(files, 'public', contentAssetKey(scope.org.id, assetId), bytes, { contentType: mimeType, metadata: { orgId: scope.org.id, assetId } }, () =>
          record(contentAssetKey(scope.org.id, assetId)),
        )
      : await record(null);
    return { id: row.id, path: `/pub/m/${row.id}`, mimeType, size: bytes.length };
  });
  app.post('/api/org/content-assets/:id/delete', async (request) => {
    const scope = await requireOrg(ctx, request, 'content.write');
    const { id } = idParam.parse(request.params);
    await db.transaction(async (tx) => {
      await tx.execute(lock(scope.org.id));
      const [used] = await tx
        .select({ id: contentItems.id })
        .from(contentItems)
        .where(and(eq(contentItems.orgId, scope.org.id), sql`strpos(${contentItems.body}, ${`/pub/m/${id}`}) > 0`))
        .limit(1);
      if (used) throw conflict('ASSET_IN_USE', '콘텐츠 본문에서 쓰고 있는 이미지입니다.', '본문에서 이미지를 뺀 뒤 지우세요.');
      const [onSite] = await tx
        .select({ id: storeSites.orgId })
        .from(storeSites)
        .where(
          and(
            eq(storeSites.orgId, scope.org.id),
            sql`strpos(coalesce(${storeSites.draft}::text, '') || coalesce(${storeSites.published}::text, '') || coalesce(${storeSites.previous}::text, ''), ${`/pub/m/${id}`}) > 0`,
          ),
        );
      if (onSite) throw conflict('ASSET_IN_USE', '홈페이지(초안·게시본·직전 게시본)에서 쓰고 있는 이미지입니다.', '홈페이지에서 이미지를 뺀 뒤 게시하고 지우세요.');
      const [asset] = await tx
        .select({ storageKey: contentAssets.storageKey })
        .from(contentAssets)
        .where(and(eq(contentAssets.id, id), eq(contentAssets.orgId, scope.org.id)))
        .for('update');
      if (!asset) throw notFound('이미지');
      // 파일을 먼저 지운다. 저장소 삭제가 실패하면 기록을 남겨 두고 다시 시도하게 한다.
      if (asset.storageKey) {
        if (!ctx.files) throw storageUnavailable();
        await ctx.files.remove('public', asset.storageKey).catch(() => {
          throw new AppError(503, 'MEDIA_STORAGE_DELETE_FAILED', '이미지 파일을 지우지 못했습니다.', '잠시 후 다시 지워 주세요.');
        });
      }
      await tx.delete(contentAssets).where(and(eq(contentAssets.id, id), eq(contentAssets.orgId, scope.org.id)));
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'content_asset.delete', targetType: 'content_asset', targetId: id });
    });
    return { id, deleted: true };
  });

  // QR
  app.get('/api/org/qr-codes', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.read');
    return { items: await listQr(db, scope), publicOrigin: opts.publicOrigin, max: QR_CODES_MAX };
  });
  app.post('/api/org/qr-codes', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const input = saveQrInput.parse(request.body);
    const id = await db.transaction(async (tx) => {
      await tx.execute(lock(scope.org.id));
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(qrCodes).where(eq(qrCodes.orgId, scope.org.id));
      if ((count?.n ?? 0) >= QR_CODES_MAX) throw badRequest('QR_LIMIT', `QR 은 매장당 ${QR_CODES_MAX}개까지입니다.`, '쓰지 않는 QR 의 연결 대상을 바꿔 다시 쓰세요.');
      const target = await assertQrTarget(tx, scope, input);
      const [row] = await tx
        .insert(qrCodes)
        .values({ orgId: scope.org.id, code: token(9), label: input.label, targetType: input.targetType, ...target, active: input.active, createdBy: scope.actor.userId })
        .returning({ id: qrCodes.id });
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'qr.create', targetType: 'qr', targetId: row!.id, detail: { targetType: input.targetType } });
      return row!.id;
    });
    return (await listQr(db, scope)).find((q) => q.id === id);
  });
  /** 라벨·대상·켜고 끄기를 바꾼다. QR 주소(code)는 그대로다 */
  app.post('/api/org/qr-codes/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const { id } = idParam.parse(request.params);
    const input = saveQrInput.parse(request.body);
    const target = await assertQrTarget(db, scope, input);
    const res = await db
      .update(qrCodes)
      .set({ label: input.label, targetType: input.targetType, ...target, active: input.active, updatedAt: new Date() })
      .where(and(eq(qrCodes.id, id), eq(qrCodes.orgId, scope.org.id)))
      .returning({ id: qrCodes.id });
    if (!res.length) throw notFound('QR');
    await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'qr.update', targetType: 'qr', targetId: id, detail: { targetType: input.targetType, active: input.active } });
    return (await listQr(db, scope)).find((q) => q.id === id);
  });
  app.get('/api/org/qr-codes/:id/svg', async (request, reply) => {
    const scope = await orgFromQuery(ctx, request, 'channels.read');
    const [qr] = await db
      .select()
      .from(qrCodes)
      .where(and(eq(qrCodes.id, idParam.parse(request.params).id), eq(qrCodes.orgId, scope.org.id)));
    if (!qr) throw notFound('QR');
    const svg = await QRCode.toString(`${opts.publicOrigin}/pub/q/${qr.code}`, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    return reply
      .header('content-type', 'image/svg+xml')
      .header('content-disposition', `inline; filename="qr-${qr.code}.svg"`)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
      .header('cache-control', 'private, no-store')
      .send(svg);
  });

  /** 운영자: 막아 둔 QR 목록(최근 막은 것부터). 풀기 전에 대상·사유를 본다 */
  app.get('/api/admin/qr-codes/blocked', async (request) => {
    await requireAdminWork(ctx, request, 'content.qr');
    return db
      .select({
        code: qrCodes.code,
        label: qrCodes.label,
        targetType: qrCodes.targetType,
        url: qrCodes.url,
        active: qrCodes.active,
        blockedAt: qrCodes.blockedAt,
        blockedReason: qrCodes.blockedReason,
        orgId: qrCodes.orgId,
        orgName: organizations.name,
      })
      .from(qrCodes)
      .innerJoin(organizations, eq(organizations.id, qrCodes.orgId))
      .where(isNotNull(qrCodes.blockedAt))
      .orderBy(desc(qrCodes.blockedAt))
      .limit(200);
  });

  /** 운영자: 신고된 QR 막기·풀기 (주소 코드로 찾는다) */
  app.post('/api/admin/qr-codes/:code/:decision', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'content.qr');
    const { code, decision } = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/), decision: z.enum(['block', 'unblock']) }).parse(request.params);
    const { reason } = z.object({ reason: z.string().trim().min(2).max(200).optional() }).parse(request.body ?? {});
    if (decision === 'block' && !reason) throw badRequest('REASON_REQUIRED', '막는 이유를 적어 주세요.');
    const [row] = await db
      .update(qrCodes)
      .set(decision === 'block' ? { blockedAt: new Date(), blockedReason: reason! } : { blockedAt: null, blockedReason: null })
      .where(eq(qrCodes.code, code))
      .returning({ id: qrCodes.id, orgId: qrCodes.orgId });
    if (!row) throw notFound('QR');
    await audit(db, { actorUserId: actor.userId, orgId: row.orgId, action: `qr.${decision}`, targetType: 'qr', targetId: row.id, detail: { reason } });
    return { code, blocked: decision === 'block' };
  });

  // 화면 (TV·태블릿)
  app.get('/api/org/screens', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.read');
    return { items: await listScreens(db, scope), publicOrigin: opts.publicOrigin };
  });
  app.post('/api/org/screens', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const input = screenInput.parse(request.body);
    return db.transaction(async (tx) => {
      await tx.execute(lock(scope.org.id));
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(screens).where(eq(screens.orgId, scope.org.id));
      if ((count?.n ?? 0) >= SCREENS_MAX) throw badRequest('SCREEN_LIMIT', `화면은 매장당 ${SCREENS_MAX}개까지입니다.`);
      await assertScreenItems(tx, scope, input);
      const [row] = await tx
        .insert(screens)
        .values({ orgId: scope.org.id, key: token(16), name: input.name, items: input.items, enabled: input.enabled, consultEnabled: input.consultEnabled, createdBy: scope.actor.userId })
        .returning();
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'screen.create', targetType: 'screen', targetId: row!.id });
      return { id: row!.id, name: row!.name, items: row!.items, enabled: row!.enabled, consultEnabled: row!.consultEnabled, path: `/pub/s/${row!.key}` };
    });
  });
  app.post('/api/org/screens/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const { id } = idParam.parse(request.params);
    const input = screenInput.parse(request.body);
    await assertScreenItems(db, scope, input);
    const [row] = await db
      .update(screens)
      .set({ name: input.name, items: input.items, enabled: input.enabled, consultEnabled: input.consultEnabled, updatedAt: new Date() })
      .where(and(eq(screens.id, id), eq(screens.orgId, scope.org.id)))
      .returning();
    if (!row) throw notFound('화면');
    await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'screen.update', targetType: 'screen', targetId: id, detail: { enabled: input.enabled, items: input.items.length } });
    return { id: row.id, name: row.name, items: row.items, enabled: row.enabled, consultEnabled: row.consultEnabled, path: `/pub/s/${row.key}` };
  });
  app.post('/api/org/screens/:id/delete', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const { id } = idParam.parse(request.params);
    const res = await db.delete(screens).where(and(eq(screens.id, id), eq(screens.orgId, scope.org.id))).returning({ id: screens.id });
    if (!res.length) throw notFound('화면');
    await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'screen.delete', targetType: 'screen', targetId: id });
    return { id, deleted: true };
  });

  // 홈페이지
  app.get('/api/org/site', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.read');
    const [site] = await db.select().from(storeSites).where(eq(storeSites.orgId, scope.org.id));
    return { site: site ? { slug: site.slug, title: site.title, intro: site.intro, enabled: site.enabled, path: `/pub/h/${site.slug}` } : null, publicOrigin: opts.publicOrigin };
  });
  app.post('/api/org/site', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const input = siteInput.parse(request.body);
    const values = { ...input, updatedBy: scope.actor.userId, updatedAt: new Date() };
    await db.insert(storeSites).values({ orgId: scope.org.id, ...values }).onConflictDoUpdate({ target: storeSites.orgId, set: values });
    announceStore(scope.org.id);
    await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'site.save', targetType: 'site', targetId: scope.org.id, detail: { slug: input.slug, enabled: input.enabled } });
    return { site: { ...input, path: `/pub/h/${input.slug}` }, publicOrigin: opts.publicOrigin };
  });
}

export interface PreviewPage {
  title: string;
  summary: string | null;
  body: string;
  kind: 'preview' | 'pop' | 'tags';
  layout?: 'a4' | 'a5' | 'card' | 'small' | 'large';
  /** kind 'tags': 취급상품 가격표 여러 장 */
  tags?: { name: string; brand: string | null; spec: string | null; priceWon: number | null }[];
  price?: { name: string; priceWon: number | null } | undefined;
  qrSvg?: string | undefined;
}
export type RenderPreview = (reply: import('fastify').FastifyReply, page: PreviewPage) => unknown;
