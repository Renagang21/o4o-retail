import { describe, expect, it } from 'vitest';
import { can } from '../src/ai/tools.js';
import { allowedWhenLimited } from '../src/http/service-gate.js';
import type { OrgScope } from '../src/http/context.js';

/** 구독 정책(2026-12-09): 제한 중에는 업무 AI·외부 AI 도구를 모두 막고, 웹 화면의 조회·내보내기·계약 절차만 남긴다 */
describe('구독 제한과 AI 도구', () => {
  const scope = (serviceLimited: boolean) => ({ org: { id: 'x', kind: 'store', name: '매장', status: 'active' }, role: 'owner', serviceLimited }) as unknown as OrgScope;
  it('제한 중이면 조회 도구도 AI 로는 쓰지 않는다', () => {
    expect(can(scope(false), 'listings.read')).toBe(true);
    expect(can(scope(true), 'listings.read')).toBe(false);
    expect(can(scope(true), 'org.read')).toBe(false);
  });
  it('웹 화면에서는 조회(자료 반환)·계약·결제·양도가 남는다', () => {
    for (const p of ['listings.read', 'billing.manage', 'contract.manage', 'org.transfer'] as const) expect(allowedWhenLimited(p)).toBe(true);
    for (const p of ['listings.write', 'orders.submit', 'ai.use', 'pc.use', 'content.write'] as const) expect(allowedWhenLimited(p)).toBe(false);
  });
});
