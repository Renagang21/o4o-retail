import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mailOutbox, notifications, policyDocuments, policyNotices } from '../src/db/schema/index.js';
import { contentHash, publishPolicy } from '../src/policy.js';
import { LAUNCH_REASON, renameLaunch, renamePolicies, renameStoredMessages } from '../src/scripts/policy-rename-launch.js';
import { activeOrg, createTestApp, makeAdmin, signUp } from './helpers.js';

/* 명칭 통일(펀딩 → 상품 런칭): 게시 중인 약관의 낱말만 바꾼 일반 개정판을 게시한다 */
let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t?.app.close();
});

describe('약관 명칭 개정', () => {
  it('낱말 바꾸기: 조 제목은 공식 명칭, 나머지는 상품 런칭', () => {
    expect(renameLaunch('## 제9조 (펀딩 및 공동사업)\n2. 펀딩은 시장 반응 확인')).toBe('## 제9조 (매장 참여형 상품 런칭 및 공동사업)\n2. 상품 런칭은 시장 반응 확인');
    expect(renameLaunch('유통참여형 펀딩 참여')).toBe('매장 참여형 상품 런칭 참여');
  });

  it('펀딩이 있는 시행 중 판만 일반 개정(7일 뒤 시행)으로 게시하고, 다시 실행하면 새 판이 시행 전이라 건너뛴다', async () => {
    const admin = await signUp(t, 'rename-admin');
    await makeAdmin(t, admin);
    await t.db
      .transaction(async (tx) => {
        // 시험 범위: 협업체 대상 참여약관(다른 시험과 겹치지 않게 이 안에서 만들고 되돌린다)
        await tx.delete(policyDocuments).where(and(eq(policyDocuments.kind, 'participation'), eq(policyDocuments.audience, 'cooperative')));
        const content = '## 제9조 (펀딩 및 공동사업)\n펀딩과 공동사업에 참여할 수 있습니다.';
        const [row] = await tx
          .insert(policyDocuments)
          .values({ kind: 'participation', audience: 'cooperative', version: 1, title: '참여약관', content, contentHash: contentHash(content), effectiveDate: '2026-12-01', changeType: 'initial', createdBy: admin.userId })
          .returning();
        await publishPolicy(tx, row!.id, admin.userId, '2026-12-01');

        const preview = await renamePolicies(tx, admin.userId, '2026-12-16', false);
        expect(preview.find((r) => r.kind === 'participation' && r.audience === 'cooperative')).toMatchObject({ result: 'would-publish', changes: 2 });
        const done = await renamePolicies(tx, admin.userId, '2026-12-16', true);
        expect(done.find((r) => r.kind === 'participation' && r.audience === 'cooperative')).toMatchObject({ result: 'published', version: 2 });
        const v2 = await tx.query.policyDocuments.findFirst({ where: and(eq(policyDocuments.kind, 'participation'), eq(policyDocuments.audience, 'cooperative'), eq(policyDocuments.version, 2)) });
        expect(v2).toMatchObject({ status: 'published', changeType: 'minor', changeReason: LAUNCH_REASON, effectiveDate: '2026-12-23' });
        expect(v2!.content).toBe('## 제9조 (매장 참여형 상품 런칭 및 공동사업)\n상품 런칭과 공동사업에 참여할 수 있습니다.');
        expect(v2!.content).not.toContain('펀딩');
        // 개별 통지는 관리자 화면 게시와 같이 남는다(통지 대상이 없으면 0)
        expect(Array.isArray(await tx.select().from(policyNotices).where(eq(policyNotices.documentId, v2!.id)))).toBe(true);
        const again = await renamePolicies(tx, admin.userId, '2026-12-16', true);
        expect(again.find((r) => r.kind === 'participation' && r.audience === 'cooperative')).toMatchObject({ result: 'scheduled-exists' });
        throw new Error('rollback');
      })
      .catch((e: Error) => expect(e.message).toBe('rollback'));
  });

  it('저장된 알림·보내기 전 메일: 서버가 만든 앞머리만 바꾸고 제목(사용자 글)과 보낸 메일은 그대로', async () => {
    const admin = await signUp(t, 'rename-admin2');
    await makeAdmin(t, admin);
    const org = { id: await activeOrg(admin, await signUp(t, 'rename-sup'), 'supplier', '알림 개명 시험') };
    await t.db
      .transaction(async (tx) => {
        const msgs = ['펀딩 「펀딩 체험 신상품」: 승인했습니다.', '참여한 펀딩 「차」 모집이 내일(2026-12-17) 마감됩니다.', '가 매장이 펀딩 「차」에 10,000원 참여 의사를 등록했습니다.', '발주가 도착했습니다.'];
        const rows = await tx.insert(notifications).values(msgs.map((message) => ({ orgId: org.id, kind: 'funding.reviewed', message, targetType: 'funding' }))).returning();
        const [pending] = await tx.insert(mailOutbox).values({ kind: 'notify', toEmail: 'a@example.test', subject: '펀딩 「차」 검토 결과', bodyText: '펀딩 「차」: 승인' }).returning();
        const [sent] = await tx.insert(mailOutbox).values({ kind: 'notify', toEmail: 'b@example.test', subject: '펀딩 「차」 검토 결과', status: 'sent' }).returning();

        const preview = await renameStoredMessages(tx, false);
        expect(preview.notifications).toBeGreaterThanOrEqual(3);
        expect(preview.pendingMails).toBeGreaterThanOrEqual(1);
        await renameStoredMessages(tx, true);
        const after = await tx.select().from(notifications).where(eq(notifications.orgId, org.id));
        const byId = new Map(after.map((r) => [r.id, r.message]));
        expect(rows.map((r) => byId.get(r.id))).toEqual([
          '상품 런칭 「펀딩 체험 신상품」: 승인했습니다.',
          '참여한 상품 런칭 「차」 모집이 내일(2026-12-17) 마감됩니다.',
          '가 매장이 상품 런칭 「차」에 10,000원 참여 의사를 등록했습니다.',
          '발주가 도착했습니다.',
        ]);
        expect(await tx.query.mailOutbox.findFirst({ where: eq(mailOutbox.id, pending!.id) })).toMatchObject({ subject: '상품 런칭 「차」 검토 결과', bodyText: '상품 런칭 「차」: 승인' });
        expect((await tx.query.mailOutbox.findFirst({ where: eq(mailOutbox.id, sent!.id) }))!.subject).toBe('펀딩 「차」 검토 결과');
        expect((await renameStoredMessages(tx, false)).notifications).toBe(0);
        throw new Error('rollback');
      })
      .catch((e: Error) => expect(e.message).toBe('rollback'));
  });
});
