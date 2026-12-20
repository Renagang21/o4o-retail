# WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1 — 공통 MCP 17개 정비

> **대체됨(2026-12-19)**: ChatGPT 17개 전환은 하지 않는다. 모든 외부 AI 연결은 공통 20개(17 + PC 3)로 간다 — [MCP-COMMON-20-SWITCH-V1](../operations/MCP-COMMON-20-SWITCH-V1.md). 아래는 작업 당시 기록이다.

- 대표자 지시: 2026-12-16. 담당: 개발 1. 신규 서비스 기능은 개발 2.
- 순서: 조사 → TODO → 검증·보완 → 개발 → 재검증. 가비아 DNS 해결 전까지 가능한 것을 모두 한다.
- ChatGPT 운영 주소(`o4o-retail.co.kr/mcp`)의 55개 → 17개 전환 배포는 **별도 승인 전 하지 않는다**(스위치 기본값 = 기존 55개).

## 1. 조사 결과 (2026-12-16)

### 1-1. 카카오 최신 기준 재확인
공식 문서를 오늘 다시 읽었다: 개발가이드(Update 2026.10.06, `kko.kakao.com/playmcp_guide` 하위 'PlayMCP 서버 개발가이드'), 심사 정책(`kko.kakao.com/playmcp_review`), `playmcp.kakao.com/llms.txt`. 이전 조사(IR)와 달라진 점은 없다.

| 기준 | 공식 문구(요약) | 현재 상태 |
| --- | --- | --- |
| 프로토콜 | 2025-03-26 ~ 2025-11-25, Streamable HTTP, Remote, Stateless 권장 | SDK 1.x, 2025-06-18 응답, 무상태 ✅ |
| 도구 수 | 20개 초과 금지, 3~10개 권장(심사 정책은 3~20 권장) | 17 ✅ (권장 상한 10은 넘음 — 업무 범위상 유지, 7장 보고) |
| 도구 이름 | 1~128자, `[A-Za-z0-9_-]`, 중복 금지, 'kakao' 포함 금지(대소문자 무관) | 시험 고정 ✅ |
| 필수 속성 | name·description·inputSchema·annotations(title·readOnly·destructive·openWorld·idempotent 모두) | 시험 고정 ✅ |
| 설명 | 영문 권장, 서비스 이름 영·국문 병기, 1,024자 이내 | ✅ (최장 941자) |
| 결과 | 최소 크기, **정제된 텍스트(마크다운) 권장, API 응답 그대로 지양**, 24,000자 초과는 오류 | 공개·소비자 도구는 마크다운. **회원 도구는 JSON 글 그대로 ❌ → T3** |
| 속도 | 평균 100ms 이내, p99 3,000ms 필수 | 1-4 실측 |
| 인증 | 표준 OAuth, 인증 없음·만료는 HTTP 401, 지연 인증 선택 가능(PlayMCP AI 채팅에서는 아직 미지원) | ✅ (#116 로 retailtok .well-known) |
| 개인정보 | 주민·운전면허·여권·외국인등록·카드·계좌번호 요구·응답 시 반려, 기능과 무관한 개인정보 금지 | 문의 본문 9자리 이상 숫자 거부, 응답에 이메일·사용자 ID 없음 ✅ |
| 유료 | 도구 실행에 유료 구독 필수면 반려 | retailtok 은 구독 제한 없음 ✅. o4o-retail `/mcp/play` 는 구독 제한 대상 — 심사 주소는 retailtok |
| 데이터 출처 | 출처가 불명확하면 반려, 증빙 요청 가능 | 시범 매장(개발 2 seed) — 실제 운영 매장 필수 아님 |
| 기타 | 'AI'·'Bot'·'Service' 같은 이름 지양, Resource·Prompt 미사용, 상업 링크 과다 금지 | 해당 없음 ✅ |

### 1-2. 17개 도구와 실제 업무 연결
모두 웹 화면과 같은 업무 함수(`modules/*`)를 부른다. 임시 구현 없음.

| 구분 | 도구 | 업무 함수 | 대상 |
| --- | --- | --- | --- |
| 공개 3 | find_stores · get_store_homepage · search_public_products | `public-pages` publicDirectory·publicProductSearch | 누구나(로그인 없이) |
| 매장 업무 10 | workspace | listMemberships | 로그인 회원 |
| | get_today_tasks | workspace.homeSignals·notify.listNotifications | 매장·공급자·협업체 |
| | search_products | catalog | 매장·공급자·협업체 |
| | list_listings · add_listings · update_listing_price | catalog | 매장 |
| | list_orders · create_order_draft | ordering | 매장 |
| | prepare_trade_document | ledger | 매장(경영자·관리자) |
| | save_content_draft | content | 매장·공급자·협업체 |
| 문의 4 | send_store_message · list_my_store_messages | store-messages | 로그인 회원(소비자) |
| | list_customer_messages · reply_customer_message | store-messages | 매장(직원 포함) |

### 1-3. 발견 사항
1. **구현이 둘로 나뉨**: 공개 3·소비자 문의 2는 `mcp/play.ts` 안에서 따로 등록되고, 회원 12개는 `mcp/tools/*`. ChatGPT `/mcp` 는 공개·소비자 도구가 없다 → 공통 등록으로 합친다(T1).
2. **회원 도구 결과가 JSON 글**: 카카오 권장(정제된 마크다운) 미충족(T3).
3. **채널 상품 제한 누락**: `search_public_products` 는 PlayMCP·ChatGPT 채널의 주류·성인용품 제한(`AI_CHANNEL_RULES`)을 적용하지 않음. 회원 도구는 적용 중 → 같게 맞춘다(T4).
4. **알림 허용 목록 누락**: 고객 문의 알림(`message.received`)이 외부 AI 알림 허용 목록에 없어 `get_today_tasks` 의 최근 알림에 안 나온다(처리할 일 '답하지 않은 고객 문의' 수는 나옴) → 추가(T5).
5. **17개 밖 도구를 가리키는 설명**: `create_order_draft`(search_supply_offers), `search_products` 결과 안내 등 공통 묶음에 없는 도구 이름 → 공통 묶음에서는 묶음 안 도구만 가리키도록 시험으로 고정(T6).
6. ChatGPT 연결 입력 오류 안내가 PlayMCP 에도 나감 → #116 에서 수정.
7. retailtok 서비스 OAuth 안내 주소 404 → #116 에서 수정.

### 1-4. 운영 실측 (2026-12-16 01:20 UTC, 이 개발 환경에서 30회씩)
| 주소 | tools/list | find_stores | search_public_products | 상태 확인(/health, DB 없음) |
| --- | --- | --- | --- | --- |
| `o4o-retail.co.kr/mcp/play` | p50 229ms · p99 753 | p50 206 · p99 755 | p50 204 · p99 723 | p50 189 |
| `retailtok.co.kr/mcp` | p50 224 · p99 751 | p50 203 · p99 722 | p50 202 · p99 722 | p50 189 |

- 두 주소의 도구 목록(17개)은 바이트 단위로 같다.
- 측정값은 해외 개발 환경 → 서울 왕복(상태 확인만 해도 189ms)을 포함한다. 서버 처리 추정 = 도구 − 상태 확인 ≈ **15~40ms**(평균 100ms 기준 안). 국내 실측·Cloud Run 지연 지표는 가비아 해결 후 운영 확인(6장).

## 2. ChatGPT 55개 → 공통 17개 분류 (G1)

기존 대표자 결정(담배·니코틴·의약품 전체 제외, ChatGPT 채널 추가 제한, PC 도구 ChatGPT 제외)은 그대로 둔다. 제외 도구를 되살리지 않는다.
'웹' = 외부 AI 에서는 빼고 O4O 웹 화면에서 계속 쓴다(업무 함수·화면은 그대로).

| 분류 | 도구 |
| --- | --- |
| **공통 유지(10)** | workspace, get_today_tasks, search_products, list_listings, add_listings, update_listing_price, list_orders, create_order_draft, prepare_trade_document, save_content_draft |
| **공통에 통합(6)** | add_listing → add_listings(1줄) · get_work_summary → get_today_tasks · list_consult_requests → get_today_tasks(직원 호출 수) · get_order → list_orders(+웹 상세) · match_products → search_products(바코드) · get_org_profile → workspace |
| **외부 AI 제외·웹에서만(39)** | list_improvement_requests, submit_improvement_request(웹 문의함), get_content, list_contents, get_work_guide, list_recruitments, request_products, submit_product_info, apply_recruitment, complete_consult_request, get_order_analysis, get_product_guide, get_site_kit, get_store_sales, get_trade_document, get_trade_stats, list_cooperative_notices, list_my_cooperatives, list_store_channels, list_supplier_contents, list_trade_documents, save_product_guide, save_site_draft, search_supply_offers, update_order_draft, check_supplier_products, decide_recruitment_application, get_supplier_order, get_supplier_order_analysis, list_my_supply_proposals, list_recruitment_applications, list_supplier_offers, list_supplier_orders, submit_supplier_products, update_supplier_offers, get_coop_order_summary, list_coop_members, list_coop_notices, list_coop_supply_proposals |
| **이미 ChatGPT 제외(5)** | PC 도구 5개(일반 연결 Claude 등에서만, 대표자 결정 유지) |

- 10 + 6 + 39 = ChatGPT 55. 공통 17 = 공통 유지 10 + 매장 문의 2(ChatGPT 에는 새로) + 공개 3 + 소비자 문의 2.
- 공급자·협업체는 공통 기능(workspace·get_today_tasks·search_products·save_content_draft·문의 2)을 쓴다. 공급자 전용 업무(공급 상품·받은 발주)는 웹에서.
- 내장 AI(`ai/tools.ts`)는 MCP 도구 정의와 별개라 영향 없음.

## 3. TODO (개발 1)

| ID | 내용 | 비고 |
| --- | --- | --- |
| T1 ✅ | 공개 3·소비자 2 를 `mcp/tools/account.ts`(사업체 없는 도구 정의)로 옮겨 `buildServer` 공통 등록으로. `play.ts` 는 인증·지연 인증만 | G2 |
| T2 ✅ | 도구 묶음 스위치 `MCP_TOOLSET`(legacy 기본·common). PlayMCP 는 항상 common. ChatGPT·일반 연결은 스위치(일반 연결은 common + PC 5) | 전환은 승인 뒤 |
| T3 ✅ | 공통 묶음 결과 글을 마크다운으로(구조화 결과는 그대로 JSON) | 카카오 권장 |
| T4 ✅ | 공개 상품 찾기에 채널 상품 제한 적용 | |
| T5 ✅ | `message.received` 를 외부 AI 알림 허용 목록에 | 시나리오 6 |
| T6 ✅ | 공통 묶음: 설명·안내·업무 지식이 묶음 밖 도구를 가리키지 않게(시험), 공통 묶음용 안내문 | G3 |
| T7 ✅ | 역할·권한 시험(소비자·일반 회원·경영자·직원·공급자·협업체), 정상·잘못된 입력·권한 부족·자료 없음·재전송, 시나리오 7개 | P1·P2·5장 |
| T8 ✅ | 도구 목록 문서 생성(공통 17 칸), CHECK·보고 | |

## 4. 개발 2 요청
- R-1 일반 회원 콘텐츠: 일반 회원(포럼 운영자·강사 포함)이 외부 AI 로 쓸 수 있는 글 초안 기능이 없다(포럼 글은 바로 게시). 포럼 글 **초안 상태**와 업무 함수(예: `saveForumPostDraft(db, userId, forumSlug, input)`)가 생기면 개발 1이 `save_content_draft` 적용 대상을 넓힌다(새 도구 없음).

## 5. ChatGPT 심사 영향 (G4)

| 항목 | 영향 | 판단 |
| --- | --- | --- |
| OAuth | 없음. 주소·인가 서버·동의 범위·콜백·토큰 모두 그대로. 바뀌는 것은 도구 목록과 결과 글 모양뿐 | 재연결 불필요 |
| 55→17 절차 | 코드는 완료, 스위치 `MCP_TOOLSET=common` 한 줄로 전환·되돌림(재배포 없이 Cloud Run 환경변수 변경). OpenAI 는 도구 정의가 바뀌면 앱 정보 '새로 고침'(Refresh)과 **재제출**이 필요 | **대표자 결정(2026-12-16)**: 최종 17개, 심사 결과를 기다리지 않음. 심사 담당과 취소·변경·재신청 절차 확인 뒤 재신청과 함께 전환([CHATGPT-COMMON-17-SWITCH-V1](../operations/CHATGPT-COMMON-17-SWITCH-V1.md)) |
| 기존 연결 사용자 | 다음 요청부터 새 목록을 받는다(연결·동의 유지). 없어진 도구를 부르던 대화는 'Tool not found' → 안내문이 17개 기준으로 바뀌어 AI 가 남은 도구로 이어 간다 | 공지 불필요(시범 단계) |
| 시험 계정·자료 | 심사용 시험 계정·sandbox 사업체 그대로 사용 가능. 시험 문장 중 빠지는 도구(get_order·list_trade_documents 등)를 쓰는 문장만 고친다 | 재제출 때 |
| 제출 자료 | `CHATGPT-SUBMISSION-TOOLS.md`(도구 표·주석 사유), 시험 문장, 시연 영상 대본을 17개 기준으로 다시 만들어야 함. 도구 표는 `docs:reference` 로 생성 | 재제출 때 개발 1이 갱신 |
| 결과 글 | 공통 묶음은 글이 마크다운, structuredContent 는 JSON 그대로 → ChatGPT 위젯·구조화 결과에는 영향 없음 | — |

## 6. 가비아 해결 후
관리자 하위 도메인 로그인, retailtok Google·카카오 로그인, 회원 도구 실제 전수, 국내 응답 시간, 카카오 콘솔 임시 등록, 비공개 대화 시험, 최종 심사 자료.

## 7. 결과 보고 (2026-12-16)

### 7-1. 최종 17개
공개 3(find_stores·get_store_homepage·search_public_products) + 매장 업무 10(workspace·get_today_tasks·search_products·list_listings·add_listings·update_listing_price·list_orders·create_order_draft·prepare_trade_document·save_content_draft) + 문의 4(매장 list_customer_messages·reply_customer_message, 소비자 send_store_message·list_my_store_messages). 새 도구 없음.

### 7-2. PlayMCP 기준별 결과
1-1 표 그대로이며, 개발 뒤 ❌ 였던 '결과 글'이 ✅(17개 모두 마크다운 글 + JSON 구조화 결과). 도구 수 17은 권장(3~10)을 넘지만 상한(20) 안 — 업무 범위상 유지. 속도는 서버 처리 15~40ms 추정(국내 실측은 6장).

### 7-3. ChatGPT 55개 정리
2장 분류대로. 코드에서 지운 도구는 없다(legacy 묶음·웹·내장 AI 가 계속 쓴다). 공통 묶음에서만 빠지고, 공통 묶음의 설명·안내·업무 지식 결과 안내·오류 안내는 묶음 밖 도구를 가리키지 않는다(가리키는 줄은 공통 묶음에서만 빼서 보냄, 원본 MD 는 하나).

### 7-4. 공통 코드 구조
- 정의: 사업체 도구 `mcp/tools/*`(McpTool) + 사업체 없는 도구 `mcp/tools/account.ts`(AccountTool). 공통 묶음 영문 설명·제목 `mcp/common-tools.ts`.
- 등록·검증·권한·자료 접근·오류·결과 정리: `mcp.ts` 의 `buildServer` 한 곳(동의 범위 → 사업체 권한 → 채널 제한 → 재전송 → 개인정보 정리 → 크기 → 마크다운 → 감사).
- 업무 지식: `ai/guides/*.md` 하나(공통 묶음 안내는 `_mcp-instructions.md` '공통 묶음' 절).
- 채널별로 다른 것: 인증(`/mcp` = audience JWT, `/mcp/play`·retailtok `/mcp` = PlayMCP 불투명 토큰 + 지연 인증), 주소, 결과 크기 한도. 묶음 선택 `toolsetOf(채널, MCP_TOOLSET)`.

### 7-5. 시험 결과
- 자동: `test/common-mcp.test.ts`(정의 동일성·묶음 밖 도구 미참조·역할 6종·시나리오 1~7·정상/잘못된 입력/권한 부족/자료 없음/재전송), play·retailtok·site·mcp·knowledge 시험 갱신. 전체 결과는 PR 에 적는다.
- 운영: 1-4 실측(공개 도구). 회원 도구 운영 전수는 가비아 해결 후.

### 7-6. 개발 2 요청
R-1(일반 회원 글 초안) → 개발 2 R9 로 구현, 개발 1이 save_content_draft(forumSlug)로 연결 완료. 소비자 '상품 가져다 달라는 요청'은 개발 2 R4(구비 요청)·R5(대화 이어 쓰기)를 send_store_message(kind·productName·threadId)로 연결 완료.

### 7-7. 가비아 후 남은 시험
6장.

### 7-8. 준비 상태
- 카카오 등록: 코드 준비 완료. 가비아 해결 → retailtok 로그인 확인 → 카카오 콘솔 임시 등록(대표자) → 비공개 시험 → 심사 제출(대표자 승인).
- ChatGPT 전환: 대표자 결정(2026-12-16) — 최종 구성은 PlayMCP 와 같은 17개, 55개 심사 결과를 전환 조건으로 삼지 않음, 심사본은 전환 시점까지 유지, 전환 전 심사 담당과 취소·변경·재신청 절차 확인, 55개 고정 시험은 임시. 전환 코드·시험·17개 제출 묶음 준비 완료, 절차는 [CHATGPT-COMMON-17-SWITCH-V1](../operations/CHATGPT-COMMON-17-SWITCH-V1.md).
- PlayMCP 등록·심사 자료: [PLAYMCP-SUBMISSION-V1](../operations/PLAYMCP-SUBMISSION-V1.md)(콘솔 입력값·대화 예시·시험 문장·순서), 점검 스크립트 `scripts/mcp-check.mjs`, 영문 도구 설명서 `docs/reference/COMMON-MCP-TOOLS.md`.
