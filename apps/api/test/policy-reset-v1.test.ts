import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mailOutbox, policyDocuments, policyNotices } from '../src/db/schema/index.js';
import { contentHash, publishPolicy } from '../src/policy.js';
import { resetPolicies } from '../src/scripts/policy-reset-v1.js';
import { createTestApp, makeAdmin, signUp } from './helpers.js';

/* 서비스 전: 약관의 모든 판을 지우고 최신 글(초안 > 마지막 게시 판, 명칭 통일)로 새 제1판을 오늘 시행 */
let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t?.app.close();
});

describe('약관 제1판으로 되돌리기', () => {
  it('모든 판을 지우고 초안 본문으로 새 제1판(오늘 시행)을 만든다. 다시 실행하면 그대로', async () => {
    const admin = await signUp(t, 'reset-admin');
    await makeAdmin(t, admin);
    const scope = and(eq(policyDocuments.kind, 'participation'), eq(policyDocuments.audience, 'cooperative'));
    await t.db
      .transaction(async (tx) => {
        await tx.delete(policyDocuments).where(scope);
        const doc = (version: number, content: string, extra: Partial<typeof policyDocuments.$inferInsert> = {}) => ({
          kind: 'participation' as const, audience: 'cooperative' as const, version, title: '참여약관', content, contentHash: contentHash(content), effectiveDate: '2026-12-01', createdBy: admin.userId, ...extra,
        });
        const [v1] = await tx.insert(policyDocuments).values(doc(1, '1판 펀딩')).returning();
        await publishPolicy(tx, v1!.id, admin.userId, '2026-12-01');
        const [v2] = await tx.insert(policyDocuments).values(doc(2, '2판 상품 런칭', { changeType: 'minor', changeReason: '명칭', effectiveDate: '2026-12-24' })).returning();
        await publishPolicy(tx, v2!.id, admin.userId, '2026-12-17');
        await tx.insert(policyNotices).values({ documentId: v2!.id, userId: admin.userId });
        await tx.insert(policyDocuments).values(doc(3, '3판 초안 펀딩 입금', { changeType: 'minor', effectiveDate: '2026-12-31' }));
        await tx.insert(mailOutbox).values({ kind: 'policy:notice', toEmail: 'x@example.test', subject: '개정 안내' });

        const preview = await resetPolicies(tx, admin.userId, '2026-12-17', false);
        expect(preview.policies.find((r) => r.kind === 'participation' && r.audience === 'cooperative')).toMatchObject({ result: 'would-reset', source: 'v3(draft)', removed: [1, 2, 3], launchLeft: 0 });
        expect(preview.pendingNoticeMails).toBeGreaterThanOrEqual(1);
        expect(await tx.select().from(policyDocuments).where(scope)).toHaveLength(3);

        const done = await resetPolicies(tx, admin.userId, '2026-12-17', true);
        expect(done.policies.find((r) => r.kind === 'participation' && r.audience === 'cooperative')).toMatchObject({ result: 'reset' });
        const left = await tx.select().from(policyDocuments).where(scope);
        expect(left).toHaveLength(1);
        expect(left[0]!.id).not.toBe(v1!.id);
        expect(left[0]).toMatchObject({ version: 1, effectiveDate: '2026-12-17', status: 'published', changeType: 'initial', effectiveTo: null, content: '3판 초안 상품 런칭 참여금액 입금' });
        expect(await tx.select().from(policyNotices).where(eq(policyNotices.documentId, v2!.id))).toHaveLength(0);
        expect(await tx.select().from(mailOutbox).where(and(eq(mailOutbox.kind, 'policy:notice'), eq(mailOutbox.status, 'pending')))).toHaveLength(0);

        // 정리 뒤에는 원문 보존 장치가 다시 켜져 있다
        await expect(tx.execute(sql`savepoint g`).then(() => tx.delete(policyDocuments).where(scope))).rejects.toThrow();
        await tx.execute(sql`rollback to savepoint g`);
        const again = await resetPolicies(tx, admin.userId, '2026-12-17', true);
        expect(again.policies.find((r) => r.kind === 'participation' && r.audience === 'cooperative')).toMatchObject({ result: 'unchanged' });
        throw new Error('rollback');
      })
      .catch((e: Error) => expect(e.message, String((e as { cause?: unknown }).cause)).toBe('rollback'));
  });

  it('채우지 않은 자리(〔…〕)가 남은 초안이면 그 범위는 건너뛴다', async () => {
    const admin = await signUp(t, 'reset-admin2');
    await makeAdmin(t, admin);
    const scope = and(eq(policyDocuments.kind, 'participation'), eq(policyDocuments.audience, 'creator'));
    await t.db
      .transaction(async (tx) => {
        await tx.delete(policyDocuments).where(scope);
        const base = { kind: 'participation' as const, audience: 'creator' as const, title: '참여약관', effectiveDate: '2026-12-01', createdBy: admin.userId };
        const [v1] = await tx.insert(policyDocuments).values({ ...base, version: 1, content: '1판', contentHash: contentHash('1판') }).returning();
        await publishPolicy(tx, v1!.id, admin.userId, '2026-12-01');
        await tx.insert(policyDocuments).values({ ...base, version: 2, content: '〔V1 값〕', contentHash: contentHash('x'), changeType: 'minor' });
        const done = await resetPolicies(tx, admin.userId, '2026-12-17', true);
        expect(done.policies.find((r) => r.kind === 'participation' && r.audience === 'creator')).toMatchObject({ result: 'blocked-placeholder' });
        expect(await tx.select().from(policyDocuments).where(scope)).toHaveLength(2);
        throw new Error('rollback');
      })
      .catch((e: Error) => expect(e.message, String((e as { cause?: unknown }).cause)).toBe('rollback'));
  });
});
