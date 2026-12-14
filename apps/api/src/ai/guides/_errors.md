# 오류 안내

<!-- 오류 코드 안내: 업무 함수가 nextAction 을 적지 않았을 때 내장 AI 가 쓴다. HTTP 상태 안내: 외부 AI 오류에 nextAction·업무별 오류 대응이 없을 때 쓴다. 업무 하나에만 해당하는 안내는 그 업무 파일의 「오류 대응」에 적는다. -->

## 오류 코드

- UNAUTHENTICATED: 다시 로그인하세요.
- FORBIDDEN: 이 업무는 지금 역할로 할 수 없습니다. 경영자·관리자에게 부탁하세요.
- NOT_FOUND: 대상이 지워졌거나 다른 사업체 자료입니다. 목록을 새로 불러와 다시 고르세요.
- INVALID_INPUT: 입력값을 확인해 다시 시도하세요.
- REQUEST_ID_REUSED: 새 요청 번호(requestId)로 다시 요청하세요.
- STATE_CHANGED: 그 사이에 내용이 바뀌었습니다. 새로 불러온 뒤 다시 하세요.
- CONFLICT: 그 사이에 내용이 바뀌었습니다. 새로 불러온 뒤 다시 하세요.
- ALREADY_LISTED: 이미 취급상품입니다. 취급상품 목록에서 확인하세요.
- PRODUCT_NOT_FOUND: 공통 상품 DB 에 없습니다. 상품 등록 요청을 남기세요.
- PC_NOT_DESIGNATED: 실제 업무를 하는 매장 PC 에서 ‘매장 PC’ 메뉴를 열어 연결한 뒤, 하려던 업무를 다시 요청하세요.
- PC_FOLDER_UNKNOWN: PC 연결 프로그램에서 폴더를 별칭으로 등록한 뒤 다시 요청하세요.
- PC_PROGRAM_NOT_RUNNING: 실행 중인 프로그램 목록에서 고르거나, PC 에서 프로그램을 직접 실행한 뒤 다시 요청하세요.
- PC_PROGRAM_AMBIGUOUS: 이름이 여러 프로그램에 맞습니다. 실행 중인 프로그램 목록에서 정확한 이름을 골라 다시 요청하세요.
- PC_WINDOW_AMBIGUOUS: 같은 프로그램 창이 여럿입니다. 실행 중인 프로그램 확인 결과에서 작업할 창을 골라 window 값을 넣으세요. 다른 창을 닫을 필요는 없습니다.
- PC_WINDOW_NOT_FOUND: 창이 닫혔거나 바뀌었습니다. 실행 중인 프로그램을 다시 확인하세요.
- PC_AGENT_UPDATE_REQUIRED: PC 연결 프로그램을 새 판으로 업데이트한 뒤 다시 요청하세요.
- PC_QUEUE_FULL: PC 를 켜서 대기 업무를 처리하거나 필요 없는 요청을 취소하세요.
- STORE_DATA_DISABLED: 경영자가 '판매·재고' 화면에서 수집을 켜야 가져올 수 있습니다.
- STORE_DATA_FIELD_NOT_ALLOWED: 금액 열을 빼고 가져오거나, 경영자가 판매 금액 수집을 켜세요.
- STORE_DATA_ROWS_INVALID: 표시된 줄의 날짜·수량을 고치거나 빼고 다시 가져오세요.
- PHOTO_RIGHTS_REQUIRED: 이미지 사용 권리 확인·동의(현재 문안)에 체크한 뒤 다시 올리세요.
- AI_NOT_CONFIGURED: 운영자가 AI 설정을 마칠 때까지 외부 AI 연결(ChatGPT·Claude)이나 화면 기능을 쓰세요.
- AI_QUOTA: 이번 달 AI 사용 한도를 다 썼습니다. 다음 달에 다시 쓰거나 운영자에게 문의하세요.
- AI_PROVIDER_ERROR: AI 서비스 응답이 없습니다. 잠시 후 다시 시도하세요.
- INTERNAL: 잠시 후 다시 시도하세요. 계속되면 운영자에게 알려 주세요.

## HTTP 상태

- 400: 입력값을 확인해 고친 뒤 다시 시도하세요.
- 403: workspace 로 이 사업체에서 이 사용자가 쓸 수 있는 도구와 역할을 확인하세요.
- 404: 찾는 자료가 없거나 이 사업체 자료가 아닙니다. 목록 도구로 ID 를 다시 확인하세요.
- 409: 그사이 상태가 바뀌었을 수 있습니다. 최신 상태를 다시 조회해 사용자와 확인한 뒤 진행하세요.
- 429: 잠시 후 다시 시도하세요.
- 500: 잠시 후 다시 시도하세요. 계속되면 submit_improvement_request 로 오류를 알려 주세요.
