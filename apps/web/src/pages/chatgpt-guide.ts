/**
 * ChatGPT 연결 안내 자료. OpenAI 정책이 자주 바뀌므로 화면 코드와 분리해 이 파일만 고치면 되게 한다.
 * 고칠 때: checkedOn 을 확인한 날짜로 바꾸고, sources 의 공식 문서를 다시 읽는다.
 * 정책이 확정되지 않은 것은 '확인 필요'로 두고 단정하지 않는다.
 */
export const chatgptGuide = {
  checkedOn: '2026-12-09',
  sources: [
    { label: 'OpenAI 도움말: 개발자 모드와 ChatGPT 의 MCP 앱', url: 'https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt' },
    { label: 'OpenAI 개발자 문서: 사용자 지정 MCP 서버 추가', url: 'https://developers.openai.com/api/docs/guides/developer-mode' },
  ],
  /** O4O 앱이 ChatGPT 앱 목록(심사)에 올라가기 전 연결 방법 */
  steps: [
    'ChatGPT 웹(chatgpt.com)에 로그인합니다. 사용자 지정 앱(커넥터)은 웹에서 추가합니다.',
    '설정 → 앱(Apps & Connectors) → 고급 설정에서 개발자 모드(또는 “사용자 지정 MCP 서버 만들기”)를 켭니다. 회사·학교 워크스페이스는 관리자가 허용해야 보일 수 있습니다.',
    '앱 만들기(Create)를 누르고 이름은 “O4O Retail”, 주소는 아래 MCP 주소, 인증은 OAuth 로 둡니다.',
    'O4O 로그인 화면이 열리면 O4O 계정으로 로그인하고, 동의 화면에서 허락할 업무 범위를 고릅니다.',
    '대화 창의 도구(+) 메뉴에서 O4O Retail 을 켜고 “내 O4O 사업체 보여 줘”라고 요청해 연결을 확인합니다.',
  ],
  /** 요금제별 조건(확인 날짜 기준). 단정할 수 없는 것은 그렇게 적는다 */
  plans: [
    { plan: 'Business · Enterprise · Edu', status: '가능', note: 'OpenAI 도움말에 웹에서 사용자 지정 MCP 연결과 쓰기 도구가 안내되어 있습니다. 워크스페이스 관리자가 허용해야 할 수 있습니다.' },
    { plan: 'Plus · Pro', status: '대체로 가능(확인 필요)', note: '설정에서 개발자 모드를 켜면 연결할 수 있다는 OpenAI 안내가 있으나 계정·지역(유럽경제지역·스위스·영국 제한)에 따라 다를 수 있습니다.' },
    { plan: 'Free · Go', status: '확인 필요', note: '사용자 지정 앱 추가가 보이지 않을 수 있습니다. 보이지 않으면 Claude 등 다른 MCP 지원 AI 를 쓰거나 요금제를 확인하세요.' },
  ],
  writeNote:
    '자료를 바꾸는 도구(초안 저장·공급가 수정 등)는 ChatGPT 가 실행 전에 확인을 묻습니다. O4O 에서도 발주 보내기·PC 위험 업무·공개는 사람이 화면에서 마무리합니다.',
  afterReview: 'O4O Retail 앱이 ChatGPT 앱 목록 심사를 통과하면 개발자 모드 없이 앱 목록에서 추가하는 방식으로 바뀝니다. 그때 이 안내를 고칩니다.',
} as const;

/** 연결 오류와 해결 방법(서버 오류 코드 기준) */
export const chatgptTroubleshooting: { symptom: string; fix: string }[] = [
  { symptom: '앱 추가 메뉴(개발자 모드)가 보이지 않음', fix: '요금제·워크스페이스 관리자 설정을 확인하세요(위 표). 모바일 앱이 아닌 ChatGPT 웹에서 추가합니다.' },
  { symptom: '“AI 연결이 해제되었습니다” · invalid_token', fix: '이 화면의 연결된 AI 에서 해제했거나 탈퇴·권한 변경이 있었습니다. ChatGPT 에서 앱 연결을 끊고 다시 연결하세요.' },
  { symptom: 'SUBSCRIPTION_REQUIRED (구독 필요)', fix: '매장 구독이 없거나 끝났습니다. 웹 화면 ‘구독·결제’에서 구독하면 다시 쓸 수 있습니다. 공급자·협업체는 구독이 필요 없습니다.' },
  { symptom: 'FORBIDDEN (권한 없음)', fix: '그 사업체에서 내 역할로 쓸 수 없는 업무이거나 다른 사업체 ID 입니다. ChatGPT 에 “내 O4O 사업체와 쓸 수 있는 도구 보여 줘”라고 물으면 사업체별로 쓸 수 있는 도구가 나옵니다.' },
  { symptom: 'SCOPE_REQUIRED (동의 범위 없음)', fix: '거래장·콘텐츠·매장 PC 는 동의 화면에서 따로 허락해야 합니다. 연결을 끊고 다시 연결하며 필요한 범위를 고르세요.' },
  { symptom: 'RATE_LIMITED (요청이 너무 많음)', fix: '짧은 시간에 요청이 많았습니다. 안내된 시간(보통 1분 안) 뒤에 다시 시도하세요. 한도는 연결마다 따로 세므로 다른 사람에게는 영향이 없습니다.' },
  { symptom: '도구가 오래된 목록으로 보임', fix: 'ChatGPT 의 앱 설정에서 새로 고침(Refresh)을 누르세요.' },
];
