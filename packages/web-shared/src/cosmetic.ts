/**
 * 화장품 상품 정보 값 목록 · 표시 이름 — o4o-약국 `services/product-cosmetic-extension.service.ts` 허용 값과 같다.
 * 공급자(제안) · 매장(표시) · 운영자(검토) 화면이 함께 쓴다.
 */
export const SKIN_TYPES = [
  ['dry', '건성'],
  ['oily', '지성'],
  ['combination', '복합성'],
  ['sensitive', '민감성'],
  ['normal', '중성'],
] as const;

export const FUNCTIONAL_TYPES = [
  ['whitening', '미백'],
  ['wrinkle', '주름 개선'],
  ['uv_protection', '자외선 차단'],
  ['hair_color', '염모'],
  ['hair_removal', '제모'],
  ['hair_loss', '탈모 증상 완화'],
  ['acne', '여드름성 피부 완화'],
  ['atopic_dryness', '아토피성 피부 건조 완화'],
  ['stretch_marks', '튼살 붉은 선 완화'],
] as const;

export const SKIN_TYPE_LABEL: Readonly<Record<string, string>> = Object.fromEntries(SKIN_TYPES);
export const FUNCTIONAL_TYPE_LABEL: Readonly<Record<string, string>> =
  Object.fromEntries(FUNCTIONAL_TYPES);

/** 화장품 상품 정보 — 제안 · 적용 값의 모양(모든 칸 선택). */
export interface CosmeticExtensionInput {
  fullIngredients: string | null;
  skinTypes: string[];
  functionalTypes: string[];
  shelfLifeMonths: number | null;
  periodAfterOpeningMonths: number | null;
  usageInstructions: string | null;
  cautions: string | null;
}

/** 보기용 줄 — [이름, 값]. 비어 있으면 값이 null. */
export function cosmeticRows(info: Partial<CosmeticExtensionInput>): [string, string | null][] {
  const months = (n: number | null | undefined) => (n == null ? null : `${n}개월`);
  return [
    ['피부 타입', (info.skinTypes ?? []).map((k) => SKIN_TYPE_LABEL[k] ?? k).join(' · ') || null],
    [
      '기능성',
      (info.functionalTypes ?? []).map((k) => FUNCTIONAL_TYPE_LABEL[k] ?? k).join(' · ') || null,
    ],
    ['사용 기한(제조 후)', months(info.shelfLifeMonths)],
    ['개봉 후 사용 기간', months(info.periodAfterOpeningMonths)],
    ['사용법', info.usageInstructions ?? null],
    ['주의사항', info.cautions ?? null],
    ['전성분', info.fullIngredients ?? null],
  ];
}
