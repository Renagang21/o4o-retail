import { aiRestrictedRule, PLATFORM_EXCLUDED_MESSAGE, platformExcludedRule, type AiChannel } from '@o4o-retail/shared';
import { inArray } from 'drizzle-orm';
import type { DbOrTx } from './db/client.js';
import { products } from './db/schema/index.js';
import { AppError } from './http/errors.js';

/*
 * 상품 취급 정책을 서버에서 판정한다(규칙은 packages/shared/src/product-policy.ts 하나).
 * - 플랫폼 취급 제외: 웹·내장 AI·외부 AI 가 같은 업무 함수를 쓰므로, 업무 함수 안(공통 상품 등록·공급 상품·
 *   취급상품·발주 초안·운영자 승인·정정)에서 이 함수를 부른다. 이미 DB 에 있는 상품도 새 취급·발주에는 쓸 수 없다
 *   (자료는 지우지 않는다).
 * - 외부 AI 채널별 제한: 업무 함수는 그대로 두고 외부 AI 응답 계층(mcp.ts·mcp/tools)에서 거른다.
 */

type ProductText = { name?: string | null; brand?: string | null; spec?: string | null };

export const PRODUCT_EXCLUDED = 'PRODUCT_EXCLUDED';
export const AI_PRODUCT_RESTRICTED = 'AI_PRODUCT_RESTRICTED';

export function platformExcludedError(label: string, name?: string | null) {
  return new AppError(
    422,
    PRODUCT_EXCLUDED,
    `${name ? `「${name}」: ` : ''}${PLATFORM_EXCLUDED_MESSAGE(label)}`,
    '이 상품은 빼고 진행하세요. 잘못 판정된 상품이면 O4O 운영자에게 문의하세요.',
    { rule: label },
  );
}

/** 새로 등록·수정하려는 상품 글자가 플랫폼 취급 제외에 해당하면 막는다 */
export function assertProductAllowed(p: ProductText) {
  const r = platformExcludedRule(p);
  if (r) throw platformExcludedError(r.label, p.name);
}

/** 이미 있는 상품들(id)을 새 취급·공급·발주에 쓰기 전에 확인한다. 하나라도 제외 대상이면 막는다 */
export async function assertProductIdsAllowed(db: DbOrTx, productIds: readonly string[]) {
  const ids = [...new Set(productIds)];
  if (!ids.length) return;
  const rows = await db
    .select({ id: products.id, name: products.name, brand: products.brand, spec: products.spec })
    .from(products)
    .where(inArray(products.id, ids));
  for (const row of rows) assertProductAllowed(row);
}

/** 외부 AI 채널에서 다룰 수 없는 상품인지(플랫폼 제외 포함) */
export const aiRestricted = (channel: AiChannel, p: ProductText) => aiRestrictedRule(channel, p);

export function aiRestrictedError(channel: AiChannel, label: string, name?: string | null) {
  return new AppError(
    422,
    AI_PRODUCT_RESTRICTED,
    `${name ? `「${name}」: ` : ''}${label}은(는) ${channel === 'chatgpt' ? 'ChatGPT' : channel === 'play' ? '카카오 PlayMCP' : '외부 AI'} 에서 다룰 수 없는 상품입니다.`,
    '이 상품은 빼고 진행하세요. 필요하면 사용자가 O4O Retail 웹 화면에서 직접 처리합니다.',
    { rule: label },
  );
}

/** 외부 AI 채널에서 상품들(id)을 쓰기 전에 확인 */
export async function assertAiProductIdsAllowed(db: DbOrTx, channel: AiChannel, productIds: readonly string[]) {
  const ids = [...new Set(productIds)];
  if (!ids.length) return;
  const rows = await db
    .select({ id: products.id, name: products.name, brand: products.brand, spec: products.spec })
    .from(products)
    .where(inArray(products.id, ids));
  for (const row of rows) {
    const r = aiRestrictedRule(channel, row);
    if (r) throw aiRestrictedError(channel, r.label, row.name);
  }
}
