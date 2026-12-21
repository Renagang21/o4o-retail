import { groupCurrentPolicies, policyEnactedOn, type PolicyListItem } from '@o4o-retail/shared';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { policyAcceptances, policyDocuments } from '../src/db/schema/index.js';
import { adminPolicyList } from '../src/modules/legal.js';
import { contentHash, participationDocs, recordResponses } from '../src/policy.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * 관리자 약관 기본 목록(o4o-management #47): 서비스 시작 전 최종본 4건, 제정일 2026-12-18.
 * 같은 원문의 역할별 사업 참여 약관은 화면에서만 한 행으로 묶고, 원문·해시·게시/시행일·동의 기록·역할별 조회는 그대로다.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let member: Client;
beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'pc-admin');
  await makeAdmin(t, admin);
  member = await signUp(t, 'pc-member');
});
afterAll(async () => {
  await t?.app.close();
});

const item = (o: Partial<PolicyListItem>): PolicyListItem => ({
  id: crypto.randomUUID(),
  kind: 'terms',
  audience: 'all',
  version: 1,
  title: '이용약관',
  contentHash: 'h-terms',
  phase: 'current',
  publishedAt: '2026-12-19T01:00:00Z',
  ...o,
});

describe('제정일', () => {
  it('O4O Retail: 2026-12-21(한국 날짜)까지 게시한 판은 2026-12-18, 그 뒤 판은 자기 게시일. 게시 전은 없음', () => {
    expect(policyEnactedOn({ publishedAt: '2026-12-19T01:00:00Z' }, 'o4o-retail')).toBe('2026-12-18');
    expect(policyEnactedOn({ publishedAt: '2026-12-21T14:59:00Z' }, 'o4o-retail')).toBe('2026-12-18'); // 한국 12-21 23:59
    expect(policyEnactedOn({ publishedAt: '2026-12-21T15:00:00Z' }, 'o4o-retail')).toBe('2026-12-22'); // 한국 12-22 00:00, 새 판은 덮어쓰지 않음
    expect(policyEnactedOn({ publishedAt: '2027-03-02T03:00:00Z' }, 'o4o-retail')).toBe('2027-03-02');
    expect(policyEnactedOn({ publishedAt: null }, 'o4o-retail')).toBeNull();
  });
  it('retailtok 은 정하지 않았다(자기 게시일)', () => {
    expect(policyEnactedOn({ publishedAt: '2026-12-19T01:00:00Z' }, 'retailtok')).toBe('2026-12-19');
  });
});

describe('현행 묶음', () => {
  const launch8 = () => [
    item({ kind: 'terms', contentHash: 'h-terms' }),
    item({ kind: 'privacy', title: '개인정보처리방침', contentHash: 'h-privacy' }),
    item({ kind: 'refund', title: '해지·환불 정책', contentHash: 'h-refund' }),
    item({ kind: 'participation', audience: 'all', title: '사업 참여 약관', contentHash: 'h-part', phase: 'ended' }),
    ...(['store', 'supplier', 'cooperative', 'creator'] as const).map((audience) => item({ kind: 'participation', audience, title: '사업 참여 약관', contentHash: 'h-part' })),
  ];
  it('현행 8행 → 4행: 종료된 전체 회원 판은 빼고 같은 원문 역할별 4판은 한 행', () => {
    const g = groupCurrentPolicies(launch8());
    expect(g.map((x) => [x.kind, x.docs.map((d) => d.audience)])).toEqual([
      ['terms', ['all']],
      ['privacy', ['all']],
      ['refund', ['all']],
      ['participation', ['store', 'supplier', 'cooperative', 'creator']],
    ]);
  });
  it('초안·예약 판은 기본 목록에 없고, 본문이 다른 판(뒤 개정)은 따로 남는다', () => {
    const rows = [...launch8(), item({ kind: 'terms', version: 2, contentHash: 'h-terms-2', phase: 'draft', publishedAt: null }), item({ kind: 'privacy', version: 2, contentHash: 'h-privacy-2', phase: 'scheduled' })];
    expect(groupCurrentPolicies(rows)).toHaveLength(4);
    // 매장만 개정해 시행되면 매장은 따로, 나머지 셋은 그대로 묶인다
    const revised = launch8().map((r) => (r.audience === 'store' ? { ...r, phase: 'ended' as const } : r));
    revised.push(item({ kind: 'participation', audience: 'store', version: 2, title: '사업 참여 약관', contentHash: 'h-part-store-2' }));
    const g = groupCurrentPolicies(revised).filter((x) => x.kind === 'participation');
    expect(g.map((x) => x.docs.map((d) => d.audience))).toEqual(expect.arrayContaining([['supplier', 'cooperative', 'creator'], ['store']]));
    // 제목만 다른 판도 합치지 않는다
    const titled = launch8().map((r) => (r.audience === 'creator' ? { ...r, title: '크리에이터 참여 약관' } : r));
    expect(groupCurrentPolicies(titled).filter((x) => x.kind === 'participation')).toHaveLength(2);
  });
});

describe('합성 DB: 목록 API 와 원문·동의 보존', () => {
  it('관리 목록은 판마다 원문 해시·응답 수를 그대로 주고, 묶어도 역할별 원문·동의·신청 조회는 그대로다', async () => {
    await t.db
      .transaction(async (tx) => {
        // 같은 DB 의 다른 시험 판은 이 처리 안에서만 적용을 끝낸다(마지막에 되돌림)
        const open = await tx.select({ id: policyDocuments.id }).from(policyDocuments).where(and(eq(policyDocuments.status, 'published'), isNull(policyDocuments.effectiveTo)));
        if (open.length) await tx.update(policyDocuments).set({ effectiveTo: sql`${policyDocuments.effectiveDate}` }).where(inArray(policyDocuments.id, open.map((o) => o.id)));
        const at = new Date('2026-12-19T01:00:00Z');
        const doc = async (kind: 'terms' | 'privacy' | 'refund' | 'participation', audience: 'all' | 'store' | 'supplier' | 'cooperative' | 'creator', title: string, content: string, effectiveTo: string | null = null) => {
          const [row] = await tx
            .insert(policyDocuments)
            .values({ kind, audience, version: 70, title, content, contentHash: contentHash(content), effectiveDate: '2026-12-19', effectiveTo, status: 'published', publishedAt: at, publishedBy: admin.userId, createdBy: admin.userId })
            .returning();
          return row!;
        };
        const part = '# 사업 참여 약관\n\n매장, 공급자, 협업체 및 크리에이터의 참여 기준';
        const terms = await doc('terms', 'all', '이용약관', '# 이용약관\n\n제1조 목적');
        await doc('privacy', 'all', '개인정보처리방침', '# 개인정보처리방침\n\n수집 항목');
        await doc('refund', 'all', '해지·환불 정책', '# 해지·환불 정책\n\n환불 기준');
        await doc('participation', 'all', '사업 참여 약관', part, '2026-12-19');
        const roles = [];
        for (const a of ['store', 'supplier', 'cooperative', 'creator'] as const) roles.push(await doc('participation', a, '사업 참여 약관', part));
        // 기존 이용약관 동의 1건, 매장 참여 동의 1건
        await recordResponses(tx, { userId: member.userId, docs: [terms], decision: 'accepted', method: 'signup' });
        await recordResponses(tx, { userId: member.userId, docs: [roles[0]!], decision: 'accepted', method: 'participation' });
        const before = await tx.select().from(policyAcceptances).where(eq(policyAcceptances.userId, member.userId));

        const list = (await adminPolicyList(tx, '2026-12-21')).filter((r) => r.version === 70);
        expect(list).toHaveLength(8);
        const groups = groupCurrentPolicies(list);
        expect(groups.map((g) => g.kind)).toEqual(['terms', 'privacy', 'refund', 'participation']);
        for (const g of groups) for (const d of g.docs) expect(policyEnactedOn(d, 'o4o-retail')).toBe('2026-12-18');
        const p = groups[3]!;
        expect(p.docs.map((d) => d.audience)).toEqual(['store', 'supplier', 'cooperative', 'creator']);
        // 실제 시행일·게시일은 판의 값 그대로
        for (const d of p.docs) expect(d).toMatchObject({ effectiveDate: '2026-12-19', contentHash: contentHash(part), phase: 'current' });
        expect(groups[0]!.docs[0]!.responses.accepted).toBe(1);
        expect(p.docs.find((d) => d.audience === 'store')!.responses.accepted).toBe(1);
        expect(p.docs.find((d) => d.audience === 'supplier')!.responses.accepted).toBe(0);
        // 종료된 전체 회원 판도 목록(모든 판)에는 남는다
        expect(list.find((r) => r.kind === 'participation' && r.audience === 'all')).toMatchObject({ phase: 'ended' });

        // 역할별 신청 화면이 찾는 원문은 그대로 대상마다 하나씩
        for (const a of ['store', 'supplier', 'cooperative', 'creator'] as const) {
          const docs = await participationDocs(tx, a, '2026-12-21');
          expect(docs.map((d) => [d.audience, d.contentHash])).toEqual([[a, contentHash(part)]]);
        }
        // 원문·해시·게시/시행 시각·동의 기록은 바뀌지 않았다(목록·묶음은 읽기만)
        const after = await tx.select().from(policyAcceptances).where(eq(policyAcceptances.userId, member.userId));
        expect(after).toEqual(before);
        const stored = await tx.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, roles[2]!.id) });
        expect(stored).toMatchObject({ content: part, contentHash: contentHash(part), effectiveDate: '2026-12-19', effectiveTo: null, publishedAt: at });
        throw new Error('rollback');
      })
      .catch((e: Error) => expect(e.message, String((e as { cause?: unknown }).cause)).toBe('rollback'));
  });

  it('운영자만 목록을 본다(묶음 정보 contentHash 포함)', async () => {
    expect((await member.request('GET', '/api/admin/policies')).status).toBe(403);
    const res = await admin.request('GET', '/api/admin/policies');
    expect(res.status).toBe(200);
    for (const r of res.body as { contentHash: string }[]) expect(r.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
