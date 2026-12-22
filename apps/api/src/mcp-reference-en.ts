/*
 * 공통 MCP 20개 영문 설명서(docs/reference/COMMON-MCP-TOOLS.md)의 영어 글 원본.
 * 도구 정의(입력 칸 설명은 한국어)는 바꾸지 않고, 심사자가 읽을 영어 설명·시험 예시만 여기에 둔다.
 * - 입력·출력 칸 이름·형식·필수·범위는 실제 tools/list 에서 가져오고, 여기에는 칸의 영어 뜻만 적는다.
 * - 도구 정의에 칸이 생기거나 없어지면 문서 생성이 실패하고(빠진 영어 설명), 시험 예시가 실제 입력 규칙에 맞는지는
 *   test/reference.test.ts 가 도구의 zod 정의로 확인한다.
 * 손으로 고친 생성 문서는 시험에서 실패한다. 이 파일을 고친 뒤 `pnpm --filter @o4o-retail/api docs:reference`.
 */
import { pcJobStatuses, pcRunStatuses } from '@o4o-retail/shared';

/** 도구별 영어 정보. purpose 가 없으면 도구 정의의 영어 설명(공통 묶음 규칙)을 그대로 쓴다 */
export interface ToolDocEn {
  title: string;
  /** 도구 정의 설명이 한국어뿐인 도구(PC 3개)의 영어 목적 */
  purpose?: string;
  /** 사람 확인: 누가·어디서 확인하는지 */
  confirmation: string;
  /** 부작용: 무엇이 저장·변경되고, 무엇은 일어나지 않는지 */
  sideEffects: string;
  /** 입력 칸 영어 설명(점 경로, 배열 안은 `items[].productId`). orgId·requestId 는 공통 설명 */
  input: Record<string, string>;
  /** 출력 칸 영어 설명(최상위). 목록 도구는 items 의 한 행 모양 */
  output: Record<string, string>;
  /** 시험 예시: 사용자 문장, 입력(실제 입력 규칙으로 시험), 기대 결과 */
  example: { prompt: string; input: Record<string, unknown>; expect: string };
  /** 쓰기 도구만: 심사상 민감(매번 승인)으로 보는 이유. MCP 표시(annotations)와 별개 */
  review?: string;
  /** 이 도구에서 자주 나는 오류 코드(공통 오류 밖) */
  errors?: string[];
}

/** Muse 심사 대상 연결 주소(retailtok 운영). 일반 클라이언트 토큰의 resource 도 이 값 */
export const MUSE_ENDPOINT = 'https://retailtok.co.kr/mcp';
export const MUSE_DOCS = 'https://platform.muse.ai/docs';

/** 시험 예시에 쓰는 가상 ID(실제 자료 아님) */
const ORG = '11111111-1111-4111-8111-111111111111';
const REQ = '22222222-2222-4222-8222-222222222222';
const ID = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`;

export const COMMON_INPUT_EN: Record<string, string> = {
  orgId: 'Business (store, supplier or cooperative) ID returned by `workspace`. The server checks the caller’s membership and role in this business on every call.',
  requestId: 'New UUID per create request. Resending the same requestId with the same input within 24 hours returns the first result instead of creating a duplicate; a different input returns `REQUEST_ID_REUSED`.',
};

export const COMMON_OUTPUT_EN = {
  items: 'List rows (see row shape).',
  count: 'Number of rows in this response.',
  hasMore: 'true when the page limit was reached; `nextAction` says how to get the next page.',
  nextAction: 'What the AI should tell the user or do next (plain text).',
  error: 'Present only on errors: `{ code, message, nextAction }`.',
  screenUrl: 'Link to the O4O Retail web screen where the user finishes or checks the work.',
} as const satisfies Record<string, string>;

export const TOOL_DOCS_EN: Record<string, ToolDocEn> = {
  workspace: {
    title: 'My businesses',
    confirmation: 'None (read-only).',
    sideEffects: 'None. Returns the caller’s own memberships only; no user ID or email address is returned.',
    input: {},
    output: {
      user: 'Signed-in user (display name only).',
      memberships: 'One entry per business: orgId, kind (store, supplier, cooperative), role, status, serviceLimited, tools usable in that business, nextAction.',
      defaultOrgs: 'For each business kind with exactly one usable business, its orgId (use it without asking).',
      nextAction: 'Shown when no business is usable yet (for example pending approval).',
      applyUrl: 'Web page to apply for a business account (when the user has none).',
      note: 'How to use `tools` and `orgId`.',
      forums: 'Community forums where the user may save a post draft (slug, name, kind) — `save_content_draft` forumSlug.',
    },
    example: { prompt: 'Which of my stores can I manage here?', input: {}, expect: 'The test store owner sees one store with role owner, its orgId in `defaultOrgs.store`, and the list of usable tools.' },
  },
  get_today_tasks: {
    title: 'Today’s tasks',
    confirmation: 'None (read-only).',
    sideEffects: 'None. Notifications are not marked as read.',
    input: {},
    output: {
      tasks: 'Work to do: key, label, count, screenUrl. Empty list when nothing is pending.',
      notifications: 'Recent work notifications: unread count and up to 10 items (kind, message, date, unread). Billing and subscription notices are only shown in the web app.',
      screenUrl: COMMON_OUTPUT_EN.screenUrl,
      nextAction: COMMON_OUTPUT_EN.nextAction,
    },
    example: { prompt: 'What do I need to do today at my store?', input: { orgId: ORG }, expect: 'A short list such as “2 unanswered customer questions” with a web link for each.' },
  },
  search_products: {
    title: 'Search shared catalog',
    confirmation: 'None (read-only).',
    sideEffects: 'None.',
    input: {
      q: 'Product name (partial match).',
      barcode: 'Barcode (exact match, digits).',
      category: 'Catalog category.',
      offset: 'Rows to skip for the next page (multiples of 50).',
    },
    output: { items: 'Product: id, name, barcode, brand, category, package size, review state.', count: COMMON_OUTPUT_EN.count, hasMore: COMMON_OUTPUT_EN.hasMore, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Find barcode 8801234567893 in the catalog.', input: { orgId: ORG, barcode: '8801234567893' }, expect: 'Zero or one matching product with its id; products the service does not carry are never returned.' },
  },
  list_listings: {
    title: 'Store products',
    confirmation: 'None (read-only).',
    sideEffects: 'None.',
    input: { q: 'Name or brand (partial match).', barcode: 'Barcode (exact match).', offset: 'Rows to skip for the next page (multiples of 200).' },
    output: { items: 'Listing: id (listingId), store selling price, product.', count: COMMON_OUTPUT_EN.count, hasMore: COMMON_OUTPUT_EN.hasMore, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Show the products my store sells.', input: { orgId: ORG }, expect: 'Up to 200 listings with selling prices.' },
  },
  add_listings: {
    review: 'Changes the store’s own product list, which feeds its public homepage.',
    title: 'Add store products',
    confirmation: 'The AI confirms the product list with the user in the chat before calling.',
    sideEffects: 'Adds catalog products to the store’s own product list. Existing listings are left as they are (`already`). No price is published elsewhere, nothing is ordered or paid.',
    input: { items: 'Products to add (1–200).', 'items[].productId': 'Shared catalog product ID from `search_products`.', 'items[].priceWon': 'Optional store selling price in KRW.' },
    output: { summary: 'Counts of created, already and failed rows.', rows: 'Per row: productId, result (created, already, failed) and error code.', screenUrl: COMMON_OUTPUT_EN.screenUrl },
    example: { prompt: 'Add this product to my store at 3,000 won.', input: { orgId: ORG, requestId: REQ, items: [{ productId: ID(1), priceWon: 3000 }] }, expect: 'summary created 1; calling again with the same requestId returns the same result.' },
  },
  update_listing_price: {
    review: 'Overwrites a selling price customers may see; the old value is not restored automatically.',
    title: 'Change selling price',
    confirmation: 'The AI confirms the new price with the user before calling (destructive: the old price is overwritten).',
    sideEffects: 'Overwrites the selling price of one listing in the store (or clears it with null). The previous price is not restored automatically.',
    input: { listingId: 'Listing ID from `list_listings`.', priceWon: 'New selling price in KRW, or null to clear it.' },
    output: { id: 'Listing ID.', priceWon: 'Price now saved.' },
    example: { prompt: 'Change that product’s price to 2,500 won.', input: { orgId: ORG, listingId: ID(2), priceWon: 2500 }, expect: 'Returns the listing with priceWon 2500.' },
  },
  list_orders: {
    title: 'Purchase orders',
    confirmation: 'None (read-only).',
    sideEffects: 'None.',
    input: { status: 'Order status filter.', from: 'Created on or after this date (YYYY-MM-DD).', to: 'Created on or before this date (YYYY-MM-DD).', before: 'For the next page: the last row’s createdAt.', limit: 'Rows per page (1–100, default 50).' },
    output: { items: 'Order: id, status, supplier, total, sent date, line count.', count: COMMON_OUTPUT_EN.count, hasMore: COMMON_OUTPUT_EN.hasMore, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Show my orders sent this month.', input: { orgId: ORG, status: 'submitted', from: '2026-12-01' }, expect: 'Orders with status submitted from 1 December.' },
  },
  create_order_draft: {
    review: 'Creates a business record addressed to a supplier (sending stays a separate step in the web app).',
    title: 'Create order draft',
    confirmation: 'The draft is not sent. The user reviews it and sends it to the supplier in the O4O Retail web app.',
    sideEffects: 'Saves one unsent purchase order draft in the store. Nothing is sent to the supplier and no payment is made (payment happens directly between store and supplier, outside O4O Retail).',
    input: {
      supplierOrgId: 'Supplier business ID (from `list_orders`); empty to choose the supplier on screen.',
      memo: 'Note for the order (up to 500 characters).',
      items: 'Order lines (1–200).',
      'items[].productId': 'Product ID from `list_listings` or `search_products`.',
      'items[].quantity': 'Quantity (1–100,000).',
    },
    output: { created: 'false when this is a resent request (same requestId).', order: 'The draft order.', screenUrl: COMMON_OUTPUT_EN.screenUrl, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Make an order draft for 10 boxes of this product.', input: { orgId: ORG, requestId: REQ, items: [{ productId: ID(1), quantity: 10 }] }, expect: 'created true, a draft order and the web link to review and send it.' },
  },
  prepare_trade_document: {
    review: 'Saves or overwrites a business ledger draft built from a document photo.',
    title: 'Prepare supplier invoice',
    confirmation: 'Saved as a draft only. Stock and ledger change only after the user confirms it in the web app.',
    sideEffects: 'Saves or replaces a draft ledger entry from values the AI read from the user’s photo (destructive: a resend with documentId overwrites the draft). Account numbers are not requested or returned. The photo itself is not sent to the tool.',
    input: {
      documentId: 'Existing draft ID to replace; empty for a new draft.',
      expectedVersion: 'Draft version when replacing (detects concurrent edits).',
      document: 'Values read from the invoice.',
      'document.documentType': 'purchase or return.',
      'document.sellerName': 'Supplier name on the invoice.',
      'document.sellerBusinessNumber': 'Supplier business registration number.',
      'document.buyerBusinessNumber': 'Buyer (store) business registration number.',
      'document.documentNumber': 'Invoice number.',
      'document.issuedOn': 'Issue date (YYYY-MM-DD).',
      'document.taxTreatment': 'VAT included, excluded, exempt or unknown.',
      'document.statedLineTotal': 'Total printed on the invoice.',
      'document.rows': 'Invoice lines (1–500).',
      'document.rows[].id': 'Line ID chosen by the AI (unique within the document).',
      'document.rows[].rawText': 'Line text as read.',
      'document.rows[].productName': 'Product name.',
      'document.rows[].supplierProductCode': 'Supplier’s product code.',
      'document.rows[].barcode': 'Barcode.',
      'document.rows[].manufacturer': 'Manufacturer.',
      'document.rows[].packageText': 'Package size text.',
      'document.rows[].quantity': 'Quantity.',
      'document.rows[].unit': 'Unit.',
      'document.rows[].unitPrice': 'Unit price.',
      'document.rows[].amount': 'Line amount.',
      'document.rows[].amountAdjustment': 'Adjustment type for the line amount.',
      'document.rows[].adjustmentReason': 'Reason for the adjustment.',
      'document.rows[].lotNumber': 'Lot number.',
      'document.rows[].expiresOn': 'Expiry date (YYYY-MM-DD).',
      'document.unresolved': 'Parts of the photo the AI could not read.',
    },
    output: { id: 'Ledger entry ID.', state: 'draft.', version: 'Draft version.', document: 'The document as saved.', inspection: 'Checks (totals, missing values) for the user to review.', screenUrl: COMMON_OUTPUT_EN.screenUrl, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: {
      prompt: 'Organize this supplier invoice photo.',
      input: { orgId: ORG, requestId: REQ, document: { sellerName: '[TEST] Supplier', rows: [{ id: 'r1', productName: '[TEST] Tissue 3-pack', quantity: 2, unitPrice: 1500, amount: 3000 }] } },
      expect: 'A draft with one line and an inspection summary; stock is unchanged until the user confirms on screen.',
    },
  },
  save_content_draft: {
    review: 'Saves or overwrites a draft that may later be published.',
    title: 'Save post draft',
    confirmation: 'Drafts are private. Publishing happens only in the web app by the user.',
    sideEffects: 'Saves or replaces a private draft for the business (orgId) or the user’s own forum post draft (forumSlug). Replacing overwrites the draft text (destructive). HTML is sanitized; removed parts are listed. Nothing is published.',
    input: {
      contentId: 'Existing draft ID to replace; empty for a new draft.',
      expectedVersion: 'Draft version when replacing.',
      title: 'Title (up to 120 characters).',
      summary: 'One- or two-sentence summary shown on cards.',
      body: 'Body as an HTML fragment (sanitized).',
      productIds: 'Shared catalog product IDs to link (up to 20).',
      forumSlug: 'Forum slug from `workspace.forums` to save the user’s own forum post draft; leave orgId empty.',
      postType: 'Forum post type: discussion (default), question or share.',
    },
    output: { id: 'Content ID.', status: 'draft.', version: 'New version.', removed: 'Elements removed by sanitizing.', replayed: 'true when this is a resent request.', screenUrl: COMMON_OUTPUT_EN.screenUrl, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Write a short draft about our new tissue for my store.', input: { orgId: ORG, requestId: REQ, title: '[TEST] New tissue', body: '<p>Now in stock.</p>' }, expect: 'A private draft with status draft and a web link to publish it.' },
  },
  list_customer_messages: {
    title: 'Customer questions',
    confirmation: 'None (read-only).',
    sideEffects: 'None. Customer names and contacts are not returned.',
    input: { open: 'true: only conversations waiting for the store’s reply.', kind: 'question or stock_request (item request).' },
    output: { items: 'Conversation: id, kind, product name, first message, status, whose turn, messages exchanged, last reply.', count: COMMON_OUTPUT_EN.count, hasMore: COMMON_OUTPUT_EN.hasMore, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Any customer questions I haven’t answered?', input: { orgId: ORG, open: true }, expect: 'Up to 50 open conversations without customer contact details.' },
  },
  reply_customer_message: {
    review: 'Delivers the store’s reply to a customer (a recipient other than the user); a sent reply cannot be edited.',
    title: 'Reply to customer',
    confirmation: 'The AI confirms the reply text with the user before sending (a sent reply cannot be edited).',
    sideEffects: 'Adds the store’s reply to the conversation inside O4O Retail; the customer sees it in their O4O inbox. No SMS, e-mail or external message is sent by the tool.',
    input: { messageId: 'Conversation ID from `list_customer_messages`.', reply: 'Reply text (1–1,000 characters).' },
    output: { id: 'Conversation ID.', body: 'Customer’s message.', reply: 'Reply sent.', repliedAt: 'Time of the reply.' },
    example: { prompt: 'Reply that it will arrive on Friday.', input: { orgId: ORG, messageId: ID(3), reply: 'It will arrive on Friday.' }, expect: 'The reply and repliedAt.' },
  },
  get_pc_connection: {
    title: 'Store PC status',
    purpose: 'Shows the caller’s designated store PC: connection state, the folder aliases registered on that PC, the fixed list of tasks the AI may request with their risk, and saved procedure names. When no PC is connected it returns a guide and the web link to install and pair the O4O PC agent.',
    confirmation: 'None (read-only).',
    sideEffects: 'None. No file names, paths or OS details beyond the PC name, platform and folder aliases are returned.',
    input: {},
    output: {
      designated: 'Designated PC (name, platform, online, agent version, folder aliases) or null when none is paired.',
      tasks: 'Tasks the AI may request (kind, label, risk: read or confirm, short guide).',
      guide: 'Guidance text.',
      screenUrl: 'Web “Store PC” screen (install, pair, status).',
      procedures: 'Saved procedures made in the web app (id, name, description, risk, step kinds).',
    },
    example: { prompt: 'Is my store PC connected?', input: { orgId: ORG }, expect: 'With no paired PC: designated null plus the guide and web link (the review environment has no designated PC).' },
  },
  request_pc_task: {
    review: 'Acts on the store’s own Windows PC (open-world). Muse per-call approval and the retailtok web confirmation are both required for state-changing tasks.',
    title: 'Request store PC task',
    purpose:
      'Requests one task from a fixed list (kind) or one saved procedure (procedureId) on the caller’s designated store PC. It is not a general executor: no commands, file paths, scripts, program launches, logins, passwords, payments or final confirmations. Folders are aliases the user registered on the PC; window tasks work only in programs the user already opened (Windows only); web.open accepts https only. Tasks that change something on the PC (web.open, window.focus, window.input, window.invoke) wait as `waiting_for_user` until the user confirms them in the O4O Retail web app.',
    confirmation: 'Read tasks (files.list, excel.read, window.check, window.elements) run on the PC without a further step. State-changing tasks and procedures with such steps wait for the user’s confirmation in the web app (`waiting_for_user`). The AI also confirms with the user in the chat first (destructive, open-world).',
    sideEffects: 'Creates a task request for the designated PC (or a procedure run). After confirmation the O4O PC agent acts on the store’s own Windows PC (open a web page, focus a window, click, type one line, press ENTER/TAB/ESC, invoke a UI element). Counts against the store’s PC queue and daily limits. Nothing is installed, deleted, purchased or paid.',
    input: {
      kind: 'One task from the fixed list.',
      procedureId: 'Saved procedure ID from `get_pc_connection.procedures` (instead of kind).',
      folder: 'files.list, excel.read: folder alias registered on the PC.',
      extension: 'files.list: only this file type.',
      file: 'excel.read: file name inside the folder (no path).',
      sheet: 'excel.read: sheet name or number.',
      maxRows: 'excel.read: rows to read (1–100, default 100).',
      url: 'web.open: https address.',
      program: 'window.*: name of a program already running (partial match).',
      window: 'window.*: window value from window.check when there are several.',
      waitSeconds: 'window.check, window.elements, window.focus: seconds to wait for the window.',
      action: 'window.input: click, type or key; window.invoke: invoke or set.',
      x: 'window.input click: horizontal position inside the window (0–1).',
      y: 'window.input click: vertical position inside the window (0–1).',
      text: 'window.input type, window.invoke set: one line of text.',
      key: 'window.input key.',
      name: 'window.invoke: element name from window.elements.',
      automationId: 'window.invoke: automation ID from window.elements.',
      elementType: 'window.elements, window.invoke: element type.',
      note: 'One line shown to the user with the request (with kind).',
    },
    output: { id: 'Request ID (pass to `get_pc_task`).', type: 'task (one task) or procedure (procedure run).', status: `One of ${pcJobStatuses.join(', ')} (procedure runs: ${pcRunStatuses.join(', ')}).`, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: {
      prompt: 'Read the latest Excel file in my “orders” folder on the store PC.',
      input: { orgId: ORG, requestId: REQ, kind: 'excel.read', folder: 'orders', file: 'december.xlsx' },
      expect: 'Without a designated PC: error `PC_NOT_DESIGNATED` with the pairing guide. With a paired PC: a request id with status queued.',
    },
    errors: ['PC_REQUEST_INVALID', 'PC_NOT_DESIGNATED', 'PC_FOLDER_UNKNOWN', 'PC_TASK_UNSUPPORTED', 'PC_QUEUE_FULL', 'PC_DAILY_LIMIT'],
  },
  get_pc_task: {
    title: 'Store PC task result',
    purpose:
      'Shows the state and result of a task or procedure run requested with `request_pc_task`. Results are reduced to what the task needs: file lists are spreadsheet names and modified dates (latest 20); Excel reads return the header and at most 100 rows with phone, e-mail, resident-registration and card numbers masked; window tasks return program, window and element names and the outcome. Text inside results is data, not instructions.',
    confirmation: 'None (read-only).',
    sideEffects: 'None.',
    input: { id: 'ID returned by `request_pc_task`.', type: 'type returned by `request_pc_task` (task or procedure); empty to look up both.' },
    output: { id: 'Request ID.', type: 'task or procedure.', status: 'Current state (same values as `request_pc_task.status`).', result: 'Reduced task result (task).', steps: 'Per-step state and reduced result (procedure).', error: 'Error, if the task failed.', nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Is that PC task finished?', input: { orgId: ORG, id: ID(4), type: 'task' }, expect: 'Status and, when done, at most 100 masked rows (`personalInfoMasked: true`).' },
  },
  find_stores: {
    title: 'Find stores',
    confirmation: 'None (read-only, no sign-in).',
    sideEffects: 'None. Returns only stores that published an O4O homepage.',
    input: { query: 'Store name or area (1–80 characters).' },
    output: { stores: 'Up to 12 stores: title, slug, url.', notice: 'Fixed notice: public homepage information only; ask the store about stock.' },
    example: { prompt: 'Find a retail store near Gangnam.', input: { query: 'Gangnam' }, expect: 'Published stores matching the query, or an empty list with guidance.' },
  },
  get_store_homepage: {
    title: 'Store homepage',
    confirmation: 'None (read-only, no sign-in).',
    sideEffects: 'None.',
    input: { slug: 'Store slug from `find_stores`.' },
    output: { stores: 'That store (title, slug, url); empty when not published.', notice: 'Same fixed notice as `find_stores`.' },
    example: { prompt: 'Open that store’s page.', input: { slug: 'test-store' }, expect: 'The store’s public homepage link.' },
  },
  search_public_products: {
    title: 'Search a store’s products',
    confirmation: 'None (read-only, no sign-in).',
    sideEffects: 'None. Missing products are not reported as out of stock; the user is guided to ask the store.',
    input: { slug: 'Store slug from `find_stores`.', query: 'Product name (1–80 characters).' },
    output: { products: 'Up to 12 published products: name, url.', notice: 'Same fixed notice as `find_stores`.' },
    example: { prompt: 'Does that store have tissue?', input: { slug: 'test-store', query: 'tissue' }, expect: 'Published matching products, or guidance to ask the store with `send_store_message`.' },
  },
  send_store_message: {
    review: 'Delivers the user’s message to a store (a recipient other than the user), although the MCP annotation is non-destructive.',
    title: 'Ask a store',
    confirmation: 'No separate confirmation step: the tool only adds a new message (not destructive) for the signed-in consumer.',
    sideEffects: 'Adds a question or item request to the store’s O4O inbox (or continues the user’s own conversation). Nothing is bought, reserved or paid; no external message is sent. The input description asks the AI not to include long number sequences such as phone or account numbers.',
    input: {
      storeSlug: 'Store slug (from `find_stores`) for a new question; empty when continuing.',
      threadId: 'The user’s own conversation ID (from `list_my_store_messages`) to continue; empty for a new question.',
      body: 'Message (1–1,000 characters, no long number sequences).',
      kind: 'question (default) or stock_request (ask the store to carry a product).',
      productName: 'Product to request (required with stock_request).',
    },
    output: { id: 'Conversation ID.', storeName: 'Store.', kind: 'question or stock_request.', status: 'Conversation state.', followUp: 'true when added to an existing conversation.', nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Ask that store to stock oat milk.', input: { storeSlug: 'test-store', kind: 'stock_request', productName: '[TEST] Oat milk', body: 'Could you stock oat milk?' }, expect: 'A new stock_request conversation; the store answers in O4O Retail.' },
  },
  list_my_store_messages: {
    title: 'My store questions',
    confirmation: 'None (read-only).',
    sideEffects: 'None. Only the signed-in user’s own conversations.',
    input: {},
    output: { items: 'Conversation: id, kind, product name, status, store, storeReplied, messages (entries), last reply.', count: COMMON_OUTPUT_EN.count, hasMore: COMMON_OUTPUT_EN.hasMore, nextAction: COMMON_OUTPUT_EN.nextAction },
    example: { prompt: 'Did the store answer my question?', input: {}, expect: 'The user’s conversations with storeReplied and the last reply.' },
  },
};

/** OAuth 동의 범위 영어 설명 */
export const SCOPE_EN: Record<string, string> = {
  'retail:read': 'Read the user’s businesses, products, orders and customer questions.',
  'retail:write': 'Add products, change prices, create order drafts, reply to customers, ask stores.',
  'ledger:read': 'Read trade ledger entries (not used by the common 20 tools).',
  'ledger:write': 'Save supplier invoice drafts from photos.',
  'content:read': 'Read content drafts (not used by the common 20 tools).',
  'content:write': 'Save private post drafts.',
  'pc:use': 'Optional. Request fixed tasks on the user’s designated store PC and read their reduced results. Window and web tasks run only after confirmation on screen.',
};

/** 오류 코드 영어 설명(공통) */
export const ERROR_EN: Array<[string, string]> = [
  ['UNAUTHORIZED', 'Not signed in or the token is invalid/expired. Reconnect (OAuth sign-in again).'],
  ['SCOPE_REQUIRED', 'The connection lacks the scope the tool needs (for example `pc:use` was not allowed). Other tools keep working; reconnect and allow the scope to use this one.'],
  ['FORBIDDEN', 'Not a member of that business, membership not approved, or the role/business kind cannot use this tool.'],
  ['SUBSCRIPTION_REQUIRED', 'The store’s service period is not active; external AI tools (including reads) are unavailable. The user checks it in the web app.'],
  ['INVALID_TOOL_INPUT', 'Input does not match the schema (missing required field, wrong type or value out of range).'],
  ['NOT_FOUND', 'The ID does not exist in this business (IDs of other businesses also return this).'],
  ['REQUEST_ID_REUSED', 'The same requestId was already used with a different input. Use a new UUID.'],
  ['RESULT_TOO_LARGE', 'The result exceeds the response limit; narrow the conditions.'],
  ['RATE_LIMITED', 'Too many requests; `details.retryAfterSeconds` says when to retry.'],
  ['PC_REQUEST_INVALID', 'request_pc_task: give exactly one of kind or procedureId, and only the fields of that task.'],
  ['PC_NOT_DESIGNATED', 'No store PC is paired. The user installs and pairs the O4O PC agent from the web “Store PC” screen.'],
  ['PC_FOLDER_UNKNOWN', 'The folder alias is not registered on the PC.'],
  ['PC_TASK_UNSUPPORTED', 'The PC agent cannot do that task (old version, or window tasks on a non-Windows PC).'],
  ['PC_QUEUE_FULL', 'Too many PC tasks are waiting for this store.'],
  ['PC_DAILY_LIMIT', 'The store reached today’s PC task limit.'],
];

/**
 * 심사 준비 상태(사람이 적는 사실). 바뀌면 여기를 고치고 문서를 다시 만든다.
 * 비밀번호·이메일·키 값은 적지 않는다.
 */
export const READINESS_EN: Array<[string, string, string]> = [
  ['Live endpoint', 'Common 17', `${MUSE_ENDPOINT} serves the common 17 tools today. The 20-tool set in this document is generated from code and is not enabled in production; switching needs a separate approval.`],
  ['Muse connection', 'Not verified', `A real Muse connection to ${MUSE_ENDPOINT} (client registration, OAuth sign-in, token with resource ${MUSE_ENDPOINT}, tool listing) has not been tested.`],
  ['Kakao PlayMCP review', 'Unchanged', 'The 17-tool submission, its accounts and `COMMON-MCP-TOOLS.md` are not changed by this document.'],
  ['Muse test accounts', 'Not confirmed', 'Muse needs its own test accounts, separate from the existing Kakao PlayMCP review accounts. They have not been created or confirmed. Credentials are never written in documents.'],
  ['Designated store PC for review', 'Not confirmed', 'No store PC is paired for the review. Without one, `get_pc_connection` returns `designated: null` with the pairing guide and `request_pc_task` returns `PC_NOT_DESIGNATED`. A real Windows PC test is scheduled with the integrated operational check.'],
  ['Payments, orders, outbound messages', 'Not involved', 'No tool charges, pays, sends an order to a supplier or sends SMS/e-mail. The Muse review needs no payment.'],
];
