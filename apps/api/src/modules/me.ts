import { HOME_PIN_LIMIT, HOME_RECENT_LIMIT, homePrefsInput } from '@o4o-retail/shared';
import { and, eq, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { DbOrTx } from '../db/client.js';
import { memberships, userPreferences } from '../db/schema/index.js';
import { requireActor, type RequestContext } from '../http/context.js';

/*
 * 회원 개인 설정(My Home 즐겨찾기·최근 이동). 서버에 저장해 다른 PC·휴대폰에서도 같게 보인다.
 * - 본인 것만 읽고 쓴다. 저장된 키는 권한이 아니다: 실제 업무 권한은 각 업무 API 가 다시 확인한다.
 * - 동시 변경: 바꾸기는 항목 하나 단위(pin·unpin·visit)이고, 회원 행을 잠근 뒤 읽고 고친다(FOR UPDATE).
 *   여러 기기에서 거의 동시에 즐겨찾기를 바꾸거나 이동해도 서로의 변경을 덮어쓰지 않는다.
 * - 소속이 끊긴 사업체(탈퇴·해제)의 키는 읽고 쓸 때 지운다(화면에서도 숨기지만 서버에 남기지 않는다).
 */
type Prefs = { pinned: string[]; recent: string[] };

/** 지금 소속(해제되지 않은)인 사업체만 남긴다. 공동 공간 키는 그대로 */
async function prune(db: DbOrTx, userId: string, p: Prefs): Promise<Prefs> {
  const orgKeys = [...p.pinned, ...p.recent].filter((k) => k.startsWith('org:'));
  if (!orgKeys.length) return p;
  const rows = await db
    .select({ orgId: memberships.orgId })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), ne(memberships.status, 'revoked')));
  const live = new Set(rows.map((r) => `org:${r.orgId}`));
  const keep = (k: string) => !k.startsWith('org:') || live.has(k);
  return { pinned: p.pinned.filter(keep), recent: p.recent.filter(keep) };
}

const same = (a: Prefs, b: Prefs) => JSON.stringify(a) === JSON.stringify(b);

export function meRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  /** 회원 행을 잠그고(없으면 만들고) 고친다. 같은 회원의 요청은 차례로 처리된다 */
  const update = (userId: string, change: (p: Prefs) => Prefs) =>
    db.transaction(async (tx) => {
      await tx.insert(userPreferences).values({ userId }).onConflictDoNothing();
      const [row] = await tx.select().from(userPreferences).where(eq(userPreferences.userId, userId)).for('update');
      const before = { pinned: row!.homePinned, recent: row!.homeRecent };
      const next = await prune(tx, userId, change(before));
      if (!same(before, next)) {
        await tx.update(userPreferences).set({ homePinned: next.pinned, homeRecent: next.recent, updatedAt: new Date() }).where(eq(userPreferences.userId, userId));
      }
      return next;
    });

  app.get('/api/me/preferences', async (request) => {
    const actor = await requireActor(ctx, request);
    const [row] = await db.select().from(userPreferences).where(eq(userPreferences.userId, actor.userId));
    if (!row) return { pinned: [], recent: [] };
    const now = { pinned: row.homePinned, recent: row.homeRecent };
    const clean = await prune(db, actor.userId, now);
    return same(now, clean) ? clean : update(actor.userId, (p) => p);
  });

  app.post('/api/me/preferences', async (request) => {
    const actor = await requireActor(ctx, request);
    const input = homePrefsInput.parse(request.body);
    return update(actor.userId, (p) => {
      let pinned = p.pinned;
      if (input.unpin) pinned = pinned.filter((k) => k !== input.unpin);
      if (input.pin && !pinned.includes(input.pin)) pinned = [...pinned, input.pin].slice(0, HOME_PIN_LIMIT);
      const recent = input.visit ? [input.visit, ...p.recent.filter((k) => k !== input.visit)].slice(0, HOME_RECENT_LIMIT) : p.recent;
      return { pinned, recent };
    });
  });
}
