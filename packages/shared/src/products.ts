import { z } from 'zod';

/*
 * 상품 자료 업무 계약 (업무 02: 엑셀 상품 DB 확충 · 상품 AI 자료 · 공급자 일괄 등록).
 * 약국 O4O 정책 계승: 바코드 우선, 상품명은 후보로만, 잘못된 바코드를 상품명으로 우회하지 않음,
 * 원본 파일·매장 가격·POS 코드·재고는 공통 DB에 올리지 않음.
 */

/** 공통 상품 분류(매장이 공급 상품을 거를 때 쓰는 큰 묶음) */
export const productCategories = ['food', 'health', 'beauty', 'household', 'quasi_drug', 'pet', 'baby', 'electronics', 'stationery', 'etc'] as const;
export type ProductCategory = (typeof productCategories)[number];
export const productCategoryLabel: Record<ProductCategory, string> = {
  food: '식품',
  health: '건강기능식품',
  beauty: '화장품·미용',
  household: '생활용품',
  quasi_drug: '의약외품',
  pet: '반려동물',
  baby: '유아동',
  electronics: '전자·소형가전',
  stationery: '문구·잡화',
  etc: '기타',
};
/** 과세 구분(부가세). 거래명세서·발주 금액 확인용 */
export const taxTypes = ['taxable', 'exempt'] as const;
export type TaxType = (typeof taxTypes)[number];
export const taxTypeLabel: Record<TaxType, string> = { taxable: '과세', exempt: '면세' };

/** 엑셀 칸 값: 코드 또는 화면 이름(‘화장품·미용’, ‘면세’) 모두 받는다 */
const codeOrLabel = <K extends string>(codes: readonly K[], labels: Record<K, string>, what: string) =>
  z.preprocess(
    (v) => {
      if (v === null || v === undefined || String(v).trim() === '') return undefined;
      const t = String(v).trim();
      const hit = codes.find((c) => c === t || labels[c] === t || labels[c].replace(/·/g, '') === t.replace(/[·\s]/g, ''));
      return hit ?? t;
    },
    z.enum(codes as unknown as [K, ...K[]], { error: `${what} 값이 아닙니다(${codes.map((c) => labels[c]).join(', ')})` }).optional(),
  );
export const productCategoryCell = codeOrLabel(productCategories, productCategoryLabel, '분류');
export const taxTypeCell = codeOrLabel(taxTypes, taxTypeLabel, '과세 구분');

/** GS1 체크숫자 검사 (GTIN-8/12/13/14) */
function gs1CheckDigitOk(digits: string): boolean {
  let sum = 0;
  for (let i = digits.length - 2, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += Number(digits[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

/**
 * 바코드를 표준 GTIN 으로 바꾼다. 형식·체크숫자가 틀리면 null.
 * - 스캐너 접두어 `]d2`, GS1 `(01)` / `01` 응용식별자를 벗긴다.
 * - UPC-12 는 앞에 0을 붙여 13자리로, 0으로 시작하는 GTIN-14 는 13자리로 맞춰 같은 상품이 같은 값이 되게 한다.
 */
export function normalizeGtin(raw: string): string | null {
  let s = raw.trim().replace(/^\]d2/, '').replace(/[\s-]/g, '');
  const ai = s.match(/^\(01\)(\d{14})/) ?? (s.length >= 16 ? s.match(/^01(\d{14})/) : null);
  if (ai) s = ai[1]!;
  if (!/^\d+$/.test(s) || ![8, 12, 13, 14].includes(s.length)) return null;
  if (!gs1CheckDigitOk(s)) return null;
  if (s.length === 12) return `0${s}`;
  if (s.length === 14 && s.startsWith('0')) return s.slice(1);
  return s;
}

/** 상품명 비교 키: 대소문자·공백 무시. 유사도 판단은 하지 않는다. */
export const nameKey = (name: string) => name.toLowerCase().replace(/\s+/g, '');

export const gtin = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeGtin(v);
    if (!n) {
      ctx.addIssue({ code: 'custom', message: '바코드 형식이나 체크숫자가 올바르지 않습니다' });
      return z.NEVER;
    }
    return n;
  });

/** 엑셀에서 읽는 행 수 상한 (약국과 같음). 요청 하나는 이보다 작게 나눠 보낸다. */
export const EXCEL_MAX_ROWS = 5000;
export const MATCH_BATCH = 200;

// ── 매장 엑셀 대조 ───────────────────────────────

export const matchProductsInput = z.object({
  rows: z
    .array(
      z.object({
        row: z.number().int().min(1),
        barcode: z.string().max(128).optional(),
        name: z.string().max(1000).optional(),
      }),
    )
    .min(1)
    .max(MATCH_BATCH),
});
export type MatchProductsInput = z.infer<typeof matchProductsInput>;

export const matchStatuses = ['invalid', 'candidates', 'not_found'] as const;
export type MatchStatus = (typeof matchStatuses)[number];

export const bulkListingsInput = z.object({
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        priceWon: z.number().int().min(0).max(100_000_000).optional(),
      }),
    )
    .min(1)
    .max(MATCH_BATCH),
});
export type BulkListingsInput = z.infer<typeof bulkListingsInput>;

/** 공통 DB에서 찾지 못한 상품의 등록 요청 (사용자가 고른 행만). */
export const bulkProductRequestsInput = z.object({
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        barcode: gtin.optional(),
        brand: z.string().trim().max(120).optional(),
      }),
    )
    .min(1)
    .max(MATCH_BATCH),
});
export type BulkProductRequestsInput = z.infer<typeof bulkProductRequestsInput>;

// ── 상품 AI 자료 (외부 AI 조사 결과) ─────────────────

export const PRODUCT_INFO_FORMAT = 'retail-product-info-v1';
export const productInfoKinds = ['product-fact', 'usage', 'caution', 'counseling-support'] as const;
export type ProductInfoKind = (typeof productInfoKinds)[number];

const httpsUrl = z
  .url({ protocol: /^https$/ })
  .max(500);

export const productInfoItem = z
  .object({
    name: z.string().trim().min(1).max(200),
    barcode: gtin.optional(),
    summary: z.string().trim().max(500).optional(),
    sections: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(100),
          kind: z.enum(productInfoKinds),
          text: z.string().trim().min(1).max(5000),
          /** 공급자가 직접 등록하는 자기 상품 정보는 근거 주소 없이 낼 수 있다(서버가 사업체 종류로 확인) */
          referenceUrls: z.array(httpsUrl).max(10).default([]),
        }),
      )
      .min(1)
      .max(20),
    evidence: z
      .array(
        z.object({
          url: httpsUrl,
          publisher: z.string().trim().max(120).optional(),
          checkedOn: z.iso.date(),
        }),
      )
      .max(20)
      .default([]),
  })
  .superRefine((v, ctx) => {
    const declared = new Set(v.evidence.map((e) => e.url));
    v.sections.forEach((s, i) => {
      for (const u of s.referenceUrls) {
        if (!declared.has(u)) {
          ctx.addIssue({ code: 'custom', path: ['sections', i, 'referenceUrls'], message: `근거 목록(evidence)에 없는 주소입니다: ${u}` });
        }
      }
    });
  });
export type ProductInfoItem = z.infer<typeof productInfoItem>;

/** 근거 주소가 있어야 하는 제출인가: 매장·외부 AI 조사 자료는 항목마다 근거가 필요하고, 공급자 자기 상품 정보는 필요 없다 */
export function productInfoMissingEvidence(item: ProductInfoItem): number[] {
  if (!item.evidence.length) return item.sections.map((_, i) => i);
  return item.sections.flatMap((s, i) => (s.referenceUrls.length ? [] : [i]));
}

export const productInfoBatchInput = z.object({
  format: z.literal(PRODUCT_INFO_FORMAT),
  items: z.array(productInfoItem).min(1).max(20),
});
export type ProductInfoBatchInput = z.infer<typeof productInfoBatchInput>;

export const productInfoStatuses = ['pending', 'approved', 'rejected'] as const;
export type ProductInfoStatus = (typeof productInfoStatuses)[number];

export const reviewProductInfoInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approve'), productId: z.uuid() }),
  z.object({ decision: z.literal('reject'), reason: z.string().trim().min(1).max(300) }),
]);
export type ReviewProductInfoInput = z.infer<typeof reviewProductInfoInput>;

// ── 공급자 일괄 등록 ─────────────────────────────

export const SUPPLIER_IMPORT_BATCH = 200;

/** 엑셀 칸 값(숫자·"12,000" 같은 글자·빈칸)을 정수로. 빈칸은 undefined. */
const blankToUndefined = (v: unknown) =>
  v === null || v === undefined ? undefined : typeof v === 'string' ? (v.trim() === '' ? undefined : Number(v.replace(/[,\s원]/g, ''))) : v;
const intCell = (min: number, max: number) =>
  z.preprocess(
    blankToUndefined,
    z.number({ error: (iss) => (iss.input === undefined ? '값이 필요합니다' : '숫자여야 합니다') }).int('정수여야 합니다').min(min).max(max),
  );
const optionalIntCell = (min: number, max: number) =>
  z.preprocess(blankToUndefined, z.number({ error: '숫자여야 합니다' }).int('정수여야 합니다').min(min).max(max).optional());
const textCell = (max: number) =>
  z.preprocess((v) => (v === null || v === undefined ? undefined : String(v).trim() || undefined), z.string().max(max).optional());

/** 공급자 상품 한 줄. 화면·외부 AI 모두 이 형식으로 보낸다. */
export const supplierProductRow = z.object({
  name: z.preprocess((v) => (v === null || v === undefined ? '' : String(v).trim()), z.string().min(1, '상품명이 필요합니다').max(120)),
  barcode: z.preprocess((v) => (v === null || v === undefined || String(v).trim() === '' ? undefined : String(v)), gtin.optional()),
  brand: textCell(120),
  supplierCode: textCell(100),
  supplyPriceWon: intCell(1, 1_000_000_000),
  stock: optionalIntCell(0, 100_000_000),
  category: productCategoryCell,
  spec: textCell(60),
  taxType: taxTypeCell,
});
export type SupplierProductRow = z.infer<typeof supplierProductRow>;

/** 공급자 상품 필드 설명 (화면 열 지정·외부 AI 안내 공통) */
export const supplierProductFields = [
  { key: 'name', label: '상품명', required: true, hint: '120자 이내' },
  { key: 'supplyPriceWon', label: '공급가(원)', required: true, hint: '1원 이상 정수' },
  { key: 'barcode', label: '바코드', required: false, hint: 'GTIN 8·12·13·14자리, 체크숫자 검사' },
  { key: 'brand', label: '브랜드', required: false, hint: '120자 이내' },
  { key: 'supplierCode', label: '공급자 상품코드', required: false, hint: '다시 올리면 같은 코드의 공급가·재고를 고친다' },
  { key: 'stock', label: '재고', required: false, hint: '0 이상 정수' },
  { key: 'category', label: '분류', required: false, hint: '식품·건강기능식품·화장품·미용·생활용품·의약외품·반려동물·유아동·전자·소형가전·문구·잡화·기타' },
  { key: 'spec', label: '규격', required: false, hint: '용량·중량·입수(예: 50ml, 30포) 60자 이내' },
  { key: 'taxType', label: '과세 구분', required: false, hint: '과세 또는 면세' },
] as const;

export const supplierImportCheckInput = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(SUPPLIER_IMPORT_BATCH),
});
export const supplierImportSubmitInput = supplierImportCheckInput.extend({
  /** 같은 요청 재전송 방지 */
  requestId: z.uuid(),
});
export type SupplierImportSubmitInput = z.infer<typeof supplierImportSubmitInput>;

export const updateOfferInput = z.object({
  supplyPriceWon: z.number().int().min(1).max(1_000_000_000).optional(),
  stock: z.number().int().min(0).max(100_000_000).nullable().optional(),
  active: z.boolean().optional(),
});
export type UpdateOfferInput = z.infer<typeof updateOfferInput>;
