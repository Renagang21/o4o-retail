import { aiRestrictedRule, type AiChannel, type ProductPolicyRule } from '@o4o-retail/shared';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { products, supplierOffers } from '../db/schema/index.js';
import type { OrgScope } from '../http/context.js';
import { aiRestrictedError, assertAiProductIdsAllowed } from '../product-policy.js';

/**
 * 외부 AI 채널별 상품 제한 (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1 R1-12).
 *
 * - Retail DB·웹·내장 AI 의 상품 정책은 그대로 두고, 외부 AI 연결 종류(aiChannel)마다 다룰 수 없는 상품을 정한다
 *   (규칙: packages/shared product-policy.ts 의 AI_CHANNEL_RULES. ChatGPT 는 주류·성인·무기·감시 장비·마약류 용품 등).
 * - 플랫폼 영구 제외(담배·니코틴·의약품)는 업무 함수가 모든 경로에서 막고, 이 층은 그 위의 채널 제한만 맡는다.
 * - 상품을 지우지 않는다. 그 채널의 결과에서 빼고(찾기·추천·공급 상품·취급상품), 그 채널의 쓰기 요청은 거부한다.
 * - 판정은 상품명·브랜드·규격으로 한다. 분류(category)를 바꾸거나 비워도 우회되지 않는다.
 */

/** 결과에서 제한 상품 줄을 빼는 도구(상품을 찾고 고르는 경로) */
export const PRODUCT_RESULT_TOOLS = new Set([
  'search_products',
  'match_products',
  'list_listings',
  'search_supply_offers',
  'get_store_sales',
  'list_supplier_offers',
  'check_supplier_products',
  'get_product_guide',
]);

type ProductText = { name: string; brand?: string | null; spec?: string | null };

/** 결과 줄에서 상품 글(이름·브랜드·규격)을 찾는다. 상품 줄이 아니면 null */
function productOf(e: unknown): ProductText | null {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const o = e as Record<string, unknown>;
  const p = o.product as Record<string, unknown> | undefined;
  if (p && typeof p === 'object' && typeof p.name === 'string') return p as unknown as ProductText;
  if (typeof o.productName === 'string') return { name: o.productName, brand: (o.brand as string) ?? null, spec: (o.spec as string) ?? null };
  if (typeof o.name === 'string' && ('barcode' in o || 'brand' in o || 'spec' in o || 'productId' in o)) return o as unknown as ProductText;
  return null;
}

/** 결과 안의 목록마다 제한 상품 줄을 뺀다. 상품 하나짜리 결과(get_product_guide)는 통째로 거부한다 */
export function filterRestricted(channel: AiChannel, value: unknown, depth = 0): unknown {
  if (depth > 12 || channel === 'general') return value;
  if (Array.isArray(value)) {
    return value
      .filter((e) => {
        const p = productOf(e);
        return !(p && aiRestrictedRule(channel, p));
      })
      .map((e) => filterRestricted(channel, e, depth + 1));
  }
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  if (depth === 0) {
    const p = productOf(value);
    const rule = p && aiRestrictedRule(channel, p);
    if (rule) throw aiRestrictedError(channel, rule.label, p.name);
  }
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, filterRestricted(channel, v, depth + 1)]));
}

const asArray = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[]) : [];

/**
 * 쓰기·대조 입력 검사. 입력에 든 상품 ID·상품 글·공급 상품을 보고 제한 상품이면 그 채널에서 거부한다.
 * - productId·productIds·items[].productId·rows[].productId: 상품 DB 로 확인
 * - items[].name·rows[].name(등록 요청·공급자 일괄 등록): 글로 확인
 * - rows[].offerId·rows[].supplierCode(공급가 수정): 이 공급자의 공급 상품으로 확인
 */
export async function assertAiInputAllowed(db: Db, scope: OrgScope, channel: AiChannel, input: Record<string, unknown>) {
  if (channel === 'general') return;
  const items = asArray(input.items);
  const rows = asArray(input.rows);
  const ids = [
    ...(typeof input.productId === 'string' ? [input.productId] : []),
    ...(Array.isArray(input.productIds) ? input.productIds.filter((x): x is string => typeof x === 'string') : []),
    ...[...items, ...rows].flatMap((r) => (typeof r.productId === 'string' ? [r.productId] : [])),
  ];
  await assertAiProductIdsAllowed(db, channel, ids);

  for (const r of [...items, ...rows]) {
    if (typeof r.name !== 'string') continue;
    const rule: ProductPolicyRule | null = aiRestrictedRule(channel, {
      name: r.name,
      brand: typeof r.brand === 'string' ? r.brand : null,
      spec: typeof r.spec === 'string' ? r.spec : null,
    });
    if (rule) throw aiRestrictedError(channel, rule.label, r.name);
  }

  const offerIds = rows.flatMap((r) => (typeof r.offerId === 'string' ? [r.offerId] : []));
  const codes = rows.flatMap((r) => (typeof r.supplierCode === 'string' && !('name' in r) ? [r.supplierCode] : []));
  if (offerIds.length || codes.length) {
    const hit = await db
      .select({ name: products.name, brand: products.brand, spec: products.spec })
      .from(supplierOffers)
      .innerJoin(products, eq(products.id, supplierOffers.productId))
      .where(
        and(
          eq(supplierOffers.supplierOrgId, scope.org.id),
          or(
            offerIds.length ? inArray(supplierOffers.id, offerIds) : undefined,
            codes.length ? inArray(supplierOffers.supplierCode, codes) : undefined,
          ),
        ),
      );
    for (const p of hit) {
      const rule = aiRestrictedRule(channel, p);
      if (rule) throw aiRestrictedError(channel, rule.label, p.name);
    }
  }
}
