/**
 * ChatGPT 연결 안내 자료. OpenAI 정책이 자주 바뀌므로 화면 코드와 분리해 이 파일만 고치면 되게 한다.
 * 고칠 때: checkedOn 을 확인한 날짜로 바꾸고, sources 의 공식 문서를 다시 읽는다.
 * 공식 문서에 없는 방법(O4O 웹에서 ChatGPT 로 자동 설치·자동 연결, 질문을 미리 채운 링크)은 안내하지 않는다.
 *
 * 공개 전·후는 서버 설정 CHATGPT_APP_URL(앱 목록의 O4O Retail 주소)이 있는지로 나눈다.
 * 공개 전에는 'ChatGPT 앱 목록에서 찾을 수 있다'고 안내하지 않는다.
 */
export const chatgptGuide = {
  checkedOn: '2026-12-12',
  sources: [
    { label: 'OpenAI: ChatGPT 앱 목록과 앱 제출 안내', url: 'https://openai.com/index/developers-can-now-submit-apps-to-chatgpt/' },
    { label: 'OpenAI 도움말: 개발자 모드와 ChatGPT 의 MCP 앱', url: 'https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt' },
  ],
  /** 앱 목록 공개 뒤 연결 방법(공식: 앱 목록 직접 링크 또는 이름 검색 → 연결 → 로그인·동의) */
  stepsPublished: [
    '아래 ‘ChatGPT 에서 O4O Retail 열기’를 누르거나, ChatGPT 의 앱 목록(도구 메뉴 또는 chatgpt.com/apps)에서 “O4O Retail”을 찾습니다.',
    '연결(Connect)을 누르면 O4O 로그인 화면이 열립니다. O4O 계정으로 로그인합니다. 계정이 없으면 가입하면 연결 화면으로 돌아옵니다.',
    '동의 화면에서 연결할 O4O 계정과 요청한 AI 서비스 주소(chatgpt.com)를 확인하고 ‘허용’을 누릅니다. 허용하면 내 역할로 할 수 있는 업무 전체가 연결되고, 거부하면 아무것도 연결되지 않습니다.',
    'ChatGPT 대화에서 O4O Retail 을 고른 뒤 “O4O 에서 오늘 할 일 알려 줘”처럼 요청해 연결을 확인합니다.',
  ],
  /** 앱 목록 공개 전 상태 설명 */
  beforePublish:
    'O4O Retail 의 ChatGPT 앱은 OpenAI 심사·공개를 준비하고 있습니다. 아직 ChatGPT 앱 목록에서 찾을 수 없습니다. 공개되면 이 화면에서 바로 열 수 있게 바뀝니다.',
  /** 공개 전 시험 연결(개발자 모드). 일반 안내로 쓰지 않고 접어 둔다 */
  devSteps: [
    'ChatGPT 웹(chatgpt.com)에 로그인합니다. 사용자 지정 앱은 웹에서 추가합니다.',
    '설정 → 앱(Apps & Connectors) → 고급 설정에서 개발자 모드를 켭니다. 회사·학교 워크스페이스는 관리자가 허용해야 보일 수 있습니다.',
    '앱 만들기(Create)를 누르고 이름은 “O4O Retail”, 주소는 아래 MCP 주소, 인증은 OAuth 로 둡니다.',
    'O4O 로그인 화면에서 로그인하고, 동의 화면에서 ‘허용’을 누릅니다.',
  ],
  /** 요금제별 조건(개발자 모드 기준, 확인 날짜 기준). 단정할 수 없는 것은 그렇게 적는다 */
  devPlans: [
    { plan: 'Business · Enterprise · Edu', status: '가능', note: 'OpenAI 도움말에 웹에서 사용자 지정 MCP 연결과 쓰기 도구가 안내되어 있습니다. 워크스페이스 관리자가 허용해야 할 수 있습니다.' },
    { plan: 'Plus · Pro', status: '대체로 가능(확인 필요)', note: '개발자 모드를 켜면 연결할 수 있다는 OpenAI 안내가 있으나 계정·지역에 따라 다를 수 있습니다.' },
    { plan: 'Free · Go', status: '확인 필요', note: '사용자 지정 앱 추가가 보이지 않을 수 있습니다.' },
  ],
  writeNote:
    '자료를 바꾸는 요청(초안 저장·판매가 바꾸기 등)은 ChatGPT 가 실행 전에 확인을 묻습니다. 발주 보내기·공개·확정·결제는 O4O 웹에서 사람이 마무리합니다. 매장 PC 의 웹 열기·창 입력도 사람이 화면에서 확인해야 실행됩니다.',
} as const;

/** 연결 오류와 해결 방법(서버 오류 코드 기준) */
/** unlessTool: 지금 ChatGPT 연결에 그 도구가 있으면 보이지 않는다(공통 20개 전환 때 PC 안내가 저절로 빠진다) */
export const chatgptTroubleshooting: { symptom: string; fix: string; unlessTool?: string }[] = [
  { symptom: 'ChatGPT 앱 목록에서 O4O Retail 이 보이지 않음', fix: '아직 공개 전이거나 내 국가·요금제에서 쓸 수 없는 경우입니다. 이 화면 위쪽의 공개 상태를 확인하세요.' },
  { symptom: '“AI 연결이 해제되었습니다” · invalid_token', fix: '이 화면의 연결된 AI 에서 해제했거나 탈퇴·권한 변경이 있었습니다. ChatGPT 에서 O4O Retail 연결을 끊고 다시 연결하세요.' },
  { symptom: 'SUBSCRIPTION_REQUIRED (구독 필요)', fix: '매장 구독이 없거나 끝났습니다. 웹 화면 ‘구독·결제’에서 구독하면 다시 쓸 수 있습니다. 공급자·협업체는 구독이 필요 없습니다.' },
  { symptom: 'FORBIDDEN (권한 없음)', fix: '그 사업체에서 내 역할로 쓸 수 없는 업무이거나 다른 사업체입니다. ChatGPT 에 “내 O4O 사업체 보여 줘”라고 물으면 사업체별로 쓸 수 있는 일이 나옵니다.' },
  { symptom: 'SCOPE_REQUIRED (동의 범위 없음)', fix: '예전에 일부 범위만 허용한 연결입니다. ChatGPT 에서 연결을 끊고 다시 연결해 동의 화면에서 ‘허용’을 누르세요.' },
  { symptom: 'RATE_LIMITED (요청이 너무 많음)', fix: '짧은 시간에 요청이 많았습니다. 안내된 시간(보통 1분 안) 뒤에 다시 시도하세요. 한도는 연결마다 따로 셉니다.' },
  { symptom: 'PC 파일 읽기·작업 실행을 요청했는데 할 수 없다는 답', fix: '지금 ChatGPT 연결에는 매장 PC 업무가 들어 있지 않습니다. PC 업무는 O4O 웹의 매장 PC 화면에서 요청하세요.', unlessTool: 'request_pc_task' },
  { symptom: '취급할 수 없는 상품이라는 답 · PRODUCT_EXCLUDED · AI_PRODUCT_RESTRICTED', fix: 'O4O Retail 이 취급하지 않는 상품(담배·니코틴·의약품)이거나, ChatGPT 에서 다룰 수 없는 상품(주류·성인용품 등)입니다. 필요한 업무는 O4O 웹에서 확인하세요.' },
  { symptom: '사업체가 없다는 답이 나옴', fix: '연결한 O4O 계정에 참여 사업체가 없습니다. My Home ‘서비스 이용·신청’에서 사업 참여를 신청하거나 초대를 받으세요. 다른 계정으로 연결했다면 연결을 끊고 그 계정으로 다시 연결하세요.' },
];
