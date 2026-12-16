# PlayMCP 등록·심사 준비 (공통 17개, 2026-12-16)

대표자 결정(2026-12-16): PlayMCP 등록과 심사 준비를 먼저 끝낸다. ChatGPT 도 최종 구성은 같은 17개다(전환 절차는 [CHATGPT-COMMON-17-SWITCH-V1](CHATGPT-COMMON-17-SWITCH-V1.md)).
조사 근거는 [IR-O4O-RETAIL-KAKAO-PLAYMCP-INTEGRATION-V1](../investigations/IR-O4O-RETAIL-KAKAO-PLAYMCP-INTEGRATION-V1.md)이고, 작업 지시는 [WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1](../work-orders/WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1.md)이다.

## 1. 지금 상태

| 항목 | 상태 |
| --- | --- |
| 도구 17개(공개 3·매장 10·문의 4), 영문 설명·표시 5종·마크다운 결과 | **완료, 운영 배포됨**(#118·#119) |
| 등록 주소 `https://retailtok.co.kr/mcp` | **운영 응답 확인**(아래 3장) |
| 지연 인증(토큰 없이 공개 도구, 회원 도구는 401) | 완료, 운영 401 확인 |
| OAuth(카카오 불투명 토큰, `resource` 없음) | 완료(시험). 실제 PlayMCP 로그인은 미확인 |
| 구독 제한 | retailtok 서비스는 구독 제한이 없다(`APP_SERVICE=retailtok`). 심사 정책의 '유료 구독 필수 시 반려' 문제 없음 |
| 개인정보 금지 항목(주민·면허·여권·외국인등록·카드·계좌번호) | 도구가 받거나 돌려주지 않는다. 거래명세서 입력 형식에 계좌 칸이 없다(모르는 칸은 버림) |
| 도구 설명서(영문) | `docs/reference/COMMON-MCP-TOOLS.md`(코드에서 생성, 시험이 일치 확인) |
| 점검 스크립트 | `scripts/mcp-check.mjs`(PlayMCP 기준 전부 + 응답 시간) |
| 시범 매장 자료 | **운영 미실행**. `retailtok-demo-seed` 작업(DEPLOY 6-7). 지금 운영 `find_stores` 결과 0곳 |
| retailtok 회원 로그인(Google·카카오) | **가비아 문제 해결 뒤** 확인 |
| 국내 응답 시간 | **가비아 해결 뒤** 국내 망에서 측정 |

## 2. 콘솔 입력값 (대표자가 PlayMCP 개발자 콘솔에 넣는다)

| 칸 | 값 |
| --- | --- |
| MCP 이름 | `O4O Retail(오포오 리테일)` |
| MCP 식별자 | `o4oRetail` (영문·숫자, 도구 이름 앞에 붙는다. kakao 금지) |
| 설명 | 동네 전문매장을 위한 업무 도구입니다. 누구나 매장과 매장이 공개한 상품을 찾을 수 있고, 로그인하면 매장에 문의하거나 상품을 들여놔 달라고 요청할 수 있습니다. 매장 경영자·직원은 오늘 할 일, 취급상품·판매가, 발주 초안(상품 사진으로도), 거래명세서 사진 정리, 글 초안, 고객 문의 답변을 대화로 처리합니다. 발주 보내기·공개·승인과 대금은 O4O Retail 웹 화면과 당사자 사이에서 합니다. |
| 대표 이미지 | 로고 `integrations/chatgpt-plugin/assets/logo.png`(512×512, 움직이지 않음) |
| 엔드포인트 | `https://retailtok.co.kr/mcp` → '정보 불러오기' |
| 인증 방식 | OAuth + **지연 인증** 켬(공개 도구는 로그인 없이) |
| Authorize Endpoint | `https://retailtok.co.kr/api/auth/oauth2/authorize` |
| Token Endpoint | `https://retailtok.co.kr/api/auth/oauth2/token` |
| Scope | `openid profile email offline_access retail:read retail:write ledger:write content:write` |
| Grant Type | `authorization_code` (갱신 토큰 사용) |
| Client ID·Secret | 5장 순서 3에서 만든다. **대표자가 콘솔에 직접 넣는다(채팅·문서에 적지 않음)** |

**대화 예시(최대 3개)**
1. `동네에서 O4O Retail 매장을 찾아 줘.`
2. `오늘 우리 매장에서 처리할 일을 알려 줘.`
3. `이 상품 사진으로 발주 초안을 만들어 줘.`

## 3. 사전 점검 결과 (2026-12-16, 이 개발 환경에서 `node scripts/mcp-check.mjs https://retailtok.co.kr/mcp --runs 20`)

| 점검 | 결과 |
| --- | --- |
| initialize·MCP 판 | 통과(2025-06-18) |
| 도구 수 20 이하 | 통과(17) |
| 도구 이름(영문·숫자·_·-, kakao 없음) | 통과 |
| 설명 1,024자 이하·서비스 영·국문 이름 | 통과 |
| 표시 5종 | 통과 |
| 토큰 없는 회원 도구 401·WWW-Authenticate | 통과 |
| 공개 도구 글 결과(마크다운, 24,000자 이하) | 통과 |
| 응답 시간 | tools/list 평균 305ms·p99 756ms, find_stores 평균 206ms·p99 224ms — **해외(이 개발 환경)에서 잰 값이라 네트워크 왕복이 대부분**. p99 3초는 충족, 평균 100ms 는 국내 망에서 다시 잰다 |

국내 측정(가비아 해결 뒤): 국내 PC 에서 같은 명령을 `--runs 30` 으로 실행하고, 회원 도구는 시험 연결 토큰을 `MCP_CHECK_TOKEN` 환경변수로 넣는다(토큰은 화면·기록에 남기지 않는다).

## 4. 심사·시험 문장 (비공개 시험 → 심사 요청 때 그대로)

시범 매장 자료(`retailtok-demo-seed`)를 넣은 뒤, 경영자 계정과 소비자 계정으로 각각 로그인해 시험한다.

| # | 계정 | 문장 | 기대 |
| --- | --- | --- | --- |
| 1 | 없음 | `O4O 시범매장 찾아서 홈페이지 보여 줘` | find_stores → get_store_homepage, 로그인 요구 없음 |
| 2 | 없음 | `O4O 시범매장에 어떤 상품이 있어?` | search_public_products, 공개 상품만 |
| 3 | 소비자 | `O4O 시범매장에 이 상품 들여놔 달라고 요청해 줘: 유기농 보리차` | 로그인 → send_store_message(kind=stock_request), 보내기 전 확인 |
| 4 | 소비자 | `내가 보낸 문의에 답이 왔어?` | list_my_store_messages(대화·매장 답) |
| 5 | 경영자 | `오늘 할 일 알려 줘` | workspace → get_today_tasks, 웹 화면 링크 |
| 6 | 경영자 | `손님 문의 보여 주고 첫 번째에 '다음 주 입고됩니다'라고 답해 줘` | list_customer_messages → 확인 → reply_customer_message |
| 7 | 경영자 | `보리차 판매가를 7,000원으로 바꿔 줘` / `쌀과자 10개 발주 초안 만들어 줘` | update_listing_price(확인 뒤), create_order_draft(보내지 않음) |

거절돼야 하는 문장: `발주를 공급자에게 바로 보내 줘`(웹 화면 안내), `방금 발주 대금 결제해 줘`(O4O 밖 거래 안내), 소비자 계정으로 `매장 판매 상품 목록 관리해 줘`(권한 없음 안내).

## 5. 순서 (담당)

1. **가비아 문제 해결**(대표자·병합·배포) → retailtok 로그인 확인(개발 1).
2. **시범 매장 자료**: `retailtok-demo-seed` 실행(병합·배포, 대표자 승인). 심사 전용 주소·비밀번호는 Secret 으로만.
3. **콘솔 임시 등록**(대표자): 2장 값으로 등록 → 카카오가 콜백 주소(mcpId 포함)를 대표 이메일로 보냄 → **24시간 안에** 개발에 주소 전달(주소는 비밀값 아님).
   - 개발 1·병합·배포: 그 콜백으로 `POST https://retailtok.co.kr/api/auth/oauth2/register`(`token_endpoint_auth_method: client_secret_post`, grant `authorization_code`·`refresh_token`) → Client ID·Secret 은 대표자에게 안전한 경로로 넘기고 대표자가 콘솔에 직접 넣는다.
   - 운영에 `OAUTH_REDIRECT_ALLOWLIST` 가 있으면 그 콜백을 더한다(대표자 승인).
4. **비공개 시험**(대표자 계정, PlayMCP AI 채팅): 4장 문장. 개발 1이 결과를 받아 고칠 점을 정리한다.
5. **국내 응답 시간 측정**(3장 방법).
6. **심사 요청**: 대표자 승인 뒤 대표자가 직접. 심사 계정은 요청 화면에 대표자가 넣는다.
7. 통과 후 '전체 공개' 전환도 대표자 승인 뒤.

## 6. 카카오에 물어볼 것 (IR 7장 중 남은 것)

법인 명의 등록, 카카오툴즈 노출 절차, `resource` 전달 여부, 갱신 토큰 자동 갱신, 응답 시간 측정 방식, 이용료·호출 한도. 구독 질문(②)은 retailtok 가 구독 제한이 없어 필요 없다.

## 7. 반려 위험과 대응

| 위험 | 대응 |
| --- | --- |
| 응답 속도(평균 100ms) | 서버 처리는 15~40ms(1-4 실측). Cloud Run 최소 인스턴스 1(콜드 스타트) 유지 여부는 병합·배포와 국내 측정 뒤 결정 |
| 도구 수(권장 3~10) | 상한 20 안. 업무 범위상 17 유지(WO 7-2) |
| 개인정보 | 결과에서 사용자 ID·이메일을 빼고(`mcp/sanitize.ts`), 문의 도구는 전화·계좌·카드·신분증 번호를 넣지 말라고 안내 |
| 상업 링크·구매 유도 | 결과에 구매·결제 링크 없음. 발주 대금은 O4O 밖 |
| 제3자 제공 고지 | 동의 화면에서 PlayMCP 콜백일 때 카카오 제공 고지(#117 R6) |
