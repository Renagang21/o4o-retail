import { z } from 'zod';

/**
 * 사업체 활동 기록(경영자 화면). 감사 기록의 동작 이름을 사람이 읽는 말로 바꾼다.
 * 모르는 동작은 앞부분(대상)만 바꿔 보여 준다.
 */
const targetLabel: Record<string, string> = {
  order: '발주',
  supplier_order: '받은 발주',
  listing: '취급상품',
  offer: '공급 상품',
  product: '상품',
  product_info: '상품 정보',
  supplier: '공급 상품 등록',
  member: '구성원',
  invitation: '초대',
  org: '사업체',
  organization: '사업체',
  cooperative: '협동조합',
  coop_notice: '조합 공지',
  recruitment: '판매 매장 모집',
  funding: '펀딩',
  campaign: '캠페인',
  content: '콘텐츠',
  content_asset: '콘텐츠 파일',
  trade_document: '거래 장부',
  billing: '결제',
  contract: '계약',
  pc: 'PC 연결',
  pc_job: 'PC 업무',
  pc_run: 'PC 절차',
  pc_procedure: 'PC 절차',
  ai_action: '업무 AI',
  ai_pending: '외부 AI 확인 대기',
  mcp: '외부 AI',
  qr: 'QR',
  screen: '매장 화면',
  site: '매장 홈페이지',
  inquiry: '문의',
  policy: '약관',
  legal_profile: '사업자 정보',
};
const verbLabel: Record<string, string> = {
  create: '만듦',
  draft: '초안 작성',
  draft_update: '초안 수정',
  submit: '보냄',
  cancel: '취소',
  received: '받음 처리',
  accept: '접수',
  reject: '거절',
  ship: '출고',
  deliver: '배송 완료',
  approve: '승인',
  invite: '초대',
  update: '수정',
  bulk_create: '여러 건 등록',
  bulk_update: '여러 건 수정',
  delete: '삭제',
  apply: '신청',
  leave: '탈퇴',
  withdraw: '철회',
  remove: '제명',
  import: '가져오기',
  pair: '연결',
  revoke: '해제',
  designate: '지정',
  pairing_code: '연결 코드 발급',
  execute: '실행',
  write: '쓰기 도구 사용',
  card_register: '카드 등록',
  charge: '결제',
  refund: '환불',
  settings: '설정 변경',
  transfer_owner: '경영자 변경',
  join: '참여',
  ack: '확인',
  archive: '보관',
  answer: '답변',
  upload: '올림',
  save: '저장',
  status: '상태 변경',
  video: '영상 등록',
  homepage: '홈페이지 반영',
  stop: '중지',
  edit: '정보 수정',
  reopen: '재검토',
};

export function activityLabel(action: string): string {
  const dot = action.indexOf('.');
  if (dot < 0) return action;
  const target = action.slice(0, dot);
  const verb = action.slice(dot + 1);
  return `${targetLabel[target] ?? target} ${verbLabel[verb] ?? verb}`;
}

export const activityQuery = z.object({
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
