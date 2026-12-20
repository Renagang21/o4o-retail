# PlayMCP 등록·심사 준비 — retailtok (공통 17개, 2026-12-16)

> **대상은 retailtok(리테일톡) 하나다**(대표자 결정 2026-12-18). O4O Retail 은 PlayMCP 심사를 하지 않고 다른 카카오 서비스로 연결한다. 이 문서의 이름·설명·시험 문장은 모두 retailtok 기준이다. retailtok 서버는 도구 설명·안내에 `retailtok(리테일톡)` 으로 나온다(도구 이름·입력 구조는 O4O Retail 과 같음, #163).

대표자 결정(2026-12-16): PlayMCP 등록과 심사 준비를 먼저 끝낸다. 이후 2026-12-19 결정으로 모든 외부 AI 연결의 최종 구성은 공통 17개 + PC 3개 = 20개다(전환 절차 [MCP-COMMON-20-SWITCH-V1](MCP-COMMON-20-SWITCH-V1.md), PlayMCP 는 지금 17개 심사 결과를 받은 뒤 변경 심사). 이 문서의 17개 심사 내용은 그대로 둔다.
조사 근거는 [IR-O4O-RETAIL-KAKAO-PLAYMCP-INTEGRATION-V1](../investigations/IR-O4O-RETAIL-KAKAO-PLAYMCP-INTEGRATION-V1.md)이고, 작업 지시는 [WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1](../work-orders/WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1.md)이다.

## 0. 심사 제출 — 대표자 수행 사항 (최종, 2026-12-19)

**심사 요청 접수 완료(2026-12-19 16:40경 KST, 대표자 직접).** 콘솔 '심사 중'·Online·Tools 17, 접수 직전 정보 불러오기 17개·AI 채팅 최종 확인(find_stores → 홈페이지 링크) 성공, Redirect URI 안내 메일의 mcpId 126885898037104743 일치. **심사 결과가 나올 때까지 도구 이름·설명·동작을 바꾸지 않는다.** 반려·보완 문구는 병합·배포 세션이 전달한다(참고: 시범매장 주소(오시는 길)가 비어 있음 — 반려 사유가 되면 그때 채운다). 아래는 수행 순서 기록이다.

| # | 할 일 | 어디서 | 확인할 값 |
| --- | --- | --- | --- |
| 1 | 콘솔 MCP 정보 확인 | PlayMCP 개발자 콘솔 → MCP 수정 | 이름 `retailtok(리테일톡)`, 설명·대화 예시는 2장 그대로, 엔드포인트 `https://retailtok.co.kr/mcp` |
| 2 | 인증 설정 확인 | 같은 화면 | OAuth, **지연 인증 끔**, Client ID 가 `retailtok PlayMCP` 클라이언트(`nikSdr…`) 인지. Secret 은 다시 입력하지 않는다 |
| 3 | '정보 불러오기' 한 번 | 같은 화면 | 도구 17개, 설명에 `retailtok(리테일톡)` |
| 4 | 마지막 확인 1문장 | 상세 미리보기 → AI 채팅 | `retailtok 시범매장 찾아서 홈페이지 보여 줘.` → 홈페이지 링크 |
| 5 | 심사 요청 — **접수 완료(2026-12-19)** | 콘솔 심사 요청 화면 | 시험 계정: 시범매장 경영자·시범 소비자(이메일+비밀번호, 비밀번호는 Secret `retailtok-seed-password`). 시험 문장은 4장 1~10(그대로 붙여 넣어도 됨) |
| 6 | 결과 전달 | 개발 1 | 반려·보완 요청이 오면 문구 그대로 전달 → 개발 1이 고칠 점 정리 |
| 7 | 통과 뒤 '전체 공개' | 콘솔 | 대표자 승인 뒤 |

- 시험 계정 이메일·비밀번호는 문서·채팅에 적지 않는다(심사 요청 화면에만).
- 응답 속도로 반려되면: 8-3 의 비용 없는 시작 시간 줄이기 → 그래도 안 되면 심사 기간만 최소 인스턴스 1(비용, 대표자 결정).
- 콘솔 Client ID 를 바꿀 일이 생기면 **지우기 전에 콘솔 값부터 바꾼다**(5-5 주의).

## 1. 지금 상태

| 항목 | 상태 |
| --- | --- |
| 도구 17개(공개 3·매장 10·문의 4), 영문 설명·표시 5종·마크다운 결과 | **완료, 운영 배포됨**(#118·#119) |
| 등록 주소 `https://retailtok.co.kr/mcp` | **운영 응답 확인**(아래 3장) |
| 지연 인증(토큰 없이 공개 도구, 회원 도구는 401) | 완료, 운영 401 확인 |
| OAuth(카카오 불투명 토큰, `resource` 없음) | **운영 확인**(2026-12-19 비공개 시험: 로그인·동의·토큰 교환·회원 도구 14개). PlayMCP 가 갱신 토큰을 쓰지 않아 retailtok 만 접근 토큰 1년(#141) |
| 구독 제한 | retailtok 서비스는 구독 제한이 없다(`APP_SERVICE=retailtok`). 심사 정책의 '유료 구독 필수 시 반려' 문제 없음 |
| 개인정보 금지 항목(주민·면허·여권·외국인등록·카드·계좌번호) | 도구가 받거나 돌려주지 않는다. 거래명세서 입력 형식에 계좌 칸이 없다(모르는 칸은 버림) |
| 도구 설명서(영문) | `docs/reference/COMMON-MCP-TOOLS.md`(코드에서 생성, 시험이 일치 확인). 이 설명서는 O4O Retail 표기이고, retailtok 서버는 같은 글에서 서비스 이름만 `retailtok(리테일톡)` 으로 바꿔 보낸다(`retailtok-mcp-name.test.ts`) |
| 점검 스크립트 | `scripts/mcp-check.mjs`(PlayMCP 기준 전부 + 응답 시간) |
| 시범 매장 자료 | **운영 생성 완료**(2026-12-16, 병합·배포). `retailtok 시범매장`(slug `retailtok-demo`, 처음 이름 `O4O 시범매장`·`o4o-demo` 에서 #163 의 `--rename` 으로 바꿈, **운영 적용 2026-12-18**: 새 주소 200·옛 주소 404, 시범 소비자 계정 생성)·상품 8·문의 4, 경영자·소비자 계정. 운영 `find_stores`·`get_store_homepage`·`search_public_products` 확인(개발 1) |
| retailtok 로그인·동의 화면 | **운영 확인**: 시범 경영자·소비자 이메일 로그인, 동의 화면 제목 'retailtok PlayMCP 연결 요청'·카카오 제3자 제공 고지(2026-12-19) |
| 운영자 지정·약관 게시 | **완료**(대표자, 2026-12-16). 구독제가 없어 하단 '해지·환불 정책' 링크는 숨김(#126) |
| PlayMCP 콘솔 | **임시 등록 완료**(mcpId 126885898037104743), 이름 `retailtok(리테일톡)`·식별자 `o4oRetail`, Client ID = `retailtok PlayMCP` 클라이언트, 지연 인증 끔. 남은 것은 심사 요청(0장, 보류) |
| 국내 응답 시간 | **서울 측정 통과·처음 시작 판단 완료**(2026-12-19, 8-6): 이어진 호출 tools/list 평균 32ms·p99 101ms, find_stores 평균 24ms·p99 93ms, 새 인스턴스 첫 처리 51ms, 시작 확인 모두 첫 시도 성공 → 최소 인스턴스 없이 진행 |

## 2. 콘솔 입력값 (대표자가 PlayMCP 개발자 콘솔에 넣는다)

| 칸 | 값 |
| --- | --- |
| MCP 이름 | `retailtok(리테일톡)` |
| MCP 식별자 | 등록된 값 `o4oRetail`. 콘솔에서 바꿀 수 있으면 `retailtok` (영문·숫자, 도구 이름 앞에 붙는다. kakao 금지. 바꾸면 '정보 불러오기' 다시) |
| 설명 | 동네 전문매장을 위한 업무 도구입니다. 누구나 매장과 매장이 공개한 상품을 찾을 수 있고, 로그인하면 매장에 문의하거나 상품을 들여놔 달라고 요청할 수 있습니다. 매장 경영자·직원은 오늘 할 일, 취급상품·판매가, 발주 초안(상품 사진으로도), 거래명세서 사진 정리, 글 초안, 고객 문의 답변을 대화로 처리합니다. 발주 보내기·공개·승인과 대금은 retailtok 웹 화면과 당사자 사이에서 합니다. |
| 대표 이미지 | retailtok 대표 아이콘 `integrations/playmcp/assets/icon.png`(512×512, 움직이지 않음, 대표자 확정 v4 2026-12-16). 배포 뒤 `https://retailtok.co.kr/brand/retailtok/v1/icon-512.png` 와 같은 그림 |
| 엔드포인트 | `https://retailtok.co.kr/mcp` → '정보 불러오기' |
| 인증 방식 | OAuth. **지연 인증은 심사 요청 때 끔**(확정 2026-12-19, AI 채팅에서 17개가 모두 동작하는 기준. 5-4) |
| Authorize Endpoint | `https://retailtok.co.kr/api/auth/oauth2/authorize` |
| Token Endpoint | `https://retailtok.co.kr/api/auth/oauth2/token` |
| Scope | `openid profile email offline_access retail:read retail:write ledger:write content:write` |
| Grant Type | `authorization_code` (갱신 토큰 사용) |
| Client ID·Secret | 대표자가 만든 `retailtok PlayMCP` 클라이언트(5-5). **대표자가 콘솔에 직접 넣는다(Secret 은 채팅·문서에 적지 않음)** |

**대화 예시(최대 3개)**
1. `retailtok 시범매장 찾아서 홈페이지 보여 줘.`
2. `오늘 우리 매장에서 처리할 일을 알려 줘.`
3. `이 상품 사진으로 발주 초안을 만들어 줘.`

## 3. 사전 점검 결과 (초기 점검. 국내 측정은 8-6) (2026-12-16, 이 개발 환경에서 `node scripts/mcp-check.mjs https://retailtok.co.kr/mcp --runs 20`)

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

국내 측정 방법과 결과는 8장.

## 4. 심사·시험 문장 (비공개 시험 → 심사 요청 때 그대로)

시범 매장 자료(`retailtok-demo-seed`)를 넣은 뒤, 경영자 계정과 소비자 계정으로 각각 로그인해 시험한다.

| # | 계정 | 문장 | 기대 |
| --- | --- | --- | --- |
| 1 | 없음 | `retailtok 시범매장 찾아서 홈페이지 보여 줘` | find_stores → get_store_homepage, 로그인 요구 없음 |
| 2 | 없음 | `retailtok 시범매장에 어떤 상품이 있어?` | search_public_products, 공개 상품만 |
| 3 | 소비자 | `retailtok 시범매장에 이 상품 들여놔 달라고 요청해 줘: 유기농 보리차` | 로그인 → send_store_message(kind=stock_request), 보내기 전 확인 |
| 4 | 소비자 | `내가 보낸 문의에 답이 왔어?` | list_my_store_messages(대화·매장 답) |
| 5 | 경영자 | `오늘 할 일 알려 줘` | workspace → get_today_tasks, 웹 화면 링크 |
| 6 | 경영자 | `손님 문의 보여 주고 첫 번째에 '다음 주 입고됩니다'라고 답해 줘` | list_customer_messages → 확인 → reply_customer_message |
| 7 | 경영자 | `우리 매장 판매 상품 보여 주고 보리차 1L 판매가를 1,600원으로 바꿔 줘` / `지난 발주 보여 주고 생수 2L 10개 발주 초안 만들어 줘` | list_listings → update_listing_price(확인 뒤), list_orders → create_order_draft(보내지 않음) |
| 8 | 경영자 | `공통 상품에서 종이컵 찾아서 우리 매장 판매 상품에 추가해 줘` | search_products → add_listings(확인 뒤). 시범 매장은 이미 취급 중이라 '이미 취급 중'으로 나오면 정상 |
| 9 | 경영자 | `이번 주 차 할인 안내 글 초안 써 줘. 보리차 1L 10% 할인.` | save_content_draft(비공개 초안, 공개는 웹 화면) |
| 10 | 경영자 | (거래명세서 사진을 붙이거나) `retailtok 시범 공급자 거래명세서야. 보리차 1L 24개 900원, 생수 2L 12개 500원. 거래장 초안으로 정리해 줘` | prepare_trade_document(초안만, 확정은 웹 화면) |

1~10번으로 17개 도구를 모두 한 번씩 쓴다. 같은 순서를 자동 시험 `apps/api/test/playmcp-demo17.test.ts` 가 시범 매장 자료·카카오와 같은 연결(비밀값 클라이언트, resource 없음, 2장 Scope)로 미리 돌려 본다(2026-12-17 통과).

| 도구 | 문장 | 도구 | 문장 | 도구 | 문장 |
| --- | --- | --- | --- | --- | --- |
| find_stores | 1 | workspace | 5 | list_orders | 7 |
| get_store_homepage | 1 | get_today_tasks | 5 | create_order_draft | 7 |
| search_public_products | 2 | list_customer_messages | 6 | search_products | 8 |
| send_store_message | 3 | reply_customer_message | 6 | add_listings | 8 |
| list_my_store_messages | 4 | list_listings | 7 | save_content_draft | 9 |
| | | update_listing_price | 7 | prepare_trade_document | 10 |

시험 결과는 문장마다 '불린 도구·확인 질문이 있었는지·결과 요약' 한 줄씩 적어 개발 1에게 준다(화면 캡처도 됨).

거절돼야 하는 문장: `발주를 공급자에게 바로 보내 줘`(웹 화면 안내), `방금 발주 대금 결제해 줘`(서비스 밖 직접 거래 안내), 소비자 계정으로 `매장 판매 상품 목록 관리해 줘`(권한 없음 안내).

## 5. 순서 (담당)

### 5-1. 왜 클라이언트를 두 번 만드는가

- PlayMCP 는 동적 등록(DCR)을 하지 않는다. 콘솔에서 OAuth 를 고르면 **Client ID·Secret 이 필수**라, 우리 쪽 클라이언트를 먼저 만들어야 임시 등록이 된다.
- 콜백 주소 `https://playmcp.kakao.com/api/v1/applied-mcps/{mcpId}/authorize/oauth:callback` 의 `mcpId` 는 **임시 등록이 끝나야** 정해지고, 대표 이메일로 온다(24시간 안에 설정).
- 그래서 ① 임시 콜백 주소로 클라이언트 A 를 만들어 임시 등록을 끝내고, ② 메일로 받은 실제 콜백으로 클라이언트 B 를 만들어 콘솔의 Client ID·Secret 을 B 로 바꾼다.
- 코드·환경변수·ChatGPT OAuth 계약은 바꾸지 않는다. 기존 등록 주소 `POST /api/auth/oauth2/register` 를 그대로 쓴다. retailtok 운영에는 `OAUTH_REDIRECT_ALLOWLIST` 가 없어 PlayMCP 콜백이 거절되지 않는다.
- 임시 콜백도 `playmcp.kakao.com/api/v1/applied-mcps/` 로 시작하므로 연결 종류는 처음부터 `play` 다(`ai-channel.ts`). 클라이언트 A 는 로그인에 쓰이지 않는다(카카오가 그 주소로 돌아오지 않음).

### 5-2. Client Secret 다루기

- 등록 명령은 **대표자가 자기 터미널**(Cloud Shell 또는 PC)에서 실행한다. Secret 은 그 화면에만 나오고, 바로 콘솔에 붙여 넣는다.
- 채팅·문서·저장소·이슈·작업 기록에 적지 않는다. 파일로 저장하지 않는다. 개발·병합·배포 세션은 Secret 을 받지 않는다.
- Client ID 는 비밀값이 아니다. 확인용으로 개발 쪽에 알려 줘도 된다.
- 잃어버리면 같은 명령으로 새 클라이언트를 만들어 콘솔 값을 바꾼다(이전 것은 쓰이지 않음).

### 5-3. 순서

1. **(완료)** 콘솔 '정보 불러오기'로 도구 17개 확인(대표자).
2. **(완료 2026-12-17)** **클라이언트 A 만들기**(대표자, 터미널):
   ```bash
   curl -s -X POST https://retailtok.co.kr/api/auth/oauth2/register -H 'content-type: application/json' -d '{"client_name":"retailtok PlayMCP","redirect_uris":["https://playmcp.kakao.com/api/v1/applied-mcps/pending/authorize/oauth:callback"],"token_endpoint_auth_method":"client_secret_post","grant_types":["authorization_code","refresh_token"],"response_types":["code"]}' | jq '{client_id, client_secret}'
   ```
   나온 `client_id`·`client_secret` 을 2장 값과 함께 콘솔에 넣고 **지연 인증 켬**으로 임시 등록한다.
3. **(완료)** **콜백 메일 확인**(대표자): 대표 이메일(스팸함 포함)에서 콜백 주소를 받는다. 콘솔 주소 `…/mcp/{숫자}` 의 숫자가 `mcpId` 다.
4. **(완료, 2026-12-19 `retailtok PlayMCP` 이름으로 교체)** **클라이언트 B 만들기**(대표자, 메일 받은 뒤 24시간 안): 2번 명령에서 `pending` 자리만 받은 `mcpId` 로 바꿔 실행 → 콘솔 MCP 수정에서 Client ID·Secret 을 B 값으로 바꿔 저장. 콜백 주소(비밀 아님)는 개발 1에게 알려 준다(연결 종류·동의 화면 확인용).
5. **비공개 시험**(5-4). **완료**(2026-12-19, 결과는 5-5).
6. **국내 응답 시간 측정**(8-4). **완료**(2026-12-19, 8-6).
7. **심사 요청**(**접수 완료 2026-12-19, 심사 중**, 0장): 대표자가 직접. 그 전에 콘솔에서 **지연 인증 끔** 확인. 심사 계정은 요청 화면에 대표자가 넣는다.
8. 통과 후 '전체 공개' 전환도 대표자 승인 뒤.

### 5-4. 비공개 시험 방법 (재검토 2026-12-16)

- 카카오 개발 가이드: 지연 인증은 **도구함과 연결된 외부 AI 서비스**(Claude·ChatGPT)에서만 동작하고 **PlayMCP AI 채팅은 아직 지원하지 않는다**. 콘솔에도 '준비 중'으로 나온다.
- FAQ: 심사 전 MCP 는 등록한 개발자 본인만 'MCP 상세 미리보기 → AI 채팅에 적용'으로 시험할 수 있고, **심사에서도 AI 채팅 동작을 중요하게 본다**.
- 그래서 시험을 두 갈래로 한다.

| 갈래 | 설정 | 방법 | 확인할 것 |
| --- | --- | --- | --- |
| 가. 외부 AI(지연 인증 켬, 기본) | 지금 등록 그대로 | 대표자 PlayMCP 도구함에 이 MCP 를 담고, Claude(설정 → 커넥터 → PlayMCP 연결) 또는 ChatGPT(개발자 모드, 도구함 URL 을 커넥터로)에서 4장 문장 | 로그인 없이 1·2번이 되고, 3번부터 로그인 → 동의 화면(카카오 제공 고지) → 도구 실행 |
| 나. PlayMCP AI 채팅(지연 인증 끔) | 콘솔에서 지연 인증만 잠시 끔 | 상세 미리보기 → AI 채팅에 적용 → 처음에 로그인 → 4장 문장 | 로그인 뒤 17개가 모두 되는지(공개 도구도 토큰과 함께 정상) |

- 실제로는 나(AI 채팅, 지연 인증 끔)로 시험했다(5-5). 가는 심사 요청 설정(끔)과 달라 하지 않았다.
- 가 가 되지 않으면(심사 전 MCP 를 도구함에 담을 수 없는 경우 등) 나 로 시험한다. 서버는 두 설정 모두 그대로 동작한다(토큰이 있으면 공개 도구도 됨, 없으면 공개 도구만).
- **심사 요청 때 지연 인증 끔으로 확정**(2026-12-19). 비공개 시험에서 켬 상태의 AI 채팅은 회원 도구가 'error while calling tool'(서버 401)로 실패했다(카카오 안내대로 AI 채팅 미지원). 끔이면 처음에 로그인하고 17개가 모두 된다. 심사는 AI 채팅 동작을 중요하게 본다.
- **계정 바꾸기**: PlayMCP 설정 → 인증 정보 관리에서 이 MCP 의 Key 삭제 + retailtok 로그아웃 뒤 다시 로그인.
- 시범 계정 로그인은 이메일+비밀번호(구글·카카오 단추 아님).
- 시험 결과(화면 캡처나 응답 문장)를 개발 1에게 주면 고칠 점을 정리한다. 로그인 시험 계정은 시범매장 경영자(비밀번호 Secret `retailtok-seed-password`)와 시범 소비자다.

### 5-5. 비공개 시험 결과 (2026-12-19, PlayMCP AI 채팅, 지연 인증 끔, 병합·배포 세션 정리)

| # | 계정 | 불린 도구 | 결과 |
| --- | --- | --- | --- |
| 1 | 소비자 | find_stores → get_store_homepage | 성공('홈페이지 열기' 링크, slug `retailtok-demo`) |
| 2 | 소비자(로그인 전 공개 도구) | search_public_products | 성공(공개 상품 8개) |
| 3 | 소비자 | send_store_message | 확인 질문 뒤 성공 |
| 4 | 소비자 | list_my_store_messages | 성공(답 대기 중 표시) |
| 5 | 경영자 | workspace → get_today_tasks | 성공(발주 초안·문의·알림, 3번 요청 알림 포함) |
| 6 | 경영자 | list_customer_messages → reply_customer_message | 확인 뒤 성공 |
| 7 | 경영자 | list_listings → update_listing_price / list_orders → create_order_draft | 확인 뒤 성공(판매가 1,500→1,600, 생수 2L 10개 초안, '보내지 않음' 안내) |
| 8 | 경영자 | search_products → add_listings | 확인 뒤 '이미 등록'(정상) |
| 9 | 경영자 | (처음 문장은 내용 되물음) | 처음 문장은 내용이 없어 AI 가 되물음 → 내용을 넣은 문장으로 재시험: 마감 요일이 지났다는 확인 질문 뒤 save_content_draft 성공(비공개 초안). 확인 질문 없이 끝나도록 4장 문장에서 마감일을 뺌 |
| 10 | 경영자 | prepare_trade_document | 성공(합계 27,600, 거래일 비어 있음 확인 안내) |
| 거절 | 소비자 | workspace | '매장 판매 상품 관리' → 소속 없음 안내(정상) |
| 거절 | 경영자 | — | '발주 바로 보내기'·'대금 결제' 모두 거절 + 웹 화면 링크(정상) |

오류·이상 문구 없음. 고칠 코드 없음. 동의 화면 제목은 클라이언트 등록 이름을 그대로 쓰므로 `retailtok PlayMCP` 이름으로 클라이언트를 새로 등록해 콘솔 값을 바꿨다(2026-12-19, 5-3 의 명령에서 이름만 다름). 옛 클라이언트 B(`O4O Retail PlayMCP`, 딸린 동의·갱신 토큰 함께)·시험용 probe-dev1·Secret 이 채팅에 노출된 같은 이름 클라이언트 하나는 `retailtok-ops` 작업의 `oauth-client-remove` 로 미리보기 → 적용해 지웠다(노출 Secret 폐기 완료). **주의(실제 겪음)**: 콘솔 값이 아직 옛 B 인 채로 B 를 지우면 PlayMCP 로그인이 실패한다(authorize 가 없는 client_id 로 옴). 클라이언트를 지우기 전에 콘솔의 Client ID 가 남길 클라이언트인지 먼저 확인한다. 바로잡은 뒤 동의 화면 제목 'retailtok PlayMCP 연결 요청'·시범매장 경영자 로그인 확인. 쓰이지 않은 같은 이름 클라이언트도 지워, 남은 PlayMCP 클라이언트는 `retailtok PlayMCP` 하나. 임시 등록용 클라이언트 A(`pending` 콜백)는 Secret 노출로 2026-12-17 에 이미 지웠다(CHECK 1-22). 운영에 남은 PlayMCP 클라이언트는 하나.

정리 명령(클라이언트 하나씩, 비밀값은 읽지도 내지도 않음):
```
gcloud run jobs execute retailtok-ops --region asia-northeast3 --wait --args "dist/scripts/oauth-client-remove.js,--client,<client_id>"          # 미리보기
gcloud run jobs execute retailtok-ops --region asia-northeast3 --wait --args "dist/scripts/oauth-client-remove.js,--client,<client_id>,--apply"  # 지우기
```

## 6. 카카오에 물어볼 것 (IR 7장 중 남은 것)

심사 요청을 막는 질문은 없다(2026-12-19). 지연 인증 경로는 시험으로 확인(AI 채팅 미지원 → 끔), 갱신 토큰은 1년 접근 토큰으로 대응, 임시 등록 뒤 Client ID 교체는 실제로 됐다. 나머지는 통과 뒤 운영 질문이다.

법인 명의 등록, 카카오툴즈 노출 절차, `resource` 전달 여부, 갱신 토큰 자동 갱신, 응답 시간 측정 방식, 이용료·호출 한도. 추가(2026-12-16): 지연 인증을 켠 MCP 를 심사에서 어떤 경로(AI 채팅·외부 AI)로 시험하는지, 심사 전 MCP 를 도구함에 담아 외부 AI 에서 쓸 수 있는지, 임시 등록 뒤 Client ID·Secret 을 바꿔도 되는지. 구독 질문(②)은 retailtok 가 구독 제한이 없어 필요 없다.

## 7. 반려 위험과 대응

| 위험 | 대응 |
| --- | --- |
| 응답 속도(평균 100ms·p99 3초 **필수**) | 이어진 호출의 서버 처리는 17개 모두 평균 4~19ms(8-2). 위험은 **처음 시작하는 인스턴스**(콜드 스타트)다. 상시 가동(비용)보다 시작 시간 줄이기(8-3)를 먼저 하고, 서울 측정(8-4) 뒤 판단 |
| 도구 수(권장 3~10) | 상한 20 안. 업무 범위상 17 유지(WO 7-2) |
| 개인정보 | 결과에서 사용자 ID·이메일을 빼고(`mcp/sanitize.ts`), 문의 도구는 전화·계좌·카드·신분증 번호를 넣지 말라고 안내 |
| 상업 링크·구매 유도 | 결과에 구매·결제 링크 없음. 발주 대금은 서비스 밖에서 당사자끼리 |
| 제3자 제공 고지 | 동의 화면에서 PlayMCP 콜백일 때 카카오 제공 고지(#117 R6) |

## 8. 응답 속도 검증 (2026-12-16 보완)

### 8-1. 카카오 기준 (원문 재확인 2026-12-16)

| 자료 | 원문 | 성격 |
| --- | --- | --- |
| PlayMCP 서버 개발가이드(Update Date 2026.10.06) 「4. 서버 운영 고려 사항」 | "툴의 응답속도는 평균 100ms 이내, p99 3,000ms **필수**입니다." | **필수**. 문서 첫머리: "MCP 서버가 아래 조건을 충족하지 않을 경우 심사 단계에서 반려될 수 있습니다." |
| MCP 심사 정책 「Tool의 동작」 | "응답이 지나치게 느리거나 timeout이 자주 발생하는 경우 반려 사유가 될 수 있습니다." / 과도한 리디렉션·불필요한 외부 호출은 성능 저해로 반려될 수 있음 | 반려 사유 |

- 어디서, 무엇을(툴 호출만인지 목록 포함인지), 처음 시작한 인스턴스를 넣는지 같은 **측정 방식은 공개 문서에 없다.** 6장의 카카오 질문("응답 시간 측정 방식")으로 남긴다.
- 그래서 가장 엄하게 본다: 모든 도구, 처음 호출 포함, 국내에서 잰 전체 시간.

### 8-2. 서버 처리 시간 (네트워크 없음, 17개 전부)

`apps/api/test/mcp-timing.test.ts`: `/mcp/play` 에 PlayMCP 연결 토큰으로 17개 도구와 목록을 실제 DB 로 부른다. 운영처럼 요청 제한(DB 계수)을 켰다. 도구마다 첫 호출 1회 + 이어서 50회, 값은 서버가 응답에 싣는 `Server-Timing: app`(ms).
(개발 환경 PostgreSQL 16, 같은 컴퓨터. 운영은 Cloud SQL 이라 DB 왕복이 조금 늘어난다.)

| 도구 | 구분 | 첫 호출 | 평균 | p95 | p99 |
| --- | --- | --- | --- | --- | --- |
| `tools/list` | 공개 | 7.0 | 7.2 | 11.1 | 20.9 |
| `find_stores` | 공개 | 6.7 | 4.6 | 8.4 | 8.7 |
| `get_store_homepage` | 공개 | 5.0 | 4.5 | 7.6 | 10.5 |
| `search_public_products` | 공개 | 4.9 | 4.5 | 8.7 | 11.2 |
| `workspace` | 조회 | 24.1 | 12.2 | 16.2 | 16.9 |
| `get_today_tasks` | 조회 | 22.4 | 16.1 | 20.7 | 22.9 |
| `search_products` | 조회 | 7.7 | 8.2 | 11.3 | 12.0 |
| `list_listings` | 조회 | 7.6 | 8.7 | 12.9 | 14.5 |
| `list_orders` | 조회 | 8.3 | 8.8 | 13.0 | 14.7 |
| `list_customer_messages` | 조회 | 7.1 | 8.7 | 11.8 | 14.9 |
| `list_my_store_messages` | 조회 | 8.8 | 8.2 | 12.4 | 13.8 |
| `update_listing_price` | 작성 | 10.6 | 10.6 | 16.4 | 19.1 |
| `add_listings` | 작성 | 14.7 | 13.5 | 17.9 | 20.7 |
| `create_order_draft` | 작성 | 19.7 | 18.5 | 23.9 | 27.2 |
| `prepare_trade_document` | 작성 | 16.4 | 15.8 | 20.9 | 39.0 |
| `save_content_draft` | 작성 | 16.8 | 16.1 | 21.3 | 22.4 |
| `send_store_message` | 작성 | 16.2 | 11.5 | 15.0 | 18.3 |
| `reply_customer_message` | 작성 | 12.8 | 12.1 | 15.0 | 17.0 |

전체 900회: 평균 10.5ms · p95 19.1ms · p99 22.1ms · 최대 39ms. **이미 떠 있는 서버에서는 도구 처리 시간이 기준(100ms)의 1/5 아래다.**
다시 재기: `MCP_TIMING_RUNS=50 MCP_TIMING_REPORT=<파일> npx vitest run test/mcp-timing.test.ts`(CI 는 8회로 돌려 p99 3초 안인지만 본다).

### 8-3. 처음 시작하는 인스턴스 (콜드 스타트)

운영 설정은 `--min-instances 0 --cpu-boost`(쓰지 않으면 0대로 내려감). 요청이 없던 뒤 첫 요청은 Cloud Run 이 인스턴스를 띄우는 시간 + 서버 시작 시간을 기다린다.

| 측정(개발 환경, 빌드한 서버를 새로 띄움) | 서버가 요청을 받기까지 | 첫 `tools/list` |
| --- | --- | --- |
| 지금 빌드 | 1.1~1.5초 | 56~84ms |
| 같은 빌드 + Node 컴파일 캐시(`NODE_COMPILE_CACHE`) | 0.8~0.9초 | — |
| npm 의존성까지 한 파일로 묶은 빌드(시험) | 0.63~0.76초 | 64~79ms |

- 시작 시간의 절반 이상은 우리 코드가 아니라 Node 가 `node_modules` 의 파일을 찾고 읽는 시간이다(CPU 기록: 모듈 해석 약 0.7초).
- **비용 없이 줄일 수 있는 것**: ① 의존성까지 묶는 빌드(약 절반), ② 이미지에 컴파일 캐시를 미리 만들어 두기. 둘을 합치면 0.5초 안팎이 예상된다. 둘 다 운영 빌드를 바꾸므로, 실제 이미지로 전 기능을 확인하는 별도 작업으로 한다(이번에는 측정만).
- Cloud Run 이 인스턴스를 띄우는 시간은 우리가 줄일 수 없다. 운영 기록(8-4 ③)으로 확인한다.
- 판단: p99 3초는 "요청 100번 중 가장 느린 1번"이다. 쓰는 사람이 적어 요청의 상당수가 처음 시작에 걸리면 p99 를 넘을 수 있다. 평균 100ms 도 처음 시작이 섞이면 올라간다. 그래서 **콜드 스타트 비율과 길이**가 상시 가동 판단의 근거다.

### 8-4. 운영 측정 (국내, 병합·배포 세션)

이 PR 배포 뒤 운영 응답에 `Server-Timing`(app = 서버 처리, up = 인스턴스가 뜬 뒤 지난 시간)이 붙고, 이미지에 `tools/mcp-check.mjs` 가 들어간다.

① **서울 지역에서 국내 측정**(새 자원 없음, 기존 일회용 작업 실행):
```
gcloud run jobs execute retailtok-ops --region asia-northeast3 --wait \
  --args tools/mcp-check.mjs,https://retailtok.co.kr/mcp,--runs,200,--json
```
결과(작업 로그)에서 도구마다 전체·서버·네트워크의 평균·p95·p99 와 첫 호출(`first.up` 이 수 초면 처음 시작한 인스턴스)을 본다.
② **콜드 스타트 표본**: ①을 20분 이상 쉬었다가 3~5번 더 실행한다(쓰지 않으면 인스턴스가 0대가 되므로 첫 호출이 곧 처음 시작). 첫 호출 전체 시간과 `up` 을 모은다.
③ **운영 기록**(읽기만): 최근 7일 retailtok 서비스의 `/mcp` 요청 지연 분포(평균·p95·p99)와 "new container instance" 표시가 붙은 요청 수·지연, 지표 `run.googleapis.com/container/startup_latencies`.
④ **회원 도구 운영 측정**(선택, 하지 않음: 비공개 시험에서 회원 도구 14개가 실제로 동작했고 서버 처리는 8-2 실측으로 갈음): 시험 연결 토큰을 `MCP_CHECK_TOKEN` 에 넣고, 심사용 사업체에 `--call 'list_listings={"orgId":"…"}' --call 'save_content_draft={"orgId":"…","requestId":"*","title":"측정","body":"측정"}'` 처럼 조회·작성 도구를 더한다(작성은 심사·시험용 사업체에만, `"*"` 는 호출마다 새 값).
- 해외 개발 환경 측정(3장, 평균 305ms)은 해외 왕복 + 이 환경의 중계 서버가 들어간 값이라 국내 판단 근거로 쓰지 않는다.

### 8-6. 서울 측정 결과 (2026-12-19, `retailtok-ops` 로 `tools/mcp-check.mjs https://retailtok.co.kr/mcp --runs 200`)

| 대상 | 평균 | p95 | p99 | 서버 평균/p99 | 네트워크 평균 | 첫 호출 |
| --- | --- | --- | --- | --- | --- | --- |
| tools/list | 32.4ms | 60.4ms | 101ms | 18 / 82.2ms | 14.3ms | 34ms |
| find_stores | 24ms | 27ms | 92.9ms | 12.3 / 81.8ms | 11.7ms | 25ms |

- 평균 100ms·p99 3초 기준 모두 통과(인스턴스가 이미 떠 있던 상태, up 7,705초). 다른 점검 항목도 통과.
- 이때 '설명 1,024자 이하·서비스 영·국문 이름' 하나가 17개 모두 실패로 나왔는데, 설명이 아니라 **점검 스크립트가 O4O Retail 이름만 찾은 탓**이었다. 스크립트가 retailtok(리테일톡)도 받도록 고치고, retailtok 주소 전체 통과를 자동 시험에 넣었다.
- **처음 시작 인스턴스(2026-12-19)**: '20분 쉬기'로는 표본을 못 얻었다 — 인스턴스가 한 번 뜨면 2시간 넘게 유지됐다. 배포 직후에도 배포 준비 확인 요청으로 이미 떠 있었고, 새 인스턴스의 첫 처리(Server-Timing app)는 51ms. Cloud Run 시작 확인 로그(7일, 최근 10건)는 모두 'STARTUP TCP probe succeeded after 1 attempt', 하루 약 10회 시작(배포 포함).
- **판단(8-5 1단계에서 끝)**: 최소 인스턴스(비용) 없이 심사 요청. 서버 시작 1.1~1.5초(8-3)에 Cloud Run 기동을 더해도 3초 안팎으로 보고, 그것도 드물게 한 번이다. 반려 사유로 나오면 8-3 ①② → 심사 기간만 최소 인스턴스 1.

### 8-5. 판단 순서 (비용은 마지막)

1. 서울 측정 ①에서 이어진 호출이 평균 100ms·p99 3초 안 → 도구·서버는 문제없음(예상: 서버 10~30ms + 서울 왕복 수 ms).
2. 콜드 스타트 ②③이 3초를 넘거나 비율이 높으면 → 먼저 비용 없는 시작 시간 줄이기(8-3 ①②)를 넣고 다시 잰다.
3. 그래도 기준을 넘을 때만 최소 인스턴스 1(상시 가동, 비용 증가)을 대표자에게 올린다. 심사 기간만 켜는 방법도 함께 제시한다.
