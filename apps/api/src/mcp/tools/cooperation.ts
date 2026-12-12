import { z } from 'zod';
import { requestDecideApplication } from '../../ai/pending.js';
import { applyRecruitment, listApplications, listRecruitments } from '../../modules/cooperation.js';
import { CREATE, OVERWRITE, READ, tool } from '../define.js';

/** 판매 매장 모집(공급자 ↔ 매장) */
export const cooperationTools = [
  tool({
    name: 'list_recruitments',
    consent: 'retail:read',
    permission: 'recruitments.read',
    description: '판매 매장 모집을 봅니다. 매장은 모집 중인 공급자 모집과 내 신청 상태, 공급자는 내 모집과 신청 수를 봅니다.',
    input: {},
    hints: READ,
    pageLimit: 500,
    output: { list: '판매 매장 모집(상태·내 신청·신청 수)' },
    handle: ({ db, scope }) => listRecruitments(db, scope),
  }),
  tool({
    name: 'apply_recruitment',
    consent: 'retail:write',
    permission: 'recruitments.apply',
    description:
      '매장 경영자가 공급자의 판매 매장 모집에 신청합니다. 신청과 남긴 말은 공급자에게 바로 전달되며 되돌릴 수 없으니, 사용자가 모집과 내용을 확인한 뒤에만 부르세요. 공급자가 승인하면 취급상품에 들어갑니다. 주문·결제는 생기지 않습니다.',
    input: { recruitmentId: z.uuid(), message: z.string().max(500).optional().describe('공급자에게 남길 말') },
    // 다른 사업체(공급자)에게 전달되는 되돌릴 수 없는 행동이라 실행 전 사용자 확인을 받는다(R1-4)
    hints: OVERWRITE(true),
    replay: 'requestId',
    output: { fields: { id: '신청 ID', status: '신청 상태' } },
    handle: ({ db, scope }, { recruitmentId, message }) => applyRecruitment(db, scope, recruitmentId, (message ?? '').trim()),
  }),
  tool({
    name: 'list_recruitment_applications',
    consent: 'retail:read',
    permission: 'recruitments.manage',
    description: '공급자: 내 모집에 들어온 매장 신청을 봅니다.',
    input: { recruitmentId: z.uuid().optional() },
    hints: READ,
    pageLimit: 500,
    output: { list: '매장 신청(id·매장·상태·남긴 말)' },
    handle: ({ db, scope }, { recruitmentId }) => listApplications(db, scope, recruitmentId),
  }),
  tool({
    name: 'decide_recruitment_application',
    confirm: 'screen',
    consent: 'retail:write',
    permission: 'recruitments.manage',
    description:
      '공급자: 매장 신청 승인(approve)·반려(reject, 사유 필수)·승인된 거래 종료(terminate, 사유 필수)를 요청합니다. 바로 실행되지 않고, 사용자가 O4O Retail 화면의 ‘AI 연결 → 확인 대기’에서 확인해야 실행됩니다.',
    input: {
      applicationId: z.uuid(),
      decision: z.enum(['approve', 'reject', 'terminate']),
      reason: z.string().max(300).optional().describe('반려·종료 사유 (2자 이상)'),
    },
    hints: { ...OVERWRITE(false) },
    output: { fields: { status: '확인 대기 상태', pendingId: '확인 대기 ID', summary: '요청 요약', expiresAt: '만료 시각', screenUrl: '확인할 화면 주소', nextAction: '사용자가 화면에서 확인하라는 안내' } },
    // 위험한 결정이라 바로 실행하지 않고 회원이 Retail 화면에서 확인하도록 요청만 만든다
    handle: async ({ db, scope, channel, publicOrigin }, input) => {
      const r = await requestDecideApplication(db, scope, channel, input);
      const url = `${publicOrigin}/my/ai`;
      return { ...r, screenUrl: url, nextAction: `${r.nextAction} ${url}` };
    },
  }),
];
