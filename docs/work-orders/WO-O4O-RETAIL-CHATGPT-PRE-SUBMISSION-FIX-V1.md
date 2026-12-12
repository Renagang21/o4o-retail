# WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1 — ChatGPT 정식 심사 전 보완 개발

- 작성: 2026-12-12, 개발 세션
- 근거: [IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1](../investigations/IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1.md)(ID 는 IR 2장)
- 상태: 팀장 범위 확정(2026-12-12) → **R1 구현 완료(PR #68)·R2 구현 완료(이 문서 'R2 결과')**. R2-9 웹 안내·첫 사용 화면은 개발 2 담당(2026-12-12 이관).
- 작업 단위: PR 2개(R1 → R2). 각 PR 은 Ready 뒤 전체 CI 를 확인하고 병합·배포 세션에 요청한다.
- 범위 밖
  - 실제 심사 신청
  - 운영 자료 변경
  - 업무 확장 도구(IR 2-3 의 확인 대기 방식 요청들)
  - PC 도구 재설계

## 원칙

- MCP 주소·발급자는 바꾸지 않는다(`https://o4o-retail.co.kr/mcp`).
- 도구 결과 정리는 **MCP 보기 함수**에서 한다. 웹 API 응답은 바꾸지 않는다. 같은 업무 함수의 정확성 결함(합계 잘림, 재고 지움)은 웹과 함께 고친다.
- ChatGPT 전용 도구 묶음은 MCP 통로(`mcp.ts`) 한 곳의 **연결 종류 설정**으로 나눈다. 업무 모듈 안에 회사·업종 이름 분기를 두지 않는다.
- 금지 품목은 공통 상품 분류 설정으로 둔다. 업종 이름 분기는 두지 않는다.

## Core 계약 변경 (R1)

- **MCP 결과 모양을 좁힌다.**
  - workspace 의 `user` 칸
  - 문의·모집 결과의 사용자 ID
  - 거래장·콘텐츠의 `channel`·해시
  - 발주 목록의 배송지
  - 알림 칸
- **ChatGPT 클라이언트의 도구 목록을 줄인다**(PC 5개).
- 표 구조는 바꾸지 않는다(넓히기·옮기기 없음). 출력만 좁히므로 소비처를 먼저 확인한다.

| 소비처 | 가져오는 곳 | 확인 |
| --- | --- | --- |
| ChatGPT(제출본) | `/mcp` tools/list·tools/call | 새 시험 + 실제 연결 T 시험 |
| Claude 커넥터 | 같음(PC 유지) | `mcp*.test.ts` |
| 내장 AI | `ai/tools.ts` 같은 정의 | `ai*.test.ts` |
| 문서 생성기 | `MCP-TOOLS.md`·`CHATGPT-SUBMISSION-TOOLS.md` | `reference` 시험(묶음별 생성) |
| 심사 스크립트 | `review-seed.ts` 사례 시험 | `review-seed.test.ts` |

## R1 — 제출 차단 해소(코드 P0 + 연결·개인정보 P1)

| # | 내용 | IR ID | 완료 기준(시험) |
| --- | --- | --- | --- |
| R1-1 | workspace `user` 를 `{name}` 으로 줄인다 | P0-1 | 결과에 시드 사용자 id·이메일 없음 |
| R1-2 | 문의·모집 결과의 칸을 고른다. **모든 도구 결과에서 사용자 id·`*By`·`userId`·`email` 키를 찾는 공통 시험** | P0-2 | 공통 시험(review-seed 자료로 59개 호출) |
| R1-3 | 거래장·콘텐츠 MCP 보기에서 `channel`·`sha256`·`size`·`revision`·`duplicateOfId`·`publicKey` 를 뺀다 | P0-3 | 결과 키 시험 |
| R1-4 | `apply_recruitment`·`complete_consult_request` 를 destructive=true 로 바꾸고 설명을 고친다. 조회 경로의 `recoverLeases`·`syncRuns` 를 PC 연결 프로그램 폴링·정기 작업으로 옮긴다. 근거표 문구를 고친다 | P0-4 | 주석 고정표, 임대 만료 행이 읽기 뒤에도 그대로 |
| R1-5 | MCP 에서 구독 제한 오류를 MCP 전용 안내로 바꾼다. 알림은 MCP 대상 kind 허용 목록과 `{kind,message,date,unread}` 만 둔다 | P0-5, P1-2 | 만료 매장 쓰기·가격 변경 알림 시험에 "결제·구독" 문구 없음 |
| R1-6 | 연결 종류별 도구 묶음을 둔다. ChatGPT(콜백 `chatgpt.com`)에서는 PC 5개를 빼고 `pc:use` 를 요구하지 않는다. `mcp.json` baseScopes 에서 `pc:use` 를 뺀다. 근거표·ZIP 은 ChatGPT 묶음 기준으로 만든다 | P0-6 | ChatGPT 클라이언트 tools/list 에 PC 없음, 다른 클라이언트에는 있음 |
| R1-7 | 발주 목록·받은 발주 목록에서 배송지·송장·시각 묶음을 뺀다 | P1-1 | 목록 키 시험 |
| R1-8 | 쓰기 결과에 `org:{name,kind}` 를 붙인다 | P1-10 | 결과 시험 |
| R1-9 | 선언과 실제 결과를 맞춘다(list_coop_notices·add_listing·save_product_guide). "목록 선언 = 배열" 시험 | P1-8 | 시험 |
| R1-10 | OAuth: `refreshTokenReuseInterval` 30~60초. oauth-provider 토큰·인가 한도를 운영 규모에 맞게 바꾼다(우리 DB 공용 제한에 클라이언트 기준 규칙) | P1-16·17 | 같은 갱신 토큰 2회 연속 200. production 조건에서 같은 IP 토큰 21회/분 200 |
| R1-11 | 심사자 로그인: OAuth 연결 요청 중에는 이메일 칸을 펼치고 영어 보조 표기를 둔다 | P1-15 | e2e, PC·휴대폰 캡처 |
| R1-12 | 금지 품목: 분류 설정 '외부 AI 제한'을 두고, MCP 검색·공급 상품·초안·취급상품 추가·공급자 일괄 등록에서 제외·거부한다. **대표자 분류 결정 뒤** 값을 넣는다(코드는 먼저, 기본 빈 값) | P1-18 | 제한 분류 상품으로 MCP 시험 |
| R1-13 | 제출 패키지: `commerce` 설명 보강, release_notes 첫 공개 문장, ZIP `--submit` 엄격 검사(영상 주소·번역 길이·@·방침 임시 문구) | P1-21, P2, P3 | 시험 |
| R1-14 | 개인정보처리방침 제2판 문안 보강(문서만): 외부 AI 전송 항목 표(IR 7장), 국외 이전 행, 영문 요약, 감사 730일. 게시는 대표자 | P0-7 | 대응표 |

### R1 결과 (2026-12-12, 개발 1)

팀장 확정으로 바뀐 범위: R1-12 는 **대표자 결정**으로 두 층이 됐다 — 담배·니코틴·의약품은 Retail 전체 영구 취급 제외(모든 경로), ChatGPT 채널은 주류·성인용품 등 추가 제한. 상세 [PRODUCT-HANDLING-POLICY-V1](../operations/PRODUCT-HANDLING-POLICY-V1.md).

| # | 결과 | 시험(`apps/api/test/presubmit-r1.test.ts` 외) |
| --- | --- | --- |
| R1-1~3 | `mcp/sanitize.ts` 공통 정리(사용자 ID·이메일·`*By`·해시·revision·IP 등 제거, `mcp:` 경로 → '외부 AI'), workspace `user:{name}`. 업무 이어가기용 ID(주문·상품·초안 등)는 남김 | ChatGPT·일반 클라이언트로 **사업체 ID 만 받는 모든 도구 호출** 결과에서 민감 키·시드 이메일 0 |
| R1-4 | `apply_recruitment`·`complete_consult_request` destructive. 조회 5곳의 `recoverLeases` 제거 → 정기 작업 `pc-leases`(10분, 메일 작업 안) + 연결 프로그램 heartbeat | 임대 만료 행이 읽기 뒤 그대로 |
| R1-5 | 구독 제한 → MCP 전용 안내. 알림 허용 목록 `aiNotificationKinds`, `{kind,message,date,unread}` | 결과에 결제·구독 문구 없음 |
| R1-6 | 연결 종류 판정 `mcp/channel.ts`(콜백·CIMD), ChatGPT 는 PC 5개 목록·호출 모두 제외, `pc:use` 미사용, baseScopes 에서 제거. 후속 [IR-O4O-RETAIL-CHATGPT-PC-TOOLS-V1](../investigations/IR-O4O-RETAIL-CHATGPT-PC-TOOLS-V1.md) | ChatGPT 54개(PC 없음)·일반 59개 |
| R1-7 | `mcp/views.ts` 발주 목록 2종에서 배송지·송장·단계 시각·메모 제외 | 목록 키 |
| R1-8 | 배열이 아닌 쓰기 결과에 `org:{name,kind}` | 결과 |
| R1-9 | list_coop_notices·add_listing·save_product_guide 선언 = 실제 | 선언 시험 |
| R1-10 | 갱신 토큰 재사용 30초 + **같은 토큰 동시 갱신은 인스턴스 안 토큰별 대기열로 순서화**(Better Auth 회전 경쟁 해결. 처음의 DB 잠금은 잠금 연결을 쥔 채 두 번째 연결을 기다려 작은 풀에서 교착 → 병합 검토로 교체, 풀 연결 대기 10초 시한), oauth-provider 한도 상향, DB 공용 규칙 `oauth-token`(IP 1200/분)·`oauth-token-client`(클라이언트 60/분) | 연속·동시 갱신 200, 폐기 뒤 400, 연결 3개×8회 연속 발급, **풀 2개에서 동시 갱신 10건 교착 없음**(`oauth-refresh-pool.test.ts`) |
| R1-11 | OAuth 로그인 중 이메일 칸 펼침·영어 보조 표기 | e2e `consent.spec.ts` + 캡처 |
| R1-12 | 플랫폼 제외(웹·내장 AI·외부 AI 전 경로, 기존 자료는 지우지 않음) + ChatGPT 채널 제한(결과 제외·입력 거부), 읽기 전용 조사 `products:policy-scan` | 등록·일괄·공급자 등록·발주·옛 자료, 채널별 허용/거부 |
| R1-13 | commerce 설명·release_notes·`--submit` 엄격 검사(영상 주소만 대표자 몫으로 남음) | 패키지 시험 |
| R1-14 | [DRAFT-PRIVACY-POLICY-V2-EXTERNAL-AI](../legal-review/DRAFT-PRIVACY-POLICY-V2-EXTERNAL-AI.md)(대표자 확인 P1~P4, 전문가 검토 E1~E4 분리) | 문서 |

## R2 — 업무 흐름·첫 사용·심사 자료(P1)

| # | 내용 | IR ID | 완료 기준 |
| --- | --- | --- | --- |
| R2-1 | 합계를 SQL 집계로 바꾼다(`get_trade_stats`·웹 /stats, `get_work_summary` 발주 수) | P1-3 | 501건·60건 시험 |
| R2-2 | 쪽 넘김: `search_supply_offers` offset, `list_listings` `q`·`barcode`·offset(기본 200), `list_supplier_orders` hasMore. 도구별 쪽 넘김 문구 | P1-4 | 51번째·201번째 찾기 시험 |
| R2-3 | `update_order_draft`·`save_site_draft` 동시성 확인 필수, 잠금 안 비교 | P1-5 | 동시 수정 시험 |
| R2-4 | 공급자 일괄 등록에서 재고 칸을 비우면 기존 재고를 유지한다 | P1-6 | 재고 10 유지 시험 |
| R2-5 | 모집 결정 확인 카드에 매장 이름을 넣고, 같은 결정 대기를 재사용하고, 상태를 미리 확인한다 | P1-7 | 시험 |
| R2-6 | 업무 안내 주제 재구성(협업체 운영·콘텐츠·홈페이지·처음 할 일, 펀딩·캠페인 제외) | P1-9 | 시험 |
| R2-7 | SKILL 반복 질문 규칙, workspace 종류별 기본 사업체, 사업체 0개 안내, `onboardingSkill` 지정, defaultPrompt 역할 공통화 | P1-11·12 | 패키지 시험 |
| R2-8 | 마무리 주소(screenUrl)를 빠진 도구에 넣는다. 직원 호출 링크 `channel-calls` | P1-13 | 시험 |
| R2-9 | **(개발 2 이관 2026-12-12)** 웹 문구: AI 연결·공개 `/ai`·ChatGPT 안내를 실제 동의 방식과 게시 뒤 방식으로 고친다. 협업체 화면 AI 안내. `/signup?next=` | P1-14 | e2e, 캡처 |
| R2-10 | `add_listings`(최대 200, requestId, 줄별 결과, 웹 일괄과 같은 함수) | P1-20 | 시험, 문서 생성기 |
| R2-11 | 심사 자료: 홈페이지 주소·공유 콘텐츠·열린 모집·확정 거래장 추가. **되돌리기 모드**(`--reset`)와 `review-env` 모드 | P1-19 | 사례 8개 실행 → 되돌리기 → `--check` 통과 |
| R2-12 | 연결 중 이메일 가입 → 동의 화면 복귀 e2e | IR 4장 | e2e |

### R2 결과 (2026-12-12, 개발 1)

R2-9 는 개발 2 가 맡는다. 나머지 11개는 아래와 같다. 도구 수는 `add_listings` 가 늘어 **ChatGPT 55개·일반 60개**다.

| # | 결과 | 시험(`apps/api/test/presubmit-r2.test.ts` 외) |
| --- | --- | --- |
| R2-1 | `tradeStats` 를 (판매처, 월) SQL 묶음 합계로, 오늘 할 일·업무 요약 발주 수·거래장 수를 SQL `count` 로 | 확정 501+미확정 1 → 502건·순합계, 초안 60건 |
| R2-2 | `search_supply_offers` offset(최대 1만), `list_listings` `q`·`barcode`·offset(200건씩), `list_supplier_orders` `hasMore`. 도구별 `pageNext` 문구 | 205건·55건 쪽 넘김, 검색 |
| R2-3 | `update_order_draft.expectedUpdatedAt`·`save_site_draft.expectedVersion` 필수, 잠금 안 비교(`ORDER_CHANGED`) | 빠지면 입력 오류, 다르면 409 |
| R2-4 | 공급자 일괄 등록: 재고 칸이 비면 기존 재고 유지 | 재고 10 유지 |
| R2-5 | 모집 결정 확인: 매장 이름·모집 제목, 같은 신청의 대기 재사용, 상태 미리 확인(`APPLICATION_STATE`) | 대기 1건 재사용, 상태 오류 |
| R2-6 | 업무 안내 주제: 협업체 운영·콘텐츠·홈페이지·처음 할 일 추가, 펀딩은 내장 AI 전용 안내로 | 주제 목록 |
| R2-7 | workspace `defaultOrgs`(종류별 하나뿐인 사업체)·사업체 없음 안내(`applyUrl`), SKILL 반복 질문 금지·첫 사용 절, `onboardingSkill`, defaultPrompt 역할 공통 | 빈 workspace, 패키지 시험 |
| R2-8 | 발주 초안·콘텐츠·홈페이지·거래장·모집 결정에 `screenUrl`, 직원 호출은 `channel-calls` | 도구별 주소 |
| R2-10 | `add_listings`(최대 200, requestId 재실행, 줄별 결과, 웹 일괄 등록과 같은 함수) | 만듦 2·이미 1·실패 1, 201건 거부 |
| R2-11 | 심사 자료: 홈페이지 주소(공개 꺼짐), 공급자 공유 콘텐츠(사용 가능), 모집 중 모집 + 대기 신청, 확정 거래명세서 1건. 공유 목록·모집은 같은 쪽(시험·심사용) 사업체만 보여 실제 회원에게 나오지 않는다. `--reset [--apply]`(초안 수량·더 만든 초안·취급상품·콘텐츠·명세서 초안·모집·신청·직원 호출·확인 대기·홈페이지 초안을 되돌림, 보낸 발주·확정은 알림만) + `review-env` 모드 `reset-preview`·`reset`(백업 뒤) | `review-seed.test.ts`: 사례 실행 → 되돌리기 → 다시 보면 0건, `--check`·격리 점검 통과, 실제 회원 매장에 [심사용] 없음 |
| R2-12 | 연결 중 이메일 가입 → 같은 연결의 동의 화면 → 허용 → ChatGPT 복귀(code·state), 가입 화면의 나이 확인 기록 | e2e `consent.spec.ts` |

## 완료 뒤

- 병합·배포 세션: R2 배포 뒤 심사 환경 정리 → apply 를 다시 한다.
- 대표자와 실제 ChatGPT 시험(IR 10장 단계 4).
- 이 WO 와 IR 8장 표를 다시 대조해 최종 판정을 한다.
