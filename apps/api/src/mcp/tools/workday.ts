import { aiNotificationKinds, supplyProposalStatuses, updateOrderDraftInput } from '@o4o-retail/shared';
import { z } from 'zod';
import { AppError, conflict } from '../../http/errors.js';
import { listQr, listScreens } from '../../modules/content.js';
import { loadOrder } from '../../modules/catalog.js';
import { listProposals } from '../../modules/coop.js';
import { orderAnalysis, updateOrderDraft } from '../../modules/ordering.js';
import { publicStats } from '../../modules/site.js';
import { finishConsultRequest } from '../../modules/store-channels.js';
import { homeSignals } from '../../modules/workspace.js';
import { listNotifications } from '../../notify.js';
import { OVERWRITE, READ, tool, CREATE } from '../define.js';

const aiKinds = new Set<string>(aiNotificationKinds);

const period = {
  from: z.iso.date().optional().describe('시작일 YYYY-MM-DD(한국 날짜). 비우면 끝일 전 29일'),
  to: z.iso.date().optional().describe('끝일 YYYY-MM-DD. 비우면 오늘. 최대 1년'),
};
const periodCheck = (q: { from?: string; to?: string }) => {
  if (q.from && q.to && q.from > q.to) throw new AppError(400, 'INVALID_PERIOD', '시작일이 끝일보다 늦습니다.', '시작일과 끝일을 바꿔 다시 요청하세요.');
  return q;
};

/**
 * 하루 업무와 마무리 안내(V2 W3): 오늘 처리할 일·발주 초안 고치기·발주 분석·공급 제안·매장 화면·직원 호출.
 * 모두 웹 화면과 같은 업무 함수를 부른다. 보내기·게시·승인은 화면에서 한다(screenUrl 로 안내).
 */
export const workdayTools = [
  tool({
    name: 'get_today_tasks',
    consent: 'retail:read',
    permission: 'org.read',
    description:
      '오늘 처리할 일(승인 대기 구성원·보내지 않은 발주 초안·받음 확인할 발주·확정 안 한 거래명세서·직원 호출·접수/출고할 발주·재고 부족·모집 신청·PC 확인 대기 등)과 최근 알림을 봅니다. 항목마다 그 일을 마무리할 웹 화면 주소(screenUrl)가 있습니다. 하루 업무를 시작할 때 먼저 부르세요.',
    input: {},
    hints: READ,
    output: {
      fields: {
        tasks: '처리할 일(key·label·count·screenUrl). 없으면 빈 목록',
        notifications: '최근 업무 알림(unread 수·items 최대 10건: kind·message·date·unread). 결제·구독 알림은 웹 화면에서 봅니다',
        screenUrl: '이 사업체 웹 업무 화면',
        nextAction: '다음에 할 일',
      },
    },
    handle: async ({ db, scope, screenUrl }) => {
      const signals = await homeSignals(db, scope);
      const n = await listNotifications(db, scope);
      return {
        tasks: signals.map((s) => ({ key: s.key, label: s.label, count: s.count, screenUrl: screenUrl(s.tab) })),
        // 외부 AI 에는 허용한 종류만, 업무 내용 칸만 보낸다(결제·구독 알림과 내부 대상 표지는 빼고)
        notifications: {
          unread: n.items.filter((i) => i.unread && aiKinds.has(i.kind)).length,
          items: n.items
            .filter((i) => aiKinds.has(i.kind))
            .slice(0, 10)
            .map((i) => ({ kind: i.kind, message: i.message, date: i.createdAt, unread: i.unread })),
        },
        screenUrl: screenUrl(),
        nextAction: signals.length
          ? '항목마다 사용자에게 알려 주고, 보내기·확정·승인처럼 화면에서 할 일은 그 screenUrl 로 안내하세요.'
          : '지금 처리할 일이 없습니다.',
      };
    },
  }),
  tool({
    name: 'update_order_draft',
    consent: 'retail:write',
    permission: 'orders.write',
    description:
      '발주 초안의 품목을 통째로 바꿉니다(추가·수량 변경·빼기 모두 전체 품목 목록으로). 먼저 get_order 로 지금 품목과 updatedAt 을 보고 사용자와 바꿀 내용을 확인한 뒤, 남길 품목 전체와 expectedUpdatedAt 을 보내세요. 보낸 발주는 고칠 수 없습니다. 공급자에게 보내기는 사용자가 화면에서 합니다.',
    input: {
      orderId: z.uuid(),
      ...updateOrderDraftInput.shape,
      expectedUpdatedAt: z.string().optional().describe('get_order 의 updatedAt. 그사이 화면 등에서 바뀌었으면 고치지 않습니다'),
    },
    hints: OVERWRITE(true),
    output: { fields: { order: '바뀐 발주 초안', nextAction: '다음에 할 일' } },
    handle: async ({ db, scope, screenUrl }, { orderId, expectedUpdatedAt, ...input }) => {
      if (expectedUpdatedAt) {
        const cur = (await loadOrder(db, scope.org.id, orderId)) as { updatedAt: Date | string };
        if (new Date(cur.updatedAt).getTime() !== new Date(expectedUpdatedAt).getTime()) {
          throw conflict('ORDER_CHANGED', '그사이 발주 초안이 바뀌었습니다.', 'get_order 로 지금 품목을 다시 보고 사용자와 확인한 뒤 다시 보내세요.');
        }
      }
      const order = await updateOrderDraft(db, scope, orderId, input);
      return { order, nextAction: `사용자에게 화면에서 내용을 확인하고 공급자에게 보내도록 안내하세요: ${screenUrl('orders')}` };
    },
  }),
  tool({
    name: 'get_order_analysis',
    consent: 'retail:read',
    permission: 'orders.read',
    description: '매장 발주 분석: 기간(기본 최근 30일) 동안 보낸 발주(거절·취소 제외)를 공급자별·상품별·날짜별 금액과 수량으로 봅니다. 금액은 보낼 때 고정한 공급가 기준입니다.',
    input: period,
    hints: READ,
    output: { fields: { from: '시작일', to: '끝일', totals: '합계(발주 수·수량·금액)', byCounterpart: '공급자별', byProduct: '상품별', byDay: '날짜별' } },
    handle: ({ db, scope }, q) => orderAnalysis(db, { storeOrgId: scope.org.id }, periodCheck(q), new Date()),
  }),
  tool({
    name: 'get_supplier_order_analysis',
    consent: 'retail:read',
    permission: 'supplier_orders.read',
    description: '공급자: 받은 발주 분석. 기간(기본 최근 30일) 동안 매장별·상품별·날짜별 금액과 수량을 봅니다(거절·취소 제외).',
    input: period,
    hints: READ,
    output: { fields: { from: '시작일', to: '끝일', totals: '합계(발주 수·수량·금액)', byCounterpart: '매장별', byProduct: '상품별', byDay: '날짜별' } },
    handle: ({ db, scope }, q) => orderAnalysis(db, { supplierOrgId: scope.org.id }, periodCheck(q), new Date()),
  }),
  tool({
    name: 'list_my_supply_proposals',
    consent: 'retail:read',
    permission: 'supply_proposals.read',
    description: '공급자: 내가 협업체에 보낸 공급 제안(조합가·이벤트 공급)과 상태(검토 대기·적용 중·반려·철회·종료)를 봅니다. 제안 보내기·철회·종료는 화면에서 합니다.',
    input: { status: z.enum(supplyProposalStatuses).optional() },
    hints: READ,
    output: { list: '공급 제안(협업체·상태·조건·품목·결정 메모)' },
    handle: ({ db, scope }, { status }) => listProposals(db, { supplierOrgId: scope.org.id, status }),
  }),
  tool({
    name: 'list_store_channels',
    consent: 'content:read',
    permission: 'channels.read',
    description:
      '매장의 손님 안내 채널을 봅니다: QR 코드(대상·사용 여부·차단), 매장 화면(TV·태블릿: 이름·켜짐·직원 호출 사용·마지막 연결), 최근 30일 공개 페이지 방문 수(홈페이지·콘텐츠). QR·화면 만들기와 바꾸기는 화면에서 합니다.',
    input: {},
    hints: READ,
    output: { fields: { qrCodes: 'QR 코드', screens: '매장 화면(TV·태블릿)', views30d: '최근 30일 방문 수(홈페이지·콘텐츠)', screenUrl: '채널 관리 화면' } },
    handle: async ({ db, scope, publicOrigin, screenUrl }) => {
      const qr = await listQr(db, scope);
      // 화면 주소에는 직원 호출을 부를 수 있는 화면 키가 들어 있어 외부 AI 에는 넘기지 않는다
      const screens = (await listScreens(db, scope)).map(({ path: _key, items, ...s }) => ({ ...s, itemCount: Array.isArray(items) ? items.length : 0 }));
      const stats = await publicStats(db, scope.org.id, 30);
      return {
        qrCodes: qr.map((q) => ({ ...q, url: q.url, publicUrl: `${publicOrigin}${q.path}` })),
        screens,
        views30d: { totals: stats.totals, contents: stats.contents.slice(0, 10), sitePages: stats.sitePages.slice(0, 10) },
        screenUrl: screenUrl('channels'),
      };
    },
  }),
  tool({
    name: 'complete_consult_request',
    consent: 'retail:write',
    permission: 'consult.handle',
    description: '매장 화면에서 들어온 직원 호출을 처리 완료로 표시합니다(대기 목록에서 빠지며 되돌릴 수 없습니다). 사용자가 손님 응대를 마쳤다고 확인한 뒤 부르세요. consultRequestId 는 list_consult_requests 의 id 입니다. 이미 처리된 호출이면 바꾸지 않고 그 상태를 알려 줍니다.',
    input: { consultRequestId: z.uuid() },
    // 상태를 바꾸는 쓰기라 실행 전 사용자 확인을 받는다(R1-4)
    hints: OVERWRITE(true),
    output: { fields: { id: '호출 ID', status: '상태(done)', changed: '이번에 바꿨는지' } },
    handle: async ({ db, scope }, { consultRequestId }) => {
      try {
        const row = await finishConsultRequest(db, scope, consultRequestId);
        return { id: row.id, status: row.status, changed: true };
      } catch (e) {
        if (e instanceof AppError && e.code === 'INVALID_STATE') return { id: consultRequestId, status: 'done', changed: false };
        throw e;
      }
    },
  }),
];
