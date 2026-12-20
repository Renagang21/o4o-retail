# IR-O4O-MCP-PC-INTEGRATION-REVIEW-V1 — MCP·매장 PC 자동화 전수 점검 (2026-12-20)

- 지시: WO-O4O-MCP-PC-INTEGRATION-REVIEW-V1 (대표자). 담당: 개발 1. 기준 커밋: `main` 511697e.
- 범위: O4O Retail·retailtok 의 MCP(지금 운영 구성과 공통 20개 전환 예정 구성), 매장 PC 연결 프로그램, 매장 업무 7가지, 문서·안내.
- 원칙:
  - 조사만 했다. 기능·운영 MCP 구성·심사 제출본은 바꾸지 않았다. 고친 것은 현행 문서의 틀린 수·설명뿐이다(5장).
  - 근거는 코드와 자동 시험이다. 실제 Windows PC 시험은 기존 통합 시험 일정에 따른다(7장).
  - 외부 AI 직접 연결과 WebMCP 는 기획 단계로 두었다.

## 0. 요약

| 구분 | 결론 |
| --- | --- |
| 지금 운영 | ChatGPT 55개, 일반(Claude 등) 62개, PlayMCP·retailtok 17개. `MCP_TOOLSET` 미설정(시험 `unified20.test.ts` 기본값 확인) |
| 공통 20개 전환 뒤 | 모든 연결 20개(공통 17 + PC 3). **매장 업무 중 '쓰기 초안'(발주·명세서·글·답변)은 남고, '분석 조회'(판매·재고·발주·매입)와 공급자·협업체 업무는 외부 AI 에서 빠진다.** 빠지는 쓰기 11개(2-4) |
| 매장 PC | 연결·자동 업데이트·엑셀 읽기·창 조작·사람 확인·연결 끊김 처리는 구현되어 있고 자동 시험이 있다. **로컬 SQLite 는 없다**(PC 에는 설정·자격증명·로그만, 결과는 서버 30일). 실제 Windows 검증은 남아 있다 |
| 결함 | PC 확인 대기를 할 일·알림으로 알리지 않음, AI 엑셀 형식 안내와 PC 프로그램 불일치(xls), 큰 결과 전송 실패 시 원인이 안 보임 등 13건(6장) |
| 문서 | 현행 문서 21곳의 틀린 도구 수·범위·설명을 고쳤다. 과거 심사·이력 기록은 그대로 두었다(5장) |

## 1. 구성 확인

- 묶음 선택: `toolsetOf`(apps/api/src/mcp.ts:59-60). `unified` 면 모든 연결이 같은 20개이고, 아니면 PlayMCP 는 공통 17개(`common`), 나머지는 기존 묶음(`legacy`)이다.
- 20개 = workspace 1 + 사업체 도구 11(`mcp/common-tools.ts`) + 사업체 없는 도구 5(`mcp/tools/account.ts`) + PC 3(`mcp/tools/pc-common.ts`).
- ChatGPT 55 = 일반 62 − 고객 문의 2 − PC 5. PlayMCP 는 지금 17개로 심사 중이고, 결과를 받기 전에는 바꾸지 않는다.

## 2. 공통 20개 점검

### 2-1. 도구별 업무·권한

| 도구 | 업무 | 읽기/쓰기 | 쓸 수 있는 사람 | 사람 확인 |
| --- | --- | --- | --- | --- |
| workspace | 내 사업체·역할·쓸 수 있는 도구 | 읽기 | 모두 | – |
| get_today_tasks | 오늘 할 일·알림(항목마다 화면 주소) | 읽기 | 매장·공급자·협업체 전 역할 | – |
| search_products | 공통 상품 찾기 | 읽기 | 세 종류 모두 | – |
| list_listings | 취급상품(판매가) | 읽기 | 매장 전 역할 | – |
| add_listings | 취급상품 등록 | 쓰기(바로 반영) | 매장 경영자·관리자 | 없음 |
| update_listing_price | 판매가 바꾸기 | 쓰기(바로 반영) | 매장 경영자·관리자 | AI 쪽 확인(덮어쓰기 표시) |
| list_orders | 발주 목록 | 읽기 | 매장 전 역할 | – |
| create_order_draft | 발주 초안 | 초안 | 매장 전 역할 | 보내기는 웹 '발주' |
| prepare_trade_document | 거래명세서 초안 | 초안 | 매장 경영자·관리자 | 확정은 웹 '거래장' |
| list_customer_messages | 고객 문의 보기 | 읽기 | 매장 전 역할 | – |
| reply_customer_message | 고객 문의 답변 | 쓰기(바로 발송) | 매장 전 역할 | AI 쪽 확인 |
| save_content_draft | 글 초안(사업체 자료함 또는 포럼) | 비공개 초안 | 사업체 경영자·관리자, 포럼은 회원 | 공개는 웹 |
| find_stores·get_store_homepage·search_public_products | 공개 매장·상품 찾기 | 읽기 | 누구나(PlayMCP 는 로그인 없이) | – |
| send_store_message | 매장에 문의 보내기 | 쓰기 | 로그인 회원(시간당 10건) | 없음 |
| list_my_store_messages | 내 문의 보기 | 읽기 | 로그인 회원 | – |
| get_pc_connection | 지정 PC·요청 가능 업무·저장된 절차 | 읽기 | 매장·공급자 | – |
| request_pc_task | 정해진 업무 8종 또는 저장된 절차 | 쓰기 | 매장·공급자 | 상태를 바꾸는 업무는 웹 '매장 PC' 에서 확인해야 실행 |
| get_pc_task | PC 업무·절차 결과(줄인 결과) | 읽기 | 매장·공급자 | – |

종류별로 쓸 수 있는 묶음:
- **공급자**: get_today_tasks·search_products·save_content_draft·PC 3개뿐이다.
- **협업체**: get_today_tasks·search_products·save_content_draft 뿐이다.
- **매장 직원**: 가격·취급상품·거래명세서·글 초안은 쓸 수 없다.

### 2-2. 외부 AI 연결 흐름

1. 안내 주소(`.well-known` 3종)로 연결을 시작한다.
2. 동의 화면: `pc:use` 는 선택 항목이고 기본은 꺼져 있다.
3. 첫 호출 때 토큰, 이메일 인증, 연결 동의를 확인한다.
4. workspace 로 사업체를 고른다.
5. 쓰기는 초안까지만 하고, 결과의 화면 주소(screenUrl)로 웹에서 마무리한다.

웹으로 나가야 하는 일: 발주 보내기, 명세서 확정, 글·홈페이지 게시, PC 위험 업무 확인, PC 설치·연결, 구독.

### 2-3. 중복·누락·끊긴 연결

- **중복**: 실질적인 중복은 없다. `request_pc_task`·`get_pc_task` 가 업무와 절차를 함께 받는 것은 의도된 합침이다.
- **끊긴 도구 이름**: 20개의 설명과 nextAction 이 가리키는 도구는 모두 20개 안에 있다. 업무 안내의 다른 도구 이름은 서버가 거른다(mcp.ts:478-498).
- **끊긴 업무**:
  - `create_order_draft` 는 공급자를 'list_orders 에 나온 공급자'로만 고를 수 있다. 처음 거래하는 공급자의 상품은 담을 수 없고, 초안 보기·고치기 도구도 없다.
  - `prepare_trade_document`·`save_content_draft` 는 조회 도구가 없어 같은 대화 안에서만 고칠 수 있다.
- **화면 주소가 없는 결과**: `request_pc_task`·`get_pc_task`, 고객 문의 2개, `update_listing_price`.

### 2-4. 전환 때 외부 AI 에서 빠지는 업무

빠지는 도구는 일반 연결 47개, ChatGPT 45개다([MCP-COMMON-20-SWITCH-V1](../operations/MCP-COMMON-20-SWITCH-V1.md) 5장).

| 영역 | 빠지는 것 | 전환 뒤 남는 길 |
| --- | --- | --- |
| 판매·재고·발주·매입 분석 | get_store_sales, get_order_analysis, get_trade_stats | **웹 화면만**. 판매 자료가 3일 끊기면 할 일 링크. PC `excel.read`(100행)로 POS 파일을 직접 읽는 우회 |
| 발주 | search_supply_offers, get_order, update_order_draft | 초안 만들기와 발주 화면 링크 |
| 거래장 | list/get_trade_document(s) | 미확정 건은 할 일 링크 |
| 상품 | match_products, request_products, submit_product_info, add_listing | add_listings·search_products(한 건씩 찾기). 새 상품 등록 요청은 웹 |
| 홍보 | list/get_content, list_supplier_contents, get_site_kit, save_site_draft, get/save_product_guide, list_store_channels | 글 초안만 |
| 공급자 | 받은 발주·공급 상품·분석·제안 8개 | 할 일 링크(접수·출고·재고 부족)만 남는다. **공급자 AI 업무는 사실상 없어진다** |
| 협업체 | 공지·회원·제안·집계 6개 | 할 일 링크(제안·참여 결정)만 |
| 모집·직원 호출·운영자 문의 | apply/decide recruitment, complete_consult_request, submit_improvement_request 등 | 할 일 링크 일부 |
| PC(일반 연결) | run_pc_procedure, get_pc_run | request_pc_task·get_pc_task 가 대신한다(업무 8종, 줄인 결과) |

**지금 되는데 전환 뒤 안 되는 쓰기 11개**:
- 공통: submit_improvement_request
- 상품: request_products, submit_product_info
- 발주: update_order_draft
- 직원 호출: complete_consult_request
- 홍보: save_site_draft, save_product_guide
- 모집: apply_recruitment, decide_recruitment_application
- 공급자: submit_supplier_products, update_supplier_offers

**ChatGPT 가 새로 얻는 것**: 고객 문의 2개, 공개 매장·문의 5개, PC 3개(`pc:use` 를 다시 허용한 연결만).

## 3. 매장 PC 자동화 점검

표기: 시험 = 자동 시험 있음 / 무시험 = 구현했으나 시험 없음 / 없음 = 미구현 / 실기 = 실제 Windows 미검증.

| 항목 | 상태 | 내용 |
| --- | --- | --- |
| 연결 | 시험 | 일회용 8자리 코드(2분, 해시만 저장) → 자격증명. 웹 화면 자동 연결(127.0.0.1:47831, `/health`·`/pair` 만, 서비스 Origin·일회용 값 확인). 한 PC 에 O4O Retail·retailtok 동시 연결 |
| 설치 | 무시험·실기 | 관리자 권한 없이 `%LOCALAPPDATA%\O4ORetailAgent\versions\<판>`(Node.js 포함), 로그인 때 자동 시작. 코드 서명·설치 마법사는 없음 |
| 자동 업데이트 | 시험·실기 | 서명(Ed25519)·sha256 확인 → 새 판을 따로 풀고 → 3번 안에 확정 못 하면 이전 판. 업무 중·확인 대기 중에는 미룸 |
| 지정 PC | 시험 | 사람마다 지정 PC 하나. 다른 PC 로 넘기지 않음 |
| 로컬 SQLite | **없음** | 로컬 DB 가 없다. PC 에는 설정(폴더 별칭·경로), 자격증명, 판 상태, 로그(1MB 하나 교체, 파일 내용 없음)만 남는다. 결과는 서버 `pc_jobs` 에 30일 |
| 엑셀·CSV 읽기 | 시험 | xlsx·csv(UTF-8, 깨지면 EUC-KR 은 무시험). **xls 는 거부**. 웹은 최대 2,000행, 외부 AI 는 100행·번호 가림. 결과 256KB 한도 |
| 업무자료 조회 | 시험 | 파일 목록(하위 폴더 없이 500개), 엑셀, 창·요소. 웹은 원본, 외부 AI 는 줄인 결과, 내장 AI 는 원본 |
| 업무 프로그램 자동화 | 시험(가짜 창)·실기 | 이미 실행한 프로그램만. 창 앞으로·클릭 1회·한 줄 입력·키 1개·요소 누르기/값 넣기(UI Automation). 로그인·대화상자 창은 멈춤, 비밀번호 칸 안 다룸. 저장된 절차 10단계 |
| 외부 AI 요청·결과 | 시험 | 기존 5개(일반 연결만) / 공통 3개(전환 뒤). 결과는 AI 가 다시 불러 확인(폴링). 같은 requestId 는 한 번만 |
| 사람 확인 | 시험 | `web.open`·창 앞으로·입력·누르기와 위험 단계가 있는 절차는 `waiting_for_user` → 웹 '매장 PC' 의 '실행' 버튼만. AI 는 확인 못 함. PC 쪽 확인 수단 없음 |
| 연결 끊김·오류 | 시험(일부 무시험) | 5초 heartbeat, 45초 넘으면 연결 끊김, 임대 120초. 읽기 업무는 3번까지 다시, 위험 업무는 `needs_review`. 연결 해제 때 대기 업무 취소. 옛 판은 `PC_AGENT_UPDATE_REQUIRED`. 재시도 2~60초(무시험) |

**SQLite 판단**: Retail 은 PC 업무 결과를 서버에 30일 두고 PC 에는 남기지 않는다. 로컬 DB 를 새로 두면 개인정보를 두 곳에 갖게 되어 '가지지 않는다' 원칙과 맞지 않는다. 지금 업무(엑셀 읽기·창 조작)도 로컬 DB 없이 끝난다. 약국의 SQLite 방식은 들이지 않는 것을 권한다.

## 4. 매장 업무 시나리오

| 업무 | 웹 | 외부 AI 지금(55/62) | 전환 뒤(20) | PC 활용 |
| --- | --- | --- | --- | --- |
| 판매자료 분석 | '판매·재고' 업로드·요약·CSV | get_store_sales | **없음**(자료 끊김 할 일만) | excel.read 로 POS 파일 100행 직접 분석. PC 결과를 판매·재고로 넘기기는 웹 버튼만 |
| 재고자료 분석 | 같은 화면, 남은 일수·추천 | get_store_sales 추천 | **없음** | excel.read·window.elements 로 직접 읽기(O4O 기록과 연결 안 됨) |
| 발주 추천·초안 | 추천 → 공급자별 초안 바로 만들기, 발주 화면 | get_store_sales → search_supply_offers → create_order_draft → update_order_draft | create_order_draft 만(기존 거래 공급자, 취급상품만). 보기·고치기 없음 | 엑셀로 수량을 직접 계산 |
| 거래명세서 | '거래장' 사진·AI 답변 붙여넣기·대조·확정·매입 분석 | prepare/get/list_trade_document(s), get_trade_stats | prepare_trade_document 만 | 공급처 엑셀 → AI 가 옮겨 초안(100행, 안내 문서 없음). 웹에는 엑셀 명세서 가져오기가 없음 |
| 상품 등록·가격 | 취급상품·엑셀 대조·일괄 등록·가격표 인쇄 | search/match/add/update/request 등 | search_products·list_listings·add_listings·update_listing_price | POS 상품 엑셀 → 찾기 → 등록. POS 가격 반영은 창 조작(매번 확인) |
| 고객 문의·구비 요청 | '고객 문의' 답변·예약·닫기 | 일반만 list/reply(ChatGPT 없음) | **모든 연결 가능**(ChatGPT 새로 얻음). 구비 요청 → 상품 찾기 → 등록 → 발주 초안으로 이어짐 | 해당 없음 |
| 홍보 콘텐츠 | 자료함·틀·POP·홈페이지·QR·TV | 콘텐츠 보기·공급자 자료·홈페이지 초안 등 7개 | save_content_draft 만(기존 글·틀·공급자 자료 못 읽음) | 해당 없음 |

**정리**:
- 전환 뒤 외부 AI 는 초안·답변·찾기에 강하고, 분석과 기존 기록 보기는 웹으로 넘어간다.
- 판매·재고 자료는 MCP 로 올리는 길이 원래 없다. 웹 업로드, 또는 PC 결과를 웹 버튼으로 넘겨야 한다.
- 웹 화면 내장 AI(Gemini)는 MCP 전환과 무관하게 분석 도구를 계속 쓴다.

## 5. 문서 정비

### 5-1. 이번에 고친 현행 문서

- 생성 문서는 원본을 고치고 다시 만들었다(`mcp-reference.ts` → `docs:reference`). 업무 지식은 주석만 바꿨고, AI 가 받는 내용은 그대로다.

| 파일 | 고친 내용 |
| --- | --- |
| `apps/api/src/mcp-reference.ts` → `docs/reference/MCP-TOOLS.md`·`COMMON-MCP-TOOLS.md` | '모든 사용자에게 같은 목록' → 연결 종류별 55/62/17·전환 뒤 20. ChatGPT 요청 범위에서 `pc:use` 제외, 동의 화면 PC 별도 체크. 공통 목록은 지금 PlayMCP, 전환 뒤 모든 연결 20개 |
| `docs/adr/ADR-0003-domain-and-origin-layout.md` | `/mcp` 55개 → 55·62·전환 뒤 20. retailtok `/mcp` 는 '인증 없음' → 공개 3 + 회원 14(OAuth), 서비스 분리 반영 |
| `integrations/chatgpt-plugin/README.md` | 범위 7개 → 6개(`pc:use` 제외) |
| `integrations/chatgpt-plugin-17/README.md` | 최종 구성 17개 → 20개(아직 17개 판, 전환 PR 에서 고침), 전환 절차 문서 |
| `docs/operations/PLAYMCP-SUBMISSION-V1.md` | 'ChatGPT 도 17개' → 모든 연결 20개(17개 심사 내용은 그대로) |
| `docs/operations/PC-AUTOMATION-CHATGPT-PLAN-V1.md` | ChatGPT 전용 PC 도구안에 대체 표시 |
| `docs/operations/AI-CONNECTION-STATUS-V1.md` | 연결 종류에 `play` 추가 |
| `docs/operations/PC-AGENT-REAL-PC-TEST-GUIDE-V1.md` | 'ChatGPT 에 PC 요청' → Claude 등 일반 연결(ChatGPT 는 전환 뒤) |
| `docs/operations/PC-AGENT-AUTO-UPDATE-PLAN-V1.md` | 현재 판 0.5.0 → 0.6.0 |
| `docs/legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md` | 차이표 '외부 AI PC 제외' → 별도 동의 때만 줄인 범위 |
| `docs/legal-review/DRAFT-PRIVACY-POLICY-V2-EXTERNAL-AI.md` | 최종안으로 대체 표시 |
| `docs/work-orders/WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1.md` | 17개안 대체 표시 |
| CHECK 2장·결정 표·4-2 | 없앤 `program.run` 삭제(PC 업무 9종, AI 8종), 업데이트 되돌림 방식(판마다 따로 둔 폴더·실행기), 'ChatGPT 17개 전환' 줄 대체 표시 |
| 코드 주석(`onboarding.ts`, `mcp.ts`, `_mcp-instructions.md` 머리 주석) | 17개 전환 → 20개 전환 |

### 5-2. 보존한 기록

다음은 당시 기록이라 고치지 않았다.
- CHECK 갱신 이력 표와 날짜가 있는 단락.
- ChatGPT 55개 제출본(`integrations/chatgpt-plugin/*`, `CHATGPT-SUBMISSION-TOOLS.md`)과 심사 인계 문서들.
- 이미 대체 표시가 있는 51개·17개 문서.
- 조사 보고서 `docs/investigations/IR-*`.
- 인계서 `HANDOVER-DEV2-AI-CONNECTION-STATUS-V1`.

### 5-3. 화면 글 (기능 변경이라 결정 뒤에 고친다)

- `PublicSite.tsx:350` "화면과 같은 업무 기능"·`chatgpt-guide.ts:19` "할 수 있는 업무 전체" → 실제로는 일부 업무(과장).
- `getting-started.ts:98` "사업체가 없으면 ChatGPT 로 할 수 있는 업무가 없습니다" → 전환 뒤에는 매장 찾기·문의·포럼 초안이 된다.
- `chatgpt-guide.ts:49` 범위 오류 안내에 'PC 는 매장 PC 사용 칸 체크' 보강(전환 때).
- `HomeConnections.tsx:88-99`:
  - o4o-retail 홈에 PlayMCP 카드가 보인다. 2026-12-18 결정으로 PlayMCP 심사는 retailtok 만 한다.
  - retailtok 에는 ChatGPT `/mcp` 가 없는데 ChatGPT 카드가 보인다.
- 동의 범위 설명(`packages/shared/src/mcp.ts`)에 고객 문의·내 문의·포럼 초안이 빠져 있다.
- 업무 안내 문서(store-data·orders·products·ledger·content·site·channels·pc .md)의 tools 목록이 기존 도구 기준이다. 전환 뒤에는 `get_work_guide` 도 빠지므로 외부 AI 는 이 안내를 받을 길이 없다(공통 안내문만 남음).

## 6. 발견한 결함 (기능 변경 후보, 결정 뒤 진행)

심사본과 무관한 D2~D6·D9·D12 는 대표자 지시 '무관한 결함 고침'(2026-12-20)으로 처리했다. D1·D7·D8·D10 은 PlayMCP 심사 결과 뒤.

| # | 내용 | 영향 | 심사본 영향 |
| --- | --- | --- | --- |
| D1 | PC 확인 대기(`waiting_for_user`)를 오늘 할 일·알림에 띄우지 않는다. 할 일에는 `needs_review` 만 있다(workspace.ts:141-148). 그런데 `get_today_tasks` 설명은 'PC 확인 대기'를 보여 준다고 적고 있다 | AI 가 요청한 위험 업무가 웹에서 확인되지 않고 계속 쌓인다 | `get_today_tasks` 는 PlayMCP 17개에 있어 결과 모양이 바뀐다. 웹 할 일부터 하거나 심사 결과 뒤 |
| D2 | 외부 AI 파일 목록·안내가 `xls` 를 허용한다(pc-common.ts:26,149). PC 프로그램은 xls 를 읽지 못한다. `.txt` CSV 는 목록에서 빠진다 | AI 가 읽을 수 없는 파일을 고르게 됨 | 없음(PC 3개는 미전환). 지난 PR 에서 생긴 불일치. **고침**: 형식 xlsx·csv·txt(xls 제외) |
| D3 | PC 결과가 256KB 를 넘거나 전송이 실패하면 PC 는 로그만 남긴다(agent.mjs:706). 읽기 업무는 다시 실행되다 3번 뒤 `PC_LEASE_EXPIRED` 가 된다 | 진짜 원인(결과가 너무 큼)이 사용자·AI 에 안 보임 | 없음. **고침**: 256KB 초과는 `PC_RESULT_TOO_LARGE` 실패로 기록, 연결 프로그램 0.6.1 은 서버·네트워크 오류 때 결과를 두 번 더 보냄 |
| D4 | 확인 대기·대기열 업무에 만료가 없다(진행 중 100건 한도만) | 오래된 위험 업무가 나중에 실수로 실행될 수 있음 | 없음. **고침**: 확인 대기·대기열 업무와 확인 대기 절차는 하루가 지나면 `PC_EXPIRED` 로 취소(10분마다 정리) |
| D5 | PC 를 다시 연결해도 지정이 옛 기기에 남는다(pc.ts:774 `onConflictDoNothing`) | 재설치 뒤 업무가 옛 기기로 감(사용자가 '지정'을 다시 눌러야 함) | 없음. **고침**: 다시 연결한 PC 가 지정 PC 가 됨 |
| D6 | 업무 60초 제한이 PowerShell 프로세스를 끝내지 않는다(agent.mjs:701) | 멈춘 창 조작이 PC 에 남을 수 있음 | 없음. **결함 아님**: 각 PowerShell 호출이 20초(업데이트 120초) 제한으로 끝남 |
| D7 | 공통 `prepare_trade_document` 설명 "Nothing is saved to stock until the user confirms" 는 사실과 다르다. 확정해도 재고는 바뀌지 않는다 | 설명이 사실과 다름 | **PlayMCP 심사본 글**이라 결과 뒤에 고침 |
| D8 | workspace 의 tools 목록이 동의 범위를 보지 않는다(mcp.ts:106-110). 허용하지 않은 범위의 도구도 '쓸 수 있음'으로 나오고, 부르면 `SCOPE_REQUIRED` | AI 가 헛걸음 | 결과 모양 변경(심사 결과 뒤) |
| D9 | 문서 생성 함수 `mcpToolCatalog` 는 `toolset==='common'` 으로 판정한다(mcp.ts:301). 서버는 `!=='legacy'` 다(:522). unified 문서의 workspace 설명이 실제와 다름 | 문서만 영향 | 없음. **고침**: `!=='legacy'` 로 맞춤 |
| D10 | `request_pc_task`·`get_pc_task`·고객 문의 2개·`update_listing_price` 결과에 화면 주소가 없다 | 웹 마무리 길 안내 부족 | 고객 문의·가격은 심사본 결과 모양 |
| D11 | 전환하면 기존 ChatGPT 연결은 PC 를 쓰려면 다시 연결해 '매장 PC 사용'을 체크해야 한다 | 전환 안내에 넣을 것 | 전환 절차 |
| D12 | 일회용 연결 코드 표(`pcPairingCodes`)가 보관 정리 대상에 없다(해시만 저장) | 쓸모없는 행이 쌓임 | 없음. **고침**: 만료 하루 뒤 보관 정리 |
| D13 | 자격증명 파일은 Windows 에서 chmod 가 효과가 없다(ACL 설정 없음, 사용자 폴더 안) | 같은 PC 의 다른 Windows 계정 접근은 폴더 권한에 의존 | 없음 |

## 7. 실제 Windows 검증 (통합 시험 때, CHECK 4-2)

시험 순서는 [PC-AGENT-REAL-PC-TEST-GUIDE-V1](../operations/PC-AGENT-REAL-PC-TEST-GUIDE-V1.md) ①~⑤를 따른다.
- 설치, 재부팅 뒤 자동 시작
- 자동 업데이트와 되돌림, 폴더 등록
- 창 찾기·입력·UI Automation 이 실제 POS 화면에서 요소 이름을 잡는지(관리자 권한 프로그램·UWP 포함)
- 실제 POS 엑셀 읽기, PC 결과로 판매·재고 가져오기
- 외부 AI(Claude 등)에서 PC 업무 요청 → 웹 확인 → 결과

## 8. 결정할 것 (대표자)

| # | 내용 | 개발 1 의견 |
| --- | --- | --- |
| K1 | 공통 20개 전환 때 빠지는 분석 조회(판매·재고·발주·매입)와 공급자·협업체 업무를 받아들일지 | 받아들이고 웹 화면·할 일 링크로 넘긴다. 도구를 바꾸거나 늘리는 것은 MCP 원칙상 별도 조사·결정 사항이다 |
| K2 | D2~D6·D9·D12 는 운영 MCP·심사본에 영향이 없는 결함이다. 다음 개발 묶음에서 고칠지 | 고친다(PC 프로그램은 다음 배포판에 함께) |
| K3 | D1·D7·D8·D10 은 PlayMCP 심사본(17개) 결과 모양·글이 바뀐다 | PlayMCP 결과를 받은 뒤 변경 심사와 함께. D1 의 웹 할 일·알림만은 먼저 해도 된다 |
| K4 | 5-3 화면 글 정리(과장 문구, 홈 연결 카드) | 다음 개발 묶음에서. 홈 카드는 서비스별(o4o-retail: ChatGPT·Claude 등 / retailtok: PlayMCP·Claude 등)로 |
| K5 | 로컬 SQLite | 두지 않는다(3장) |
