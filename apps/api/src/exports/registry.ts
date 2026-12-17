import { supplierOrderQuery, type OrgKind } from '@o4o-retail/shared';
import type { Db } from '../db/client.js';
import type { OrgScope } from '../http/context.js';
import { coopOrdersCsv } from '../modules/coop.js';
import { orderLines } from '../modules/ordering.js';
import { programManualsCsv } from '../modules/program-manuals.js';
import { storeDataCsv } from '../modules/store-data.js';
import { campaignsCsv, contentsCsv, coopMembersCsv, coopNoticesCsv, fundingsCsv, listingsCsv, offersCsv, paymentsCsv, recruitmentsCsv, supplyProposalsCsv, tradeLedgerCsv } from './csv.js';

/*
 * 자료 내보내기 등록부. 사업체 자료 묶음 ZIP(계약 해지 자료 반환·평소 보관)은 이 목록에서 그 사업체 종류의 것을 전부 담는다.
 * 새 사업체 자료 표를 만들면 여기에 내보내기를 더하거나, test/data-exports.test.ts 의 제외 목록에 이유를 적는다(시험이 확인한다).
 */
export interface DataExport {
  key: string;
  /** 묶음 안 파일 이름 */
  file: string;
  kinds: readonly OrgKind[];
  /** 담는 DB 표(누락 확인 시험용) */
  tables: readonly string[];
  build: (db: Db, scope: OrgScope) => Promise<string>;
}

const allOrders = () => supplierOrderQuery.parse({});
const coopBy = { product: '상품별', store: '매장별', supplier: '공급자별' } as const;

export const dataExports: readonly DataExport[] = [
  // 매장
  { key: 'listings', file: '매장상품.csv', kinds: ['store'], tables: ['store_listings'], build: listingsCsv },
  { key: 'trade-ledger', file: '사진거래장.csv', kinds: ['store'], tables: ['trade_documents'], build: (db, s) => tradeLedgerCsv(db, s, {}) },
  { key: 'store-orders', file: '발주내역.csv', kinds: ['store'], tables: ['orders'], build: (db, s) => orderLines(db, { storeOrgId: s.org.id }, allOrders()) },
  { key: 'sales', file: '판매기록.csv', kinds: ['store'], tables: ['store_sales_daily'], build: (db, s) => storeDataCsv(db, s.org.id, 'sales') },
  { key: 'stock', file: '재고기록.csv', kinds: ['store'], tables: ['store_stock_snapshots'], build: (db, s) => storeDataCsv(db, s.org.id, 'stock') },
  { key: 'payments', file: '결제내역.csv', kinds: ['store'], tables: ['payments'], build: paymentsCsv },
  { key: 'store-recruitments', file: '판매매장신청.csv', kinds: ['store'], tables: ['recruitment_applications'], build: recruitmentsCsv },
  { key: 'store-fundings', file: '상품런칭참여.csv', kinds: ['store'], tables: ['funding_participants'], build: fundingsCsv },
  // 공급자
  { key: 'supplier-orders', file: '받은발주.csv', kinds: ['supplier'], tables: ['orders'], build: (db, s) => orderLines(db, { supplierOrgId: s.org.id }, allOrders()) },
  { key: 'offers', file: '공급상품.csv', kinds: ['supplier'], tables: ['supplier_offers'], build: offersCsv },
  { key: 'supplier-proposals', file: '협업체공급제안.csv', kinds: ['supplier'], tables: ['coop_supply_proposals'], build: supplyProposalsCsv },
  { key: 'supplier-recruitments', file: '판매매장모집.csv', kinds: ['supplier'], tables: ['recruitments', 'recruitment_applications'], build: recruitmentsCsv },
  { key: 'supplier-fundings', file: '상품런칭.csv', kinds: ['supplier'], tables: ['fundings'], build: fundingsCsv },
  { key: 'campaigns', file: '크리에이터캠페인.csv', kinds: ['supplier'], tables: ['campaigns'], build: campaignsCsv },
  // 매장·공급자
  { key: 'contents', file: '콘텐츠.csv', kinds: ['store', 'supplier'], tables: ['content_items'], build: contentsCsv },
  { key: 'program-manuals', file: 'PC프로그램매뉴얼.csv', kinds: ['store', 'supplier'], tables: ['program_manuals'], build: programManualsCsv },
  // 협업체
  { key: 'coop-members', file: '참여매장.csv', kinds: ['cooperative'], tables: ['cooperative_memberships'], build: coopMembersCsv },
  { key: 'coop-notices', file: '조합공지.csv', kinds: ['cooperative'], tables: ['cooperative_notices'], build: coopNoticesCsv },
  { key: 'coop-proposals', file: '받은공급제안.csv', kinds: ['cooperative'], tables: ['coop_supply_proposals'], build: supplyProposalsCsv },
  ...(['product', 'store', 'supplier'] as const).map(
    (by): DataExport => ({
      key: `coop-orders-${by}`,
      file: `발주집계-${coopBy[by]}.csv`,
      kinds: ['cooperative'],
      tables: ['orders'],
      // 협업체 조건으로 들어온 회원 매장 발주 집계(처음부터 오늘까지)
      build: (db, s) => coopOrdersCsv(db, s.org.id, { by, from: '2000-01-01' }),
    }),
  ),
];

export const exportsFor = (kind: OrgKind) => dataExports.filter((e) => e.kinds.includes(kind));
export const exportByKey = (key: string) => {
  const e = dataExports.find((x) => x.key === key);
  if (!e) throw new Error(`unknown export ${key}`);
  return e;
};
