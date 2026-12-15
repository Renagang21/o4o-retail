import { memberRoles, orgKinds, permissions } from '@o4o-retail/shared';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * 권한 표 고정(Core organization 계약, STAGE 5 S5-A·K8).
 * 권한 하나의 사업체 종류·역할을 바꾸면 이 시험이 실패한다. 의도한 변경이면 아래 표를 고치고,
 * PR·CHECK 에 'Core 계약 변경(권한 의미)'과 소비처(서버 requireOrg·내장 AI·외부 AI 도구 목록·웹 메뉴·단추)를 적는다.
 * 표기: 종류 S=매장 P=공급자 C=협업체 / 역할 o=경영자 m=관리자 s=직원
 */
const EXPECTED: Record<string, string> = {
  'org.read': 'SPC/oms',
  'org.profile': 'SPC/om',
  'members.read': 'SPC/om',
  'members.invite': 'SPC/om',
  'members.approve': 'SPC/o',
  'products.submit': 'SP/om',
  'listings.read': 'S/oms',
  'listings.write': 'S/om',
  'orders.read': 'S/oms',
  'orders.write': 'S/oms',
  'orders.submit': 'S/om',
  'supplier_orders.read': 'P/oms',
  'supplier_orders.manage': 'P/om',
  'cooperatives.apply': 'S/o',
  'billing.read': 'S/om',
  'contract.read': 'SPC/om',
  'contract.manage': 'SPC/o',
  'billing.manage': 'S/o',
  'products.info.submit': 'SP/om',
  'offers.read': 'P/oms',
  'offers.write': 'P/om',
  'ledger.read': 'S/om',
  'ledger.write': 'S/om',
  'sales.read': 'S/om',
  'sales.write': 'S/om',
  'sales.settings': 'S/o',
  'content.read': 'SPC/oms',
  'content.write': 'SPC/om',
  'content.import': 'S/om',
  'channels.read': 'S/oms',
  'channels.manage': 'S/om',
  'consult.handle': 'S/oms',
  'messages.read': 'S/oms',
  'messages.write': 'S/oms',
  'recruitments.read': 'SP/oms',
  'recruitments.manage': 'P/om',
  'recruitments.apply': 'S/o',
  'fundings.read': 'SP/om',
  'fundings.manage': 'P/om',
  'fundings.join': 'S/o',
  'campaigns.manage': 'P/om',
  'pc.use': 'SP/oms',
  'pc.manage': 'SP/om',
  'cooperatives.decide': 'C/om',
  'coop.profile': 'C/om',
  'supply_proposals.read': 'P/oms',
  'supply_proposals.manage': 'P/om',
  'coop_proposals.read': 'C/oms',
  'coop_proposals.decide': 'C/om',
  'coop_orders.read': 'C/om',
  'coop_notices.manage': 'C/om',
  'coop_notices.read': 'S/oms',
  'org.transfer': 'SPC/o',
  'ai.use': 'SPC/oms',
  'activity.read': 'SPC/o',
};

const k = { store: 'S', supplier: 'P', cooperative: 'C' } as const;
const r = { owner: 'o', manager: 'm', staff: 's' } as const;

describe('권한 표', () => {
  it('모든 권한의 사업체 종류·역할이 고정 표와 같다', () => {
    const actual = Object.fromEntries(
      Object.entries(permissions).map(([p, v]) => [p, `${(v.kinds as readonly (keyof typeof k)[]).map((x) => k[x]).join('')}/${(v.roles as readonly (keyof typeof r)[]).map((x) => r[x]).join('')}`]),
    );
    expect(actual).toEqual(EXPECTED);
  });

  it('종류·역할 목록이 정해진 순서로 쓰인다(표기 비교가 순서에 흔들리지 않게)', () => {
    for (const v of Object.values(permissions)) {
      expect([...v.kinds]).toEqual(orgKinds.filter((x) => (v.kinds as readonly string[]).includes(x)));
      expect([...v.roles]).toEqual(memberRoles.filter((x) => (v.roles as readonly string[]).includes(x)));
    }
  });

  it('웹 메뉴 항목은 권한 이름으로 보이고, 종류·역할을 따로 적지 않는다', () => {
    const menu = readFileSync(new URL('../../web/src/shell/workspaceMenu.tsx', import.meta.url), 'utf8');
    const items = [...menu.matchAll(/\{ id: '([^']+)', label: '[^']+', perm: '([^']+)'/g)];
    expect(items.length).toBeGreaterThan(30);
    for (const [, , perm] of items) expect(Object.keys(permissions)).toContain(perm);
    expect(menu).not.toMatch(/\bkinds:\s*\[/);
    expect(menu).not.toMatch(/\broles:\s*(ALL|LEAD|\[)/);
  });
});
