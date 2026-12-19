import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { accountToolsFor, instructionsFor, mcpToolCatalog, mcpToolsFor, scopedGuides } from '../src/mcp.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 공통 MCP 17개(WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1).
 * PlayMCP 와 ChatGPT(MCP_TOOLSET=unified 면 둘 다 공통 20개)가 같은 정의·업무 함수·권한·오류를 쓰고, 인증·연결 주소만 다르다.
 * 역할: 소비자(사업체 없음)·일반 회원(포럼 운영자·강사 포함, 사업체 없음)·경영자·초대 직원·공급자·협동조합.
 */
const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const SCOPE = ['openid', 'profile', ...MCP_SCOPES.filter((s) => s !== 'pc:use')].join(' ');
const COMMON_17 = [
  'workspace', 'get_today_tasks', 'search_products', 'list_listings', 'add_listings', 'update_listing_price', 'list_orders',
  'create_order_draft', 'prepare_trade_document', 'save_content_draft', 'list_customer_messages', 'reply_customer_message',
  'find_stores', 'get_store_homepage', 'search_public_products', 'send_store_message', 'list_my_store_messages',
].sort();
const PC_3 = ['get_pc_connection', 'get_pc_task', 'request_pc_task'];

const namesOf = (aiChannel: 'play' | 'chatgpt' | 'general') =>
  ['workspace', ...mcpToolsFor(aiChannel, 'common').map((t) => t.name), ...accountToolsFor('common').map((t) => t.name)].sort();

describe('공통 묶음 정의', () => {
  it('PlayMCP·ChatGPT 는 같은 17개, 일반 연결은 PC 도구만 더한다. 기존 ChatGPT 묶음(legacy)은 바뀌지 않는다', () => {
    expect(namesOf('play')).toEqual(COMMON_17);
    expect(namesOf('chatgpt')).toEqual(COMMON_17);
    const general = namesOf('general');
    expect(general.filter((n) => !COMMON_17.includes(n)).every((n) => n.includes('pc'))).toBe(true);
    expect(general.length).toBe(22);
    // 기본값(legacy)은 지금 심사 중인 ChatGPT 55개 그대로
    expect(mcpToolCatalog('chatgpt').length).toBe(55);
    expect(mcpToolCatalog('chatgpt', 'common').map((t) => t.name).sort()).toEqual(COMMON_17);
    // 정의(설명·힌트)가 채널과 관계없이 같다
    const play = mcpToolCatalog('play');
    const chatgpt = mcpToolCatalog('chatgpt', 'common');
    for (const p of play) expect(chatgpt.find((c) => c.name === p.name), p.name).toMatchObject({ description: p.description, annotations: p.annotations });
    for (const p of play) {
      expect(p.description.length, p.name).toBeLessThanOrEqual(1024);
      expect(p.description, p.name).toContain('O4O Retail(오포오 리테일)');
      expect(p.annotations).toMatchObject({ title: expect.any(String), readOnlyHint: expect.any(Boolean), destructiveHint: expect.any(Boolean), idempotentHint: expect.any(Boolean), openWorldHint: false });
    }
  });

  it('설명·안내·결과 안내·오류 안내는 그 묶음에 있는 도구만 가리킨다', () => {
    const all = new Set(mcpToolCatalog('general').map((t) => t.name).concat(accountToolsFor('common').map((t) => t.name)));
    for (const ch of ['play', 'chatgpt', 'general'] as const) {
      const names = new Set(namesOf(ch));
      const guides = scopedGuides('common', ch);
      const texts = [instructionsFor(ch, 'common'), ...mcpToolCatalog(ch, 'common').map((t) => t.description)];
      for (const n of names) {
        texts.push(JSON.stringify(guides.resultGuide(n) ?? ''));
        for (const code of ['INVALID_STATE', 'FORBIDDEN', 'NOT_FOUND', 'SCOPE_REQUIRED', 'VERSION_CONFLICT']) texts.push(guides.errorGuide(n, code) ?? '');
      }
      for (const text of texts) for (const [w] of text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) if (all.has(w)) expect(names.has(w), `${ch}: ${w}`).toBe(true);
    }
  });
});

describe('ChatGPT 연결(MCP_TOOLSET=unified) — PlayMCP 와 같은 도구·권한·결과', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let admin: Client, owner: Client, staff: Client, supplier: Client, coop: Client, consumer: Client;
  let storeId: string, supplierId: string, coopId: string, otherStoreId: string;
  const tokens: Record<string, string> = {};

  async function rpc(token: string | null, method: string, params: object = {}) {
    const res = await t.app.inject({
      method: 'POST', url: '/mcp',
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      payload: { jsonrpc: '2.0', id: 1, method, params },
    });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  }
  async function call(who: string, name: string, args: object = {}) {
    const r = await rpc(tokens[who]!, 'tools/call', { name, arguments: args });
    expect(r.status).toBe(200);
    const out = r.body.result as { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, any> };
    // 글은 사람이 읽는 마크다운(원시 JSON 아님), 같은 값은 structuredContent 로
    expect(out.content[0]!.text.startsWith('{')).toBe(false);
    expect(out.content[0]!.text.length).toBeLessThan(24000);
    return { ok: !out.isError, data: out.structuredContent ?? {}, text: out.content[0]!.text, code: out.structuredContent?.error?.code as string | undefined };
  }

  beforeAll(async () => {
    t = await createTestApp({ env: { MCP_TOOLSET: 'unified' } });
    admin = await signUp(t, 'cm-admin');
    await makeAdmin(t, admin);
    owner = await signUp(t, 'cm-owner');
    staff = await signUp(t, 'cm-staff');
    supplier = await signUp(t, 'cm-supplier');
    coop = await signUp(t, 'cm-coop');
    consumer = await signUp(t, 'cm-consumer');
    const other = await signUp(t, 'cm-other');
    storeId = await activeOrg(admin, owner, 'store', '공통 시험 매장');
    otherStoreId = await activeOrg(admin, other, 'store', '다른 시험 매장');
    supplierId = await activeOrg(admin, supplier, 'supplier', '공통 시험 공급자');
    coopId = await activeOrg(admin, coop, 'cooperative', '공통 시험 조합');
    const inv = await owner.request('POST', '/api/org/invitations', { org: storeId, body: { email: staff.email, role: 'staff' } });
    const acc = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org: storeId });
    expect((await owner.request('POST', '/api/org/site', { org: storeId, body: { slug: 'common-mcp-store', title: '공통 시험 매장 홈페이지', enabled: true } })).status).toBe(200);
    for (const [k, u] of Object.entries({ owner, staff, supplier, coop, consumer })) tokens[k] = (await mcpClient(t, CHATGPT).connect(u, SCOPE)).accessToken;
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('도구 목록은 공통 17개 + PC 3개(공통 20개)다', async () => {
    const list = await rpc(tokens.owner!, 'tools/list');
    expect(list.body.result.tools.map((x: { name: string }) => x.name).sort()).toEqual([...COMMON_17, ...PC_3].sort());
  });

  it('역할별 workspace: 역할에 맞는 도구만 알려 주고, 사업체 없는 회원에게는 참여 안내를 준다', async () => {
    const toolsOf = async (who: string, orgId: string) => ((await call(who, 'workspace')).data.memberships as { orgId: string; tools: string[] }[]).find((m) => m.orgId === orgId)!.tools;
    const ownerTools = await toolsOf('owner', storeId);
    expect(ownerTools).toEqual(expect.arrayContaining(['save_content_draft', 'reply_customer_message', 'create_order_draft', 'prepare_trade_document']));
    const staffTools = await toolsOf('staff', storeId);
    expect(staffTools).not.toContain('save_content_draft');
    expect(staffTools).toContain('get_today_tasks');
    expect(await toolsOf('supplier', supplierId)).toEqual(expect.arrayContaining(['save_content_draft', 'get_today_tasks']));
    expect(await toolsOf('coop', coopId)).toContain('get_today_tasks');
    for (const tools of [ownerTools, staffTools]) for (const n of tools) expect([...COMMON_17, ...PC_3]).toContain(n);
    // PC 도구는 매장 PC 권한(pc.use)이 있는 역할에만
    expect(ownerTools).toEqual(expect.arrayContaining(PC_3));

    const none = await call('consumer', 'workspace');
    expect(none.data.memberships).toEqual([]);
    expect(none.data.nextAction).toContain('/my/services#apply');
  });

  it('시나리오 1: 공급자·경영자는 콘텐츠 초안을 만들고, 직원·일반 회원은 거절된다', async () => {
    const draft = (orgId: string) => ({ orgId, requestId: randomUUID(), title: '새 상품 소개', body: '<p>새로 들어온 상품입니다.</p>' });
    const byOwner = await call('owner', 'save_content_draft', draft(storeId));
    expect(byOwner.ok && byOwner.data.status).toBe('draft');
    expect(byOwner.data.screenUrl).toContain(storeId);
    const bySupplier = await call('supplier', 'save_content_draft', draft(supplierId));
    expect(bySupplier.ok && bySupplier.data.screenUrl).toContain('supplier-contents');
    expect((await call('staff', 'save_content_draft', draft(storeId))).ok).toBe(false);
    // 소속 없는 회원이 남의 사업체로 쓰려 하면 거절
    expect((await call('consumer', 'save_content_draft', draft(storeId))).ok).toBe(false);
    // 같은 requestId 재전송은 같은 결과(새로 만들지 않음)
    const same = { ...draft(storeId) };
    const first = await call('owner', 'save_content_draft', same);
    const again = await call('owner', 'save_content_draft', same);
    expect(again.data.id).toBe(first.data.id);
  });

  it('시나리오 2: 사진에서 읽은 거래명세서로 초안을 만들고, 상품 검색은 없으면 빈 결과, 틀린 입력은 입력 오류', async () => {
    const document = {
      sellerName: '공통 유통', issuedOn: '2026-12-01',
      rows: [{ id: 'r1', productName: '보리차 티백', quantity: '2', unit: '박스', unitPrice: '5000', amount: '10000' }],
      statedLineTotal: null, unresolved: ['statedLineTotal'],
    };
    const made = await call('owner', 'prepare_trade_document', { orgId: storeId, requestId: randomUUID(), document });
    expect(made.ok && made.data).toMatchObject({ state: 'draft', version: 1 });
    expect(made.text).toContain('draft');
    expect((await call('staff', 'prepare_trade_document', { orgId: storeId, requestId: randomUUID(), document })).ok).toBe(false);
    const empty = await call('owner', 'search_products', { orgId: storeId, query: '없는상품이름zzz' });
    expect(empty.ok).toBe(true);
    const bad = await call('owner', 'search_products', { orgId: 'not-a-uuid' });
    expect(bad.code).toBe('INVALID_TOOL_INPUT');
  });

  it('시나리오 3·4·5·6: 소비자가 매장·상품을 찾고 문의하면, 경영자가 알림과 문의를 보고 답한다', async () => {
    const stores = await call('consumer', 'find_stores', { query: '공통 시험' });
    expect(stores.data.stores).toContainEqual(expect.objectContaining({ slug: 'common-mcp-store' }));
    expect(stores.text).toContain('[공통 시험 매장 홈페이지](');
    const products = await call('consumer', 'search_public_products', { slug: 'common-mcp-store', query: '보리차' });
    expect(products.ok && products.data.products).toEqual([]);
    const sent = await call('consumer', 'send_store_message', { storeSlug: 'common-mcp-store', body: '보리차 티백 재고 있나요? 가져다 주실 수 있나요?' });
    expect(sent.ok).toBe(true);

    const today = await call('owner', 'get_today_tasks', { orgId: storeId });
    expect(today.data.notifications.items).toContainEqual(expect.objectContaining({ kind: 'message.received' }));
    const open = await call('owner', 'list_customer_messages', { orgId: storeId, open: true });
    const msg = (open.data.items as { id: string; body: string }[]).find((x) => x.body.startsWith('보리차 티백'))!;
    expect(JSON.stringify(open.data)).not.toContain(consumer.email);
    expect((await call('owner', 'reply_customer_message', { orgId: storeId, messageId: msg.id, reply: '네, 내일 준비해 둘게요.' })).ok).toBe(true);
    const mine = await call('consumer', 'list_my_store_messages');
    expect(mine.data.items).toContainEqual(expect.objectContaining({ reply: '네, 내일 준비해 둘게요.' }));
    // 직원은 문의를 보지만 답은 역할에 따른다(권한 표 그대로)
    const staffTools = ((await call('staff', 'workspace')).data.memberships as { tools: string[] }[])[0]!.tools;
    expect((await call('staff', 'list_customer_messages', { orgId: storeId })).ok).toBe(staffTools.includes('list_customer_messages'));
  });

  it('구비 요청·이어 쓰기·여러 번 답하기·종류 거르기(R4·R5)', async () => {
    const req = await call('consumer', 'send_store_message', { storeSlug: 'common-mcp-store', kind: 'stock_request', productName: '현미 녹차', body: '현미 녹차도 들여 주실 수 있나요?' });
    expect(req.ok && req.data).toMatchObject({ kind: 'stock_request' });
    // 구비 요청인데 상품명이 없으면 입력 오류
    expect((await call('consumer', 'send_store_message', { storeSlug: 'common-mcp-store', kind: 'stock_request', body: '들여 주세요' })).ok).toBe(false);
    const only = await call('owner', 'list_customer_messages', { orgId: storeId, kind: 'stock_request' });
    const items = only.data.items as { id: string; kind: string }[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((x) => x.kind === 'stock_request')).toBe(true);
    const id = items[0]!.id;
    expect((await call('owner', 'reply_customer_message', { orgId: storeId, messageId: id, reply: '다음 주에 들어옵니다.' })).ok).toBe(true);
    expect((await call('owner', 'reply_customer_message', { orgId: storeId, messageId: id, reply: '입고되면 알려 드릴게요.' })).ok).toBe(true);
    // 내 문의에 이어 쓰기(threadId). 남의 문의에는 쓸 수 없다
    expect((await call('consumer', 'send_store_message', { threadId: id, body: '감사합니다. 두 개 부탁드려요.' })).ok).toBe(true);
    expect((await call('owner', 'send_store_message', { threadId: id, body: '남의 문의' })).ok).toBe(false);
    const mine = await call('consumer', 'list_my_store_messages');
    const thread = (mine.data.items as { id: string; entries: { author: string }[] }[]).find((x) => x.id === id)!;
    expect(thread.entries.map((e) => e.author)).toEqual(['customer', 'store', 'store', 'customer']);
  });

  it('일반 회원(사업체 없음)도 포럼 글 초안을 같은 도구로 쓴다(R9). orgId·forumSlug 둘 다 없으면 입력 오류', async () => {
    const asked = await consumer.request('POST', '/api/community/forum-requests', { body: { name: '공통 시험 모임', slug: 'common-mcp-forum', kind: 'open', description: '시험' } });
    expect((await admin.request('POST', `/api/admin/community/forum-requests/${asked.body.id}/approve`, { body: {} })).status).toBe(200);
    const ws = await call('consumer', 'workspace');
    expect(ws.data.forums).toContainEqual(expect.objectContaining({ slug: 'common-mcp-forum' }));
    const draft = await call('consumer', 'save_content_draft', { forumSlug: 'common-mcp-forum', requestId: randomUUID(), title: '이번 주 모임 안내', body: '토요일 오후에 모입니다.' });
    expect(draft.ok && draft.data).toMatchObject({ status: 'draft', forum: { slug: 'common-mcp-forum' } });
    expect(draft.data.screenUrl).toContain('common-mcp-forum');
    const edited = await call('consumer', 'save_content_draft', { forumSlug: 'common-mcp-forum', requestId: randomUUID(), contentId: draft.data.id, expectedVersion: draft.data.version, title: '이번 주 모임 안내(수정)', body: '토요일 오후 3시.' });
    expect(edited.ok && edited.data.version).toBe(draft.data.version + 1);
    const none = await call('consumer', 'save_content_draft', { requestId: randomUUID(), title: '대상 없음', body: '본문' });
    expect(none.code).toBe('INVALID_TOOL_INPUT');
  });

  it('시나리오 7: 권한 없는 일은 거절한다(다른 매장·다른 종류 사업체·소비자의 매장 도구)', async () => {
    expect((await call('owner', 'list_listings', { orgId: otherStoreId })).ok).toBe(false);
    expect((await call('consumer', 'list_customer_messages', { orgId: storeId })).ok).toBe(false);
    expect((await call('supplier', 'list_customer_messages', { orgId: storeId })).ok).toBe(false);
    expect((await call('coop', 'create_order_draft', { orgId: storeId, requestId: randomUUID(), items: [{ productId: randomUUID(), quantity: 1 }] })).ok).toBe(false);
    // 로그인 없이는 도구 목록도 볼 수 없다(/mcp 는 처음부터 OAuth)
    expect((await rpc(null, 'tools/list')).status).toBe(401);
  });
});
