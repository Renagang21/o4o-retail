import { HOME_PIN_LIMIT, HOME_RECENT_LIMIT, homePrefsInput } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { userPreferences } from '../db/schema/index.js';
import { requireActor, type RequestContext } from '../http/context.js';

/*
 * 회원 개인 설정(My Home 즐겨찾기·최근 이동). 서버에 저장해 다른 PC·휴대폰에서도 같게 보인다.
 * 본인 것만 읽고 쓴다. 키가 가리키는 사업체 소속 여부는 화면이 /api/me 로 거르고,
 * 실제 업무 권한은 각 업무 API 가 다시 확인한다(여기 저장된 키는 권한이 아니다).
 */
export function meRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  const read = async (userId: string) => {
    const [row] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId));
    return { pinned: row?.homePinned ?? [], recent: row?.homeRecent ?? [] };
  };

  app.get('/api/me/preferences', async (request) => {
    const actor = await requireActor(ctx, request);
    return read(actor.userId);
  });

  /** 즐겨찾기 목록을 통째로 바꾸거나(pinned), 이동 한 번을 최근 목록 맨 앞에 넣는다(visit) */
  app.post('/api/me/preferences', async (request) => {
    const actor = await requireActor(ctx, request);
    const input = homePrefsInput.parse(request.body);
    const now = await read(actor.userId);
    const pinned = input.pinned ? [...new Set(input.pinned)].slice(0, HOME_PIN_LIMIT) : now.pinned;
    const recent = input.visit ? [input.visit, ...now.recent.filter((k) => k !== input.visit)].slice(0, HOME_RECENT_LIMIT) : now.recent;
    await db
      .insert(userPreferences)
      .values({ userId: actor.userId, homePinned: pinned, homeRecent: recent })
      .onConflictDoUpdate({ target: userPreferences.userId, set: { homePinned: pinned, homeRecent: recent, updatedAt: new Date() } });
    return { pinned, recent };
  });
}
