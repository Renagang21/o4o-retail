import { createListingInput, createOrderDraftInput, storeOrderQuery, updateListingInput, updateOffersInput } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { products } from '../../db/schema/index.js';
import { createListing, createOrderDraft, listListings, listOrders, loadOrder, productQuery, searchProducts, updateListing } from '../../modules/catalog.js';
import { updateOffers } from '../../modules/ordering.js';
import { CREATE, OVERWRITE, READ, tool } from '../define.js';

/** 상품·취급상품·발주(매장)·공급 상품(공급자) */
export const catalogTools = [
  tool({
    name: 'search_products',
    consent: 'retail:read',
    permission: 'org.read',
    description: '공통 상품 DB에서 상품을 찾습니다. 바코드는 정확히 일치, 상품명은 부분 일치 후보, 분류(category)는 코드 또는 이름으로 정확히 거릅니다.',
    input: productQuery.shape,
    hints: READ,
    pageLimit: 50,
    output: { list: '상품(id·이름·바코드·브랜드·분류·규격·검수 상태)' },
    handle: ({ db, scope }, q) => searchProducts(db, scope, q),
  }),
  tool({
    name: 'list_listings',
    consent: 'retail:read',
    permission: 'listings.read',
    description: '매장 취급상품과 매장 판매가를 봅니다.',
    input: {},
    hints: READ,
    pageLimit: 3000,
    output: { list: '취급상품(id·매장 판매가·상품)' },
    handle: ({ db, scope }) => listListings(db, scope),
  }),
  tool({
    name: 'list_orders',
    consent: 'retail:read',
    permission: 'orders.read',
    description: '매장 발주 목록(상태·공급자·합계)을 봅니다. 상태·기간(보낸 날, 초안은 만든 날, YYYY-MM-DD)으로 거르고, 더 보려면 마지막 행의 createdAt 을 before 로 넘기세요.',
    input: storeOrderQuery.shape,
    hints: READ,
    pageLimit: (i) => Number(i.limit ?? 50),
    output: { list: '발주(id·상태·공급자·합계·보낸 날·품목 수)' },
    handle: ({ db, scope }, q) => listOrders(db, scope, q),
  }),
  tool({
    name: 'get_order',
    consent: 'retail:read',
    permission: 'orders.read',
    description: '발주 상세(상품·수량·고정된 공급가·택배 정보)를 봅니다.',
    input: { orderId: z.uuid() },
    hints: READ,
    output: { fields: { id: '발주 ID', status: '상태(draft·submitted·accepted·shipped·delivered 등)', supplierName: '공급자', items: '품목·수량·공급가', totalWon: '합계', updatedAt: '마지막 수정 시각(고칠 때 expectedUpdatedAt 으로)' } },
    handle: ({ db, scope }, { orderId }) => loadOrder(db, scope.org.id, orderId),
  }),
  tool({
    name: 'add_listing',
    consent: 'retail:write',
    permission: 'listings.write',
    description: '공통 상품을 매장 취급상품으로 등록합니다. 판매가는 매장 자료이며 공유되지 않습니다.',
    input: createListingInput.shape,
    hints: CREATE(true),
    replay: 'requestId',
    output: { fields: { id: '취급상품 ID', priceWon: '매장 판매가', product: '상품' } },
    handle: async ({ db, scope, channel }, input) => {
      const row = await createListing(db, scope, input, channel);
      const product = await db.query.products.findFirst({ where: eq(products.id, input.productId), columns: { id: true, name: true } });
      return { id: row.id, priceWon: input.priceWon ?? null, product: product ?? { id: input.productId } };
    },
  }),
  tool({
    name: 'update_listing_price',
    consent: 'retail:write',
    permission: 'listings.write',
    description: '매장 취급상품의 판매가를 고치거나 비웁니다(priceWon: null). listingId 는 list_listings 로 확인하세요.',
    input: { listingId: z.uuid(), ...updateListingInput.shape },
    hints: OVERWRITE(true),
    output: { fields: { id: '취급상품 ID', priceWon: '바뀐 판매가' } },
    handle: ({ db, scope, channel }, { listingId, ...input }) => updateListing(db, scope, listingId, input, channel),
  }),
  tool({
    name: 'create_order_draft',
    consent: 'retail:write',
    permission: 'orders.write',
    description:
      '발주 초안을 만듭니다. 매장 취급상품이나, supplierOrgId 를 넣으면 그 공급자의 공급 상품(search_supply_offers)을 담을 수 있습니다. 공급자에게 보내는 것은 사용자가 화면에서 합니다. 주문마다 새 requestId(UUID)를 쓰세요.',
    input: createOrderDraftInput.shape,
    hints: CREATE(true),
    output: { fields: { created: '새로 만들었는지(재전송이면 false)', order: '발주 초안', nextAction: '다음에 할 일' } },
    handle: async ({ db, scope, channel }, input) => {
      const { order, created } = await createOrderDraft(db, scope, input, channel);
      return { created, order, nextAction: '사용자에게 화면의 ‘발주’에서 내용을 확인하고 공급자에게 보내도록 안내하세요.' };
    },
  }),
  tool({
    name: 'update_supplier_offers',
    consent: 'retail:write',
    permission: 'offers.write',
    description:
      '공급자: 공급가·재고·판매 여부를 최대 50줄 한 번에 고칩니다. 줄마다 offerId(list_supplier_offers) 또는 supplierCode 중 하나와 바꿀 값만 넣으세요. 사용자가 바꿀 내용을 확인한 뒤 새 requestId 로 호출하세요. 같은 requestId 재전송은 같은 결과를 돌려줍니다.',
    input: updateOffersInput.shape,
    hints: OVERWRITE(true),
    output: { fields: { rows: '줄마다 결과', summary: '바뀐·실패 수', replayed: '재전송 결과인지' } },
    handle: ({ db, scope, channel }, input) => updateOffers(db, scope, input, channel),
  }),
];
