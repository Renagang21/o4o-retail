import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { policyDocuments } from '../src/db/schema/index.js';
import { RETAILTOK_PRIVACY, RETAILTOK_TERMS } from '../src/legal/retailtok-policies.js';
import { installRetailtokPolicies } from '../src/scripts/retailtok-policies.js';
import { createTestApp, makeAdmin, signUp } from './helpers.js';

/* retailtok 약관 제1판(R3): 이용료와 상품 대금을 나누고, 이용료(구독) 결제 조항이 없다 */
let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok' } });
});
afterAll(async () => {
  await t?.app.close();
});

describe('retailtok 약관 원문', () => {
  it('이용약관: 서비스 이름·이용료 없음·상품 대금 구분·매장 문의', () => {
    expect(RETAILTOK_TERMS).toContain('# retailtok 서비스 이용약관');
    expect(RETAILTOK_TERMS).toContain('## 제9조 (이용료와 상품 대금의 구분)');
    expect(RETAILTOK_TERMS).toContain('회사는 상품 대금을 받거나 보관하거나 정산하지 않습니다');
    expect(RETAILTOK_TERMS).toContain('## 제12조의2 (매장 문의)');
    expect(RETAILTOK_TERMS).not.toMatch(/구독기간|재구독|구독·해지·환불 정책/);
    expect(RETAILTOK_TERMS).toContain('https://retailtok.co.kr');
  });
  it('개인정보처리방침: 결제정보를 처리하지 않고, 문의는 매장에 이름·연락처 없이 전달', () => {
    expect(RETAILTOK_PRIVACY).toContain('# retailtok 개인정보처리방침');
    expect(RETAILTOK_PRIVACY).not.toContain('결제금액, 결제일 및 처리 결과');
    expect(RETAILTOK_PRIVACY).toContain('회원의 이름, 이메일 및 연락처는 전달하지 않습니다');
    expect(RETAILTOK_PRIVACY).toContain('카카오 PlayMCP');
  });
});

describe('첫 판 게시', () => {
  it('없으면 게시하고, 있으면 그대로 둔다(미리보기는 바꾸지 않는다)', async () => {
    const admin = await signUp(t, 'rt-policy');
    await makeAdmin(t, admin);
    // 같은 시험 DB 를 여러 시험이 쓰므로, 판이 없을 때만 게시를 확인하고 되돌린다
    await t.db
      .transaction(async (tx) => {
        const before = await tx.query.policyDocuments.findFirst({ where: and(eq(policyDocuments.kind, 'terms'), eq(policyDocuments.audience, 'all')) });
        const preview = await installRetailtokPolicies(tx, admin.userId, '2026-12-16', false);
        expect(preview.find((r) => r.kind === 'terms')!.result).toBe(before ? 'exists' : 'would-publish');
        const done = await installRetailtokPolicies(tx, admin.userId, '2026-12-16', true);
        if (!before) {
          expect(done.find((r) => r.kind === 'terms')).toEqual({ kind: 'terms', result: 'published', version: 1 });
          const row = await tx.query.policyDocuments.findFirst({ where: and(eq(policyDocuments.kind, 'terms'), eq(policyDocuments.audience, 'all')) });
          expect(row).toMatchObject({ status: 'published', version: 1, content: RETAILTOK_TERMS });
        }
        expect((await installRetailtokPolicies(tx, admin.userId, '2026-12-16', true)).every((r) => r.result === 'exists')).toBe(true);
        throw new Error('rollback');
      })
      .catch((e: Error) => expect(e.message).toBe('rollback'));
  });
});
