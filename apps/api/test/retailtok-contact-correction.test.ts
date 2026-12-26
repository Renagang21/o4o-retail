import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { policyAcceptances, policyDocuments } from '../src/db/schema/index.js';
import { RETAILTOK_PRIVACY, RETAILTOK_PRIVACY_PC_EN, RETAILTOK_PRIVACY_PC_ITEM, RETAILTOK_TERMS } from '../src/legal/retailtok-policies.js';
import { AI_FILES_MAX, AI_ROWS_MAX } from '../src/mcp/tools/pc-common.js';
import { RETENTION_DAYS } from '../src/retention.js';
import { installRetailtokPolicies } from '../src/scripts/retailtok-policies.js';
import { addDays } from '../src/policy.js';
import { kstToday } from '../src/time.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * retailtok 고객센터 이메일 정정 후보(o4o-management #45 8054276033, 개발 2팀). 새 코드 없이 기존 관리자 '약관' 기능으로 2판을 게시한다.
 * - 바뀌는 곳: 이용약관 제22조 1곳, 개인정보처리방침 제15조·English Summary 2곳. 그 밖의 글자는 그대로.
 * - 처리방침 2판에는 공통 20개 전환 전 고지할 매장 PC 전달 범위(제8조 8항 신설·기존 8항은 9항, English Summary 한 문단)를 함께 넣는다(통합 확인 ④).
 * - 1판 원문·해시·게시 기록·회원 동의 기록은 그대로 남는다(게시한 판은 고칠 수 없음).
 * - 기존 정책: 일반 개정은 시행일 7일 전 공지, 재동의를 받지 않고 거절하지 않으면 동의로 본다.
 * 저장소에는 실제 주소를 적지 않는다(2026-12-10 대표자 결정). 여기서는 가상 주소로 시험한다. 실제 게시는 운영자가 관리자 화면에서 한다.
 */
const OLD = 'threelifezone3@nate.com';
const NEW = 'support@example.test';
const correct = (text: string) => text.split(OLD).join(NEW);
const changedLines = (a: string, b: string) => {
  // 관리자 화면 저장은 앞뒤 빈칸을 다듬는다(끝 줄바꿈). 본문 줄만 비교한다
  const [x, y] = [a.trim().split('\n'), b.trim().split('\n')];
  expect(y.length).toBe(x.length);
  return x.flatMap((line, i) => (line === y[i] ? [] : [{ before: line, after: y[i]! }]));
};
const PC_KO_AFTER = '7. 회원이 카카오 PlayMCP';
const PC_EN_AFTER = 'External AI integrations operate within';
const OLD_ITEM8 = '8. 회사가 직접 운영하는 업무 AI';
/** 처리방침 2판 후보: 이메일 정정 + 매장 PC 전달 범위 두 문단(관리자 화면에서 같은 자리에 붙여 넣는다) */
const privacyV2 = (v1: string) =>
  correct(v1)
    .split('\n')
    .flatMap((line) =>
      line.startsWith(PC_KO_AFTER) ? [line, RETAILTOK_PRIVACY_PC_ITEM] : line.startsWith(PC_EN_AFTER) ? [line, '', RETAILTOK_PRIVACY_PC_EN] : line.startsWith(OLD_ITEM8) ? [`9.${line.slice(2)}`] : [line],
    )
    .join('\n');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let member: Client;
const v1: Record<'terms' | 'privacy', { id: string; hash: string; content: string }> = {} as never;

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok' } });
  admin = await signUp(t, 'rt-contact-admin');
  await makeAdmin(t, admin);
  // 같은 시험 DB 를 여러 파일이 쓴다: 약관 표를 비우고 retailtok 1판으로 시작한다(legal.test 와 같은 방식, 끝에서 다시 비운다)
  await t.db.execute(sql`truncate policy_notices, policy_acceptances, policy_documents`);
  expect(await installRetailtokPolicies(t.db, admin.userId, kstToday(), true)).toEqual([
    { kind: 'terms', result: 'published', version: 1 },
    { kind: 'privacy', result: 'published', version: 1 },
  ]);
  for (const kind of ['terms', 'privacy'] as const) {
    const [doc] = await t.db.select().from(policyDocuments).where(and(eq(policyDocuments.kind, kind), eq(policyDocuments.audience, 'all'), eq(policyDocuments.version, 1)));
    v1[kind] = { id: doc!.id, hash: doc!.contentHash, content: doc!.content };
  }
  member = await signUp(t, 'rt-contact-member');
  // 동의를 받는 것은 이용약관이다(개인정보처리방침은 고지)
  const acc = await member.request('POST', '/api/me/policy-acceptances', { body: { documentIds: [v1.terms.id], ageConfirmed: true } });
  expect(acc.status, JSON.stringify(acc.body)).toBe(200);
}, 60_000);

afterAll(async () => {
  if (t) await t.db.execute(sql`truncate policy_notices, policy_acceptances, policy_documents`);
  await t?.app.close();
});

describe('고객센터 이메일 정정 후보(retailtok 약관 2판)', () => {
  it('저장소 1판 원문에서 바뀌는 곳은 약관 1줄·처리방침 2줄뿐이다(제22조·제15조·English Summary)', () => {
    const terms = changedLines(RETAILTOK_TERMS, correct(RETAILTOK_TERMS));
    expect(terms).toEqual([{ before: `- 이메일: ${OLD}`, after: `- 이메일: ${NEW}` }]);
    expect(RETAILTOK_TERMS.slice(RETAILTOK_TERMS.indexOf('## 제22조'), RETAILTOK_TERMS.indexOf('## 부칙'))).toContain(OLD);
    const privacy = changedLines(RETAILTOK_PRIVACY, correct(RETAILTOK_PRIVACY));
    expect(privacy).toEqual([
      { before: `- 이메일: ${OLD}`, after: `- 이메일: ${NEW}` },
      { before: `Contact: ${OLD}`, after: `Contact: ${NEW}` },
    ]);
    expect(RETAILTOK_PRIVACY.slice(RETAILTOK_PRIVACY.indexOf('## 제15조'), RETAILTOK_PRIVACY.indexOf('## 제16조'))).toContain(OLD);
  });

  it('처리방침 2판 후보의 매장 PC 문단은 실제 전달 범위(코드 값)와 같고, 들어가는 줄은 두 문단뿐이다', () => {
    expect(RETAILTOK_PRIVACY_PC_ITEM).toContain(`최근 ${AI_FILES_MAX}개`);
    expect(RETAILTOK_PRIVACY_PC_ITEM).toContain(`최대 ${AI_ROWS_MAX}행`);
    expect(RETAILTOK_PRIVACY_PC_ITEM).toContain(`${RETENTION_DAYS.pcResults}일 보관`);
    expect(RETAILTOK_PRIVACY_PC_ITEM).toContain("'매장 PC 사용'을 따로 허용한 경우에만");
    expect(RETAILTOK_PRIVACY_PC_EN).toContain(`latest ${AI_FILES_MAX}`);
    expect(RETAILTOK_PRIVACY_PC_EN).toContain(`up to ${AI_ROWS_MAX} rows`);
    expect(RETAILTOK_PRIVACY_PC_EN).toContain(`${RETENTION_DAYS.pcResults} days`);
    for (const p of [RETAILTOK_PRIVACY_PC_ITEM, RETAILTOK_PRIVACY_PC_EN]) expect(p).not.toContain(OLD);
    const v2 = privacyV2(RETAILTOK_PRIVACY);
    const added = v2.split('\n').filter((l) => !correct(RETAILTOK_PRIVACY).split('\n').includes(l));
    expect(added).toEqual([RETAILTOK_PRIVACY_PC_ITEM, `9.${RETAILTOK_PRIVACY.split('\n').find((l) => l.startsWith(OLD_ITEM8))!.slice(2)}`, RETAILTOK_PRIVACY_PC_EN]);
    // 한글 문단은 제8조 안, 영문 문단은 English Summary 안
    const art8 = v2.slice(v2.indexOf('## 제8조'), v2.indexOf('## 제9조'));
    expect(art8).toContain(RETAILTOK_PRIVACY_PC_ITEM);
    expect(v2.slice(v2.indexOf('## English Summary'))).toContain(RETAILTOK_PRIVACY_PC_EN);
    expect(v2).not.toContain(OLD);
  });

  it('기존 관리자 기능으로 2판(일반 개정)을 게시하면: 7일 공지 규칙, 1판 원문·해시·동의 기록 보존, 재동의 없이 통지', async () => {
    const today = kstToday();
    const counts = async () => (await t.db.select({ id: policyAcceptances.id }).from(policyAcceptances).where(eq(policyAcceptances.userId, member.userId))).length;
    const accBefore = await counts();
    for (const kind of ['terms', 'privacy'] as const) {
      const draft = await admin.request('POST', '/api/admin/policies', {
        body: {
          kind,
          audience: 'all',
          title: kind === 'terms' ? '이용약관' : '개인정보처리방침',
          content: kind === 'terms' ? correct(v1[kind].content) : privacyV2(v1[kind].content),
          effectiveDate: addDays(today, 3),
          changeType: 'minor',
          changeReason: kind === 'terms' ? '고객센터 이메일 주소 정정(연락처만 변경)' : '고객센터 이메일 주소 정정, 외부 AI 매장 PC 업무 전달 범위 고지',
          comparison: kind === 'terms' ? '제22조 이메일' : '제8조 8항 신설(매장 PC 전달 범위)·기존 8항은 9항, 제15조 이메일, English Summary Contact·매장 PC 문단',
        },
      });
      expect(draft.status, JSON.stringify(draft.body)).toBe(201);
      expect(draft.body.version).toBe(2);
      // 기존 정책: 일반 개정은 시행일 7일 전 공지. 3일 뒤로는 게시할 수 없다
      const early = await admin.request('POST', `/api/admin/policies/${draft.body.id}/publish`);
      expect(early.status).toBe(400);
      expect(await admin.request('PATCH', `/api/admin/policies/${draft.body.id}`, { body: { effectiveDate: addDays(today, 7) } })).toMatchObject({ status: 200 });
      const pub = await admin.request('POST', `/api/admin/policies/${draft.body.id}/publish`);
      expect(pub.status, JSON.stringify(pub.body)).toBe(200);
      expect(pub.body).toMatchObject({ phase: 'scheduled', previous: { id: v1[kind].id, version: 1 } });
      // 1판: 원문·해시 그대로, 게시한 판은 고칠 수 없다
      const [old] = await t.db.select().from(policyDocuments).where(eq(policyDocuments.id, v1[kind].id));
      expect(old!.content).toBe(v1[kind].content);
      expect(old!.contentHash).toBe(v1[kind].hash);
      expect((await admin.request('PATCH', `/api/admin/policies/${v1[kind].id}`, { body: { content: correct(v1[kind].content) } })).status).toBe(409);
      // 2판과 1판의 차이: 연락처 줄(처리방침은 매장 PC 두 문단을 더한 것)뿐
      const [doc] = await t.db.select().from(policyDocuments).where(eq(policyDocuments.id, draft.body.id));
      const base =
        kind === 'terms'
          ? doc!.content
          : doc!.content
              .split('\n')
              .filter((l) => l !== RETAILTOK_PRIVACY_PC_ITEM && l !== RETAILTOK_PRIVACY_PC_EN)
              .map((l) => (l.startsWith('9. 회사가 직접 운영하는 업무 AI') ? `8.${l.slice(2)}` : l))
              .join('\n')
              .replace(/\n\n\n/g, '\n\n');
      expect(changedLines(v1[kind].content, base).every((l) => l.before.includes(OLD) && l.after.includes(NEW))).toBe(true);
      expect(sha(doc!.content)).not.toBe(sha(v1[kind].content));
    }
    // 회원: 1판 동의 기록은 그대로, 새 동의를 강제하지 않는다(2판은 공지 중, 거절하지 않으면 시행일에 동의로 본다)
    expect(await counts()).toBe(accBefore);
    const me = await member.request('GET', '/api/me/policies');
    expect(me.status).toBe(200);
    const state = JSON.stringify(me.body);
    expect(state).toContain(v1.terms.id);
    // 공개 화면: 시행일 전에는 1판이 시행 중이고 2판은 예정으로 보인다
    const pubTerms = await t.app.inject({ method: 'GET', url: '/api/public/policies/terms' });
    expect(JSON.parse(pubTerms.body)).toMatchObject({ version: 1 });
    expect(pubTerms.body).toContain(OLD);
  });
});
