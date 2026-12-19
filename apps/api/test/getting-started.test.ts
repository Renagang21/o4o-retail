import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { GettingStarted, StartOrg } from '@o4o-retail/shared';
import { aiConnectionUsage, oauthClient, oauthConsent, oauthRefreshToken, organizations, pcDevices, platformAdmins } from '../src/db/schema/index.js';
import { firstTaskDefs } from '@o4o-retail/shared';
import { mcpToolCatalog } from '../src/mcp.js';
import { firstTasksFor } from '../src/modules/getting-started.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * 처음 시작하기(WO-O4O-RETAIL-USER-ONBOARDING-AND-CONNECTION-V1)
 *  - 상태는 실제 자료로 판단한다(읽었다고 완료되지 않는다). PC 는 등록이 아니라 통신 기록으로 판단한다.
 *  - 나중에·해당 없음·접기는 회원별·사업체별로 서버에 저장한다. 다른 회원·다른 사업체에 영향이 없다.
 *  - 사업체 안내·첫 업무는 그 사업체의 내 역할로 할 수 있는 것만 보인다. 소속이 아닌 사업체는 막는다.
 *  - PC 프로그램 매뉴얼: 선택 등록, 민감정보 거절, 사업체 격리, 쓴 사람·경영자만 고치기.
 *  - 운영자 연결 현황은 건수만(개인정보 없음), 관리자만.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp({ env: { CHATGPT_APP_URL: 'https://chatgpt.com/apps/o4o-retail-test' } });
  admin = await signUp(t, 'gs-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t?.app.close();
});

const gs = async (c: Client) => (await c.request('GET', '/api/me/getting-started')).body as GettingStarted;
const orgOf = (g: GettingStarted, id: string) => g.orgs.find((o) => o.orgId === id)!;
const itemOf = (o: StartOrg | GettingStarted['personal'], key: string) => ('items' in o ? o.items : o).find((i) => i.key === key);

async function member(owner: Client, org: string, label: string, role: 'manager' | 'staff') {
  const c = await signUp(t, label);
  const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: c.email, role } });
  const acc = await c.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
  return Object.assign(c, { membershipId: acc.body.membershipId as string });
}

async function device(org: string, userId: string, lastSeenAt: Date | null) {
  const [d] = await t.db
    .insert(pcDevices)
    .values({ orgId: org, userId, name: '카운터 PC', platform: 'win32', agentVersion: '1.0.0', credentialHash: `h-${Math.random()}`, lastSeenAt })
    .returning({ id: pcDevices.id });
  return d!.id;
}

describe('처음 시작하기', () => {
  it('일반 회원: 사업 참여·외부 AI 연결 안내, 나중에·해당 없음은 저장되고 되돌릴 수 있다', async () => {
    const u = await signUp(t, 'gs-member');
    let g = await gs(u);
    expect(g.orgs).toEqual([]);
    expect(itemOf(g.personal, 'join')).toMatchObject({ state: 'todo', optional: true, marks: ['later', 'na'] });
    expect(itemOf(g.personal, 'ai')).toMatchObject({ state: 'todo', href: '/my/ai' });
    // 카카오 연동 설정이 없으면 쓸 수 없는 연결이므로 안내하지 않는다
    expect(itemOf(g.personal, 'kakao')).toBeUndefined();

    g = (await u.request('POST', '/api/me/getting-started/marks', { body: { scope: 'me', key: 'join', mark: 'na' } })).body;
    expect(itemOf(g.personal, 'join')!.state).toBe('na');
    g = (await u.request('POST', '/api/me/getting-started/marks', { body: { scope: 'me', key: 'ai', mark: 'later' } })).body;
    expect(itemOf(g.personal, 'ai')!.state).toBe('later');
    expect(g.personalComplete).toBe(true);
    // 되돌리기
    g = (await u.request('POST', '/api/me/getting-started/marks', { body: { scope: 'me', key: 'ai', mark: null } })).body;
    expect(itemOf(g.personal, 'ai')!.state).toBe('todo');
    // 다른 회원에게는 영향 없음
    const v = await signUp(t, 'gs-member2');
    expect(itemOf((await gs(v)).personal, 'join')!.state).toBe('todo');
    // 잘못된 표시: 항목에 접기, 묶음에 나중에, 이상한 키
    expect((await u.request('POST', '/api/me/getting-started/marks', { body: { scope: 'me', key: 'ai', mark: 'hidden' } })).status).toBe(400);
    expect((await u.request('POST', '/api/me/getting-started/marks', { body: { scope: 'me', key: '*', mark: 'later' } })).status).toBe(400);
    expect((await u.request('POST', '/api/me/getting-started/marks', { body: { scope: 'me', key: 'DROP TABLE', mark: 'later' } })).status).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: '/api/me/getting-started' })).statusCode).toBe(401);
  });

  it('사업체가 없는 회원에게는 ChatGPT 로 할 업무가 없다고 알린다', async () => {
    const c = await signUp(t, 'gs-noorg');
    expect(itemOf((await gs(c)).personal, 'ai')!.detail).toContain('참여 사업체가 없으면');
  });

  it('외부 AI: 연결 동의가 있으면 완료(이용 상태는 따로), 막힌 연결만 있으면 재점검', async () => {
    const u = await signUp(t, 'gs-ai');
    const clientId = `gs-client-${Date.now()}`;
    await t.db.insert(oauthClient).values({ id: clientId, clientId, redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'], name: 'ChatGPT', createdAt: new Date() });
    await t.db.insert(oauthConsent).values({ id: `c-${clientId}`, clientId, userId: u.userId, scopes: ['openid', 'retail:read'], createdAt: new Date() });
    let ai = itemOf((await gs(u)).personal, 'ai')!;
    expect(ai.state).toBe('done');
    expect(ai.detail).toContain('실제 이용 미확인');
    // 완료는 '나중에' 표시보다 앞선다
    await u.request('POST', '/api/me/getting-started/marks', { body: { scope: 'me', key: 'ai', mark: 'later' } });
    expect(itemOf((await gs(u)).personal, 'ai')!.state).toBe('done');
    // 마지막 이용 기록: 정상 → 오류(연결은 그대로 완료) — 연결 상태와 이용 기록을 따로 본다
    await t.db.insert(aiConnectionUsage).values({ userId: u.userId, clientId, lastCallAt: new Date(), lastCallOk: true, lastSuccessAt: new Date() });
    expect(itemOf((await gs(u)).personal, 'ai')!.detail).toContain('최근 정상 이용');
    await t.db.update(aiConnectionUsage).set({ lastCallAt: new Date(), lastCallOk: false, lastErrorCode: 'FORBIDDEN', lastErrorKind: 'access', lastSuccessAt: null }).where(eq(aiConnectionUsage.clientId, clientId));
    ai = itemOf((await gs(u)).personal, 'ai')!;
    expect(ai).toMatchObject({ state: 'done' });
    expect(ai.detail).toContain('최근 이용 오류');
    // 입력 문제(request)는 연결 오류로 알리지 않는다
    await t.db.update(aiConnectionUsage).set({ lastErrorKind: 'request', lastErrorCode: 'INVALID_TOOL_INPUT' }).where(eq(aiConnectionUsage.clientId, clientId));
    expect(itemOf((await gs(u)).personal, 'ai')!.detail).not.toContain('오류');
    // 토큰 만료·해제는 지금 상태로 재점검
    const tok = { clientId, userId: u.userId, scopes: ['retail:read'], createdAt: new Date() };
    await t.db.insert(oauthRefreshToken).values({ ...tok, id: `rt-${clientId}`, token: `t-${clientId}`, expiresAt: new Date(Date.now() - 1000) });
    expect(itemOf((await gs(u)).personal, 'ai')!.state).toBe('recheck');
    await t.db.update(oauthRefreshToken).set({ expiresAt: new Date(Date.now() + 86_400_000), revoked: new Date() }).where(eq(oauthRefreshToken.clientId, clientId));
    expect(itemOf((await gs(u)).personal, 'ai')!).toMatchObject({ state: 'recheck' });
    await t.db.update(oauthRefreshToken).set({ revoked: null }).where(eq(oauthRefreshToken.clientId, clientId));
    expect(itemOf((await gs(u)).personal, 'ai')!.state).toBe('done');
    await t.db.update(oauthClient).set({ disabled: true }).where(eq(oauthClient.clientId, clientId));
    ai = itemOf((await gs(u)).personal, 'ai')!;
    expect(ai.state).toBe('recheck');
    expect(ai.detail).toContain('지금 쓸 수 없습니다');
  });

  it('매장: 실제 자료로 판단, PC 는 통신 기록으로(등록만 = 진행 중, 7일 넘음 = 재점검), 역할별 항목·첫 업무', async () => {
    const owner = await signUp(t, 'gs-owner');
    const store = await activeOrg(admin, owner, 'store', '시작 시험 매장');
    const staff = await member(owner, store, 'gs-staff', 'staff');

    let o = orgOf(await gs(owner), store);
    expect(o).toMatchObject({ kind: 'store', role: 'owner', hidden: false });
    expect(itemOf(o, 'profile')!.state).toBe('todo');
    expect(itemOf(o, 'billing')).toBeTruthy();
    expect(itemOf(o, 'pc')!.state).toBe('todo');
    // 처음 이용 환경 설정은 PC·ChatGPT·카카오톡뿐: 업무 프로그램 매뉴얼은 안내 항목이 아니다(매뉴얼 기능은 매장 PC 화면에 그대로)
    expect(itemOf(o, 'manual')).toBeUndefined();
    expect(o.firstTasks.map((x) => x.key)).toEqual(['today', 'search', 'order-draft', 'guide', 'qr-tv', 'pc']);
    expect(o.firstTasks.find((x) => x.key === 'pc')!.how).toBe('web');

    // 직원: 경영자 일(사업체 정보·구독·QR 관리·콘텐츠 작성)은 보이지 않는다
    const so = orgOf(await gs(staff), store);
    expect(so.role).toBe('staff');
    expect(itemOf(so, 'profile')).toBeUndefined();
    expect(itemOf(so, 'billing')).toBeUndefined();
    expect(so.firstTasks.map((x) => x.key)).toEqual(['today', 'search', 'order-draft', 'pc']);
    // 직원은 발주를 보내지 못하므로 '첫 발주 보내기'를 안내하지 않는다(초안은 첫 업무에 있다). 필수 항목이 없다
    expect(itemOf(so, 'order')).toBeUndefined();
    expect(so.items.every((i) => i.optional)).toBe(true);
    // 끝난 선택 항목(구성원 초대)에는 나중에·해당 없음을 고를 수 없다
    expect(itemOf(o, 'members')).toBeTruthy();
    expect(itemOf(orgOf(await gs(owner), store), 'members')).toMatchObject({ state: 'done', marks: [] });

    // 사업체 정보를 실제로 적어야 완료된다
    await t.db.update(organizations).set({ bizNo: '1234567890', phone: '0200000000', address: '서울 시험로 1' }).where(eq(organizations.id, store));
    expect(itemOf(orgOf(await gs(owner), store), 'profile')!.state).toBe('done');

    // PC: 등록만 → 진행 중, 통신 → 완료, 오래됨 → 재점검(접어도 알린다)
    const d = await device(store, owner.userId, null);
    o = orgOf(await gs(owner), store);
    expect(itemOf(o, 'pc')).toMatchObject({ state: 'doing', marks: [] });
    // 사업체 홈 옛 단계(/api/org/onboarding)도 등록만으로는 끝나지 않는다
    expect((await owner.request('GET', '/api/org/onboarding', { org: store })).body.steps.find((s: { key: string }) => s.key === 'pc').done).toBe(false);
    await t.db.update(pcDevices).set({ lastSeenAt: new Date() }).where(eq(pcDevices.id, d));
    expect(itemOf(orgOf(await gs(owner), store), 'pc')!.state).toBe('done');
    expect((await owner.request('GET', '/api/org/onboarding', { org: store })).body.steps.find((s: { key: string }) => s.key === 'pc').done).toBe(true);
    await t.db.update(pcDevices).set({ lastSeenAt: new Date(Date.now() - 8 * 24 * 3600 * 1000) }).where(eq(pcDevices.id, d));
    o = orgOf(await gs(owner), store);
    expect(itemOf(o, 'pc')!.state).toBe('recheck');
    expect(o.recheck).toBe(1);
    expect(o.complete).toBe(false);
    // 직원은 경영자 PC 를 자기 안내로 보지 않는다(내 PC 기준)
    expect(itemOf(orgOf(await gs(staff), store), 'pc')!.state).toBe('todo');

    // 사업체 홈 카드: 같은 판단, 접기는 그 사업체·그 회원에게만
    const card = (await owner.request('GET', '/api/org/getting-started', { org: store })).body as StartOrg;
    expect(card.orgId).toBe(store);
    expect(itemOf(card, 'pc')!.state).toBe('recheck');
    await owner.request('POST', '/api/me/getting-started/marks', { body: { scope: store, key: '*', mark: 'hidden' } });
    expect((await owner.request('GET', '/api/org/getting-started', { org: store })).body).toMatchObject({ hidden: true, recheck: 1 });
    expect((await staff.request('GET', '/api/org/getting-started', { org: store })).body.hidden).toBe(false);
  });

  it('공급자·협업체: 종류별 첫 업무, 승인 대기 사업체는 안내 대신 대기 사유', async () => {
    const owner = await signUp(t, 'gs-sup');
    const sup = await activeOrg(admin, owner, 'supplier', '시작 시험 공급자');
    const coop = await activeOrg(admin, owner, 'cooperative', '시작 시험 협업체');
    const pending = await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '승인 대기 매장' } });
    const g = await gs(owner);
    expect(orgOf(g, sup).firstTasks.map((x) => x.key)).toEqual(['product-register', 'offers', 'orders', 'proposal']);
    expect(orgOf(g, coop).firstTasks.map((x) => x.key)).toEqual(['members', 'notices', 'supply', 'joint']);
    // 지금 ChatGPT 묶음(legacy)에서는 공급자·협업체 첫 업무도 ChatGPT 에게 물을 수 있다(전환 전 안내 그대로)
    expect(orgOf(g, sup).firstTasks.every((x) => x.how === 'both' && x.ask)).toBe(true);
    if (pending.status === 200 || pending.status === 201) {
      expect(g.waiting.map((w) => w.reason)).toContain('운영자 승인 대기');
      expect(g.orgs.find((o) => o.orgId === pending.body.id)).toBeUndefined();
    }
    expect(itemOf(g.personal, 'join')!.state).toBe('done');
  });

  it('격리: 소속이 아닌 사업체에는 표시를 남길 수 없고 안내도 볼 수 없다', async () => {
    const a = await signUp(t, 'gs-iso-a');
    const b = await signUp(t, 'gs-iso-b');
    const storeA = await activeOrg(admin, a, 'store', '격리 매장 A');
    expect((await b.request('POST', '/api/me/getting-started/marks', { body: { scope: storeA, key: '*', mark: 'hidden' } })).status).toBe(403);
    expect((await b.request('GET', '/api/org/getting-started', { org: storeA })).status).toBe(403);
    expect((await gs(b)).orgs.find((o) => o.orgId === storeA)).toBeUndefined();
  });
});

describe('PC 프로그램 매뉴얼', () => {
  it('등록·목록·보기·고치기·지우기, 민감정보 거절, 처음 시작하기 완료 반영', async () => {
    const owner = await signUp(t, 'pm-owner');
    const store = await activeOrg(admin, owner, 'store', '매뉴얼 시험 매장');
    const staff = await member(owner, store, 'pm-staff', 'staff');
    const base = { programName: '포스', programVersion: '5.2', title: '하루 마감', body: '1. 마감 버튼\n2. 엑셀 내보내기', sourceNote: '제조사 누리집' };

    expect((await owner.request('GET', '/api/org/program-manuals', { org: store })).body).toEqual([]);
    // 민감정보
    for (const body of ['관리자 비밀번호: 1234abcd', '주민번호 900101-1234567', '카드 1234-5678-9012-3456', '-----BEGIN RSA PRIVATE KEY-----']) {
      const r = await staff.request('POST', '/api/org/program-manuals', { org: store, body: { ...base, body } });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('MANUAL_SENSITIVE');
    }
    // 빈 값
    expect((await staff.request('POST', '/api/org/program-manuals', { org: store, body: { ...base, programName: ' ' } })).status).toBe(400);

    const made = await staff.request('POST', '/api/org/program-manuals', { org: store, body: base });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ programName: '포스', title: '하루 마감', body: base.body, canEdit: true });
    const list = (await owner.request('GET', '/api/org/program-manuals', { org: store })).body;
    expect(list).toHaveLength(1);
    expect(list[0].body).toBeUndefined();
    expect(list[0].canEdit).toBe(true); // 경영자는 다른 사람 매뉴얼도 고친다
    expect((await owner.request('GET', `/api/org/program-manuals/${made.body.id}`, { org: store })).body.body).toBe(base.body);

    // 다른 직원은 보기만
    const staff2 = await member(owner, store, 'pm-staff2', 'staff');
    expect((await staff2.request('GET', `/api/org/program-manuals/${made.body.id}`, { org: store })).body.canEdit).toBe(false);
    expect((await staff2.request('POST', `/api/org/program-manuals/${made.body.id}`, { org: store, body: { ...base, title: '남이 고침' } })).status).toBe(404);
    expect((await staff2.request('POST', `/api/org/program-manuals/${made.body.id}/archive`, { org: store })).status).toBe(404);

    // 고치기(쓴 사람)
    const upd = await staff.request('POST', `/api/org/program-manuals/${made.body.id}`, { org: store, body: { ...base, title: '하루 마감(개정)' } });
    expect(upd.body.title).toBe('하루 마감(개정)');
    // 고칠 때도 민감정보 거절
    expect((await staff.request('POST', `/api/org/program-manuals/${made.body.id}`, { org: store, body: { ...base, sourceNote: 'pw=secret99' } })).status).toBe(400);

    // 다른 사업체는 볼 수 없다
    const other = await signUp(t, 'pm-other');
    const otherStore = await activeOrg(admin, other, 'store', '남의 매장');
    expect((await other.request('GET', `/api/org/program-manuals/${made.body.id}`, { org: otherStore })).status).toBe(404);
    expect((await other.request('GET', '/api/org/program-manuals', { org: store })).status).toBe(403);
    expect((await other.request('GET', '/api/org/program-manuals', { org: otherStore })).body).toEqual([]);

    // 협업체는 PC 업무가 없어 쓸 수 없다
    const coop = await activeOrg(admin, owner, 'cooperative', '매뉴얼 없는 협업체');
    expect((await owner.request('GET', '/api/org/program-manuals', { org: coop })).status).toBe(403);

    // 지우기(경영자) → 목록에서 사라지고 다시 시작 전
    expect((await owner.request('POST', `/api/org/program-manuals/${made.body.id}/archive`, { org: store })).body).toEqual({ id: made.body.id, archived: true });
    expect((await owner.request('GET', '/api/org/program-manuals', { org: store })).body).toEqual([]);
  });
});

describe('PC 프로그램 매뉴얼: 사업체 자산 권한', () => {
  it('관리자는 남의 매뉴얼도 고치고, 매뉴얼이 없으면 건너뛰며, 퇴사한 직원은 바로 막히고 매뉴얼은 사업체에 남는다', async () => {
    const owner = await signUp(t, 'pm2-owner');
    const store = await activeOrg(admin, owner, 'store', '매뉴얼 권한 매장');
    const staff = await member(owner, store, 'pm2-staff', 'staff');
    const manager = await member(owner, store, 'pm2-manager', 'manager');
    const base = { programName: '회계', programVersion: '', title: '월말 정리', body: '1. 월말 메뉴\n2. 마감', sourceNote: '' };

    const made = (await staff.request('POST', '/api/org/program-manuals', { org: store, body: base })).body;
    // 관리자(pc.manage)는 직원이 쓴 매뉴얼을 고칠 수 있다
    const byManager = await manager.request('POST', `/api/org/program-manuals/${made.id}`, { org: store, body: { ...base, title: '월말 정리(관리자 수정)' } });
    expect(byManager.status).toBe(200);
    expect(byManager.body.canEdit).toBe(true);

    // 직원 퇴사(구성원 해제): 목록·보기·고치기·등록 모두 바로 막힌다
    expect((await owner.request('POST', `/api/org/members/${staff.membershipId}/revoke`, { org: store })).status).toBe(200);
    expect((await staff.request('GET', '/api/org/program-manuals', { org: store })).status).toBe(403);
    expect((await staff.request('GET', `/api/org/program-manuals/${made.id}`, { org: store })).status).toBe(403);
    expect((await staff.request('POST', `/api/org/program-manuals/${made.id}`, { org: store, body: base })).status).toBe(403);
    expect((await staff.request('POST', '/api/org/program-manuals', { org: store, body: base })).status).toBe(403);
    expect((await gs(staff)).orgs.find((o) => o.orgId === store)).toBeUndefined();
    // 사업체 자산: 쓴 사람이 나가도 남고, 경영자가 관리한다
    const left = (await owner.request('GET', '/api/org/program-manuals', { org: store })).body;
    expect(left.map((x: { id: string }) => x.id)).toEqual([made.id]);
    expect(left[0].canEdit).toBe(true);
    expect((await owner.request('POST', `/api/org/program-manuals/${made.id}/archive`, { org: store })).status).toBe(200);
  });
});

describe('ChatGPT 안내 설정·운영자 연결 현황', () => {
  it('공개 설정은 로그인 없이 앱 주소·MCP 주소·지금 ChatGPT 도구 이름만', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/public/ai-connect' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ chatgptAppUrl: 'https://chatgpt.com/apps/o4o-retail-test', playmcpAppUrl: null, mcpUrl: expect.stringMatching(/\/mcp$/), chatgptTools: expect.any(Array) });
    // 지금 운영(legacy)은 55개
    expect(r.json().chatgptTools).toEqual(mcpToolCatalog('chatgpt', 'legacy').map((x) => x.name));
  });

  it('MCP_TOOLSET=unified 이면 공통 20개, 공급자 첫 업무는 웹 업무로', async () => {
    const t2 = await createTestApp({ env: { MCP_TOOLSET: 'unified' } });
    try {
      expect((await t2.app.inject({ method: 'GET', url: '/api/public/ai-connect' })).json().chatgptTools).toEqual(mcpToolCatalog('chatgpt', 'unified').map((x) => x.name));
      const a = await signUp(t2, 'gs-c-admin');
      await makeAdmin(t2, a);
      const owner = await signUp(t2, 'gs-c-sup');
      const sup = await activeOrg(a, owner, 'supplier', '전환 시험 공급자');
      const tasks = ((await owner.request('GET', '/api/me/getting-started')).body as GettingStarted).orgs.find((o) => o.orgId === sup)!.firstTasks;
      expect(tasks.length).toBeGreaterThan(0);
      expect(tasks.every((x) => x.how === 'web' && x.ask === null)).toBe(true);
    } finally {
      await t2.app.close();
    }
  });

  it('공개 전(설정 없음)이면 앱 주소가 없다', async () => {
    const t2 = await createTestApp();
    try {
      const config = (await t2.app.inject({ method: 'GET', url: '/api/public/ai-connect' })).json();
      expect(config.chatgptAppUrl).toBeNull();
      expect(config.playmcpAppUrl).toBeNull();
    } finally {
      await t2.app.close();
    }
  });

  it('PlayMCP 공개 주소는 서비스 설정을 사용한다', async () => {
    const rt = await createTestApp({ env: { APP_SERVICE: 'retailtok', PLAYMCP_APP_URL: 'https://playmcp.kakao.com/mcp/example' } });
    try {
      const config = (await rt.app.inject({ method: 'GET', url: '/api/public/ai-connect' })).json();
      expect(config.playmcpAppUrl).toBe('https://playmcp.kakao.com/mcp/example');
      expect(config.chatgptAppUrl).toBeNull();
    } finally {
      await rt.app.close();
    }
  });

  it('관리자만, 건수만 보인다(이메일·토큰·PC 폴더 없음)', async () => {
    const owner = await signUp(t, 'cx-owner');
    const store = await activeOrg(admin, owner, 'store', '현황 시험 매장');
    await device(store, owner.userId, null);
    const r = await admin.request('GET', '/api/admin/connections');
    expect(r.status).toBe(200);
    expect(r.body.pc.neverSeen).toBeGreaterThanOrEqual(1);
    expect(typeof r.body.start.noOrg).toBe('number');
    const text = JSON.stringify(r.body);
    expect(text).not.toContain('@');
    expect(text).not.toContain(owner.userId);
    expect(text).not.toContain('카운터');
    expect((await owner.request('GET', '/api/admin/connections')).status).toBe(403);
    const op = await signUp(t, 'cx-op');
    await t.db.insert(platformAdmins).values({ userId: op.userId, role: 'operator', duties: ['members'] });
    expect((await op.request('GET', '/api/admin/connections')).status).toBe(403);
  });
});

describe('첫 업무의 ChatGPT 안내는 지금 ChatGPT 도구 묶음을 따른다(공통 20개 전환 준비)', () => {
  const names = (toolset: 'legacy' | 'unified') => new Set(mcpToolCatalog('chatgpt', toolset).map((t) => t.name));
  const of = (kind: 'store' | 'supplier' | 'cooperative', toolset: 'legacy' | 'unified') =>
    firstTasksFor({ org: { kind } as never, role: 'owner' }, names(toolset));

  it('정의의 도구는 모두 실제 도구이고, how=both 인 것만 도구를 가진다', () => {
    const all = new Set(mcpToolCatalog('general', 'legacy').map((t) => t.name));
    for (const t of Object.values(firstTaskDefs).flat()) {
      if (t.how === 'both') expect(all.has(t.tool!), t.key).toBe(true);
      else expect(t.tool, t.key).toBeNull();
    }
  });

  it('legacy(지금 운영): 정의 그대로, PC 업무만 웹으로(지금 ChatGPT 에 PC 도구 없음)', () => {
    for (const kind of ['store', 'supplier', 'cooperative'] as const) {
      expect(of(kind, 'legacy').filter((t) => t.key !== 'pc').map((t) => [t.key, t.how, t.ask])).toEqual(firstTaskDefs[kind].filter((t) => t.key !== 'pc').map((t) => [t.key, t.how, t.ask]));
    }
    expect(of('store', 'legacy').find((t) => t.key === 'pc')).toMatchObject({ how: 'web', ask: null });
  });

  it('unified(전환 뒤): 매장 5개(PC 포함)는 ChatGPT 에, 공급자·협업체는 웹 업무로', () => {
    expect(of('store', 'unified').filter((t) => t.how === 'both').map((t) => t.key)).toEqual(['today', 'search', 'order-draft', 'guide', 'pc']);
    for (const kind of ['supplier', 'cooperative'] as const) {
      expect(of(kind, 'unified').every((t) => t.how === 'web' && t.ask === null), kind).toBe(true);
    }
  });
});

describe('ChatGPT 연결 안내 화면 예시의 도구 이름', () => {
  it('AiConnections.tsx 예시의 tool 은 모두 실제 도구 이름', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../web/src/pages/AiConnections.tsx', import.meta.url), 'utf8');
    const used = [...src.matchAll(/tool: '([a-z_]+)'/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(10);
    const all = new Set([...mcpToolCatalog('general', 'legacy'), ...mcpToolCatalog('chatgpt', 'unified')].map((t) => t.name));
    expect(used.filter((n) => !all.has(n))).toEqual([]);
    // 전환 뒤(공통 20개)에도 매장 예시가 남는다
    const common = new Set(mcpToolCatalog('chatgpt', 'unified').map((t) => t.name));
    expect(used.filter((n) => common.has(n)).length).toBeGreaterThanOrEqual(8);
  });
});
