import { and, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import type { Db } from './db/client.js';
import { campaignParticipations, campaigns, creatorNotices, fundingParticipants, fundings, reminderSends } from './db/schema/index.js';
import { notify } from './notify.js';
import { kstToday } from './policy.js';

/**
 * 마감 하루 전 알림(하루 한 번 정기 작업). 같은 대상에는 한 번만 보낸다(reminder_sends).
 * - 상품 런칭: 모집 중이고 마감일이 내일(한국 날짜)이면 공급자와 참여 매장에
 * - 크리에이터 캠페인: 모집 중이고 모집 마감이 24시간 안이면 공급자에
 * - 캠페인 결과물: 선정·수정 요청 상태이고 제출 기한이 24시간 안이면 크리에이터에게(개인 소식)
 * 판매 매장 모집은 마감일이 없어 대상이 아니다.
 */
export async function runDeadlineReminders(db: Db, now = new Date()) {
  const tomorrow = kstToday(new Date(now.getTime() + 86_400_000));
  let fundingsSent = 0;
  let campaignsSent = 0;

  const once = async (kind: string, targetId: string, send: (tx: Db) => Promise<void>) =>
    db.transaction(async (tx) => {
      const [row] = await tx.insert(reminderSends).values({ kind, targetId }).onConflictDoNothing().returning({ k: reminderSends.kind });
      if (!row) return false;
      await send(tx as unknown as Db);
      return true;
    });

  const ending = await db
    .select({ id: fundings.id, title: fundings.title, supplierOrgId: fundings.supplierOrgId })
    .from(fundings)
    .where(and(eq(fundings.status, 'recruiting'), eq(fundings.endsOn, tomorrow)));
  for (const f of ending) {
    const sent = await once('funding.ends', f.id, async (tx) => {
      await notify(tx, { orgId: f.supplierOrgId, kind: 'deadline.soon', audience: 'managers', message: `상품 런칭 「${f.title}」 참여 신청 기간이 내일(${tomorrow}) 마감됩니다.`, targetType: 'funding', targetId: f.id });
      const stores = await tx
        .select({ storeOrgId: fundingParticipants.storeOrgId })
        .from(fundingParticipants)
        .where(and(eq(fundingParticipants.fundingId, f.id), isNull(fundingParticipants.withdrawnAt)));
      for (const s of stores) {
        await notify(tx, { orgId: s.storeOrgId, kind: 'deadline.soon', audience: 'managers', message: `참여한 상품 런칭 「${f.title}」 참여 신청 기간이 내일(${tomorrow}) 마감됩니다.`, targetType: 'funding', targetId: f.id });
      }
    });
    if (sent) fundingsSent++;
  }

  const closing = await db
    .select({ id: campaigns.id, title: campaigns.title, supplierOrgId: campaigns.supplierOrgId })
    .from(campaigns)
    .where(and(eq(campaigns.status, 'open'), gt(campaigns.recruitEndsAt, now), lte(campaigns.recruitEndsAt, new Date(now.getTime() + 86_400_000))));
  for (const c of closing) {
    const sent = await once('campaign.recruit_ends', c.id, (tx) =>
      notify(tx, { orgId: c.supplierOrgId, kind: 'deadline.soon', audience: 'managers', message: `크리에이터 캠페인 「${c.title}」 모집이 24시간 안에 마감됩니다. 참여 신청을 확인하세요.`, targetType: 'campaign', targetId: c.id }),
    );
    if (sent) campaignsSent++;
  }
  let deliveriesSent = 0;
  const due = await db
    .select({ id: campaignParticipations.id, userId: campaignParticipations.userId, dueAt: campaignParticipations.dueAt, title: campaigns.title })
    .from(campaignParticipations)
    .innerJoin(campaigns, eq(campaigns.id, campaignParticipations.campaignId))
    .where(
      and(
        inArray(campaignParticipations.status, ['selected', 'revision_requested']),
        gt(campaignParticipations.dueAt, now),
        lte(campaignParticipations.dueAt, new Date(now.getTime() + 86_400_000)),
      ),
    );
  for (const d of due) {
    const sent = await once('campaign.delivery_due', d.id, async (tx) => {
      await tx.insert(creatorNotices).values({
        userId: d.userId,
        kind: 'campaign.due_soon',
        participationId: d.id,
        message: `캠페인 「${d.title}」 결과물 제출 기한이 24시간 안입니다(${d.dueAt!.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' })}).`.slice(0, 300),
      });
    });
    if (sent) deliveriesSent++;
  }
  return { fundings: fundingsSent, campaigns: campaignsSent, deliveries: deliveriesSent };
}
