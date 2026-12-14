# 오류 안내

<!-- 오류 코드 안내: 업무 함수가 nextAction 을 적지 않았을 때 내장 AI 가 쓴다. HTTP 상태 안내: 외부 AI 오류에 nextAction·업무별 오류 대응이 없을 때 쓴다. 업무 하나에만 해당하는 안내는 그 업무 파일의 「오류 대응」에 적는다. -->

## 오류 코드

- UNAUTHENTICATED: 다시 로그인하세요.
- FORBIDDEN: 이 업무는 현재 역할로 할 수 없습니다. 사업체 경영자에게 권한을 요청하세요.
- NOT_FOUND: 대상이 지워졌거나 다른 사업체 자료입니다. 목록을 새로 불러와 다시 고르세요.
- INVALID_INPUT: 입력값을 확인해 다시 시도하세요.
- REQUEST_ID_REUSED: 새 요청 번호(requestId)로 다시 요청하세요.
- STATE_CHANGED: 그 사이에 내용이 바뀌었습니다. 새로 불러온 뒤 다시 하세요.
- CONFLICT: 그 사이에 내용이 바뀌었습니다. 새로 불러온 뒤 다시 하세요.
- ALREADY_LISTED: 이미 취급상품입니다. 취급상품 목록에서 확인하세요.
- PRODUCT_NOT_FOUND: 공통 상품 DB 에 없습니다. 상품 등록 요청을 남기세요.
- PC_NOT_DESIGNATED: 매장 PC 메뉴에서 PC 를 연결하고 지정 PC 로 정하세요.
- PC_FOLDER_UNKNOWN: PC 연결 프로그램에서 폴더를 별칭으로 등록한 뒤 다시 요청하세요.
- PC_PROGRAM_UNKNOWN: PC 연결 프로그램에서 프로그램을 별칭으로 등록한 뒤 다시 요청하세요.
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
