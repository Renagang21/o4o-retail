import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { subscriptions } from '../db/schema/index.js';
import { AppError } from './errors.js';
import type { Permission } from './permissions.js';

/*
 * 매장 구독 상태에 따른 업무 제한 (대표자 결정 2026-12-09, 결정 6).
 * - 매장 서비스는 무료·유료 등급 없이 구독 하나로 모든 기능을 쓴다(구독 정책 2026-12-09). 공급자·협업체 업무공간은 이용료가 없다.
 * - 구독 기간에만 서비스를 쓴다. 제한 중에는 업무·업무 AI·외부 AI(MCP) 도구를 모두 막는다(MCP 조회 도구 포함).
 * - 구독이 없거나(pending) 만료(expired)되면 업무를 자동으로 제한한다.
 *   결제 실패(past_due)는 7일 동안 다시 결제를 시도하고 안내한다. 그동안은 업무를 쓸 수 있다.
 * - 제한 중에도(계약 종료 절차는 일반 이용과 구분): 로그인, 웹 화면의 기존 자료 조회·내보내기(자료 반환), 재구독·결제수단 변경, 계약 해지, 양도, 탈퇴 신청은 된다.
 * - 만료만으로 자료를 지우지 않는다. 다시 구독하면 그대로 이어서 쓴다.
 * 결제(토스)를 받을 수 없는 동안에는 제한하지 않는다(SUBSCRIPTION_ENFORCEMENT, app.ts 에서 정한다).
 */
const enforced = new WeakMap<Db, boolean>();

export function configureServiceGate(db: Db, on: boolean) {
  enforced.set(db, on);
}

/** 구독 상품이 없는 서비스(retailtok)는 구독 안내·단계를 보이지 않는다 */
const noSubscription = new WeakSet<Db>();
export function configureSubscriptionOffered(db: Db, offered: boolean) {
  if (offered) noSubscription.delete(db);
  else noSubscription.add(db);
}
export const subscriptionOffered = (db: Db) => !noSubscription.has(db);

export function serviceGateEnforced(db: Db) {
  return Boolean(enforced.get(db));
}

export const USABLE_STATUSES = ['active', 'past_due', 'canceled'] as const;

/** 제한 중에도 허용하는 권한: 조회(*.read), 구독·계약·양도, 사업체 관리(구성원·사업체 정보: 결제·양도를 맡길 사람을 정할 수 있어야 한다) */
const ALWAYS: ReadonlySet<string> = new Set(['billing.manage', 'contract.manage', 'org.transfer', 'org.profile', 'members.invite', 'members.approve']);
export function allowedWhenLimited(p: Permission) {
  return p.endsWith('.read') || ALWAYS.has(p);
}

/** 매장 업무가 제한된 상태인지. 제한을 쓰지 않으면 항상 false */
export async function storeServiceLimited(db: Db, orgId: string): Promise<boolean> {
  if (!enforced.get(db)) return false;
  const sub = await db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, orgId), columns: { status: true } });
  return !sub || !(USABLE_STATUSES as readonly string[]).includes(sub.status);
}

export const subscriptionRequired = () =>
  new AppError(
    403,
    'SUBSCRIPTION_REQUIRED',
    '구독이 없거나 끝나 업무 이용이 제한되었습니다. 기존 자료 조회·내보내기와 재구독은 할 수 있습니다.',
    "'구독·결제'에서 결제수단을 등록하면 이전 환경 그대로 다시 이용할 수 있습니다.",
  );
