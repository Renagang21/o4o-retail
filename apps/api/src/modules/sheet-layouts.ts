import { layoutKeyOf, sheetLayoutFindInput, sheetLayoutSaveInput, type SheetLayoutPurpose } from '@o4o-retail/shared';
import { createHash } from 'node:crypto';
import { and, desc, eq, notInArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client.js';
import { sheetLayouts } from '../db/schema/index.js';
import { requireActor, requireOrg, type RequestContext } from '../http/context.js';
import type { Permission } from '../http/permissions.js';

/**
 * 엑셀·CSV 양식 기억(사업체·용도별). 칸 맞춤 화면이 파일 머리글을 보내면 지난번 칸 맞춤을 돌려준다.
 * 파일 내용은 받지 않는다(머리글 이름만). 용도마다 그 업무를 할 수 있는 역할만 읽고 쓴다.
 */
const PURPOSE_PERMISSION: Record<SheetLayoutPurpose, Permission> = {
  listings: 'listings.write',
  offers: 'offers.write',
  sales: 'sales.write',
  stock: 'sales.write',
};
const KEEP = 20;

export const layoutFingerprint = (header: string[]) => {
  const key = layoutKeyOf(header);
  return key ? createHash('sha256').update(key.join('\u001f')).digest('hex') : null;
};

export async function findSheetLayout(db: Db, orgId: string, purpose: SheetLayoutPurpose, header: string[]) {
  const fingerprint = layoutFingerprint(header);
  if (!fingerprint) return null;
  const [row] = await db
    .select({ mapping: sheetLayouts.mapping, updatedAt: sheetLayouts.updatedAt })
    .from(sheetLayouts)
    .where(and(eq(sheetLayouts.orgId, orgId), eq(sheetLayouts.purpose, purpose), eq(sheetLayouts.fingerprint, fingerprint)));
  return row ?? null;
}

export async function saveSheetLayout(db: Db, orgId: string, userId: string, purpose: SheetLayoutPurpose, header: string[], mapping: Record<string, string>) {
  const fingerprint = layoutFingerprint(header);
  if (!fingerprint) return { saved: false as const };
  // 머리글에 없는 이름은 저장하지 않는다
  const names = new Set(header.map((h) => h.trim()));
  const clean = Object.fromEntries(Object.entries(mapping).filter(([, v]) => names.has(v.trim())));
  if (Object.keys(clean).length === 0) return { saved: false as const };
  await db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .insert(sheetLayouts)
      .values({ orgId, purpose, fingerprint, mapping: clean, updatedBy: userId, updatedAt: now })
      .onConflictDoUpdate({ target: [sheetLayouts.orgId, sheetLayouts.purpose, sheetLayouts.fingerprint], set: { mapping: clean, updatedBy: userId, updatedAt: now } });
    const keep = await tx
      .select({ fp: sheetLayouts.fingerprint })
      .from(sheetLayouts)
      .where(and(eq(sheetLayouts.orgId, orgId), eq(sheetLayouts.purpose, purpose)))
      .orderBy(desc(sheetLayouts.updatedAt))
      .limit(KEEP);
    await tx.delete(sheetLayouts).where(
      and(
        eq(sheetLayouts.orgId, orgId),
        eq(sheetLayouts.purpose, purpose),
        notInArray(
          sheetLayouts.fingerprint,
          keep.map((k) => k.fp),
        ),
      ),
    );
  });
  return { saved: true as const };
}

export function sheetLayoutRoutes(app: FastifyInstance, ctx: RequestContext) {
  // 머리글이 길어 주소에 넣지 않고 본문으로 보낸다(읽기만 하고 아무것도 바꾸지 않는다)
  app.post('/api/org/sheet-layouts/find', async (request) => {
    await requireActor(ctx, request); // 다른 경로처럼 로그인 확인을 입력 검사보다 먼저(권한은 용도에 따라 정해져 입력 뒤)
    const input = sheetLayoutFindInput.parse(request.body);
    const scope = await requireOrg(ctx, request, PURPOSE_PERMISSION[input.purpose]);
    const row = await findSheetLayout(ctx.db, scope.org.id, input.purpose, input.header);
    return { layout: row };
  });

  app.post('/api/org/sheet-layouts', async (request) => {
    await requireActor(ctx, request); // 다른 경로처럼 로그인 확인을 입력 검사보다 먼저(권한은 용도에 따라 정해져 입력 뒤)
    const input = sheetLayoutSaveInput.parse(request.body);
    const scope = await requireOrg(ctx, request, PURPOSE_PERMISSION[input.purpose]);
    return saveSheetLayout(ctx.db, scope.org.id, scope.actor.userId, input.purpose, input.header, input.mapping);
  });
}
