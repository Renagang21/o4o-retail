import type { MemberRole, OrgKind } from '@o4o-retail/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { kindLabel, roleLabel, type MembershipView } from '../api';
import { Badge } from '../ui';
import { Billing } from './Billing';
import { Channels } from './Channels';
import { Contents } from './Content';
import { StoreFundings, StoreRecruitments, SupplierCampaigns, SupplierFundings, SupplierRecruitments } from './Cooperation';
import { ExcelImport } from './ExcelImport';
import { Ledger } from './Ledger';
import { StoreData } from './StoreData';
import { CoopApplications, CoopNotices, CoopProfile, StoreCooperatives } from './Cooperatives';
import { CoopOrders, CoopProposals, SupplierCoopProposals } from './CoopSupply';
import { Members } from './Members';
import { OrgProfile } from './OrgProfile';
import { Contract } from './Policies';
import { Orders } from './Orders';
import { Notifications } from './Notifications';
import { SupplierOrders } from './SupplierOrders';
import { Assistant } from './Assistant';
import { Activity, HomeSignals, Onboarding } from './Activity';
import { PcWork } from './Pc';
import { Products } from './Products';
import { SupplierImport } from './SupplierImport';

/** 메뉴 묶음(R3): 사업체 종류마다 보이는 메뉴만 묶음별로 나란히 보인다 */
const groupOrder = ['업무', '자료·채널', '협력', '도구', '관리'] as const;
type Group = (typeof groupOrder)[number];

interface Tab {
  id: string;
  group: Group;
  label: string;
  kinds: OrgKind[];
  roles: MemberRole[];
  render: (m: MembershipView) => ReactNode;
}

/** 권한 표(apps/api/src/http/permissions.ts)와 같은 기준으로 메뉴를 보인다. 서버가 최종 판단한다. */
const tabs: Tab[] = [
  { id: 'products', group: '업무', label: '취급상품', kinds: ['store'], roles: ['owner', 'manager', 'staff'], render: (m) => <Products m={m} /> },
  { id: 'excel', group: '업무', label: '엑셀로 추가', kinds: ['store'], roles: ['owner', 'manager'], render: (m) => <ExcelImport m={m} /> },
  { id: 'ledger', group: '자료·채널', label: '거래장', kinds: ['store'], roles: ['owner', 'manager'], render: (m) => <Ledger m={m} /> },
  { id: 'sales', group: '자료·채널', label: '판매·재고', kinds: ['store'], roles: ['owner', 'manager'], render: (m) => <StoreData m={m} /> },
  { id: 'contents', group: '자료·채널', label: '콘텐츠', kinds: ['store'], roles: ['owner', 'manager', 'staff'], render: (m) => <Contents m={m} /> },
  { id: 'channels', group: '자료·채널', label: '공개 채널', kinds: ['store'], roles: ['owner', 'manager', 'staff'], render: (m) => <Channels m={m} /> },
  { id: 'orders', group: '업무', label: '발주', kinds: ['store'], roles: ['owner', 'manager', 'staff'], render: (m) => <Orders m={m} /> },
  { id: 'supplier-orders', group: '업무', label: '받은 발주', kinds: ['supplier'], roles: ['owner', 'manager', 'staff'], render: (m) => <SupplierOrders m={m} /> },
  { id: 'offers', group: '업무', label: '공급 상품', kinds: ['supplier'], roles: ['owner', 'manager', 'staff'], render: (m) => <SupplierImport m={m} /> },
  { id: 'supplier-contents', group: '자료·채널', label: '콘텐츠', kinds: ['supplier'], roles: ['owner', 'manager', 'staff'], render: (m) => <Contents m={m} /> },
  { id: 'supplier-products', group: '업무', label: '상품 등록', kinds: ['supplier'], roles: ['owner', 'manager'], render: (m) => <Products m={m} /> },
  { id: 'recruitments', group: '협력', label: '공급자 모집', kinds: ['store'], roles: ['owner', 'manager', 'staff'], render: (m) => <StoreRecruitments m={m} /> },
  { id: 'fundings', group: '협력', label: '펀딩', kinds: ['store'], roles: ['owner', 'manager'], render: (m) => <StoreFundings m={m} /> },
  { id: 'supply-proposals', group: '협력', label: '협업체 공급 제안', kinds: ['supplier'], roles: ['owner', 'manager', 'staff'], render: (m) => <SupplierCoopProposals m={m} /> },
  { id: 'supplier-recruitments', group: '협력', label: '판매 매장 모집', kinds: ['supplier'], roles: ['owner', 'manager', 'staff'], render: (m) => <SupplierRecruitments m={m} /> },
  { id: 'supplier-fundings', group: '협력', label: '펀딩', kinds: ['supplier'], roles: ['owner', 'manager'], render: (m) => <SupplierFundings m={m} /> },
  { id: 'campaigns', group: '협력', label: '크리에이터 캠페인', kinds: ['supplier'], roles: ['owner', 'manager'], render: (m) => <SupplierCampaigns m={m} /> },
  { id: 'coops', group: '협력', label: '협업체', kinds: ['store'], roles: ['owner', 'manager', 'staff'], render: (m) => <StoreCooperatives m={m} /> },
  { id: 'coop-profile', group: '자료·채널', label: '협업체 소개', kinds: ['cooperative'], roles: ['owner', 'manager'], render: (m) => <CoopProfile m={m} /> },
  { id: 'coop-proposals', group: '업무', label: '공급 제안', kinds: ['cooperative'], roles: ['owner', 'manager', 'staff'], render: (m) => <CoopProposals m={m} /> },
  { id: 'coop-members', group: '업무', label: '참여 매장', kinds: ['cooperative'], roles: ['owner', 'manager'], render: (m) => <CoopApplications m={m} /> },
  { id: 'coop-orders', group: '업무', label: '발주 집계', kinds: ['cooperative'], roles: ['owner', 'manager'], render: (m) => <CoopOrders m={m} /> },
  { id: 'coop-materials', group: '자료·채널', label: '자료', kinds: ['cooperative'], roles: ['owner', 'manager', 'staff'], render: (m) => <Contents m={m} /> },
  { id: 'coop-notices', group: '자료·채널', label: '공지', kinds: ['cooperative'], roles: ['owner', 'manager'], render: (m) => <CoopNotices m={m} /> },
  { id: 'billing', group: '관리', label: '구독·결제', kinds: ['store'], roles: ['owner', 'manager'], render: (m) => <Billing m={m} /> },
  { id: 'assistant', group: '도구', label: '업무 AI', kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager', 'staff'], render: (m) => <Assistant m={m} /> },
  { id: 'pc', group: '도구', label: '매장 PC', kinds: ['store', 'supplier'], roles: ['owner', 'manager', 'staff'], render: (m) => <PcWork m={m} /> },
  { id: 'contract', group: '관리', label: '계약·해지', kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager'], render: (m) => <Contract m={m} /> },
  { id: 'profile', group: '관리', label: '사업체 정보', kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager'], render: (m) => <OrgProfile m={m} /> },
  { id: 'members', group: '관리', label: '구성원', kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager'], render: (m) => <Members m={m} /> },
  { id: 'activity', group: '관리', label: '활동 기록', kinds: ['store', 'supplier', 'cooperative'], roles: ['owner'], render: (m) => <Activity m={m} /> },
];

export function OrgWorkspace({ m, only, exclude }: { m: MembershipView; only?: string[] | undefined; exclude?: string[] | undefined }) {
  const visible = tabs.filter(
    (t) => t.kinds.includes(m.kind) && t.roles.includes(m.role) && (!only || only.includes(t.id)) && !exclude?.includes(t.id),
  );
  // 카드 등록창에서 돌아오면 구독·결제 화면을 연다.
  const [tab, setTab] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return q.has('billing') ? 'billing' : (q.get('tab') ?? visible[0]?.id);
  });
  // 다른 화면에서 탭을 바꿔 달라고 할 때 (예: 매장 PC → 엑셀로 추가)
  useEffect(() => {
    const go = (e: Event) => setTab((e as CustomEvent<string>).detail);
    window.addEventListener('o4o:tab', go);
    return () => window.removeEventListener('o4o:tab', go);
  }, []);
  const current = visible.find((t) => t.id === tab) ?? visible[0];

  return (
    <div className="page">
      <header className="page-head">
        <h1>{m.name}</h1>
        <Badge>{kindLabel[m.kind]}</Badge>
        <Badge tone="ok">{roleLabel[m.role]}</Badge>
        <Notifications m={m} />
      </header>
      {m.serviceLimited && (
        <div className="notice-band warn" role="status">
          <strong>구독이 없거나 끝나 업무 이용이 제한되었습니다.</strong> 기존 자료 조회·내보내기, 재구독·결제수단 변경, 해지·양도는 할 수 있습니다.
          홈페이지·QR·TV·태블릿 공개 화면도 멈춰 있으며, 자료와 공개 주소는 그대로 보관됩니다.{' '}
          {visible.some((t) => t.id === 'billing') && (
            <button className="link" onClick={() => setTab('billing')}>
              구독·결제로 가기
            </button>
          )}
        </div>
      )}
      <Onboarding key={`onb-${current?.id}`} m={m} tabs={visible.map((t) => t.id)} onOpen={setTab} />
      <HomeSignals key={current?.id} m={m} tabs={visible.map((t) => t.id)} onOpen={setTab} />
      {visible.length > 1 && (
        <div className="tabs tabs-grouped" role="tablist">
          {groupOrder.map((g) => {
            const inGroup = visible.filter((t) => t.group === g);
            if (!inGroup.length) return null;
            return (
              <div key={g} className="tab-group" role="presentation">
                <span className="tab-group-label" aria-hidden="true">
                  {g}
                </span>
                {inGroup.map((t) => (
                  <button key={t.id} role="tab" aria-selected={t.id === current?.id} className={t.id === current?.id ? 'is-active' : ''} onClick={() => setTab(t.id)}>
                    {t.label}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {current ? current.render(m) : <p className="lead">이 역할로 할 수 있는 업무가 아직 없습니다.</p>}
    </div>
  );
}
