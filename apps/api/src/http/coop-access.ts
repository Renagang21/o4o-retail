import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { readCoopFeatures, type CoopFeatureKey, type CoopFeatures } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { cooperativeMemberships, cooperativeProfiles, organizations } from '../db/schema/index.js';
import { conflict } from './errors.js';

/*
 * 협업체 회원 자격 판정 (Core organization, STAGE 5 S5-B).
 * 매장이 협업체의 무엇을 볼 수 있는지는 한 가지 기준으로만 정한다:
 *   승인된 회원(cooperative_memberships.status = 'approved') + 협업체 운영 중(organizations.status = 'active')
 *   + (기능을 지정하면) 협업체가 그 제공 기능을 켜 둠.
 * 기능 설정이 없거나 그 키가 없으면 켜진 것으로 본다(defaultCoopFeatures 와 같은 뜻).
 * 기능을 끄면(대표자 결정 2026-12-11, 8-1):
 *   - notices·materials: 회원 매장 화면과 협업체 메뉴에서 숨긴다. 이미 쓴 글·자료는 지우지 않는다.
 *   - supply: 새 공급 제안을 받지 않는다. 이미 승인된 조건은 끝날 때까지 유지하므로 공급 조건 조회에는 기능을 지정하지 않는다.
 *   - community: 조합 포럼을 닫는다(글은 남는다).
 */

const idSql = (v: SQLWrapper | string) => (typeof v === 'string' ? sql`${v}::uuid` : sql`${v}`);

/** 협업체가 그 기능을 켜 두었는가(SQL 조건). coopId 는 협업체 사업체 id 칸 또는 값 */
export function coopFeatureOn(coopId: SQLWrapper | string, feature: CoopFeatureKey): SQL {
  return sql`coalesce((select (cp.features ->> ${feature})::boolean from ${cooperativeProfiles} cp where cp.org_id = ${idSql(coopId)}), true)`;
}

/** storeOrgId 매장이 회원 자격을 가진 협업체 id 목록(SQL 하위 질의). storeOrgId 는 값 또는 칸 */
export function memberCoops(storeOrgId: SQLWrapper | string, feature?: CoopFeatureKey): SQL {
  return sql`select cm.cooperative_org_id from ${cooperativeMemberships} cm
    join ${organizations} co on co.id = cm.cooperative_org_id and co.status = 'active'
    where cm.store_org_id = ${idSql(storeOrgId)} and cm.status = 'approved'${feature ? sql` and ${coopFeatureOn(sql`cm.cooperative_org_id`, feature)}` : sql``}`;
}

/** coopId 협업체에 storeOrgId 매장이 회원 자격을 가졌는가(SQL 조건) */
export function isMemberCoop(coopId: SQLWrapper | string, storeOrgId: SQLWrapper | string, feature?: CoopFeatureKey): SQL {
  return sql`${idSql(coopId)} in (${memberCoops(storeOrgId, feature)})`;
}

/** 매장이 회원 자격을 가진 협업체 id */
export async function memberCoopIds(db: DbOrTx, storeOrgId: string, feature?: CoopFeatureKey): Promise<string[]> {
  const r = await db.execute<{ id: string }>(sql`select cooperative_org_id as id from (${memberCoops(storeOrgId, feature)}) x(cooperative_org_id)`);
  return r.rows.map((x) => x.id);
}

/** 협업체가 그 기능을 켜 두었는가 */
export async function coopFeatureEnabled(db: DbOrTx, coopOrgId: string, feature: CoopFeatureKey): Promise<boolean> {
  const r = await db.execute<{ enabled: boolean }>(sql`select ${coopFeatureOn(coopOrgId, feature)} as enabled`);
  return Boolean(r.rows[0]?.enabled);
}

/** 협업체가 끈 기능을 쓰려 할 때 */
export const featureOff = (label: string) =>
  conflict('COOP_FEATURE_OFF', `이 협업체는 ${label} 기능을 쓰지 않도록 설정되어 있습니다.`, '협업체 소개·설정에서 제공 기능을 켜면 다시 쓸 수 있습니다.');

/** 협업체의 제공 기능(설정이 없으면 모두 켜짐) */
export async function coopFeatures(db: DbOrTx, coopOrgId: string): Promise<CoopFeatures> {
  const [p] = await db.select({ f: cooperativeProfiles.features }).from(cooperativeProfiles).where(eq(cooperativeProfiles.orgId, coopOrgId));
  return readCoopFeatures(p?.f);
}
