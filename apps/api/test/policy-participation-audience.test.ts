import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { policyDocuments } from '../src/db/schema/index.js';
import { contentHash, publishPolicy } from '../src/policy.js';
import { fixParticipationAudience } from '../src/scripts/policy-participation-audience.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/* 사업 참여 약관은 유형별 대상으로만: '전체 회원' 판을 유형별 제1판으로 옮기는 운영 스크립트, 관리 화면·게시 검증 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'pa-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t?.app.close();
});

const participation = eq(policyDocuments.kind, 'participation');

describe('사업 참여 약관 적용 대상', () => {
  it('전체 회원 판을 같은 본문의 매장·공급자·협업체·크리에이터 제1판으로 옮기고 전체 회원 판은 어제로 끝낸다. 다시 실행하면 그대로', async () => {
    await t.db
      .transaction(async (tx) => {
        await tx.delete(policyDocuments).where(and(participation, eq(policyDocuments.status, 'draft')));
        // 같은 DB 를 쓰는 다른 시험의 참여 약관은 이 처리 안에서만 치운다(마지막에 되돌림)
        const others = await tx.select({ id: policyDocuments.id }).from(policyDocuments).where(participation);
        if (others.length) await tx.update(policyDocuments).set({ effectiveTo: '2026-01-01' }).where(inArray(policyDocuments.id, others.map((o) => o.id)));
        const content = '# 사업 참여 약관\n\n매장, 공급자, 협업체 및 크리에이터의 참여 기준';
        const [all] = await tx
          .insert(policyDocuments)
          .values({ kind: 'participation', audience: 'all', version: 90, title: '사업 참여 약관', content, contentHash: contentHash(content), effectiveDate: '2026-12-17', createdBy: admin.userId })
          .returning();
        await publishPolicy(tx, all!.id, admin.userId, '2026-12-17').catch(async () => {
          // 다른 시험이 남긴 열린 판 때문에 게시 규칙에 걸리면 직접 게시 상태로 둔다
          await tx.update(policyDocuments).set({ status: 'published', publishedAt: new Date() }).where(eq(policyDocuments.id, all!.id));
        });

        const preview = await fixParticipationAudience(tx, admin.userId, '2026-12-19', false);
        expect(preview.created.map((c) => c.result)).toEqual(['would-create', 'would-create', 'would-create', 'would-create']);
        expect(preview.endSource).toBe('would-end');
        expect((await tx.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, all!.id) }))!.effectiveTo).toBeNull();

        const done = await fixParticipationAudience(tx, admin.userId, '2026-12-19', true);
        expect(done.created).toEqual([
          { audience: 'store', result: 'created' },
          { audience: 'supplier', result: 'created' },
          { audience: 'cooperative', result: 'created' },
          { audience: 'creator', result: 'created' },
        ]);
        const copies = await tx
          .select()
          .from(policyDocuments)
          .where(and(participation, inArray(policyDocuments.audience, ['store', 'supplier', 'cooperative', 'creator']), eq(policyDocuments.effectiveDate, '2026-12-19')));
        expect(copies).toHaveLength(4);
        for (const c of copies) expect(c).toMatchObject({ status: 'published', changeType: 'initial', title: '사업 참여 약관', content, contentHash: contentHash(content), effectiveTo: null });
        // 원문은 지우지 않고 적용만 끝낸다
        expect((await tx.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, all!.id) }))).toMatchObject({ status: 'published', content, effectiveTo: '2026-12-18' });

        const again = await fixParticipationAudience(tx, admin.userId, '2026-12-20', true);
        expect(again).toMatchObject({ source: null, created: [], endSource: 'none' });
        throw new Error('rollback');
      })
      .catch((e: Error) => expect(e.message, String((e as { cause?: unknown }).cause)).toBe('rollback'));
  });

  it('관리 화면: 사업 참여 약관은 전체 회원 대상으로 만들거나 게시할 수 없다', async () => {
    const body = { kind: 'participation', title: '사업 참여 약관', content: '참여 약관 본문입니다. 열 글자 넘게.', effectiveDate: '2027-01-01' };
    const noAudience = await admin.request('POST', '/api/admin/policies', { body });
    expect(noAudience.status).toBe(400);
    expect((await admin.request('POST', '/api/admin/policies', { body: { ...body, audience: 'all' } })).status).toBe(400);
    // 예전에 만들어 둔 전체 회원 초안도 게시하지 못한다
    const content = '옛 전체 회원 참여 약관 초안';
    const [old] = await t.db
      .insert(policyDocuments)
      .values({ kind: 'participation', audience: 'all', version: 99, title: '옛 초안', content, contentHash: contentHash(content), effectiveDate: '2027-01-01', createdBy: admin.userId })
      .returning();
    const pub = await admin.request('POST', `/api/admin/policies/${old!.id}/publish`);
    expect(pub.status).toBe(400);
    expect(pub.body.error.code).toBe('POLICY_AUDIENCE');
    await t.db.delete(policyDocuments).where(eq(policyDocuments.id, old!.id));
  });
});
