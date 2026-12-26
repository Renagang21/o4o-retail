import { aiRestrictedRule } from '@o4o-retail/shared';
import { z } from 'zod';
import { AppError } from '../../http/errors.js';
import { publicDirectory, publicProductSearch } from '../../modules/public-pages.js';
import { designatedStores, listMyStoreMessages, MESSAGE_MAX_CHARS, sendStoreMessage, storeMessageKinds } from '../../modules/store-messages.js';
import { accountTool, CREATE, READ, SERVICE_NAME } from '../define.js';

/*
 * 사업체 없이 쓰는 공통 도구(공통 묶음 17개 중 5개). 모든 외부 AI 채널이 같은 정의를 쓴다.
 * - 공개 조회 3: 로그인 없이(공개 홈페이지에 낸 정보만). PlayMCP 는 지연 인증으로 토큰 없이도 부른다.
 *   시험·심사용 계정으로 부르면 그 계정의 지정 매장만 찾는다(designatedStores, 찾기와 문의 범위를 같게).
 * - 소비자 문의 2: 로그인 회원 본인 것만. 매장 쪽 문의 도구는 tools/messages.ts.
 */
const query = z.string().trim().min(1).max(80);
const slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const NOTICE = 'Public homepage info only. Ask the store about stock. (공개 정보 일부입니다. 재고·품절은 매장에 확인하세요.)';
const publicHints = (title: string) => ({ ...READ, idempotentHint: true, title });

const needUser = (actor: { userId: string } | null) => {
  if (!actor?.userId) throw new AppError(401, 'UNAUTHORIZED', '로그인이 필요합니다.', 'O4O Retail 에 로그인해 연결한 뒤 다시 요청하세요.');
  return actor.userId;
};

export const accountTools = [
  accountTool({
    name: 'find_stores',
    consent: null,
    description: `Finds stores that publish a homepage on ${SERVICE_NAME} by store name. Returns up to 12 stores with name, slug and homepage link. Use the slug with get_store_homepage, search_public_products or send_store_message.`,
    input: { query },
    hints: publicHints('매장 찾기'),
    output: { fields: { stores: '매장(title·slug·url) 최대 12곳', notice: '안내' } },
    handle: async ({ db, publicOrigin, actor }, { query }) => ({ stores: await publicDirectory(db, publicOrigin, { query }, await designatedStores(db, actor?.userId)), notice: NOTICE }),
  }),
  accountTool({
    name: 'get_store_homepage',
    consent: null,
    description: `Gets the current public homepage title and link of one ${SERVICE_NAME} store by slug (from find_stores).`,
    input: { slug },
    hints: publicHints('매장 홈페이지 확인'),
    output: { fields: { stores: '그 매장(title·slug·url). 없으면 빈 목록', notice: '안내' } },
    handle: async ({ db, publicOrigin, actor }, { slug }) => ({ stores: await publicDirectory(db, publicOrigin, { slug }, await designatedStores(db, actor?.userId)), notice: NOTICE }),
  }),
  accountTool({
    name: 'search_public_products',
    consent: null,
    description: `Searches product names that one ${SERVICE_NAME} store shows on its public homepage. Returns product names and the homepage page link. It does not confirm stock; to ask about stock or request an item, use send_store_message. If the user shares a photo, read the barcode or product name from it first and pass that text (사진이면 먼저 바코드·상품명을 읽어 넘깁니다).`,
    input: { slug, query },
    hints: publicHints('매장 상품 찾기'),
    output: { fields: { products: '상품(name·url) 최대 12개', notice: '안내' } },
    handle: async ({ db, publicOrigin, aiChannel, actor }, { slug, query }) => ({
      // 외부 AI 채널별 상품 제한(주류·성인용품 등)은 회원 도구와 같게 적용한다
      products: (await publicProductSearch(db, publicOrigin, slug, query, await designatedStores(db, actor?.userId))).filter((p) => !aiRestrictedRule(aiChannel, { name: p.name })),
      notice: NOTICE,
    }),
  }),
  accountTool({
    name: 'send_store_message',
    consent: 'retail:write',
    description: `Sends a question from the signed-in member to one ${SERVICE_NAME} store (slug from find_stores), for example about stock or opening hours. To ask the store to carry or bring in an item, use kind=stock_request with productName. To continue an earlier question, pass its id from list_my_store_messages as threadId (no storeSlug). Confirm the text with the user first. Do not include phone, account, card or ID numbers. Up to 10 messages an hour.`,
    input: {
      storeSlug: slug.optional().describe('새 문의를 보낼 매장(find_stores 의 slug). 이어 쓰기면 비움'),
      threadId: z.uuid().optional().describe('이어 쓸 내 문의 id(list_my_store_messages). 새 문의면 비움'),
      body: z.string().trim().min(1).max(MESSAGE_MAX_CHARS).describe('문의 내용(1000자 이내, 긴 숫자 번호 금지)'),
      kind: z.enum(storeMessageKinds).optional().describe('question(기본) 또는 stock_request(상품을 들여 달라는 요청)'),
      productName: z.string().trim().min(1).max(100).optional().describe('구비 요청할 상품명(stock_request 일 때 필요)'),
    },
    hints: { ...CREATE(false), title: '매장에 문의하기' },
    output: { fields: { id: '문의 ID', storeName: '매장', kind: '종류', status: '상태', followUp: '이어 쓴 글인지', nextAction: '다음에 할 일' } },
    handle: async ({ db, actor }, input) => ({
      ...(await sendStoreMessage(db, needUser(actor), input)),
      nextAction: '매장이 답하면 list_my_store_messages 로 확인할 수 있다고 사용자에게 알려 주세요. 더 물을 것은 같은 문의에 threadId 로 이어 쓰세요.',
    }),
  }),
  accountTool({
    name: 'list_my_store_messages',
    consent: 'retail:read',
    description: `Lists the signed-in member's questions and item requests to ${SERVICE_NAME} stores (latest 50 conversations, newest activity first) with the messages exchanged (entries), status and whether the store replied last (storeReplied).`,
    input: {},
    hints: publicHints('내 문의 보기'),
    output: { list: '내 문의(id·종류·상품명·상태·매장·storeReplied·주고받은 글 entries·마지막 답변)' },
    handle: async ({ db, actor }) => listMyStoreMessages(db, needUser(actor)),
  }),
];
