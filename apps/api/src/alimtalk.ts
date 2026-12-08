import type { NotificationKind } from '@o4o-retail/shared';

/*
 * 카카오 알림톡 준비 (기본 꺼짐).
 *
 * 실제 발송 전에 필요한 것(외부 준비, 대표자 결정):
 *  1. 발송 대행사 계약(공식 딜러사)과 카카오톡 채널·발신 프로필 키
 *  2. 아래 템플릿 문구를 대행사를 통해 카카오 검수에 올려 승인받기(승인된 문구와 한 글자라도 다르면 실패)
 *  3. 회원 휴대전화 번호 수집·확인과 수집 동의(개인정보처리방침 개정 필요: 수집 항목·위탁업체 추가)
 *  4. 알림톡 실패 시 문자 대체 발송 여부(비용)
 *
 * 그 전까지는 ALIMTALK_PROVIDER=none 이고 아무것도 보내지 않는다. 메일·알림센터가 그대로 기본 경로다.
 * 정보성 알림만 보낸다(광고성 문구 금지). 법적 고지는 알림톡이 켜져도 메일 발송을 함께 유지한다.
 */

export interface AlimtalkMessage {
  /** 받는 사람 휴대전화(숫자만). 수집 동의가 있는 번호만 */
  to: string;
  templateCode: string;
  /** 템플릿 변수 값(#{이름} 형태) */
  variables: Record<string, string>;
}

export type AlimtalkResult = { sent: true; messageId: string } | { sent: false; reason: 'disabled' | 'no_template' | 'no_phone' | 'failed'; detail?: string };

export interface AlimtalkProvider {
  readonly name: string;
  send(message: AlimtalkMessage): Promise<AlimtalkResult>;
}

/** 꺼진 상태: 보내지 않고 이유만 돌려준다 */
export const disabledAlimtalk: AlimtalkProvider = {
  name: 'none',
  async send() {
    return { sent: false, reason: 'disabled' };
  },
};

/**
 * 카카오 검수에 올릴 템플릿 초안. 코드는 대행사 등록 후 실제 값으로 바꾼다.
 * 변수는 #{...} 로 쓰고, 화면 링크는 버튼(웹링크)으로 붙인다.
 */
export const ALIMTALK_TEMPLATES: Partial<Record<NotificationKind, { code: string; text: string; variables: readonly string[] }>> = {
  'order.submitted': {
    code: 'O4O_ORDER_SUBMITTED',
    text: '[O4O Retail] #{사업체} 에 새 발주가 들어왔습니다.\n발주처: #{상대}\n발주번호: #{번호}\n화면에서 접수 여부를 정해 주세요.',
    variables: ['사업체', '상대', '번호'],
  },
  'order.shipped': {
    code: 'O4O_ORDER_SHIPPED',
    text: '[O4O Retail] 발주 #{번호} 가 출고되었습니다.\n공급자: #{상대}\n화면에서 배송 정보를 확인하세요.',
    variables: ['번호', '상대'],
  },
  'billing.renewal': {
    code: 'O4O_BILLING_RENEWAL',
    text: '[O4O Retail] #{사업체} 이용료 자동결제 예정 안내\n결제 예정일: #{날짜}\n금액: #{금액}원\n해지를 원하시면 결제 예정일 전에 화면에서 해지하세요.',
    variables: ['사업체', '날짜', '금액'],
  },
  'billing.refund': {
    code: 'O4O_BILLING_REFUND',
    text: '[O4O Retail] #{사업체} 이용료 #{금액}원을 환불(결제 취소)했습니다.\n카드사 반영까지 며칠 걸릴 수 있습니다.',
    variables: ['사업체', '금액'],
  },
  'contract.termination': {
    code: 'O4O_CONTRACT_TERMINATION',
    text: '[O4O Retail] #{사업체} 이용계약 해지 안내\n#{내용}\n자료 내려받기 기한을 화면에서 확인하세요.',
    variables: ['사업체', '내용'],
  },
};

/** 템플릿 문구의 #{변수} 가 선언과 맞는지(검수 제출 전 점검) */
export function templateVariables(text: string) {
  return [...text.matchAll(/#\{([^}]+)\}/g)].map((m) => m[1]!);
}

export function createAlimtalk(env: { ALIMTALK_PROVIDER: 'none' }): AlimtalkProvider {
  switch (env.ALIMTALK_PROVIDER) {
    case 'none':
    default:
      return disabledAlimtalk;
  }
}

export function alimtalkStatus(provider: AlimtalkProvider) {
  return {
    provider: provider.name,
    enabled: provider.name !== 'none',
    templates: Object.entries(ALIMTALK_TEMPLATES).map(([kind, t]) => ({ kind, code: t!.code })),
  };
}
