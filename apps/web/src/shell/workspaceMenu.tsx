import { hasPermission, type CoopFeatureKey, type OrgKind, type Permission, type SpaceKey, type WorkItemId } from '@o4o-retail/shared';
import type { ReactNode } from 'react';
import type { MembershipView } from '../api';
import { spaceOff, subscriptionOffered } from '../site';
import { Activity } from '../pages/Activity';
import { Assistant } from '../pages/Assistant';
import { Billing } from '../pages/Billing';
import { Channels } from '../pages/Channels';
import { Contents } from '../pages/Content';
import { CustomerMessages } from '../pages/CustomerMessages';
import { StoreFundings, StoreRecruitments, SupplierCampaigns, SupplierFundings, SupplierRecruitments } from '../pages/Cooperation';
import { CoopApplications, CoopNotices, CoopProfile, StoreCooperatives } from '../pages/Cooperatives';
import { CoopOrders, CoopProposals, SupplierCoopProposals } from '../pages/CoopSupply';
import { ExcelImport } from '../pages/ExcelImport';
import { Ledger } from '../pages/Ledger';
import { Members } from '../pages/Members';
import { Orders } from '../pages/Orders';
import { OrgProfile } from '../pages/OrgProfile';
import { PcWork } from '../pages/Pc';
import { Contract } from '../pages/Policies';
import { Products } from '../pages/Products';
import { StoreData } from '../pages/StoreData';
import { SupplierImport } from '../pages/SupplierImport';
import { SupplierOrders } from '../pages/SupplierOrders';

/*
 * 사업체 업무 메뉴 정의(WO-O4O-RETAIL-WORKSPACE-ARCHITECTURE-V2 PR-B) — 메뉴 배치는 이 파일 한 곳에서 정한다.
 * 위쪽 업무 영역 → 영역의 세부 항목 → 항목마다 보이는 사업체 종류·역할. 오른쪽 보조 메뉴는 사업체 관리.
 * 항목 id 는 예전 탭 id 와 같다: 처리할 일·첫 사용 안내(서버가 tab 으로 알려줌)·알림·옛 주소(?tab=)가 그대로 맞는다.
 * 보이는지는 서버와 같은 권한 표(shared permissions)로 정하고, 서버가 최종 판단한다.
 */

export interface MenuItem {
  id: WorkItemId;
  label: string;
  /** 이 항목을 보는 권한(권한 표 packages/shared/src/permissions.ts). 사업체 종류는 아래 MENUS 에 넣은 메뉴로 정한다 */
  perm: Permission;
  /** 다른 공간에서 하는 업무: 그 공간으로 이동한다(상품 런칭·크리에이터 캠페인, 중복 화면 없음) */
  space?: Extract<SpaceKey, 'funding' | 'campaign'>;
  /** 협업체가 이 제공 기능을 끄면 숨긴다(이미 쓴 글·자료는 남는다. 대표자 결정 2026-12-11, 8-1) */
  coopFeature?: CoopFeatureKey;
  render: (m: MembershipView) => ReactNode;
}

const ITEMS: MenuItem[] = [
  // 매장
  { id: 'products', label: '취급상품', perm: 'listings.read', render: (m) => <Products m={m} /> },
  { id: 'excel', label: '엑셀로 추가', perm: 'listings.write', render: (m) => <ExcelImport m={m} /> },
  { id: 'orders', label: '발주', perm: 'orders.read', render: (m) => <Orders m={m} /> },
  { id: 'ledger', label: '거래장', perm: 'ledger.read', render: (m) => <Ledger m={m} /> },
  { id: 'sales', label: '판매·재고', perm: 'sales.read', render: (m) => <StoreData m={m} /> },
  { id: 'contents', label: '우리 자료함', perm: 'content.read', render: (m) => <Contents m={m} view="library" /> },
  { id: 'contents-shared', label: '공급자 자료 가져오기', perm: 'content.import', render: (m) => <Contents m={m} view="shared" /> },
  { id: 'channels', label: 'QR', perm: 'channels.read', render: (m) => <Channels m={m} section="qr" /> },
  { id: 'channel-screen', label: 'TV·태블릿 화면', perm: 'channels.read', render: (m) => <Channels m={m} section="screen" /> },
  { id: 'channel-calls', label: '직원 호출', perm: 'consult.handle', render: (m) => <Channels m={m} section="calls" /> },
  { id: 'customer-messages', label: '고객 문의', perm: 'messages.read', render: (m) => <CustomerMessages m={m} /> },
  { id: 'channel-site', label: '홈페이지', perm: 'channels.read', render: (m) => <Channels m={m} section="site" /> },
  { id: 'coops', label: '협업체', perm: 'coop_notices.read', render: (m) => <StoreCooperatives m={m} /> },
  { id: 'recruitments', label: '공급자 모집', perm: 'recruitments.read', render: (m) => <StoreRecruitments m={m} /> },
  { id: 'launches', label: '상품 런칭 참여', perm: 'fundings.read', space: 'funding', render: (m) => <StoreFundings m={m} /> },
  { id: 'billing', label: '구독·결제', perm: 'billing.read', render: (m) => <Billing m={m} /> },
  // 공급자
  { id: 'supplier-orders', label: '받은 발주', perm: 'supplier_orders.read', render: (m) => <SupplierOrders m={m} /> },
  { id: 'offers', label: '공급 상품', perm: 'offers.read', render: (m) => <SupplierImport m={m} /> },
  { id: 'supplier-products', label: '상품 등록', perm: 'products.submit', render: (m) => <Products m={m} /> },
  { id: 'supplier-contents', label: '콘텐츠', perm: 'content.read', render: (m) => <Contents m={m} /> },
  { id: 'supply-proposals', label: '협업체 공급 제안', perm: 'supply_proposals.read', render: (m) => <SupplierCoopProposals m={m} /> },
  { id: 'supplier-recruitments', label: '판매 매장 모집', perm: 'recruitments.read', render: (m) => <SupplierRecruitments m={m} /> },
  { id: 'supplier-launches', label: '상품 런칭 등록', perm: 'fundings.read', space: 'funding', render: (m) => <SupplierFundings m={m} /> },
  { id: 'campaigns', label: '크리에이터 캠페인', perm: 'campaigns.manage', space: 'campaign', render: (m) => <SupplierCampaigns m={m} /> },
  // 협업체
  { id: 'coop-proposals', label: '공급 제안', perm: 'coop_proposals.read', render: (m) => <CoopProposals m={m} /> },
  { id: 'coop-orders', label: '발주 집계', perm: 'coop_orders.read', render: (m) => <CoopOrders m={m} /> },
  { id: 'coop-members', label: '참여 매장', perm: 'cooperatives.decide', render: (m) => <CoopApplications m={m} /> },
  { id: 'coop-materials', label: '자료', perm: 'content.read', coopFeature: 'materials', render: (m) => <Contents m={m} /> },
  { id: 'coop-notices', label: '공지', perm: 'coop_notices.manage', coopFeature: 'notices', render: (m) => <CoopNotices m={m} /> },
  { id: 'coop-profile', label: '협업체 소개', perm: 'coop.profile', render: (m) => <CoopProfile m={m} /> },
  // 공통
  { id: 'assistant', label: '업무 AI', perm: 'ai.use', render: (m) => <Assistant m={m} /> },
  { id: 'pc', label: '매장 PC', perm: 'pc.use', render: (m) => <PcWork m={m} /> },
  { id: 'profile', label: '사업체 정보', perm: 'org.profile', render: (m) => <OrgProfile m={m} /> },
  { id: 'members', label: '구성원', perm: 'members.read', render: (m) => <Members m={m} /> },
  { id: 'activity', label: '활동 기록', perm: 'activity.read', render: (m) => <Activity m={m} /> },
  { id: 'contract', label: '계약·해지', perm: 'contract.read', render: (m) => <Contract m={m} /> },
];

export const HOME = 'home';
export const MANAGE = 'manage';

export interface MenuArea {
  id: string;
  label: string;
  /** 휴대폰처럼 좁은 화면의 짧은 이름 */
  short: string;
  items: WorkItemId[];
}

interface KindMenu {
  home: string;
  areas: MenuArea[];
  manage: { label: string; items: WorkItemId[] };
}

const MENUS: Record<OrgKind, KindMenu> = {
  store: {
    home: '매장 홈',
    areas: [
      { id: 'trade', label: '상품·거래', short: '상품·거래', items: ['products', 'excel', 'orders', 'ledger', 'sales'] },
      { id: 'content', label: '매장 콘텐츠', short: '콘텐츠', items: ['contents', 'contents-shared'] },
      { id: 'channel', label: '매장 운영·활용', short: '운영·활용', items: ['channels', 'channel-screen', 'channel-calls', 'customer-messages', 'channel-site'] },
      { id: 'coop', label: '사업 협력', short: '협력', items: ['coops', 'recruitments', 'launches'] },
      { id: 'ai', label: 'AI·업무 자동화', short: 'AI·자동화', items: ['assistant', 'pc'] },
    ],
    manage: { label: '매장 관리', items: ['profile', 'members', 'activity', 'billing', 'contract'] },
  },
  supplier: {
    home: '공급자 홈',
    areas: [
      { id: 'trade', label: '상품·주문', short: '상품·주문', items: ['supplier-orders', 'offers', 'supplier-products'] },
      { id: 'content', label: '콘텐츠', short: '콘텐츠', items: ['supplier-contents'] },
      { id: 'coop', label: '사업 협력', short: '협력', items: ['supply-proposals', 'supplier-recruitments', 'supplier-launches', 'campaigns'] },
      { id: 'ai', label: 'AI·업무 자동화', short: 'AI·자동화', items: ['assistant', 'pc'] },
    ],
    manage: { label: '공급자 관리', items: ['profile', 'members', 'activity', 'contract'] },
  },
  cooperative: {
    home: '협업체 홈',
    areas: [
      { id: 'supply', label: '공급·발주', short: '공급·발주', items: ['coop-proposals', 'coop-orders'] },
      { id: 'members', label: '회원 매장', short: '회원 매장', items: ['coop-members'] },
      { id: 'materials', label: '자료·공지', short: '자료·공지', items: ['coop-materials', 'coop-notices', 'coop-profile'] },
      { id: 'ai', label: 'AI 업무', short: 'AI', items: ['assistant'] },
    ],
    manage: { label: '협업체 관리', items: ['profile', 'members', 'activity', 'contract'] },
  },
};

const byId = new Map(ITEMS.map((i) => [i.id, i]));

/** 이 소속(종류·역할)으로 볼 수 있는 메뉴. 항목이 하나도 없는 영역은 뺀다 */
export function menuFor(m: Pick<MembershipView, 'kind' | 'role' | 'coopFeatures'>) {
  const menu = MENUS[m.kind];
  const shown = (i: MenuItem) =>
    hasPermission(m.kind, m.role, i.perm) && (!i.coopFeature || m.coopFeatures?.[i.coopFeature] !== false) && (i.id !== 'billing' || subscriptionOffered()) && !(i.space && spaceOff(i.space));
  const pick = (ids: WorkItemId[]) => ids.map((id) => byId.get(id)).filter((i): i is MenuItem => !!i && shown(i));
  const areas = menu.areas.map((a) => ({ ...a, list: pick(a.items) })).filter((a) => a.list.length > 0);
  const manage = { ...menu.manage, list: pick(menu.manage.items) };
  return { home: menu.home, areas, manage, items: [...areas.flatMap((a) => a.list), ...manage.list] };
}
export type Menu = ReturnType<typeof menuFor>;

/** 항목이 속한 영역(보조 메뉴 항목은 MANAGE) */
export function areaOf(menu: Menu, itemId: string): string | null {
  if (menu.manage.list.some((i) => i.id === itemId)) return MANAGE;
  return menu.areas.find((a) => a.list.some((i) => i.id === itemId))?.id ?? null;
}

/** 상품 런칭·캠페인 공간에서 보이는 항목: 그 공간의 업무만 */
export function spaceItems(m: Pick<MembershipView, 'kind' | 'role' | 'coopFeatures'>, space: 'funding' | 'campaign') {
  return menuFor(m).items.filter((i) => i.space === space);
}
