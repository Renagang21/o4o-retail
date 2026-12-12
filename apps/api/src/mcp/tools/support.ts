import { improvementRequestInput } from '../../ai/tools.js';
import { createInquiry, listMyInquiries } from '../../modules/support.js';
import { CREATE, READ, tool } from '../define.js';

/** O4O 운영자에게 남기는 개선 요청·오류 신고·이용 문의 */
export const supportTools = [
  tool({
    name: 'submit_improvement_request',
    consent: 'retail:write',
    permission: 'org.read',
    description:
      'O4O 운영자에게 개선 요청(improvement)·오류 신고(error)·이용 문의(question)를 이 사업체 업무로 남깁니다. 사용자가 남길 제목·내용을 확인한 뒤 한 번만 호출하세요. 답변은 O4O 계정 화면 문의함과 알림으로 옵니다. 회원 탈퇴 요청은 받지 않습니다.',
    input: improvementRequestInput.shape,
    hints: CREATE(true),
    replay: 'requestId',
    output: { fields: { id: '문의 ID', status: '처리 상태', category: '종류', title: '제목' } },
    handle: ({ db, scope }, input) => createInquiry(db, scope.actor, { ...input, orgId: scope.org.id }),
  }),
  tool({
    name: 'list_improvement_requests',
    consent: 'retail:read',
    permission: 'org.read',
    description: '사용자가 O4O 운영자에게 남긴 개선 요청·오류 신고·이용 문의와 그 답변·처리 상태를 봅니다(최근 100건, 이 사업체 업무로 남긴 것만).',
    input: {},
    hints: READ,
    pageLimit: 100,
    output: { list: '문의(제목·상태·답변)' },
    handle: async ({ db, scope }) => {
      const rows = await listMyInquiries(db, scope.actor);
      return rows.filter((r) => r.orgId === scope.org.id && r.category !== 'withdrawal');
    },
  }),
];
