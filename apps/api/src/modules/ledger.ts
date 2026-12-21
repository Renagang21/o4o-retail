import {
  TRADE_PHOTO_BYTES_MAX,
  TRADE_PHOTOS_MAX,
  TRADE_PHOTO_REPLACEMENTS_MAX,
  confirmTradeDocumentInput,
  fromMicros,
  inspectTradeDocument,
  listTradeDocumentsInput,
  nameKey,
  normalizeGtin,
  prepareTradeDocumentInput,
  toMicros,
  type ConfirmTradeDocumentInput,
  type PrepareTradeDocumentInput,
  type TradeDocument,
} from "@o4o-retail/shared";
import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Db, DbOrTx } from "../db/client.js";
import {
  auditLogs,
  tradeDocumentPhotos,
  tradeDocumentRevisions,
  tradeDocuments,
} from "../db/schema/index.js";
import {
  requireOrg,
  type OrgScope,
  type RequestContext,
} from "../http/context.js";
import { AppError, badRequest, conflict, notFound } from "../http/errors.js";
import { requestProductsInTx } from "./product-data.js";
import { platformExcludedRule } from "@o4o-retail/shared";
import { putThenRecord, sniffImage, tradePhotoKey } from "../storage.js";
import { priorRequest, recordRequest, requestFingerprint } from "../http/idempotency.js";

/*
 * 사진 거래장 (약국 O4O "사진 거래장" 계승, IR 3장 카메라 거래명세서).
 * - 외부 AI·화면은 초안만 만들고 고친다. 확정은 로그인한 사람이 화면에서 한다(외부 AI 도구 없음).
 * - 고칠 때마다 version·revision 이 바뀌고 전체 사본을 남긴다. 확정은 본 판(version+revision)과 같을 때만.
 * - 확정된 기록과 사진·문서번호·내용이 겹치면 자동 병합·삭제하지 않고 사람이 판단하게 한다.
 * - 확정하면 줄의 상품명·바코드만 공통 상품 DB에 등록 요청(미검수)한다. 가격·사진은 넘기지 않는다.
 *   재고·발주·결제는 바꾸지 않는다.
 */

const sha = (v: unknown) =>
  createHash("sha256")
    .update(typeof v === "string" ? v : JSON.stringify(v))
    .digest("hex");
const lockKey = (orgId: string) =>
  sql`select pg_advisory_xact_lock(hashtext(${`trade-ledger:${orgId}`}))`;

function fingerprints(d: TradeDocument) {
  const u = new Set(d.unresolved);
  const known = (k: keyof TradeDocument) => (u.has(k) ? null : d[k]);
  const sellerBn = known("sellerBusinessNumber");
  const docNo = known("documentNumber");
  const issuedOn = known("issuedOn");
  const document =
    sellerBn && docNo && issuedOn
      ? sha([
          "doc",
          sellerBn,
          known("buyerBusinessNumber") ?? "",
          docNo,
          issuedOn,
          d.documentType,
        ])
      : null;
  const rows = d.rows
    .map((r) =>
      [
        r.productName ? nameKey(r.productName) : "",
        r.quantity ?? "",
        r.amount ?? "",
      ].join("|"),
    )
    .sort();
  const content = sha([
    "content",
    d.sellerName ? nameKey(d.sellerName) : "",
    d.documentNumber ?? "",
    d.issuedOn ?? "",
    d.documentType,
    rows,
  ]);
  return { document, content };
}

function derived(d: TradeDocument) {
  const inspection = inspectTradeDocument(d);
  return {
    documentType: d.documentType,
    sellerName: d.sellerName,
    issuedOn: d.issuedOn,
    lineTotal: inspection.lineTotal,
    documentFingerprint: fingerprints(d).document,
    contentFingerprint: fingerprints(d).content,
  };
}

async function activePhotos(db: DbOrTx, documentId: string) {
  return db
    .select({
      page: tradeDocumentPhotos.page,
      sha256: tradeDocumentPhotos.sha256,
      mimeType: tradeDocumentPhotos.mimeType,
      size: tradeDocumentPhotos.size,
    })
    .from(tradeDocumentPhotos)
    .where(
      and(
        eq(tradeDocumentPhotos.documentId, documentId),
        isNull(tradeDocumentPhotos.replacedAt),
      ),
    )
    .orderBy(tradeDocumentPhotos.page);
}

const revisionOf = (
  d: TradeDocument,
  photos: { page: number; sha256: string }[],
) => sha({ d, p: photos.map((p) => `${p.page}:${p.sha256}`) });

type Row = typeof tradeDocuments.$inferSelect;
/** numeric(20,6) 값('12000.000000')을 짧은 10진 문자열로 */
const numericText = (v: string | null) =>
  v == null ? null : fromMicros(toMicros(v) ?? 0n);

function view(row: Row, photos: Awaited<ReturnType<typeof activePhotos>>) {
  const { document, ...rest } = row;
  return {
    id: rest.id,
    state: rest.state,
    version: rest.version,
    revision: rest.revision,
    documentType: rest.documentType,
    sellerName: rest.sellerName,
    issuedOn: rest.issuedOn,
    lineTotal: numericText(rest.lineTotal),
    channel: rest.channel,
    links: rest.links,
    duplicateOfId: rest.duplicateOfId,
    duplicateReason: rest.duplicateReason,
    missingOriginalAcknowledged: rest.missingOriginalAcknowledged,
    createdAt: rest.createdAt,
    updatedAt: rest.updatedAt,
    confirmedAt: rest.confirmedAt,
    document,
    inspection: inspectTradeDocument(document),
    photos,
  };
}
export type TradeDocumentView = ReturnType<typeof view>;

async function loadForUpdate(tx: DbOrTx, orgId: string, id: string) {
  const [row] = await tx
    .select()
    .from(tradeDocuments)
    .where(and(eq(tradeDocuments.id, id), eq(tradeDocuments.orgId, orgId)))
    .for("update");
  if (!row) throw notFound("거래장 기록");
  return row;
}

function assertEditable(row: Row, expectedVersion: number | undefined) {
  if (row.state !== "draft") {
    throw conflict(
      "LEDGER_NOT_DRAFT",
      "확정된 기록은 고칠 수 없습니다.",
      "내용이 다르면 새 초안으로 올려 주세요.",
    );
  }
  if (expectedVersion === undefined || expectedVersion !== row.version) {
    throw conflict(
      "LEDGER_CONFLICT",
      `그사이 기록이 바뀌었습니다 (현재 version ${row.version}).`,
      "최신 내용을 다시 읽고 고쳐 주세요.",
    );
  }
}

async function saveRevision(
  tx: DbOrTx,
  row: Row,
  photos: { sha256: string }[],
  channel: string,
  userId: string,
) {
  await tx.insert(tradeDocumentRevisions).values({
    documentId: row.id,
    version: row.version,
    revision: row.revision,
    document: row.document,
    photoHashes: photos.map((p) => p.sha256),
    channel,
    createdBy: userId,
  });
}

/** 초안 만들기·고치기 (화면·외부 AI 공통). 같은 requestId 재전송은 처음 결과를 돌려준다. */
export async function prepareTradeDocument(
  db: Db,
  scope: OrgScope,
  input: PrepareTradeDocumentInput,
  channel: string,
) {
  const fp = requestFingerprint("trade.prepare", [
    input.document,
    input.documentId ?? null,
    input.expectedVersion ?? null,
  ]);
  const result = await db.transaction(async (tx) => {
    await tx.execute(lockKey(scope.org.id));
    const prior = await priorRequest<{ id: string }>(
      tx,
      scope.org.id,
      input.requestId,
      fp,
    );
    if (prior) return { id: prior.id, replayed: true };
    const userId = scope.actor.userId;
    const now = new Date();
    let row: Row;
    if (input.documentId) {
      const current = await loadForUpdate(tx, scope.org.id, input.documentId);
      assertEditable(current, input.expectedVersion);
      const photos = await activePhotos(tx, current.id);
      [row] = (await tx
        .update(tradeDocuments)
        .set({
          document: input.document,
          ...derived(input.document),
          version: current.version + 1,
          revision: revisionOf(input.document, photos),
          updatedBy: userId,
          updatedAt: now,
        })
        .where(eq(tradeDocuments.id, current.id))
        .returning()) as [Row];
      await saveRevision(tx, row, photos, channel, userId);
    } else {
      [row] = (await tx
        .insert(tradeDocuments)
        .values({
          orgId: scope.org.id,
          document: input.document,
          ...derived(input.document),
          revision: revisionOf(input.document, []),
          channel,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning()) as [Row];
      await saveRevision(tx, row, [], channel, userId);
    }
    await recordRequest(tx, {
      orgId: scope.org.id,
      requestId: input.requestId,
      fingerprint: fp,
      result: { id: row.id },
      userId,
    });
    await audit(tx, {
      actorUserId: userId,
      orgId: scope.org.id,
      action: input.documentId
        ? "trade_document.update"
        : "trade_document.create",
      targetType: "trade_document",
      targetId: row.id,
      detail: { version: row.version, channel },
    });
    return { id: row.id, replayed: false };
  });
  return {
    ...(await getTradeDocument(db, scope, result.id)),
    replayed: result.replayed,
  };
}

export async function getTradeDocument(
  db: DbOrTx,
  scope: OrgScope,
  id: string,
) {
  const [row] = await db
    .select()
    .from(tradeDocuments)
    .where(
      and(eq(tradeDocuments.id, id), eq(tradeDocuments.orgId, scope.org.id)),
    );
  if (!row) throw notFound("거래장 기록");
  return view(row, await activePhotos(db, id));
}

export async function listTradeDocuments(
  db: DbOrTx,
  scope: OrgScope,
  q: z.infer<typeof listTradeDocumentsInput>,
) {
  const day = sql`coalesce(${tradeDocuments.issuedOn}, (${tradeDocuments.createdAt} at time zone 'Asia/Seoul')::date)`;
  return db
    .select({
      id: tradeDocuments.id,
      state: tradeDocuments.state,
      version: tradeDocuments.version,
      documentType: tradeDocuments.documentType,
      sellerName: tradeDocuments.sellerName,
      issuedOn: tradeDocuments.issuedOn,
      lineTotal: tradeDocuments.lineTotal,
      rowCount: sql<number>`jsonb_array_length(${tradeDocuments.document}->'rows')`,
      channel: tradeDocuments.channel,
      updatedAt: tradeDocuments.updatedAt,
      confirmedAt: tradeDocuments.confirmedAt,
    })
    .from(tradeDocuments)
    .where(
      and(
        eq(tradeDocuments.orgId, scope.org.id),
        q.state ? eq(tradeDocuments.state, q.state) : undefined,
        q.from ? sql`${day} >= ${q.from}` : undefined,
        q.to ? sql`${day} <= ${q.to}` : undefined,
      ),
    )
    .orderBy(desc(day), desc(tradeDocuments.updatedAt))
    .limit(500);
}

/** 확정된 기록 중 이 기록과 겹치는 것 (사진·문서번호·내용) */
async function findDuplicates(tx: DbOrTx, row: Row, photoHashes: string[], excludeId?: string | null) {
  const byPhoto = photoHashes.length
    ? tx
        .select({ id: tradeDocumentPhotos.documentId })
        .from(tradeDocumentPhotos)
        .where(
          and(
            eq(tradeDocumentPhotos.orgId, row.orgId),
            inArray(tradeDocumentPhotos.sha256, photoHashes),
            isNull(tradeDocumentPhotos.replacedAt),
          ),
        )
    : null;
  const hits = await tx
    .select({
      id: tradeDocuments.id,
      sellerName: tradeDocuments.sellerName,
      issuedOn: tradeDocuments.issuedOn,
      documentNumber: sql<
        string | null
      >`${tradeDocuments.document}->>'documentNumber'`,
      lineTotal: tradeDocuments.lineTotal,
      documentFingerprint: tradeDocuments.documentFingerprint,
      contentFingerprint: tradeDocuments.contentFingerprint,
      photoMatch: byPhoto
        ? sql<boolean>`${tradeDocuments.id} in (${byPhoto})`
        : sql<boolean>`false`,
    })
    .from(tradeDocuments)
    .where(
      and(
        eq(tradeDocuments.orgId, row.orgId),
        eq(tradeDocuments.state, "confirmed"),
        ne(tradeDocuments.id, row.id),
        excludeId ? ne(tradeDocuments.id, excludeId) : undefined,
        or(
          row.documentFingerprint
            ? eq(tradeDocuments.documentFingerprint, row.documentFingerprint)
            : undefined,
          eq(tradeDocuments.contentFingerprint, row.contentFingerprint),
          byPhoto ? sql`${tradeDocuments.id} in (${byPhoto})` : undefined,
        ),
      ),
    )
    .limit(20);
  return hits.map(
    ({ documentFingerprint, contentFingerprint, photoMatch, ...h }) => ({
      ...h,
      matchedBy: [
        ...(photoMatch ? ["photo"] : []),
        ...(row.documentFingerprint &&
        documentFingerprint === row.documentFingerprint
          ? ["document"]
          : []),
        ...(contentFingerprint === row.contentFingerprint ? ["content"] : []),
      ],
    }),
  );
}

/** 확정 (화면 전용). 검사 통과·본 판 일치·원본 확인·중복 판단을 모두 거친다. */
export async function confirmTradeDocument(
  db: Db,
  scope: OrgScope,
  id: string,
  input: ConfirmTradeDocumentInput,
) {
  await db.transaction(async (tx) => {
    await tx.execute(lockKey(scope.org.id));
    const row = await loadForUpdate(tx, scope.org.id, id);
    assertEditable(row, input.expectedVersion);
    if (row.revision !== input.expectedRevision) {
      throw conflict(
        "LEDGER_CONFLICT",
        "확인한 내용과 저장된 내용이 다릅니다.",
        "최신 내용을 다시 확인한 뒤 확정하세요.",
      );
    }
    const { issues } = inspectTradeDocument(row.document);
    if (issues.length) {
      throw new AppError(
        400,
        "LEDGER_NOT_CONFIRMABLE",
        `확인이 필요한 항목이 ${issues.length}개 있습니다.`,
        "표시된 항목을 고친 뒤 확정하세요.",
        { issues },
      );
    }
    // 정정 초안: 연결된 원본이 아직 유효(confirmed)해야 하고 사유가 필요하다. 원본은 날짜·중복으로 추정하지 않는다.
    const original = row.correctsId
      ? await loadForUpdate(tx, scope.org.id, row.correctsId)
      : null;
    if (original && original.state !== "confirmed") {
      throw conflict(
        "LEDGER_ORIGINAL_CHANGED",
        "원본이 이미 정정되었거나 유효한 확정 기록이 아닙니다.",
        "원본 기록을 다시 열어 최신 정정본에서 정정해 주세요.",
      );
    }
    if (original && !input.correctionReason) {
      throw badRequest(
        "LEDGER_CORRECTION_REASON_REQUIRED",
        "정정 사유가 필요합니다.",
        "무엇을 왜 고쳤는지 5자 이상 적어 주세요.",
      );
    }
    const photos = await activePhotos(tx, id);
    // 정정본은 사진이 없으면 원본(연쇄면 앞선 기록들)의 사진을 근거로 본다. 원본 사진은 원본에 그대로 남는다.
    const evidence =
      photos.length > 0 || (!!original && !original.missingOriginalAcknowledged);
    if (!evidence && !input.acknowledgeMissingOriginal) {
      throw badRequest(
        "LEDGER_ORIGINAL_MISSING",
        "원본 사진이 없습니다.",
        "사진을 올리거나, 사진 없이 확정함을 확인해 주세요.",
      );
    }
    const duplicates = await findDuplicates(
      tx,
      row,
      photos.map((p) => p.sha256),
      original?.id,
    );
    const now = new Date();
    const userId = scope.actor.userId;
    if (duplicates.length && !input.duplicateResolution) {
      throw new AppError(
        409,
        "LEDGER_DUPLICATE_REVIEW_REQUIRED",
        "이미 확정된 기록과 겹칩니다.",
        "같은 거래인지 확인하고, 새 거래인지 중복인지 사유와 함께 골라 주세요.",
        { duplicates },
      );
    }
    if (original && input.duplicateResolution?.decision === "same_transaction") {
      throw badRequest(
        "LEDGER_CORRECTION_DUPLICATE",
        "정정본을 다른 기록의 중복으로 둘 수 없습니다.",
        "다른 확정 기록과 같은 거래라면 정정 초안을 지우고 그 기록을 정정하세요.",
      );
    }
    const base = {
      missingOriginalAcknowledged: !evidence,
      duplicateReason: input.duplicateResolution?.reason ?? null,
      confirmedBy: userId,
      confirmedAt: now,
      updatedBy: userId,
      updatedAt: now,
    };
    if (
      duplicates.length &&
      input.duplicateResolution?.decision === "same_transaction"
    ) {
      await tx
        .update(tradeDocuments)
        .set({ ...base, state: "duplicate", duplicateOfId: duplicates[0]!.id })
        .where(eq(tradeDocuments.id, id));
      await audit(tx, {
        actorUserId: userId,
        orgId: scope.org.id,
        action: "trade_document.mark_duplicate",
        targetType: "trade_document",
        targetId: id,
        detail: { duplicateOf: duplicates[0]!.id },
      });
      return;
    }
    // 줄의 상품명·바코드만 등록 요청(이미 있으면 그 상품). 가격·사진은 넘기지 않는다.
    const unresolved = new Set(row.document.unresolved);
    // 취급 제외 상품(담배·니코틴·의약품) 줄은 거래 기록으로만 남기고 공통 상품으로 요청하지 않는다
    const named = row.document.rows.filter((r) => r.productName && !platformExcludedRule({ name: r.productName }));
    const items = named.map((r) => {
      const bc =
        r.barcode && !unresolved.has(`rows.${r.id}.barcode`)
          ? normalizeGtin(r.barcode)
          : null;
      return {
        name: r.productName!.slice(0, 120),
        ...(bc ? { barcode: bc } : {}),
      };
    });
    const requested = items.length
      ? await requestProductsInTx(
          tx,
          scope,
          items,
          "product.trade_document_submit",
        )
      : [];
    const links = Object.fromEntries(
      named.map((r, i) => [r.id, requested[i]!.productId]),
    );
    await tx
      .update(tradeDocuments)
      .set({ ...base, state: "confirmed", links })
      .where(eq(tradeDocuments.id, id));
    if (original) {
      // 같은 거래 안에서 원본을 집계에서 뺀다. 내용·사진·이력과 확정 때 판단 사유(duplicateReason)는 그대로 두고
      // 대체한 정정본만 적는다. 정정 사유는 아래 감사 기록(trade_document.correct)에 남기고 화면에서 그것을 읽는다.
      await tx
        .update(tradeDocuments)
        .set({
          state: "duplicate",
          duplicateOfId: id,
          updatedBy: userId,
          updatedAt: now,
        })
        .where(eq(tradeDocuments.id, original.id));
      await audit(tx, {
        actorUserId: userId,
        orgId: scope.org.id,
        action: "trade_document.correct",
        targetType: "trade_document",
        targetId: original.id,
        detail: { correctedBy: id, reason: input.correctionReason },
      });
    }
    await audit(tx, {
      actorUserId: userId,
      orgId: scope.org.id,
      action: "trade_document.confirm",
      targetType: "trade_document",
      targetId: id,
      detail: {
        version: row.version,
        rows: row.document.rows.length,
        duplicateDecision: input.duplicateResolution?.decision ?? null,
        ...(original ? { corrects: original.id } : {}),
      },
    });
  });
  return getTradeDocument(db, scope, id);
}

/** 확정 기록의 정정 초안 (화면 전용). 원본은 그대로 유효하고, 열린 정정 초안이 있으면 그것을 돌려준다. 사진은 원본에 남긴다. */
export async function createCorrectionDraft(db: Db, scope: OrgScope, id: string) {
  const draftId = await db.transaction(async (tx) => {
    await tx.execute(lockKey(scope.org.id));
    const original = await loadForUpdate(tx, scope.org.id, id);
    if (original.state !== "confirmed") {
      throw conflict(
        "LEDGER_NOT_CORRECTABLE",
        "유효한 확정 기록만 정정할 수 있습니다.",
        original.state === "draft"
          ? "확인 전 기록은 바로 고치면 됩니다."
          : "이 기록을 대체한 정정본이나 앞선 확정 기록에서 정정해 주세요.",
      );
    }
    const [open] = await tx
      .select({ id: tradeDocuments.id })
      .from(tradeDocuments)
      .where(
        and(
          eq(tradeDocuments.orgId, scope.org.id),
          eq(tradeDocuments.correctsId, original.id),
          eq(tradeDocuments.state, "draft"),
        ),
      )
      .limit(1);
    if (open) return open.id;
    const userId = scope.actor.userId;
    const [row] = (await tx
      .insert(tradeDocuments)
      .values({
        orgId: scope.org.id,
        document: original.document,
        ...derived(original.document),
        revision: revisionOf(original.document, []),
        channel: "web",
        correctsId: original.id,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning()) as [Row];
    await saveRevision(tx, row, [], "web", userId);
    await audit(tx, {
      actorUserId: userId,
      orgId: scope.org.id,
      action: "trade_document.correction_draft",
      targetType: "trade_document",
      targetId: row.id,
      detail: { corrects: original.id },
    });
    return row.id;
  });
  return getTradeDocument(db, scope, draftId);
}

/** 정정 관계 (화면 응답에만 붙인다. 외부 AI 응답 모양은 그대로 둔다) */
async function correctionLinks(db: DbOrTx, orgId: string, ids: string[]) {
  if (!ids.length) return [];
  return db
    .select({
      id: tradeDocuments.id,
      state: tradeDocuments.state,
      correctsId: tradeDocuments.correctsId,
      confirmedAt: tradeDocuments.confirmedAt,
    })
    .from(tradeDocuments)
    .where(
      and(
        eq(tradeDocuments.orgId, orgId),
        or(inArray(tradeDocuments.correctsId, ids), inArray(tradeDocuments.id, ids)),
      ),
    );
}

async function withCorrection(db: DbOrTx, scope: OrgScope, doc: TradeDocumentView) {
  const rows = await correctionLinks(db, scope.org.id, [doc.id]);
  const self = rows.find((r) => r.id === doc.id);
  const summary = async (rid: string | null | undefined) => {
    if (!rid) return null;
    const [r] = await db
      .select({ id: tradeDocuments.id, state: tradeDocuments.state, sellerName: tradeDocuments.sellerName, issuedOn: tradeDocuments.issuedOn, confirmedAt: tradeDocuments.confirmedAt })
      .from(tradeDocuments)
      .where(and(eq(tradeDocuments.id, rid), eq(tradeDocuments.orgId, scope.org.id)));
    return r ?? null;
  };
  const by = rows.filter((r) => r.correctsId === doc.id);
  const replacedBy = by.find((r) => r.state !== "draft")?.id;
  // 정정 사유: 정정 확정 때 남긴 감사 기록을 쓴다(새 칸을 두지 않음)
  const [log] = replacedBy
    ? await db
        .select({ detail: auditLogs.detail })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.orgId, scope.org.id),
            eq(auditLogs.action, "trade_document.correct"),
            eq(auditLogs.targetType, "trade_document"),
            eq(auditLogs.targetId, doc.id),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(1)
    : [];
  const reason = log?.detail?.reason;
  return {
    ...doc,
    correction: {
      /** 이 기록이 고친 원본 */
      of: await summary(self?.correctsId),
      /** 이 기록을 대체한 정정본 */
      by: await summary(replacedBy),
      /** 정정 사유 (감사 기록 보관 기간이 지나면 null) */
      reason: typeof reason === "string" ? reason : null,
      /** 작성 중인 정정 초안 */
      draftId: by.find((r) => r.state === "draft")?.id ?? null,
    },
  };
}

/** 상태별 기록 수(목록 500건 제한 없이) */
export async function countTradeDocuments(db: DbOrTx, scope: OrgScope, state: "draft" | "confirmed") {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tradeDocuments)
    .where(and(eq(tradeDocuments.orgId, scope.org.id), eq(tradeDocuments.state, state)));
  return r?.n ?? 0;
}

/** 확정 기록 통계. 모두 SQL 로 모아(건수 제한 없음) 코드로 더하고 반품은 음수. 금액을 모르는 기록은 수만 센다. */
export async function tradeStats(
  db: DbOrTx,
  scope: OrgScope,
  q: { from?: string; to?: string },
) {
  const day = sql`coalesce(${tradeDocuments.issuedOn}, (${tradeDocuments.createdAt} at time zone 'Asia/Seoul')::date)`;
  const month = sql<string>`to_char(coalesce(${tradeDocuments.issuedOn}, (${tradeDocuments.confirmedAt} at time zone 'Asia/Seoul')::date), 'YYYY-MM')`;
  const seller = sql<string | null>`${tradeDocuments.sellerName}`;
  const signed = sql`case when ${tradeDocuments.documentType} = 'return' then -${tradeDocuments.lineTotal} else ${tradeDocuments.lineTotal} end`;
  const groups = await db
    .select({
      seller,
      month,
      known: sql<number>`count(${tradeDocuments.lineTotal})::int`,
      unknown: sql<number>`(count(*) - count(${tradeDocuments.lineTotal}))::int`,
      undated: sql<number>`count(${tradeDocuments.lineTotal}) filter (where ${tradeDocuments.issuedOn} is null)::int`,
      net: sql<string | null>`sum(${signed})::text`,
    })
    .from(tradeDocuments)
    .where(
      and(
        eq(tradeDocuments.orgId, scope.org.id),
        eq(tradeDocuments.state, "confirmed"),
        q.from ? sql`${day} >= ${q.from}` : undefined,
        q.to ? sql`${day} <= ${q.to}` : undefined,
      ),
    )
    .groupBy(seller, month);
  const bySeller = new Map<string, { sellerName: string; count: number; net: bigint }>();
  const byMonth = new Map<string, { month: string; count: number; net: bigint }>();
  let unknownAmount = 0;
  let undated = 0;
  let count = 0;
  let net = 0n;
  for (const g of groups) {
    count += g.known + g.unknown;
    unknownAmount += g.unknown;
    if (!g.known) continue;
    undated += g.undated;
    const amount = toMicros(g.net) ?? 0n;
    net += amount;
    const name = g.seller ?? "(거래처 없음)";
    const s = bySeller.get(name) ?? { sellerName: name, count: 0, net: 0n };
    s.count += g.known;
    s.net += amount;
    bySeller.set(name, s);
    const m = byMonth.get(g.month) ?? { month: g.month, count: 0, net: 0n };
    m.count += g.known;
    m.net += amount;
    byMonth.set(g.month, m);
  }
  const out = <T extends { net: bigint }>(v: T) => ({
    ...v,
    net: fromMicros(v.net),
  });
  return {
    count,
    net: fromMicros(net),
    unknownAmount,
    undated,
    bySeller: [...bySeller.values()]
      .sort((a, b) => (b.net > a.net ? 1 : b.net < a.net ? -1 : 0))
      .map(out),
    byMonth: [...byMonth.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map(out),
  };
}

// ── 사진 ─────────────────────────────────────────

const uploadPhotoInput = z.object({
  expectedVersion: z.number().int().min(1),
  /** 비우면 다음 빈 쪽. 있는 쪽이면 바꾼다(이전 사진은 기록으로 남김) */
  page: z.number().int().min(1).max(TRADE_PHOTOS_MAX).optional(),
  /** 크기 상한은 라우트 bodyLimit 과 아래 PHOTO_TOO_LARGE 검사가 맡는다 */
  dataBase64: z.string().min(1),
});

async function changePhotos(
  db: Db,
  scope: OrgScope,
  id: string,
  expectedVersion: number,
  change: (tx: DbOrTx, row: Row) => Promise<string>,
) {
  await db.transaction(async (tx) => {
    await tx.execute(lockKey(scope.org.id));
    const row = await loadForUpdate(tx, scope.org.id, id);
    assertEditable(row, expectedVersion);
    const action = await change(tx, row);
    const photos = await activePhotos(tx, id);
    const [next] = (await tx
      .update(tradeDocuments)
      .set({
        version: row.version + 1,
        revision: revisionOf(row.document, photos),
        updatedBy: scope.actor.userId,
        updatedAt: new Date(),
      })
      .where(eq(tradeDocuments.id, id))
      .returning()) as [Row];
    await saveRevision(tx, next, photos, "web", scope.actor.userId);
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action,
      targetType: "trade_document",
      targetId: id,
      detail: { version: next.version },
    });
  });
  return getTradeDocument(db, scope, id);
}

const storageUnavailable = () =>
  new AppError(503, "MEDIA_STORAGE_UNAVAILABLE", "사진 저장소에 연결하지 못했습니다.", "잠시 후 다시 시도하세요. 계속되면 운영자에게 알려 주세요.");

// ── 라우트 ───────────────────────────────────────

export function ledgerRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;
  const idParam = z.object({ id: z.uuid() });

  app.get("/api/org/trade-documents", async (request) => {
    const scope = await requireOrg(ctx, request, "ledger.read");
    const list = await listTradeDocuments(
      db,
      scope,
      listTradeDocumentsInput.parse(request.query),
    );
    // 화면 목록에만 정정 표시를 붙인다(외부 AI 목록 모양은 그대로)
    const links = await correctionLinks(db, scope.org.id, list.map((r) => r.id));
    // 상세와 같은 기준: 정정본 여부와 정정되어 빠졌는지를 따로 둔다(연쇄 A→B→C 의 B 는 둘 다)
    return list.map((r) => ({
      ...r,
      correction: {
        isCorrection: links.some((l) => l.id === r.id && !!l.correctsId),
        corrected: r.state === "duplicate" && links.some((l) => l.correctsId === r.id && l.state !== "draft"),
      },
    }));
  });

  app.get("/api/org/trade-documents/stats", async (request) => {
    const scope = await requireOrg(ctx, request, "ledger.read");
    return tradeStats(db, scope, listTradeDocumentsInput.parse(request.query));
  });

  app.get("/api/org/trade-documents/:id", async (request) => {
    const scope = await requireOrg(ctx, request, "ledger.read");
    return withCorrection(db, scope, await getTradeDocument(db, scope, idParam.parse(request.params).id));
  });

  /** 확정 기록의 정정 초안 만들기 (화면 전용) */
  app.post("/api/org/trade-documents/:id/correction", async (request) => {
    const scope = await requireOrg(ctx, request, "ledger.write");
    const doc = await createCorrectionDraft(db, scope, idParam.parse(request.params).id);
    return withCorrection(db, scope, doc);
  });

  /** 초안 만들기·고치기 (본문은 외부 AI 도구 prepare_trade_document 와 같다) */
  app.post("/api/org/trade-documents", async (request) => {
    const scope = await requireOrg(ctx, request, "ledger.write");
    return withCorrection(db, scope, await prepareTradeDocument(
      db,
      scope,
      prepareTradeDocumentInput.parse(request.body),
      "web",
    ));
  });

  app.post("/api/org/trade-documents/:id/confirm", async (request) => {
    const scope = await requireOrg(ctx, request, "ledger.write");
    return withCorrection(db, scope, await confirmTradeDocument(
      db,
      scope,
      idParam.parse(request.params).id,
      confirmTradeDocumentInput.parse(request.body),
    ));
  });

  app.post("/api/org/trade-documents/:id/delete", async (request) => {
    const scope = await requireOrg(ctx, request, "ledger.write");
    const { id } = idParam.parse(request.params);
    const { expectedVersion } = z
      .object({ expectedVersion: z.number().int().min(1) })
      .parse(request.body);
    await db.transaction(async (tx) => {
      const row = await loadForUpdate(tx, scope.org.id, id);
      assertEditable(row, expectedVersion);
      // 사진 파일을 먼저 지운다 (이전에 바꾼 사진 포함). 실패하면 전표를 남겨 두고 다시 시도하게 한다.
      const keys = await tx
        .select({ k: tradeDocumentPhotos.storageKey })
        .from(tradeDocumentPhotos)
        .where(eq(tradeDocumentPhotos.documentId, id));
      for (const { k } of keys) {
        if (!k) continue;
        if (!ctx.files) throw storageUnavailable();
        await ctx.files.remove("private", k).catch(() => {
          throw new AppError(503, "MEDIA_STORAGE_DELETE_FAILED", "사진 파일을 지우지 못했습니다.", "잠시 후 다시 지워 주세요.");
        });
      }
      await tx.delete(tradeDocuments).where(eq(tradeDocuments.id, id));
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action: "trade_document.delete_draft",
        targetType: "trade_document",
        targetId: id,
      });
    });
    return { id, deleted: true };
  });

  app.post(
    "/api/org/trade-documents/:id/photos",
    { bodyLimit: Math.ceil((TRADE_PHOTO_BYTES_MAX * 4) / 3) + 64 * 1024 },
    async (request) => {
      const scope = await requireOrg(ctx, request, "ledger.write");
      const { id } = idParam.parse(request.params);
      const input = uploadPhotoInput.parse(request.body);
      const bytes = Buffer.from(input.dataBase64, "base64");
      if (bytes.length > TRADE_PHOTO_BYTES_MAX)
        throw badRequest(
          "PHOTO_TOO_LARGE",
          "사진은 2MB 이하여야 합니다.",
          "사진 크기를 줄여 다시 올려 주세요.",
        );
      const mimeType = sniffImage(bytes);
      if (!mimeType)
        throw badRequest(
          "PHOTO_TYPE",
          "JPEG·PNG·WebP 사진만 올릴 수 있습니다.",
        );
      const photoId = randomUUID();
      const storageKey = ctx.files ? tradePhotoKey(scope.org.id, id, photoId) : null;
      const save = () => changePhotos(
        db,
        scope,
        id,
        input.expectedVersion,
        async (tx, row) => {
          const current = await activePhotos(tx, row.id);
          const page =
            input.page ??
            [1, 2, 3, 4, 5, 6, 7, 8].find(
              (p) => !current.some((c) => c.page === p),
            );
          if (!page)
            throw badRequest(
              "PHOTO_LIMIT",
              `사진은 ${TRADE_PHOTOS_MAX}장까지입니다.`,
              "필요 없는 사진을 빼고 올려 주세요.",
            );
          // 한 장(page)을 너무 자주 바꾸지 않게 한다 (바뀐 사진은 30일 보관 후 지워진다)
          const [{ replaced }] = (await tx
            .select({ replaced: sql<number>`count(*)::int` })
            .from(tradeDocumentPhotos)
            .where(
              and(
                eq(tradeDocumentPhotos.documentId, row.id),
                eq(tradeDocumentPhotos.page, page),
                isNotNull(tradeDocumentPhotos.replacedAt),
              ),
            )) as [{ replaced: number }];
          if (replaced >= TRADE_PHOTO_REPLACEMENTS_MAX)
            throw conflict(
              "PHOTO_REPLACE_LIMIT",
              `${page}번째 사진을 이미 ${replaced}번 바꿨습니다.`,
              `한 장은 ${TRADE_PHOTO_REPLACEMENTS_MAX}번까지 바꿀 수 있습니다. 바꾼 사진은 30일 뒤 정리되면 다시 바꿀 수 있고, 급하면 다른 장 번호로 올리거나 새 거래장으로 올리세요.`,
            );
          await tx
            .update(tradeDocumentPhotos)
            .set({ replacedAt: new Date() })
            .where(
              and(
                eq(tradeDocumentPhotos.documentId, row.id),
                eq(tradeDocumentPhotos.page, page),
                isNull(tradeDocumentPhotos.replacedAt),
              ),
            );
          await tx.insert(tradeDocumentPhotos).values({
            id: photoId,
            documentId: row.id,
            orgId: scope.org.id,
            page,
            sha256: createHash("sha256").update(bytes).digest("hex"),
            mimeType,
            size: bytes.length,
            bytes: storageKey ? null : bytes,
            storageKey,
            createdBy: scope.actor.userId,
          });
          return "trade_document.photo_upload";
        },
      );
      // 사진은 비공개 버킷에 먼저 올리고 기록한다. 기록이 실패하면 올린 파일을 지운다.
      return ctx.files && storageKey
        ? putThenRecord(ctx.files, "private", storageKey, bytes, { contentType: mimeType, metadata: { orgId: scope.org.id, documentId: id } }, save).then((d) => withCorrection(db, scope, d))
        : save().then((d) => withCorrection(db, scope, d));
    },
  );

  app.post(
    "/api/org/trade-documents/:id/photos/:page/delete",
    async (request) => {
      const scope = await requireOrg(ctx, request, "ledger.write");
      const { id, page } = z
        .object({
          id: z.uuid(),
          page: z.coerce.number().int().min(1).max(TRADE_PHOTOS_MAX),
        })
        .parse(request.params);
      const { expectedVersion } = z
        .object({ expectedVersion: z.number().int().min(1) })
        .parse(request.body);
      return withCorrection(db, scope, await changePhotos(db, scope, id, expectedVersion, async (tx, row) => {
        const res = await tx
          .update(tradeDocumentPhotos)
          .set({ replacedAt: new Date() })
          .where(
            and(
              eq(tradeDocumentPhotos.documentId, row.id),
              eq(tradeDocumentPhotos.page, page),
              isNull(tradeDocumentPhotos.replacedAt),
            ),
          )
          .returning({ id: tradeDocumentPhotos.id });
        if (!res.length) throw notFound("사진");
        return "trade_document.photo_remove";
      }));
    },
  );

  app.get(
    "/api/org/trade-documents/:id/photos/:page",
    async (request, reply) => {
      const scope = await requireOrg(ctx, request, "ledger.read");
      const { id, page } = z
        .object({
          id: z.uuid(),
          page: z.coerce.number().int().min(1).max(TRADE_PHOTOS_MAX),
        })
        .parse(request.params);
      const [photo] = await db
        .select({
          bytes: tradeDocumentPhotos.bytes,
          storageKey: tradeDocumentPhotos.storageKey,
          mimeType: tradeDocumentPhotos.mimeType,
        })
        .from(tradeDocumentPhotos)
        .where(
          and(
            eq(tradeDocumentPhotos.documentId, id),
            eq(tradeDocumentPhotos.orgId, scope.org.id),
            eq(tradeDocumentPhotos.page, page),
            isNull(tradeDocumentPhotos.replacedAt),
          ),
        );
      if (!photo) throw notFound("사진");
      let bytes = photo.bytes;
      if (photo.storageKey) {
        if (!ctx.files) throw storageUnavailable();
        bytes = await ctx.files.get("private", photo.storageKey);
      }
      if (!bytes) throw notFound("사진 파일");
      return reply
        .header("content-type", photo.mimeType)
        .header("x-content-type-options", "nosniff")
        .header("cache-control", "private, no-store")
        .header("content-security-policy", "default-src 'none'")
        .send(bytes);
    },
  );
}
