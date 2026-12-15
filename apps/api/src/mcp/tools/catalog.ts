import { bulkListingsInput, createListingInput, createOrderDraftInput, storeOrderQuery, updateListingInput, updateOffersInput } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { products } from '../../db/schema/index.js';
import { createListing, createOrderDraft, listListings, listOrders, loadOrder, productQuery, searchProducts, updateListing } from '../../modules/catalog.js';
import { updateOffers } from '../../modules/ordering.js';
import { bulkCreateListings } from '../../modules/product-data.js';
import { CREATE, OVERWRITE, READ, tool } from '../define.js';

/** 상품·취급상품·발주(매장)·공급 상품(공급자) */
/** list_listings 한 쪽 크기(웹은 전체) */
const LISTINGS_PAGE = 200;
/** add_listings 한 번에 받는 줄 수 */
const ADD_LISTINGS_MAX = 200;

export const catalogTools = [
  tool({
    name: 'search_products',
    consent: 'retail:read',
    permission: 'org.read',
    description: '공통 상품 DB에서 상품을 찾습니다. 바코드는 정확히 일치, 상품명은 부분 일치 후보, 분류(category)는 코드 또는 이름으로 정확히 거릅니다.',
    input: productQuery.shape,
    hints: READ,
    pageLimit: 50,
    pageNext: '다음 쪽은 같은 조건에 offset 을 지금까지 받은 수(50, 100, …)로 넣어 요청하세요.',
    output: { list: '상품(id·이름·바코드·브랜드·분류·규격·검수 상태)' },
    handle: ({ db, scope }, q) => searchProducts(db, scope, q),
  }),
  tool({
    name: 'list_listings',
    consent: 'retail:read',
    permission: 'listings.read',
    description: '매장 취급상품과 매장 판매가를 봅니다. q(상품명·브랜드 일부)나 barcode 로 찾고, 한 번에 200건씩 offset 으로 넘겨 봅니다.',
    input: {
      q: z.string().trim().min(1).max(100).optional(),
      barcode: z.string().trim().min(1).max(64).optional(),
      offset: z.number().int().min(0).max(10_000).optional(),
    },
    hints: READ,
    pageLimit: LISTINGS_PAGE,
    pageNext: '다음 쪽은 같은 조건에 offset 을 지금까지 받은 수(200, 400, …)로 넣어 요청하세요.',
    output: { list: '취급상품(id·매장 판매가·상품)' },
    handle: ({ db, scope }, input) => listListings(db, scope, { ...input, limit: LISTINGS_PAGE }),
  }),
  tool({
    name: 'list_orders',
    consent: 'retail:read',
    permission: 'orders.read',
    description: '매장 발주 목록(상태·공급자·합계)을 봅니다. 상태·기간(보낸 날, 초안은 만든 날, YYYY-MM-DD)으로 거르고, 더 보려면 마지막 행의 createdAt 을 before 로 넘기세요.',
    input: storeOrderQuery.shape,
    hints: READ,
    pageLimit: (i) => Number(i.limit ?? 50),
    pageNext: '다음 쪽은 같은 조건에 마지막 행의 createdAt 을 before 로 넣어 요청하세요.',
    output: { list: '발주(id·상태·공급자·합계·보낸 날·품목 수)' },
    handle: ({ db, scope }, q) => listOrders(db, scope, q),
  }),
  tool({
    name: 'get_order',
    consent: 'retail:read',
    permission: 'orders.read',
    description: '발주 상세(상품·수량·고정된 공급가·진행 상태)를 봅니다. 배송 상세는 O4O 발주 화면에서 봅니다.',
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
    name: 'add_listings',
    consent: 'retail:write',
    permission: 'listings.write',
    description:
      '여러 공통 상품을 한 번에 매장 취급상품으로 등록합니다(최대 200줄, 웹의 일괄 추가와 같은 규칙). 줄마다 created(새로 등록)·already(이미 취급 중)·failed(code: PRODUCT_NOT_FOUND·PRODUCT_EXCLUDED) 결과를 돌려줍니다. 요청마다 새 requestId 를 쓰세요.',
    input: { items: bulkListingsInput.shape.items.max(ADD_LISTINGS_MAX) },
    hints: CREATE(true),
    replay: 'requestId',
    output: { fields: { summary: '줄 결과 수(created·already·failed)', rows: '줄마다 productId·결과·오류 코드', screenUrl: '취급상품 화면 주소' } },
    handle: async ({ db, scope, channel, screenUrl }, { items }) => {
      const rows = await bulkCreateListings(db, scope, items, channel);
      const summary = { created: 0, already: 0, failed: 0 };
      for (const r of rows) summary[r.outcome]++;
      return { summary, rows, screenUrl: screenUrl('products') };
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
    output: { fields: { created: '새로 만들었는지(재전송이면 false)', order: '발주 초안', screenUrl: '마무리할 화면 주소', nextAction: '다음에 할 일' } },
    handle: async ({ db, scope, channel, screenUrl }, input) => {
      const { order, created } = await createOrderDraft(db, scope, input, channel);
      return { created, order, screenUrl: screenUrl('orders'), nextAction: `사용자에게 화면의 ‘발주’에서 내용을 확인하고 공급자에게 보내도록 안내하세요: ${screenUrl('orders')}` };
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
