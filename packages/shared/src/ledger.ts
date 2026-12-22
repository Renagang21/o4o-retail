import { z } from "zod";
import { normalizeGtin } from "./products.js";

/*
 * 사진 거래장 (업무 02: 카메라 거래명세서). 약국 O4O "사진 거래장" 정책 계승.
 * - 외부 AI 가 사진을 읽어 초안을 만들고, 사람이 화면에서 확인·확정한다. AI 에는 확정 도구가 없다.
 * - 읽지 못한 값은 null 로 두고 unresolved 에 그 경로를 적는다. 추정하지 않는다.
 * - 금액·수량은 소수 6자리까지의 10진 문자열. 계산은 정수(BigInt) 고정소수로 한다.
 * - 실제 발주·결제·재고와 분리된 기록이다.
 */

export const TRADE_DOCUMENT_FORMAT = "retail-trade-document-v1";
export const TRADE_ROWS_MAX = 500;
export const TRADE_PHOTOS_MAX = 8;
/** 한 장(page)을 바꿀 수 있는 횟수. 바뀐 사진은 30일 보관 후 지운다 */
export const TRADE_PHOTO_REPLACEMENTS_MAX = 10;
export const TRADE_PHOTO_BYTES_MAX = 2 * 1024 * 1024;
export const TRADE_PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const tradeDocumentTypes = ["purchase", "return"] as const;
export const taxTreatments = [
  "included",
  "excluded",
  "exempt",
  "unknown",
] as const;
export const tradeDocumentStates = ["draft", "confirmed", "duplicate"] as const;
export type TradeDocumentState = (typeof tradeDocumentStates)[number];

const SCALE = 1_000_000n;
const DECIMAL = /^-?\d{1,12}(\.\d{1,6})?$/;

/** 10진 문자열 → 백만 배 정수. 형식이 틀리면 null */
export function toMicros(v: string | null | undefined): bigint | null {
  if (v == null || !DECIMAL.test(v)) return null;
  const neg = v.startsWith("-");
  const [i, f = ""] = (neg ? v.slice(1) : v).split(".");
  const n = BigInt(i!) * SCALE + BigInt(f.padEnd(6, "0"));
  return neg ? -n : n;
}
export function fromMicros(n: bigint): string {
  const neg = n < 0n;
  const a = neg ? -n : n;
  const f = (a % SCALE).toString().padStart(6, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${a / SCALE}${f ? `.${f}` : ""}`;
}

/** 엑셀·AI 가 주는 "12,000원" 같은 값도 받아 10진 문자열로 */
const decimal = (opts: { signed?: boolean } = {}) =>
  z.preprocess(
    (v) =>
      typeof v === "number"
        ? String(v)
        : typeof v === "string"
          ? v.replace(/[,\s원₩]/g, "")
          : v,
    z
      .string()
      .regex(DECIMAL, "숫자(소수 6자리까지)여야 합니다")
      .refine((s) => opts.signed || !s.startsWith("-"), "0 이상이어야 합니다"),
  );
const nullable = <T extends z.ZodType>(t: T) => t.nullable().default(null);
const text = (max: number) =>
  nullable(
    z
      .string()
      .trim()
      .max(max)
      .transform((s) => (s === "" ? null : s)),
  );
const businessNumber = nullable(
  z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/[-\s]/g, "") || null : v),
    z
      .string()
      .regex(/^\d{10}$/, "사업자등록번호는 10자리 숫자입니다")
      .nullable(),
  ),
);
const date = nullable(z.iso.date());

export const tradeRow = z
  .object({
    /** 줄 식별자. unresolved 경로(rows.<id>.<필드>)에 쓴다 */
    id: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,40}$/, "줄 id는 영문·숫자·_·- 40자 이내입니다"),
    rawText: text(1000),
    productName: text(200),
    supplierProductCode: text(100),
    barcode: text(64),
    manufacturer: text(120),
    /** 규격·포장 (원문 그대로) */
    packageText: text(120),
    quantity: nullable(decimal()),
    unit: text(20),
    unitPrice: nullable(decimal()),
    amount: nullable(decimal()),
    /** 할인·에누리 등 줄 금액 조정(부호 있음). 0이 아니면 사유 필요 */
    amountAdjustment: decimal({ signed: true }).default("0"),
    adjustmentReason: text(200),
    lotNumber: text(60),
    expiresOn: date,
  })
  .strict();
export type TradeRow = z.infer<typeof tradeRow>;

const headerFields = [
  "documentType",
  "sellerName",
  "sellerBusinessNumber",
  "buyerBusinessNumber",
  "documentNumber",
  "issuedOn",
  "taxTreatment",
  "statedLineTotal",
] as const;
const rowFields = Object.keys(tradeRow.shape) as (keyof TradeRow)[];

export const tradeDocument = z
  .object({
    documentType: z.enum(tradeDocumentTypes).default("purchase"),
    sellerName: text(120),
    sellerBusinessNumber: businessNumber,
    buyerBusinessNumber: businessNumber,
    documentNumber: text(60),
    issuedOn: date,
    taxTreatment: z.enum(taxTreatments).default("unknown"),
    /** 명세서에 적힌 품목 합계(공급가액 합계 등 줄 금액의 합). 세금 포함 청구액과 혼동하지 않는다 */
    statedLineTotal: nullable(decimal()),
    rows: z
      .array(tradeRow)
      .min(1, "품목 줄이 하나 이상 있어야 합니다")
      .max(TRADE_ROWS_MAX),
    /** 읽지 못했거나 확실하지 않은 값의 경로. 예: "issuedOn", "rows.r3.quantity" */
    unresolved: z.array(z.string().max(80)).max(2000).default([]),
  })
  .strict()
  .superRefine((d, ctx) => {
    const ids = new Set<string>();
    d.rows.forEach((r, i) => {
      if (ids.has(r.id))
        ctx.addIssue({
          code: "custom",
          path: ["rows", i, "id"],
          message: `줄 id "${r.id}"가 겹칩니다`,
        });
      ids.add(r.id);
    });
    d.unresolved.forEach((p, i) => {
      const parts = p.split(".");
      const ok =
        (parts.length === 1 &&
          (headerFields as readonly string[]).includes(parts[0]!)) ||
        (parts.length === 3 &&
          parts[0] === "rows" &&
          ids.has(parts[1]!) &&
          (rowFields as string[]).includes(parts[2]!));
      if (!ok)
        ctx.addIssue({
          code: "custom",
          path: ["unresolved", i],
          message: `없는 항목 경로입니다: ${p}`,
        });
    });
  });
export type TradeDocument = z.infer<typeof tradeDocument>;
export type TradeDocumentInput = z.input<typeof tradeDocument>;

export interface TradeIssue {
  code: string;
  path: string;
  message: string;
}

/**
 * 확정 전 검사. issues 는 확정을 막고, warnings 는 알리기만 한다.
 * 줄 합계는 모든 줄 금액을 알 때만 비교한다(모르는 값을 추정해 합계를 만들지 않는다).
 */
export function inspectTradeDocument(d: TradeDocument) {
  const issues: TradeIssue[] = [];
  const warnings: TradeIssue[] = [];
  const unresolved = new Set(d.unresolved);
  const need = (path: string, value: unknown, label: string) => {
    if (value == null)
      issues.push({
        code: "REQUIRED",
        path,
        message: `${label}이(가) 비어 있습니다`,
      });
    else if (unresolved.has(path))
      issues.push({
        code: "UNRESOLVED",
        path,
        message: `${label}을(를) 확인해 주세요`,
      });
  };
  need("sellerName", d.sellerName, "거래처");
  need("issuedOn", d.issuedOn, "거래일");

  let sum = 0n;
  let allKnown = true;
  for (const r of d.rows) {
    const p = (f: string) => `rows.${r.id}.${f}`;
    need(p("productName"), r.productName, "품명");
    need(p("quantity"), r.quantity, "수량");
    need(p("unit"), r.unit, "단위");
    need(p("amount"), r.amount, "금액");
    const qty = toMicros(r.quantity);
    const price = toMicros(r.unitPrice);
    const amount = toMicros(r.amount);
    const adj = toMicros(r.amountAdjustment) ?? 0n;
    if (qty === 0n)
      issues.push({
        code: "ZERO_QUANTITY",
        path: p("quantity"),
        message: "수량이 0입니다",
      });
    if (adj !== 0n && !r.adjustmentReason) {
      issues.push({
        code: "ADJUSTMENT_REASON",
        path: p("adjustmentReason"),
        message: "금액 조정 사유가 필요합니다",
      });
    }
    if (
      qty != null &&
      price != null &&
      amount != null &&
      !unresolved.has(p("unitPrice"))
    ) {
      // 소수 끝자리까지 정확히 비교한다(나눗셈 없이 같은 배율로 맞춤).
      const expected = qty * price + adj * SCALE;
      if (expected !== amount * SCALE) {
        issues.push({
          code: "LINE_AMOUNT_MISMATCH",
          path: p("amount"),
          message: `수량×단가${adj ? "+조정" : ""}(${fromMicros(expected / SCALE)})와 금액(${r.amount})이 다릅니다`,
        });
      }
    }
    if (amount == null || unresolved.has(p("amount"))) allKnown = false;
    else sum += amount;
    if (
      r.barcode &&
      !unresolved.has(p("barcode")) &&
      !normalizeGtin(r.barcode)
    ) {
      warnings.push({
        code: "BARCODE_INVALID",
        path: p("barcode"),
        message: "바코드 체크숫자가 맞지 않아 상품 연결에 쓰지 않습니다",
      });
    }
  }
  for (const path of d.unresolved) {
    if (!issues.some((i) => i.path === path))
      warnings.push({
        code: "UNRESOLVED",
        path,
        message: "확실하지 않은 값입니다",
      });
  }
  const stated = toMicros(d.statedLineTotal);
  if (
    stated != null &&
    allKnown &&
    !unresolved.has("statedLineTotal") &&
    stated !== sum
  ) {
    issues.push({
      code: "TOTAL_MISMATCH",
      path: "statedLineTotal",
      message: `줄 금액 합(${fromMicros(sum)})과 명세서 합계(${d.statedLineTotal})가 다릅니다`,
    });
  }
  if (stated == null)
    warnings.push({
      code: "NO_STATED_TOTAL",
      path: "statedLineTotal",
      message: "명세서 합계가 없어 합계 검산을 하지 못했습니다",
    });
  return { issues, warnings, lineTotal: allKnown ? fromMicros(sum) : null };
}

// ── API 입력 ─────────────────────────────────────

export const prepareTradeDocumentInput = z.object({
  document: tradeDocument,
  /** 같은 요청 재전송 방지 */
  requestId: z.uuid(),
  /** 있으면 그 초안을 고친다 */
  documentId: z.uuid().optional(),
  /** 고칠 때 필수: 읽은 판의 version */
  expectedVersion: z.number().int().min(1).optional(),
});
export type PrepareTradeDocumentInput = z.infer<
  typeof prepareTradeDocumentInput
>;

export const confirmTradeDocumentInput = z.object({
  expectedVersion: z.number().int().min(1),
  expectedRevision: z.string().length(64),
  /** 사진 원본 없이 확정함을 확인 */
  acknowledgeMissingOriginal: z.boolean().default(false),
  /** 이미 확정된 기록과 겹칠 때: 새 거래인지, 같은 거래(중복)인지 */
  duplicateResolution: z
    .object({
      decision: z.enum(["new", "same_transaction"]),
      reason: z.string().trim().min(5, "사유를 5자 이상 적어 주세요").max(300),
    })
    .optional(),
  /** 정정 초안을 확정할 때 필수: 무엇을 왜 고쳤는지 (원본은 집계에서 빠지고 기록으로 남는다) */
  correctionReason: z
    .string()
    .trim()
    .min(5, "정정 사유를 5자 이상 적어 주세요")
    .max(300)
    .optional(),
});
export type ConfirmTradeDocumentInput = z.infer<
  typeof confirmTradeDocumentInput
>;

export const listTradeDocumentsInput = z.object({
  state: z.enum(tradeDocumentStates).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
