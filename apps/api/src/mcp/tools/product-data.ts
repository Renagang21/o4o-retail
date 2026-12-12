import { bulkProductRequestsInput, matchProductsInput, PRODUCT_INFO_FORMAT, productInfoBatchInput, supplierImportCheckInput, supplierProductFields } from '@o4o-retail/shared';
import { z } from 'zod';
import { bulkRequestProducts, matchProducts, planSupplierRows, submitProductInfo, submitSupplierRows } from '../../modules/product-data.js';
import { CREATE, OVERWRITE, READ, tool } from '../define.js';

const supplierRows = supplierImportCheckInput.shape.rows.describe(
  `공급자 상품 줄 목록. 필드: ${supplierProductFields.map((f) => `${f.key}(${f.label}${f.required ? ', 필수' : ''}: ${f.hint})`).join('; ')}. 원본 줄 번호는 _row 로 넘길 수 있습니다.`,
);

/** 상품 대조·상품 AI 자료·공급자 상품 일괄 등록 */
export const productDataTools = [
  tool({
    name: 'match_products',
    consent: 'retail:read',
    permission: 'listings.read',
    description:
      '매장 상품 목록(바코드·상품명)을 공통 상품 DB와 대조합니다. 바코드는 정확히(체크숫자 검사), 상품명은 대소문자·공백 무시 정확 일치 후보만 돌려줍니다. 가격·재고는 보내지 마세요.',
    input: { rows: matchProductsInput.shape.rows },
    hints: READ,
    output: { list: '행마다 대조 결과(row·status·candidates)' },
    handle: ({ db, scope }, { rows }) => matchProducts(db, scope, rows),
  }),
  tool({
    name: 'request_products',
    consent: 'retail:write',
    permission: 'products.submit',
    description:
      'match_products 로 찾지 못한 상품(상품명·바코드·브랜드)을 공통 상품 DB에 등록 요청합니다. 이미 있으면 새로 만들지 않고 그 상품(outcome: exists)을 알려 줍니다. 요청한 상품은 운영자 검수 전에도 이 사업체 안에서 취급상품 등록(add_listing)·발주에 쓸 수 있고, 다른 사업체에는 검수 뒤에 보입니다. 사용자가 상품명·바코드를 확인한 뒤 부르세요.',
    input: { items: bulkProductRequestsInput.shape.items },
    hints: CREATE(true),
    output: { list: '줄마다 결과(index·outcome: requested|exists·productId·status)' },
    handle: ({ db, scope }, { items }) => bulkRequestProducts(db, scope, items),
  }),
  tool({
    name: 'submit_product_info',
    consent: 'retail:write',
    permission: 'products.info.submit',
    description: `조사한 상품 AI 자료(형식 ${PRODUCT_INFO_FORMAT})를 운영자 검토 대기로 제출합니다. 각 항목(sections)에는 evidence 에 선언한 https 근거 주소가 있어야 합니다. 근거 없는 효능·수치를 추정해 쓰지 마세요.`,
    input: { items: productInfoBatchInput.shape.items },
    hints: CREATE(true),
    output: { fields: { results: '상품마다 제출 결과', nextAction: '다음에 할 일' } },
    handle: async ({ db, scope, channel }, { items }) => ({
      results: await submitProductInfo(db, scope, items, channel),
      nextAction: '운영자 검토 후 상품에 반영됩니다.',
    }),
  }),
  tool({
    name: 'check_supplier_products',
    consent: 'retail:read',
    permission: 'offers.write',
    description: '공급자 상품 일괄 등록 전 확인. 줄별로 새 상품·기존 상품 연결·공급가 수정·오류를 알려 주며 아무것도 저장하지 않습니다.',
    input: { rows: supplierRows },
    hints: READ,
    output: { fields: { summary: '등록·갱신·오류 수', rows: '행마다 확인 결과' } },
    handle: async ({ db, scope }, { rows }) => {
      const { summary, rows: result } = await planSupplierRows(db, scope, rows);
      return { summary, rows: result };
    },
  }),
  tool({
    name: 'submit_supplier_products',
    consent: 'retail:write',
    permission: 'offers.write',
    description:
      '공급자 상품을 일괄 등록합니다. 오류 줄은 건너뜁니다. 새 상품은 운영자 검수 전까지 매장에 보이지 않습니다. 이미 있는 공급 상품은 공급가를 바꾸고, 재고 칸을 비운 줄은 기존 재고를 그대로 둡니다. 같은 requestId 재전송은 같은 결과를 돌려줍니다.',
    input: { requestId: z.uuid(), rows: supplierRows },
    hints: OVERWRITE(true),
    output: { fields: { summary: '등록·갱신·오류 수', rows: '행마다 결과', replayed: '재전송 결과인지' } },
    handle: ({ db, scope, channel }, { requestId, rows }) => submitSupplierRows(db, scope, { requestId, rows }, channel),
  }),
];
