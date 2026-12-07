/*
 * 업무 지식: 업무별 사용 안내와 오류 복구 안내 (약국 O4O work-guide · 오류 다음 조치 방식 계승).
 * 내장 AI 는 이 내용을 시스템 안내로 받고, 외부 AI 는 get_work_guide 도구로 받는다.
 * 실제로 구현된 흐름만 적는다.
 */

export const workGuides = {
  products: {
    title: '취급상품 정리 (엑셀·바코드)',
    steps: [
      '엑셀로 추가 화면에서 POS·거래처 엑셀을 올리거나, 매장 PC 에서 읽은 엑셀을 "취급상품 정리로 보내기" 합니다.',
      '바코드 열과 상품명 열을 지정하고 대조합니다. 바코드 일치가 우선이고 상품명은 후보일 뿐입니다.',
      '맞는 상품을 골라 취급상품으로 등록합니다. 공통 DB 에 없는 상품은 등록 요청으로 남기고 운영자가 검수합니다.',
    ],
    cautions: ['판매가는 매장 자료이며 다른 매장과 공유되지 않습니다.', '상품명만 비슷한 후보는 사용자가 확인하기 전에 연결하지 않습니다.'],
  },
  ledger: {
    title: '사진 거래장 (거래명세서)',
    steps: [
      '거래명세서를 찍어 올리고 AI 초안을 만듭니다(외부 AI 의 prepare_trade_document 또는 화면 입력).',
      '읽지 못한 값은 비워 둡니다. 화면에서 사진과 대조해 줄·합계 검사 결과를 확인합니다.',
      '사람이 확정하면 매입·반품 통계에 들어갑니다. 통계는 코드로 계산합니다.',
    ],
    cautions: ['확정은 화면에서 사람이 합니다.', '사진 원본은 AI 도구로 돌려주지 않습니다.'],
  },
  orders: {
    title: '주문 초안',
    steps: ['취급상품으로 주문 초안을 만듭니다(요청마다 새 requestId).', '실제 발주·결제는 사용자가 확인한 뒤 공급자와 진행합니다.'],
    cautions: ['O4O 는 주문 결제를 처리하지 않습니다.'],
  },
  supplier: {
    title: '공급자 업무 (공급 상품·모집)',
    steps: [
      '공급 상품 엑셀을 check_supplier_products 로 먼저 확인하고, 사용자 확인 후 등록합니다.',
      '판매 매장 모집을 열고 들어온 매장 신청을 승인·반려합니다.',
      '공급 상품 재고·공급가는 list_supplier_offers 로 봅니다.',
    ],
    cautions: ['반려·종료에는 사유가 필요합니다.'],
  },
  cooperation: {
    title: '펀딩·크리에이터 캠페인',
    steps: [
      '펀딩: 공급자가 입금 계좌를 지정하면 운영자가 계좌와 수취 주체를 검토한 뒤 엽니다. 매장은 참여 의사를 등록하고 안내된 계좌로 직접 입금합니다.',
      '입금·환불은 운영자가 계좌에서 확인한 뒤 기록합니다. 계좌가 바뀌면 참여 매장에 안내가 갑니다.',
      '크리에이터 캠페인: 공급자가 열고 크리에이터가 지원·납품합니다. 보상은 둘이 직접 정합니다.',
    ],
    cautions: ['O4O 는 돈을 받거나 정산하지 않습니다. 수수료가 없습니다.', '펀딩 참여·캠페인은 AI 도구로 하지 않습니다.'],
  },
  pc: {
    title: '매장 PC 업무',
    steps: [
      '매장 PC 메뉴에서 연결 코드를 받아 PC 연결 프로그램에 입력합니다. 처음 연결한 PC 가 지정 PC 가 됩니다.',
      'PC 에서 읽을 폴더·실행할 프로그램을 별칭으로 등록합니다.',
      '파일 목록·엑셀 읽기·창 확인은 바로 실행되고, 웹 열기·프로그램 실행·창 앞으로·창 입력은 화면에서 확인해야 실행됩니다.',
      '창 입력(Windows)은 등록한 프로그램 창 하나 안에서 한 번에 클릭 1회·한 줄 입력·ENTER/TAB/ESC 하나만 합니다. 창을 먼저 앞으로 가져와야 합니다.',
      '자주 하는 업무는 여러 단계를 묶어 절차로 저장합니다(예: 프로그램 실행 → 창 앞으로 → 검색칸 클릭 → 상품명 입력 → ENTER). 실행할 때 한 번 확인하면 단계가 차례로 진행됩니다.',
    ],
    cautions: [
      '지정 PC 가 꺼져 있으면 대기열에 남고 다른 PC 로 넘기지 않습니다.',
      '확인 필요(needs_review)는 다시 요청하지 말고 PC 에서 실제 실행 여부를 확인합니다.',
      '대화상자·로그인 창이 뜨면 자동 입력을 멈춥니다. 비밀번호·인증번호 입력과 결제·저장 확인은 사람이 직접 합니다.',
      '한 단계가 실패하면 절차가 멈춥니다. 원인을 고친 뒤 처음부터 다시 실행합니다.',
    ],
  },
} as const;
export type WorkGuideTopic = keyof typeof workGuides;
export const workGuideTopics = Object.keys(workGuides) as WorkGuideTopic[];

/** 오류 코드 → 사용자가 할 다음 조치 (서버 오류의 nextAction 이 없을 때 쓴다) */
export const errorRecovery: Record<string, string> = {
  UNAUTHENTICATED: '다시 로그인하세요.',
  FORBIDDEN: '이 업무는 현재 역할로 할 수 없습니다. 사업체 경영자에게 권한을 요청하세요.',
  NOT_FOUND: '대상이 지워졌거나 다른 사업체 자료입니다. 목록을 새로 불러와 다시 고르세요.',
  INVALID_INPUT: '입력값을 확인해 다시 시도하세요.',
  REQUEST_ID_REUSED: '새 요청 번호(requestId)로 다시 요청하세요.',
  STATE_CHANGED: '그 사이에 내용이 바뀌었습니다. 새로 불러온 뒤 다시 하세요.',
  CONFLICT: '그 사이에 내용이 바뀌었습니다. 새로 불러온 뒤 다시 하세요.',
  ALREADY_LISTED: '이미 취급상품입니다. 취급상품 목록에서 확인하세요.',
  PRODUCT_NOT_FOUND: '공통 상품 DB 에 없습니다. 상품 등록 요청을 남기세요.',
  PC_NOT_DESIGNATED: '매장 PC 메뉴에서 PC 를 연결하고 지정 PC 로 정하세요.',
  PC_FOLDER_UNKNOWN: 'PC 연결 프로그램에서 폴더를 별칭으로 등록한 뒤 다시 요청하세요.',
  PC_PROGRAM_UNKNOWN: 'PC 연결 프로그램에서 프로그램을 별칭으로 등록한 뒤 다시 요청하세요.',
  PC_QUEUE_FULL: 'PC 를 켜서 대기 업무를 처리하거나 필요 없는 요청을 취소하세요.',
  AI_NOT_CONFIGURED: '운영자가 AI 설정을 마칠 때까지 외부 AI 연결(ChatGPT·Claude)이나 화면 기능을 쓰세요.',
  AI_QUOTA: '이번 달 AI 사용 한도를 다 썼습니다. 다음 달에 다시 쓰거나 운영자에게 문의하세요.',
  AI_PROVIDER_ERROR: 'AI 서비스 응답이 없습니다. 잠시 후 다시 시도하세요.',
  INTERNAL: '잠시 후 다시 시도하세요. 계속되면 운영자에게 알려 주세요.',
};
export const recoveryFor = (code: string, nextAction?: string) => nextAction ?? errorRecovery[code] ?? errorRecovery.INTERNAL!;
