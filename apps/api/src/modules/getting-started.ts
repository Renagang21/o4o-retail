import {
  firstTaskDefs,
  hasPermission,
  startMarkInput,
  type AiConnectConfig,
  type FirstTask,
  type GettingStarted,
  type StartItem,
  type StartMark,
  type StartOrg,
  type StartState,
} from '@o4o-retail/shared';
import { and, eq, gte, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client.js';
import { memberships, oauthClient, oauthConsent, onboardingMarks, operatorKakaoConnections, organizations, pcDevices, programManuals } from '../db/schema/index.js';
import { requireActor, requireAdminWork, requireOrg, resolveOrgScope, type Actor, type OrgScope, type RequestContext } from '../http/context.js';
import { badRequest } from '../http/errors.js';
import { kstText } from '../http/csv.js';
import { listAiConnections, summarizeAiConnections } from './ai-connections.js';
import { onboardingSteps } from './workspace.js';

/*
 * 처음 시작하기: 회원 한 사람의 개인 안내 + 참여 사업체별 안내 + 사업체별 첫 업무.
 * - 상태는 실제 자료로 매번 판단한다(사업체 정보·구독·취급상품·PC 통신·AI 연결 동의·카카오톡 알림 연결). 읽었다고 완료되지 않는다.
 * - 처음 이용 환경 설정은 PC 연결·ChatGPT 연결·카카오톡 알림 세 가지다. 업무 프로그램 설치·등록은 O4O 가 다루지 않는다.
 * - 회원이 고른 '나중에'·'해당 없음'·'접기'만 저장한다(onboarding_marks). 자동 판단이 완료·재점검이면 그것이 이긴다.
 * - 사업체 안내는 그 사업체에서 내 역할이 할 수 있는 일만 보인다(권한 표 그대로). 다른 사업체 자료는 읽지 않는다.
 * - ChatGPT 등 외부 AI 는 '연결 동의가 있는지'만 본다. 실제 업무 호출이 정상인지는 이 서버에 기록이 없어 판단하지 않는다
 *   (연결 상태 API 는 개발 1 범위, 화면이 별도로 묻는다).
 */

/** PC 가 이 기간 넘게 통신하지 않으면 재점검 필요 */
export const PC_STALE_MS = 7 * 24 * 60 * 60 * 1000;

const MARKABLE: StartState[] = ['todo', 'doing'];

type Marks = Map<string, StartMark>;
const markKey = (scope: string, key: string) => `${scope}|${key}`;

/** 자동 판단 상태에 회원 표시를 얹는다. 완료·재점검은 표시보다 앞선다 */
function applyMark(item: StartItem, marks: Marks, scope: string): StartItem {
  const m = marks.get(markKey(scope, item.key));
  if (!m || m === 'hidden' || !MARKABLE.includes(item.state) || !item.marks.includes(m)) return item;
  return { ...item, state: m };
}

const item = (s: Omit<StartItem, 'detail' | 'tab' | 'href' | 'marks'> & Partial<Pick<StartItem, 'detail' | 'tab' | 'href' | 'marks'>>): StartItem => ({
  detail: null,
  tab: null,
  href: null,
  marks: [],
  ...s,
});

/** 필수 항목이 모두 끝났는가(완료·해당 없음). 재점검이 있으면 끝나지 않았다 */
const isComplete = (items: StartItem[]) =>
  items.every((i) => i.state !== 'recheck') && items.filter((i) => !i.optional).every((i) => i.state === 'done' || i.state === 'na');

async function personalItems(db: Db, actor: Actor, rows: MembershipRow[], now: Date, kakaoAvailable: boolean): Promise<StartItem[]> {
  const live = rows.filter((r) => r.memberStatus !== 'revoked' && r.orgStatus !== 'closed');
  const working = live.filter((r) => r.memberStatus === 'active' && r.orgStatus === 'active');
  const waiting = live.filter((r) => r.memberStatus === 'pending_approval' || r.orgStatus === 'pending');
  const join = item({
    key: 'join',
    label: '사업 참여(매장·공급자·협업체)',
    hint: '사업 참여를 신청하거나 경영자의 초대를 받으면 업무 공간이 열립니다. 커뮤니티만 쓰면 하지 않아도 됩니다.',
    state: working.length ? 'done' : waiting.length ? 'doing' : 'todo',
    optional: true,
    detail: working.length ? `참여 사업체 ${working.length}곳` : waiting.length ? `승인 대기 ${waiting.length}곳` : null,
    href: '/my/services#apply',
    marks: working.length || waiting.length ? [] : ['later', 'na'],
  });

  // 외부 AI 연결: 연결(동의)·토큰은 지금 상태, 실제 이용은 마지막 호출 기록(ai-connections.ts, 일부 생략·최대 1분 늦음)
  const conns = await listAiConnections(db, actor.userId, now);
  const usable = conns.filter((c) => !c.clientDisabled && c.tokenState !== 'expired' && c.tokenState !== 'revoked');
  const used = usable.filter((c) => c.lastCallOk === true || c.lastSuccessAt);
  const failing = usable.filter((c) => c.lastCallOk === false && c.lastErrorKind !== 'request');
  const ai = item({
    key: 'ai',
    label: 'ChatGPT 등 외부 AI 연결',
    hint: '연결하면 AI 대화로 업무를 조회하고 초안을 만듭니다. 마무리(보내기·공개·확정)는 웹에서 합니다. 하지 않아도 O4O 를 모두 쓸 수 있습니다.',
    state: usable.length ? 'done' : conns.length ? 'recheck' : 'todo',
    optional: true,
    detail: usable.length
      ? `연결 ${usable.length}개 · ${
          failing.length
            ? '최근 이용 오류가 있습니다. AI 연결 화면에서 확인하세요.'
            : used.length
              ? '최근 정상 이용 기록이 있습니다.'
              : '아직 이용 기록이 없습니다(실제 이용 미확인). 자세한 상태는 AI 연결 화면에서 봅니다.'
        }`
      : conns.length
        ? '연결된 AI 를 지금 쓸 수 없습니다(연결 해제·토큰 만료·운영자 차단). AI 연결 화면에서 확인하고 다시 연결하세요.'
        : working.length
          ? null
          : '참여 사업체가 없으면 ChatGPT 로 할 수 있는 업무가 없습니다. 매장·공급자·협업체 승인을 받은 뒤 연결하세요.',
    href: '/my/ai',
    marks: ['later', 'na'],
  });
  const kakao = kakaoAvailable ? await kakaoItem(db, actor.userId) : null;
  const items = working.length || waiting.length ? [ai, join] : [join, ai];
  return kakao ? [...items.slice(0, 1), kakao, ...items.slice(1)] : items;
}

/** 카카오톡 알림(나에게 보내기) 연결. 카카오 로그인과 별개. Retail 카카오 연동 설정이 있을 때만 안내한다 */
async function kakaoItem(db: Db, userId: string): Promise<StartItem> {
  const [c] = await db.select({ cipher: operatorKakaoConnections.credentialCipher, problem: operatorKakaoConnections.problem }).from(operatorKakaoConnections).where(eq(operatorKakaoConnections.userId, userId));
  const connected = !!c?.cipher;
  const broken = !connected && c?.problem === 'reconnect_required';
  return item({
    key: 'kakao',
    label: '카카오톡 알림 연결',
    hint: 'O4O 새 알림을 내 카카오톡 ‘나와의 채팅’으로 받습니다(건수만, 내용은 O4O 에서 봅니다). 카카오 로그인과는 별개입니다. 하지 않아도 메일·화면 알림은 그대로 옵니다.',
    state: connected ? 'done' : broken ? 'recheck' : 'todo',
    optional: true,
    detail: broken ? '카카오톡 알림 연결이 끊겼습니다. 계정 설정에서 다시 연결하세요.' : null,
    href: '/my/settings#kakao',
    marks: connected || broken ? [] : ['later', 'na'],
  });
}

/** PC 연결 상태(등록 기록이 아니라 실제 통신으로). 경영자·관리자는 사업체 전체, 직원은 내 PC */
async function pcItem(db: Db, scope: OrgScope, base: Omit<StartItem, 'state' | 'detail'>, now: Date): Promise<StartItem> {
  const all = hasPermission(scope.org.kind, scope.role, 'pc.manage');
  const devices = await db
    .select({ lastSeenAt: pcDevices.lastSeenAt })
    .from(pcDevices)
    .where(and(eq(pcDevices.orgId, scope.org.id), eq(pcDevices.status, 'active'), all ? undefined : eq(pcDevices.userId, scope.actor.userId)));
  if (!devices.length) return { ...base, state: 'todo', detail: null };
  const seen = devices.map((d) => d.lastSeenAt).filter((d): d is Date => !!d);
  if (!seen.length) return { ...base, state: 'doing', detail: 'PC 를 등록했지만 연결 프로그램의 통신이 아직 없습니다. PC 에서 연결 프로그램을 실행하세요.', marks: [] };
  const last = new Date(Math.max(...seen.map((d) => d.getTime())));
  if (now.getTime() - last.getTime() > PC_STALE_MS) {
    return { ...base, state: 'recheck', detail: `마지막 통신 ${kstText(last)}. 7일 넘게 통신이 없습니다. PC 와 연결 프로그램을 확인하세요.`, marks: [] };
  }
  return { ...base, state: 'done', detail: `마지막 통신 ${kstText(last)}`, marks: [] };
}

async function orgItems(db: Db, scope: OrgScope, now: Date): Promise<{ items: StartItem[]; purposes: StartOrg['purposes'] }> {
  const { steps, purposes } = await onboardingSteps(db, scope);
  const out: StartItem[] = [];
  for (const s of steps) {
    const base = item({ key: s.key, label: s.label, hint: s.hint, state: s.done ? 'done' : 'todo', optional: s.optional, tab: s.tab, marks: s.optional && !s.done ? ['later', 'na'] : [] });
    out.push(s.key === 'pc' ? await pcItem(db, scope, base, now) : base);
  }
  return { items: out, purposes };
}

/**
 * chatgptTools: 지금 ChatGPT 연결에 있는 도구 이름(통로 app.ts 가 넘긴다). 그 도구가 없는 첫 업무는 웹 업무로 낸다.
 * 넘기지 않으면(시험 등) 정의 그대로.
 */
export function firstTasksFor(scope: Pick<OrgScope, 'org' | 'role'>, chatgptTools?: ReadonlySet<string>): FirstTask[] {
  return firstTaskDefs[scope.org.kind]
    .filter((t) => hasPermission(scope.org.kind, scope.role, t.perm))
    .map(({ perm: _perm, tool, ...t }) => (t.how === 'both' && chatgptTools && !(tool && chatgptTools.has(tool)) ? { ...t, how: 'web' as const, ask: null } : t));
}

type MembershipRow = { orgId: string; name: string; kind: 'store' | 'supplier' | 'cooperative'; orgStatus: string; role: 'owner' | 'manager' | 'staff'; memberStatus: string };

async function loadMarks(db: Db, userId: string, scope?: string): Promise<Marks> {
  const rows = await db
    .select()
    .from(onboardingMarks)
    .where(and(eq(onboardingMarks.userId, userId), scope ? eq(onboardingMarks.scope, scope) : undefined));
  return new Map(rows.map((m) => [markKey(m.scope, m.itemKey), m.mark as StartMark]));
}

/** 사업체 하나의 안내(사업체 홈 카드와 처음 시작하기 화면이 같이 쓴다) */
export async function orgEntry(db: Db, scope: OrgScope, marks: Marks, now: Date, chatgptTools?: ReadonlySet<string>): Promise<StartOrg> {
  const built = await orgItems(db, scope, now);
  const items = built.items.map((i) => applyMark(i, marks, scope.org.id));
  return {
    purposes: built.purposes,
    orgId: scope.org.id,
    name: scope.org.name,
    kind: scope.org.kind,
    role: scope.role,
    items,
    firstTasks: firstTasksFor(scope, chatgptTools),
    complete: isComplete(items),
    hidden: marks.get(markKey(scope.org.id, '*')) === 'hidden',
    recheck: items.filter((i) => i.state === 'recheck').length,
  };
}

export async function gettingStarted(db: Db, actor: Actor, now = new Date(), opts: { kakao?: boolean; chatgptTools?: ReadonlySet<string> } = {}): Promise<GettingStarted> {
  const rows = (await db
    .select({ orgId: organizations.id, name: organizations.name, kind: organizations.kind, orgStatus: organizations.status, role: memberships.role, memberStatus: memberships.status })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.userId, actor.userId), ne(memberships.status, 'revoked')))
    .orderBy(organizations.name)) as MembershipRow[];
  const marks = await loadMarks(db, actor.userId);

  const personal = (await personalItems(db, actor, rows, now, !!opts.kakao)).map((i) => applyMark(i, marks, 'me'));
  const orgs: StartOrg[] = [];
  const waiting: GettingStarted['waiting'] = [];
  for (const r of rows) {
    if (r.orgStatus === 'closed') continue;
    if (r.memberStatus !== 'active' || r.orgStatus !== 'active') {
      waiting.push({
        orgId: r.orgId,
        name: r.name,
        kind: r.kind,
        reason: r.memberStatus === 'pending_approval' ? '경영자 최종 승인 대기' : r.orgStatus === 'pending' ? '운영자 승인 대기' : '이용 정지',
      });
      continue;
    }
    // 사업체 범위는 화면 API 와 같은 검증을 거친다(소속·역할·상태)
    const scope = await resolveOrgScope(db, actor, r.orgId, 'org.read').catch(() => null);
    if (scope) orgs.push(await orgEntry(db, scope, marks, now, opts.chatgptTools));
  }
  return {
    personal,
    personalHidden: marks.get(markKey('me', '*')) === 'hidden',
    personalComplete: isComplete(personal) && personal.every((i) => i.state !== 'todo'),
    orgs,
    waiting,
  };
}

export function gettingStartedRoutes(app: FastifyInstance, ctx: RequestContext, opts: AiConnectConfig, extra: { kakao: boolean } = { kakao: false }) {
  const { db } = ctx;

  /** 로그인 전 화면도 쓰는 ChatGPT 연결 안내 설정(공개 정보만) */
  app.get('/api/public/ai-connect', async () => opts);
  const chatgptTools = new Set(opts.chatgptTools);
  const gsOpts = { kakao: extra.kakao, chatgptTools };

  app.get('/api/me/getting-started', async (request) => gettingStarted(db, await requireActor(ctx, request), ctx.now?.() ?? new Date(), gsOpts));

  /** 사업체 홈 카드: 이 사업체의 안내만(사업체 머리글로 고른 사업체) */
  app.get('/api/org/getting-started', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    return orgEntry(db, scope, await loadMarks(db, scope.actor.userId, scope.org.id), ctx.now?.() ?? new Date(), chatgptTools);
  });

  /** 나중에·해당 없음·접기 표시. 사업체 표시는 지금 소속인 사업체에만 남긴다 */
  app.post('/api/me/getting-started/marks', async (request) => {
    const actor = await requireActor(ctx, request);
    const input = startMarkInput.parse(request.body);
    if (input.scope !== 'me') await resolveOrgScope(db, actor, input.scope, 'org.read');
    if ((input.mark === 'hidden') !== (input.key === '*') && input.mark !== null) {
      throw badRequest('START_MARK_INVALID', '접기는 안내 묶음 전체에만, 나중에·해당 없음은 항목에만 씁니다.');
    }
    if (input.mark === null) {
      await db.delete(onboardingMarks).where(and(eq(onboardingMarks.userId, actor.userId), eq(onboardingMarks.scope, input.scope), eq(onboardingMarks.itemKey, input.key)));
    } else {
      await db
        .insert(onboardingMarks)
        .values({ userId: actor.userId, scope: input.scope, itemKey: input.key, mark: input.mark })
        .onConflictDoUpdate({ target: [onboardingMarks.userId, onboardingMarks.scope, onboardingMarks.itemKey], set: { mark: input.mark, updatedAt: new Date() } });
    }
    return gettingStarted(db, actor, ctx.now?.() ?? new Date(), gsOpts);
  });

  /**
   * 운영자: 사용자 연결 현황(건수만). 개인정보·토큰·PC 폴더·파일 이름은 보이지 않는다.
   * 처음 이용이 멈추는 곳(사업체 없음·승인 대기·PC 통신 없음)을 가늠하는 데 쓴다. 새 통계 체계는 만들지 않는다.
   */
  app.get('/api/admin/connections', async (request) => {
    await requireAdminWork(ctx, request, 'admin.system');
    const now = ctx.now?.() ?? new Date();
    const day = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const stale = new Date(now.getTime() - PC_STALE_MS);
    const n = sql<number>`count(*)::int`;
    const one = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
    const [aiUsers, aiConnections, aiBlocked, pcActive, pcNeverSeen, pcRecent, pcStale, manuals, orgsPending, membersPending, callStatus] = await Promise.all([
      one(db.select({ n: sql<number>`count(distinct ${oauthConsent.userId})::int` }).from(oauthConsent)),
      one(db.select({ n }).from(oauthConsent)),
      one(db.select({ n }).from(oauthConsent).innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId)).where(eq(oauthClient.disabled, true))),
      one(db.select({ n }).from(pcDevices).where(eq(pcDevices.status, 'active'))),
      one(db.select({ n }).from(pcDevices).where(and(eq(pcDevices.status, 'active'), isNull(pcDevices.lastSeenAt)))),
      one(db.select({ n }).from(pcDevices).where(and(eq(pcDevices.status, 'active'), gte(pcDevices.lastSeenAt, day)))),
      one(db.select({ n }).from(pcDevices).where(and(eq(pcDevices.status, 'active'), isNotNull(pcDevices.lastSeenAt), sql`${pcDevices.lastSeenAt} < ${stale}`))),
      one(db.select({ n }).from(programManuals).where(isNull(programManuals.archivedAt))),
      one(db.select({ n }).from(organizations).where(eq(organizations.status, 'pending'))),
      one(db.select({ n }).from(memberships).where(eq(memberships.status, 'pending_approval'))),
      // 연결 종류별·토큰 못 씀·최근 7일 호출 오류(시험·심사용 회원 제외, 작은 수 숨김. modules/ai-connections.ts)
      summarizeAiConnections(db, now),
    ]);
    // 가입했지만 참여 사업체가 없는 회원(일반 회원 포함, 탈퇴 제외)
    const noOrg = (
      await db.execute<{ n: number }>(sql`
        select count(*)::int as n from auth_user u
        where u.withdrawn_at is null and u.email_verified and not u.sandbox
          and not exists (select 1 from ${memberships} m where m.user_id = u.id and m.status <> 'revoked')
          and not exists (select 1 from platform_admins a where a.user_id = u.id)`)
    ).rows[0]?.n ?? 0;
    // 처음 시작하기에서 '나중에'·'해당 없음'으로 둔 항목(어디서 멈추는지)
    const marked = await db
      .select({ key: onboardingMarks.itemKey, mark: onboardingMarks.mark, n })
      .from(onboardingMarks)
      .where(inArray(onboardingMarks.mark, ['later', 'na']))
      .groupBy(onboardingMarks.itemKey, onboardingMarks.mark);
    return {
      checkedAt: now.toISOString(),
      ai: { users: aiUsers, connections: aiConnections, blocked: aiBlocked, callStatus },
      pc: { active: pcActive, neverSeen: pcNeverSeen, seen24h: pcRecent, stale7d: pcStale },
      manuals,
      start: { noOrg, orgsPending, membersPending, marked },
    };
  });
}
