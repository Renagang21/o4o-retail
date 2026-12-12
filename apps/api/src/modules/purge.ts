import { and, eq, lte, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { organizations } from '../db/schema/index.js';
import { requireAdminWork, type RequestContext } from '../http/context.js';
import { badRequest, conflict } from '../http/errors.js';
import { applyCleanup, deleteSandboxOrgs, planCleanup, planSandboxOrgs } from '../purge.js';
import { runRetention } from '../retention.js';
import { kstToday } from '../time.js';

/*
 * 최종 삭제(전체 관리자 전용 D7, IR 12-4, A4). 세 가지로 나눠 미리 보고 실행한다.
 *  1. 시험·심사용 자료: sandbox 사업체와 그 자료. 공유 발주·공유 상품(실제 운영 자료)·결제 기록·저장 파일이 있으면 막는다.
 *  2. 해지 사업체 자료: 해지되어 자료 반환 기간(파기 예정일)이 지나고 파일 정리까지 끝난 사업체. 결제 기록·공통 상품이 있으면 막는다.
 *  3. 보존기간 만료 자료: 탈퇴 회원 보존 정보·만료 세션·오래된 발송 기록 등(retention.ts 와 같은 기준).
 * 어느 것도 OAuth 연결 설정(oauth_client)·계정(탈퇴는 익명화)·약관 동의 증빙·결제 기록을 지우지 않는다.
 * 실행은 미리 보기의 건수와 '최종 삭제' 확인 글을 다시 받아야 한다(화면이 본 숫자와 다르면 거절).
 */

export const PURGE_CONFIRM_TEXT = '최종 삭제';
const purgeCategories = ['sandbox', 'closed', 'retention'] as const;
const executeInput = z.object({
  confirm: z.number().int().min(0),
  confirmText: z.string(),
  reason: z.string().trim().min(2).max(500),
});

/** 언제나 남기는 것(미리 보기에 함께 보인다) */
export const PURGE_KEEPS = [
  { item: '결제·환불 기록', why: '전자상거래법 5년 보존. 결제 기록이 있는 사업체는 삭제 대상에서 막힌다.' },
  { item: '약관·개인정보 동의 증빙', why: '고칠 수 없는 증빙으로 남긴다(사업체 칸만 비워짐).' },
  { item: '감사 기록', why: '보존기간(2년)이 지나면 보존기간 만료 자료로 지운다. 사업체 삭제 때는 사업체 칸만 비워진다.' },
  { item: '회원 계정', why: '지우지 않는다. 필요하면 회원 탈퇴 처리(익명화)로 한다.' },
  { item: 'OAuth 연결 설정(외부 AI 앱 등록)', why: '심사·운영 연결이 끊기지 않게 어떤 삭제에서도 건드리지 않는다.' },
  { item: '검수 완료 공통 상품', why: '다른 사업체가 쓰는 공용 자료라 해지 사업체 삭제를 막는다(정리 스크립트로 옮긴 뒤 삭제).' },
];

async function sandboxPreview(ctx: RequestContext) {
  const orgs = await ctx.db
    .select({ id: organizations.id, name: organizations.name, kind: organizations.kind, status: organizations.status })
    .from(organizations)
    .where(eq(organizations.sandbox, true))
    .orderBy(organizations.createdAt);
  const plan = orgs.length ? await planSandboxOrgs(ctx.db, orgs.map((o) => o.id)) : { rows: {}, detached: {}, products: 0, blocks: [] };
  const oauthClients = Number((await ctx.db.execute<{ n: number }>(sql`select count(*)::int as n from oauth_client`)).rows[0]?.n ?? 0);
  return { orgs, ...plan, oauthClients, deletable: plan.blocks.length ? 0 : orgs.length };
}

async function closedPreview(ctx: RequestContext, now: Date) {
  const today = kstToday(now);
  const candidates = await ctx.db
    .select({ id: organizations.id })
    .from(organizations)
    .where(and(eq(organizations.status, 'closed'), lte(organizations.dataPurgeOn, today)));
  const plan = await planCleanup(ctx.db, candidates.map((c) => c.id));
  const blocked = new Set(plan.blocks.map((b) => b.orgId));
  return { ...plan, deletable: plan.orgs.filter((o) => !blocked.has(o.id)).length, deletableIds: plan.orgs.filter((o) => !blocked.has(o.id)).map((o) => o.id) };
}

export function registerPurgeRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  /** 세 가지 삭제 대상의 영향 미리 보기(아무것도 바꾸지 않는다) */
  app.get('/api/admin/purge', async (request) => {
    await requireAdminWork(ctx, request, 'admin.purge');
    const now = new Date();
    const [sandbox, closed, retention] = await Promise.all([sandboxPreview(ctx), closedPreview(ctx, now), runRetention(db, { now })]);
    const { deletableIds: _ids, ...closedView } = closed;
    const retentionTotal = Object.values(retention.counts).reduce((a, b) => a + b, 0);
    return { sandbox, closed: closedView, retention: { ...retention, deletable: retentionTotal }, keeps: PURGE_KEEPS, confirmText: PURGE_CONFIRM_TEXT };
  });

  /** 실행: 미리 보기의 '지울 수 있는 건수'와 확인 글을 다시 받는다 */
  app.post('/api/admin/purge/:category', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.purge');
    const { category } = z.object({ category: z.enum(purgeCategories) }).parse(request.params);
    const input = executeInput.parse(request.body);
    if (input.confirmText.trim() !== PURGE_CONFIRM_TEXT) throw badRequest('CONFIRM_TEXT', `확인 칸에 '${PURGE_CONFIRM_TEXT}'를 그대로 적어 주세요.`);
    const now = new Date();
    const today = kstToday(now);
    const mismatch = (n: number) => conflict('PURGE_CHANGED', `지울 수 있는 건수가 바뀌었습니다(지금 ${n}건).`, '미리 보기를 다시 확인한 뒤 실행하세요.');
    if (category === 'sandbox') {
      const p = await sandboxPreview(ctx);
      if (p.blocks.length) throw conflict('PURGE_BLOCKED', p.blocks.map((b) => b.message).join(' '));
      if (input.confirm !== p.deletable) throw mismatch(p.deletable);
      await db.transaction(async (tx) => {
        await deleteSandboxOrgs(tx, p.orgs.map((o) => o.id));
        await audit(tx, { actorUserId: actor.userId, action: 'purge.sandbox_data', targetType: 'system', targetId: today, detail: { reason: input.reason, orgs: p.orgs.map((o) => o.name), rows: p.rows, products: p.products } });
      });
      return { category, deleted: p.deletable };
    }
    if (category === 'closed') {
      const p = await closedPreview(ctx, now);
      if (input.confirm !== p.deletable) throw mismatch(p.deletable);
      if (p.deletable) await applyCleanup(db, p.deletableIds, p.deletable);
      await audit(db, { actorUserId: actor.userId, action: 'purge.closed_orgs', targetType: 'system', targetId: today, detail: { reason: input.reason, orgs: p.orgs.filter((o) => p.deletableIds.includes(o.id)).map((o) => o.name), rows: p.rows } });
      return { category, deleted: p.deletable };
    }
    const before = await runRetention(db, { now });
    const total = Object.values(before.counts).reduce((a, b) => a + b, 0);
    if (input.confirm !== total) throw mismatch(total);
    const done = await runRetention(db, { now, purge: true });
    await audit(db, { actorUserId: actor.userId, action: 'purge.expired', targetType: 'system', targetId: today, detail: { reason: input.reason, counts: done.counts } });
    return { category, deleted: Object.values(done.counts).reduce((a, b) => a + b, 0) };
  });
}
