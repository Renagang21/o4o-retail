# IR-O4O-EXTERNAL-AI-INTEGRATION-BASELINE-V1: 외부 AI 에이전트 연동 기초 조사

- 작성: 외부 AI 연동 개발 세션, 2026-12-20 (팀장 작업지시서 IR-O4O-EXTERNAL-AI-INTEGRATION-BASELINE-V1)
- 성격: **기획을 위한 조사 전용.** 서비스 코드, MCP 도구, OAuth 설정, 심사 제출본, 운영 설정은 바꾸지 않았습니다. 약국 저장소는 읽기만 했습니다.
- 대상 외부 AI: 피클(Pickle), 네이버 AI 에이전트, 메타 뮤즈(Muse), 그 밖의 국내외 AI 에이전트. 기존 ChatGPT, 카카오 PlayMCP, 모두의 AI 연동과 겹치지 않게 봅니다.
- 표기
  - **[코드]**: 코드 근거가 있고, 라우트가 연결된 것까지 확인했습니다.
  - **[문서]**: 기획·설계 문서에만 있습니다.
  - **[미확인]**: 저장소로는 확인할 수 없습니다(운영 설정, 외부 사업자 자료 등).
- 경로 약칭
  - Retail: `R:` = `o4o-retail/apps/api/src/`
  - 약국: `P:` = `o4o-platform/apps/api-server/src/`, `EA/` = `P:modules/external-ai/`
- 이 문서에 쓰인 "공개 API / 제휴 API / 회원 API" 3계층은 **팀장 초기 기획안**입니다. 확정된 구조가 아니며, 조사 결과를 정리하는 틀로만 썼습니다.

---

## 0. 결론 요약

1. **두 서비스의 외부 연결은 모두 "회원 본인 위임형 OAuth + MCP" 한 가지뿐입니다.** [코드]
   - 외부 사업자가 회원 없이 자기 자격으로 부르는 API는 Retail에도 약국에도 없습니다. 사업자 API 키, 파트너 등록, 제휴 계약 개념이 없습니다.
   - 따라서 **제휴 API는 전부 새로 기획해야** 합니다.
2. **Retail의 OAuth 라이브러리는 사업자 인증(client_credentials)을 이미 지원합니다.** [코드: 라이브러리 원본]
   - 라이브러리: `@better-auth/oauth-provider` 1.7.29.
   - 지금은 이 방식을 쓰지 않습니다. 쓰려면 인증된 클라이언트 등록, 비밀값을 가진 클라이언트, 클라이언트별 허용 범위가 필요합니다.
   - 현재 `/mcp`는 회원이 없는 토큰을 401로 거부합니다. 그래서 사업자 인증을 새로 열어도 **기존 MCP와 자연스럽게 분리**됩니다.
   - 약국은 OAuth 서버를 직접 구현했고, 사업자 인증 기능은 없습니다.
3. **공개 API의 씨앗은 Retail에 이미 있습니다.**
   - `GET /api/public/stores`(매장 찾기 JSON)는 o4o-retail과 retailtok이 서로 부르는 **서비스 간 계약**입니다. 인증 없이 열려 있고, 출력 칸이 고정되어 있으며, 요청 제한이 걸려 있습니다.
   - MCP 공개 도구 3개(`find_stores`, `get_store_homepage`, `search_public_products`)도 같은 업무 함수를 씁니다.
   - 약국에는 여러 약국을 찾는 검색이 없습니다. 이미 slug를 아는 단일 약국 조회뿐입니다.
4. **소비자 서비스 수준은 두 서비스가 크게 다릅니다.**
   - Retail은 소비자 회원으로 매장 문의, 구비 요청, 답변, 상태 확인, 알림(내 알림과 메일)이 됩니다. [코드]
   - 약국은 소비자 계정 자체가 없습니다. 소비자 결제는 정책으로 퇴역했습니다. 매장 안 태블릿과 QR로 상담 요청을 접수하는 기능만 있습니다. [코드]
   - 두 서비스 모두 단골 기능과 실시간 재고 확인이 없습니다.
5. **약국에 이번 과제와 범위가 겹치는 선행 조사가 있습니다.**
   - 문서: `o4o-platform/docs/investigations/IR-PH-DEV2-MCP-CONSOLIDATION-AI4ALL-V1.md` (2026-12-16, 기획 결정 D1~D12 대기)
   - 담긴 내용: 외부 AI별 정책 비교(ChatGPT, PlayMCP, 모두의 AI), 처방약 규제(약사법 §68⑥, 2026-11 대법원 판단, 의료법 개정 2026-12-24 시행), 소비자 MCP 도구 5개 제안(미구현).
   - 이번 조사에서는 다시 조사하지 않고 인용합니다.
6. **피클, 네이버 AI 에이전트, 메타 뮤즈는 두 저장소 어디에도 자료가 없습니다.** 문서와 코드 모두 0건입니다. [미확인]
   - 이들의 연동 방식(MCP, OpenAPI, 웹 에이전트, 인증 방식)은 팀장의 외부 조사 결과를 받아야 정할 수 있습니다.
7. **바로 고칠 일은 아니지만 기획에 반영할 현재 상태입니다.** [코드]
   - (a) Retail의 외부 AI 채널은 **`chatgpt`·`general`·`play` 세 가지**입니다. 인계 문서와 초기 보고에서 말한 두 가지가 아닙니다. 새 AI 플랫폼은 콜백 주소 규칙상 모두 `general`로 판정되어 legacy 62개 도구와 `pc:use`를 받습니다.
   - (b) PlayMCP 경로는 호출 상태(`ai_connection_usage`)를 남기지 않습니다.
   - (c) 운영자가 OAuth 클라이언트를 정지하는 화면이나 API가 없습니다. CLI 삭제 스크립트만 있습니다.

---

## 1. 조사 대상 저장소와 기준 commit

| 저장소 | 접근 | 기준 commit | 비고 |
|---|---|---|---|
| `Renagang21/o4o-retail` | 쓰기 가능(이 문서만 추가) | `161220c781d16af30d24bb6afd064c96a91bf280` (2026-12-19, main과 같음) | 한 코드로 두 서비스를 운영합니다: `APP_SERVICE=o4o-retail`(ChatGPT용)과 `retailtok`(PlayMCP·모두의 AI 노출용) (`R:env.ts:47`) |
| `Renagang21/o4o-platform` (O4O 약국) | **읽기 전용**, shallow clone | `ed3b58e2eec15619de0ac63d7aa97be0ffe5ac65` (2026-12-19) | 서비스 코드와 운영에 영향 없음. 개발 중인 기능은 완료로 보지 않음 |

조사 방법: 두 저장소의 문서를 키워드로 검색하고, 라우트 등록 파일과 인증·MCP 코드를 읽었습니다. 핵심 주장은 원본 코드로 다시 확인했습니다(라이브러리 원본 `node_modules/@better-auth/oauth-provider` 포함).

---

## 2. 관련 문서 목록

### 2-1. O4O Retail

| 경로 (`docs/` 기준) | 목적 | 현재 유효성 | 구현 |
|---|---|---|---|
| `architecture/ARCH-O4O-RETAIL-SAAS-V1.md` | SaaS 기준 아키텍처. 외부 AI는 사용자 본인 권한(3장). 모두의 AI는 "공식 API 확인 전까지 가상 어댑터 계약만"(32·72행) | 확정 기준 | 부분. 모두의 AI 공식 API는 [미확인] |
| `adr/ADR-0003-domain-and-origin-layout.md` | 도메인 배치. 6장이 모두의 AI용 매장 서비스 도메인(retailtok) | 확정 | [코드] `R:http/spaces.ts` |
| `reference/MCP-TOOLS.md`, `COMMON-MCP-TOOLS.md`, `CHATGPT-SUBMISSION-TOOLS.md` | MCP 도구 전체 62개, 공통 17개, ChatGPT 심사 55개 | 코드에서 자동 생성, 시험으로 일치 확인 | [코드] |
| `reference/API-ROUTES.md` | REST 라우트 392개 | 자동 생성. **`/api/auth/*`, `/.well-known/*`, `/mcp/play`, `/api/kakao/unlink`는 빠져 있음** | [코드] `R:reference.ts` |
| `investigations/IR-O4O-RETAIL-KAKAO-PLAYMCP-INTEGRATION-V1.md` | PlayMCP 등록·연동 조사 | 2026-12-15 | [코드] `R:mcp/play.ts` |
| `investigations/IR-RETAILTOK-DEVELOPMENT-STATUS-V1.md` | retailtok 진행 상태 | 2026-12-16 | [코드] |
| `operations/PLAYMCP-SUBMISSION-V1.md` | retailtok PlayMCP 심사 자료. 사전 등록 클라이언트는 운영자가 DCR 주소에 curl로 등록(134행) | **2026-12-19 심사 접수, 결과 대기** | [코드] |
| `work-orders/WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1.md`, `operations/CHATGPT-COMMON-17-SWITCH-V1.md` | 공통 17개 정비, ChatGPT 55→17 전환 절차 | 대표자 결정 2026-12-16. **전환은 아직 안 함** | 코드 준비됨(`MCP_TOOLSET`) |
| `operations/CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2.md`, `investigations/IR-O4O-RETAIL-CHATGPT-PLUGIN-ADOPTION-V2.md`, `work-orders/WO-O4O-RETAIL-CHATGPT-PLUGIN-V2.md` | ChatGPT 연결·심사 V2 | 현행 | [코드] |
| `operations/CHATGPT-APP-SUBMISSION-V1.md`, `CHATGPT-SUBMISSION-READINESS-V1.md` | ChatGPT 제출 V1 | **V2로 대체됨** | — |
| `operations/CHATGPT-SUBMISSION-FINAL-HANDOVER-V1.md`, `CHATGPT-REVIEW-DEMO-USER-FLOW-V1.md` | 심사 최종 인계, 심사용 시연 흐름 | 최종(2026-12-12) | [코드] |
| `investigations/IR-…-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1.md`, `…-AUDIT-2-V1.md`, `work-orders/WO-…-PRE-SUBMISSION-FIX-V1.md` | 심사 전 전수 조사·수정(R1-6 채널 판정, R1-10 토큰 갱신) | 완료 | [코드] |
| `investigations/IR-O4O-RETAIL-CHATGPT-PC-TOOLS-V1.md`, `operations/PC-AUTOMATION-CHATGPT-PLAN-V1.md` | ChatGPT에서 PC 도구 사용 | 계획만, 미착수 | [문서] |
| `operations/AI-CONNECTION-STATUS-V1.md`, `HANDOVER-DEV2-AI-CONNECTION-STATUS-V1.md` | 외부 AI 연결 상태 API | 유효. **단, 채널 값을 `chatgpt`·`general`로만 적었는데 코드에는 `play`도 있음**(문서가 코드보다 늦음) | [코드] `R:modules/ai-connections.ts` |
| `operations/SOCIAL-LOGIN-V1.md` | 카카오·Google 로그인, 카카오 연결 해제 웹훅 | 유효 | [코드] |
| `investigations/IR-O4O-AI-MARKDOWN-WORKFLOW-ARCHITECTURE-V1.md`, `operations/AI-WORK-GUIDE-MD-V1.md` | Markdown 업무 지식 기반의 AI 구조 | 설계와 일부 구현 | 부분 `R:ai/guides` |
| `investigations/IR-O4O-RETAIL-AI-SEARCH-OPTIMIZATION-V1.md` | 매장 홈페이지 AI 검색 최적화 T1~T14(JSON-LD, robots, sitemap, IndexNow, llms.txt, 문의 연결) | 전부 완료로 표기 | [코드] `R:modules/public-pages.ts`, `R:indexnow.ts`. 실제 검색 노출은 운영에서 관찰해야 함 |
| `investigations/IR-O4O-RETAIL-JOINT-STORE-SEARCH-V1.md` | o4o-retail과 retailtok 공동 매장 찾기 | 2026-12-19 | [코드] `R:modules/public-pages.ts:465-511`. 단골·지도·위치 검색은 명시적으로 제외 |
| `investigations/IR-O4O-SHARED-SPACES-AND-DOMAINS-V1.md` | 여러 서비스가 함께 쓰는 공간과 도메인 | 조사 | [문서] |
| `work-orders/WO-O4O-HOME-CONNECTION-ENTRY-V1.md` | 첫 화면에서 PC·외부 AI 연결로 들어가는 길 | 2026-12-17 | 부분 |
| 약국 비교: `investigations/IR-O4O-PHARMACY-CORE-EXTENSION-FULL-AUDIT-V1.md`, `IR-RETAIL-PHARMACY-COMMUNITY-COMPARISON-V1.md`, `IR-O4O-CROSS-PLATFORM-FINAL-IMPROVEMENT-V1.md`, `operations/PHARMACY-HANDOVER-*` | 약국과 Retail 비교·인계 | 조사 기록 | — |
| 개인정보: `legal-review/DRAFT-PRIVACY-POLICY-V2-EXTERNAL-AI.md`, `PRIVACY-POLICY-V2-FINAL-DRAFT.md`, `operations/PRIVACY-FACTS-V1.md`, `PRIVACY-POLICY-AUDIT-V1.md`, `investigations/IR-O4O-RETAIL-PRIVACY-SIMPLIFICATION-V1*.md`, `legal-review/RETAILTOK-POLICIES-V1.md` | 외부 AI 조항 초안, 처리 사실 | **제2판은 게시 대기**(대표자 값과 전문가 검토 필요) | [문서] |
| `operations/PRODUCT-HANDLING-POLICY-V1.md` | AI 채널별 상품 제한 | 유효 | [코드] `packages/shared/src/product-policy.ts` |
| `integrations/chatgpt-plugin/` | 현재 ChatGPT 심사 패키지(DCR, 범위 6개 + `offline_access`) | **심사본이라 변경 금지** | [코드] |
| `integrations/chatgpt-plugin-17/` | 17개 전환 때 바꿀 파일 | 준비본, 미적용 | — |

**외부 사업자·제휴 API 기획 문서는 없습니다.** 키워드 검색 결과는 다음과 같습니다(docs, integrations, README, AGENTS, `apps/api/src`).
- 피클/Pickle, Muse/뮤즈, 메타: 0건
- 네이버: AI 사업자 관련은 0건. 서치어드바이저 등록, 네이버TV 같은 부수적 언급만 있음
- 외부 사업자용 OpenAPI, 외부로 보내는 웹훅 기획: 0건

### 2-2. O4O 약국 (읽기 전용)

| 경로 (`o4o-platform/docs/` 기준) | 목적 | 유효성 | 구현 |
|---|---|---|---|
| `investigations/IR-PH-DEV2-MCP-CONSOLIDATION-AI4ALL-V1.md`, `work-orders/TODO-PH-DEV2-MCP-CONSOLIDATION-AI4ALL-V1.md` | 약국 MCP 62개 정비, 소비자 도구 5개 제안, ChatGPT·PlayMCP·모두의 AI 정책 비교, 처방약 규제, Retail 공통 17개 대응표 | **조사 완료, 결정 D1~D12 대기.** 이번 과제의 직접 선행 자료 | 제안 도구(`find_pharmacies` 등)는 미구현 |
| `design/DESIGN-O4O-EXTERNAL-AI-CONTENT-CONNECTION-V1.md` | 외부 AI 연결 원설계 | 유효(동의 부분은 2026-11-26 대체) | [코드] `EA/` |
| `design/DESIGN-O4O-CHATGPT-LOGIN-ROLE-CONNECTION-V1.md` | "연결은 로그인 위임 1회, 권한은 호출 시점의 역할로 판정" | 유효 | [코드] `EA/contracts.ts:43-58` |
| `design/DESIGN-O4O-CHATGPT-PUBLIC-SUBMISSION-PACK-V1.md`, `DESIGN-O4O-CHATGPT-FIRST-RELEASE-PREPARATION-V1.md` | ChatGPT 앱 제출 | 이력 | `EA/submission/*` |
| `work-orders/TODO-O4O-CHATGPT-APP-CHANGE-PROCESS-V1.md` | 승인 후 앱 변경(재심사) 절차 | 유효 | 절차 |
| `checks/CHECK-O4O-PUBLIC-CHATGPT-PLUGIN-COMPLETION-V1.md` | 공개 플러그인 검증 | 개발은 통과, 운영 반영 대기(2026-11-29) | 부분 |
| `investigations/SMOKE-O4O-KAKAO-*-PLAYMCP-*.md`, `checks/CHECK-O4O-KAKAO-PERSONAL-INFORMATION-AND-WORK-SERVICE-V1.md` | O4O가 **PlayMCP 클라이언트**로 회원에게 카카오 메모 보내기 | 기본 비활성 | [코드] `P:modules/kakao-personal/` |
| `work-orders/WO-PH-DEV1-PHARMACY-PUBLIC-HOMEPAGE-V1.md` | 약국 공개 홈페이지와 AI 검색(SSR, JSON-LD, sitemap) | 문서에는 "통합 대기"로 적혀 있으나 코드는 main에 있음 | [코드] `P:routes/platform/store-public/store-public-homepage.handler.ts:60-76`. 운영 배포는 [미확인] |
| `baseline/O4O-AI-COST-AND-USER-CHATGPT-OPERATING-POLICY-V1.md` | AI 운영 정책(외부 MCP 무료, 운영자 MCP 기본 꺼짐) | 유효 | 정책 |
| `baseline/O4O-PRIVACY-POLICY-V1.0.md`, `O4O-PRIVACY-DATA-RETENTION-POLICY-V1.md` | 개인정보 처리방침·보유기간 | 유효. **외부 AI(MCP) 연결 조항은 없음**(273·431행은 일반 문구) | [문서] |
| `architecture/O4O-IDENTITY-ARCHITECTURE-V3.md` | 인증·신원 정본 | 유효 | [코드] |
| `baseline/O4O-STORE-COMMERCE-BOUNDARY-V1.md`, `checks/WO-O4O-STORE-AND-PLATFORM-CONSUMER-COMMERCE-LEGACY-RETIREMENT-V1-CHECK.md` | 소비자 커머스 퇴역 | 확정 | [코드] |
| `CANONICAL-INDEX.md:230` | "OpenAPI 계약 우선" 원칙 공식 폐기 | 확정 | — |

피클, 네이버 AI, 메타 뮤즈, `llms.txt`는 약국 저장소에서도 0건입니다.

---

## 3. 기존 API 전체 분류

### 3-1. O4O Retail (Fastify, `R:app.ts` 232–322행에서 업무 모듈 약 40개 등록)

| 분류 | 경로 | 주요 기능 | 인증과 권한 | 데이터 범위 | 외부 공개 가능성과 보완 사항 |
|---|---|---|---|---|---|
| **공개 정보 조회** | `GET /api/public/stores?q=`, `GET /api/public/find?q=` | 매장 찾기: 이름, 소개, 주소, 공개 상품명, 홈페이지 주소, 문의 주소. find는 상대 서비스 결과를 1.5초 안에 받은 것만 합침 | 없음. 요청 제한 `store-search` 300/분 | 활성, 비샌드박스, 구독 중인 매장의 공개 자료 | **높음.** 이미 서버 간 계약이고 응답 칸이 zod로 고정됨(`R:modules/public-pages.ts:464-511`). 필요한 것: 버전, 문서, 호출자 식별, 호출량 계약 |
| 공개 정보 조회 | `/pub/h/:slug[/:page]`, `/pub/c/:key`, `/pub/coop/:slug`, `/pub/m/:id`, `/pub/q/:code`, `/pub/s/:key`, `robots.txt`, `sitemap.xml`, `llms.txt` | 공개 홈페이지 HTML, JSON-LD, 콘텐츠, QR, TV 화면 | 없음 | 공개 | HTML이라 JSON API가 아님. 크롤링·AI 검색 용도로는 이미 적합 |
| 공개 정보 조회 | `/api/public/policies/*`, legal-profile, pricing, features, ai-connect, `/api/site` | 약관, 사업자 정보, 가격, 연결 안내 | 없음 | 공개 | 안내용이라 제휴 가치 낮음 |
| **일반 소비자** | `GET·POST /api/me/store-messages`, `/api/me/store-messages/store` | 매장 문의, 구비 요청, 방문 구매 예약, 이어 쓰기, 내 문의 목록 | 세션 쿠키, `requireActor`(로그인 회원 누구나), 시간당 10건 | 본인 문의만. 매장에는 '고객'으로만 표시 | 업무 함수 `sendStoreMessage`, `listMyStoreMessages`는 MCP에서 이미 재사용 중. REST 외부 공개에는 토큰 인증 경로가 필요 |
| 일반 소비자 | `POST /api/public/inquiries` | 비회원의 **서비스** 문의(매장 문의 아님) | 없음, 5/h | — | 해당 없음 |
| 회원 공통 | `/api/me/*`, `/api/community/*`, `/api/creator/*`, `/api/invitations`, `/api/cooperatives` | 내 정보, 알림, AI 연결 목록, 커뮤니티 | 세션 | 본인 | 공개 대상 아님 |
| **회원 업무** | `/api/org/*` (약 60개 그룹: listings, orders, store-messages, store-data, site, contents, trade-documents, pc, billing, members 등) | 매장·공급자·협업체 업무 전반 | 세션 + `X-Org-Id`, `requireOrg(ctx, req, '<permission>')` | **자기 사업체만**: 구성원, 승인, 종류·역할, 구독 확인. 구성원이 아니면 존재 여부도 숨김(`R:http/context.ts:143-215`) | 같은 업무 함수가 MCP로 노출 중. REST는 쿠키 세션만 받음(`requireActor`). 외부 공개에는 토큰 인증, 범위와 권한의 대응, 호출 기록, 요청 제한이 필요(일반 `/api/org/*`에는 요청 제한 규칙이 없음) |
| 회원 업무 | `/api/org/ai/*` | 내장 AI(Gemini) | 세션, `ai.use` | 자기 사업체 | 비용이 드는 기능이므로 외부 공개 부적합 |
| **관리자** | `/api/admin/*`(약 40개 그룹), `/api/admin-auth/*` | 운영 전반, 연결 통계 `/api/admin/connections` | 관리자 Google 로그인, `requireAdminWork` | 플랫폼 전체 | **공개 금지** |
| **외부 서비스 연동** | `/api/auth/*` (Better Auth: `oauth2/authorize`·`token`·`register`·`consent`·`delete-consent`·`revoke`·`introspect`, 소셜 로그인) | 로그인, OAuth 2.1 인가 서버 | 라이브러리 처리. 요청 제한 `oauth-*` | — | 제휴 API의 인가 서버로 재사용할 수 있음(6장) |
| 외부 서비스 연동 | `/.well-known/oauth-authorization-server[/api/auth]`, `/.well-known/openid-configuration`, `/.well-known/oauth-protected-resource[/mcp]`, `/.well-known/openai-apps-challenge` | OAuth·보호 자원 안내 | 없음 | — | 유지 |
| 외부 서비스 연동 | `POST /mcp` (o4o-retail: ChatGPT, Claude 등) | MCP, stateless JSON | Bearer JWT(audience `/mcp`), 이메일 인증 회원, 토큰 범위와 동의 범위의 교집합 | 사용자 본인 권한 | **현행 유지(심사본)** `R:mcp.ts:144-257` |
| 외부 서비스 연동 | `POST /mcp/play`, retailtok의 `/mcp` (PlayMCP) | 공개 도구는 토큰 없이, 회원 도구는 지연 인증 | 불투명 토큰도 받음 | 사용자 본인 권한 | **현행 유지(심사 중)** `R:mcp/play.ts` |
| 외부 서비스 연동(수신) | `POST /api/billing/toss/webhook`, `GET·POST /api/kakao/unlink`, `/api/pc-agent/*` | 토스 결제 상태, 카카오 연결 해제, 매장 PC 프로그램 | 각각 재조회, 카카오 어드민 키, 장치 자격 | — | 내부용 |
| **MCP 내부 업무 함수** | `R:mcp/tools/*.ts` → `R:modules/*` | 공개 3개, 소비자 2개, 경영자 12개(공통 17) + legacy 전용 약 45개 | 도구별 `permission` + 범위 | — | 공개·제휴 API가 재사용할 첫 후보(9장) |
| **내부 전용** | `/health`, `/health/ready`, 정적 파일, `/api/admin/session` | 상태 확인, SPA | — | — | 공개 대상 아님 |

### 3-2. O4O 약국 (Express, `P:bootstrap/register-routes.ts`, 1220줄, 라우터를 순서대로 등록)

| 분류 | 대표 경로 | 인증 | 외부 공개 시 보완 사항 |
|---|---|---|---|
| 공개 정보 | `GET /api/v1/stores/:slug`(이름, 설명, 주소, 전화), `/api/v1/stores/_homepage/:slug[/p/:key|/c/:key]`, `_homepage-sitemap.xml`(SSR HTML), `/:slug/products/:id`, `/:slug/tablet/products` | 없음 | **여러 약국을 찾는 검색이 없음.** 좌표·영업시간은 홈페이지 jsonb 안에 있음. 공개 상품 검색 API 없음. `unified-store-public.routes.ts` 상단 주석의 경로 일부는 실제 핸들러가 없음(주석이 낡음) |
| 일반 소비자 | `POST /api/v1/stores/:slug/tablet/interest`(태블릿 기기 토큰 또는 활성 QR 필요), `GET …/tablet/interest/:id` | 기기·QR | 소비자 계정, 원격 문의, 답변, 알림, 단골이 없음. Guest JWT(`/api/v1/auth/guest`, `register-routes.ts:152`)는 연결되어 있지만 **호출하는 화면이 없음** |
| 회원 업무 | `/api/v1/store/*`, `/api/v1/neture/*`(공급자), `/api/v1/kpa`, `/api/v1/hospital-pharmacy`, `/api/local-agent` 등 | 자체 JWT(접근 15분, 갱신 7일), 쿠키 또는 Bearer | 브라우저 세션 전제(Origin 검사) |
| 관리자 | `/api/v1/admin/*`, `/api/v1/operator/*`, `/api/ai/admin/*` | requireAdmin 등 | 비공개 |
| 외부 연동(수신) | `POST /api/external-ai/mcp`(Service Connect), `/api/external-ai/pharmacy/mcp`(O4O Pharmacy), `/api/operator-ai/mcp`(운영자용, 기본 꺼짐), OAuth `/authorize`·`/token`·`/register`·`/revoke`, `/.well-known/*` | 자체 OAuth Bearer | 유일한 외부 진입점(`register-routes.ts:258-260`) |
| 외부 연동(발신) | Cafe24 OAuth, PlayMCP 클라이언트(`/api/v1/kakao-personal`) | — | O4O가 클라이언트 |
| 내부 전용 | `/internal/ops`, `/internal/jobs`, `/api/health` | — | — |

버전 정책: 대부분 `/api/v1/*`이지만 비버전 경로(`/api/ai`, `/api/local-agent`, `/api/signage/:serviceKey`)와 `/api/v2/roles`가 섞여 있어 **일관된 버전 정책은 없습니다.**

---

## 4. 소비자 서비스 구현 현황

| 기능 | O4O Retail | O4O 약국 |
|---|---|---|
| 매장·약국 검색 | **구현 완료.** 이름, 소개, 주소, 공개 상품명으로 검색. o4o-retail과 retailtok 공동 검색(`R:modules/public-pages.ts:399-511`, 웹 `/find`). 위치·지도 검색은 없음. MCP `find_stores`는 로그인 불필요(PlayMCP 경로만) | **미구현.** 여러 약국을 찾는 API·화면 없음. `web-kpa-branch/DirectoryPage`는 약사회 분회 찾기. slug를 아는 단일 조회만 있음 |
| 공개 홈페이지 조회 | **구현 완료.** `/pub/h/:slug`, JSON-LD(Store·Product·Article), sitemap, `llms.txt`. MCP `get_store_homepage` | **구현 완료(코드 기준).** `/api/v1/stores/_homepage/:slug`, JSON-LD, sitemap. 운영 배포는 [미확인] |
| 취급상품 검색 | **구현 완료.** 매장이 홈페이지에 공개한 상품만(`public-pages.ts:399-449`). 채널별 판매 제한 상품은 제외. MCP `search_public_products` | **부분 구현.** 단일 약국 상품 상세, 태블릿 목록만. 여러 약국을 가로지르는 검색 없음 |
| 상품 구비 여부 확인 | **미구현(의도적).** 실시간 재고를 알 수 없어 availability를 적지 않고 매장 문의로 안내(`public-pages.ts:621,666,1198`). CLAUDE.md 단순함 원칙("품절로 단정하지 않고 문의로 안내")과 같음 | **부분 구현(수동 표시).** 경영자가 상품마다 `in_stock`·`on_request`와 구비 예상 시간을 직접 표시(`P:services/store/pharmacy-homepage/homepage-settings.ts`). 실시간 연동은 없음 |
| 상품 구비 요청 | **구현 완료.** `kind=stock_request`(`R:modules/store-messages.ts:16-19,60-64`). MCP `send_store_message`(로그인 필요) | **미구현.** `/api/v1/store/product-requests`는 약국이 **운영자에게** 상품 등록을 요청하는 기능 |
| 소비자↔매장 문의·답변 | **구현 완료.** 문의 한 건이 대화방 하나이고 이어 쓰기가 됨. 매장에 이름·연락처를 넘기지 않고, 9자리 이상 숫자는 거부. 웹 `MyStoreMessages`·`CustomerMessages`. MCP: 소비자 2개, 매장 2개 | **부분 구현(접수만).** 태블릿·QR 상담 요청(`P:routes/platform/store-public/store-public-tablet.handler.ts:180`). 답변 칸 없음. 매장 안에서만 가능 |
| 문의 처리 상태 확인 | **구현 완료.** `status`(open·closed), `storeReplied`(`R:db/schema/support.ts:108,121`). MCP `list_my_store_messages` | **부분 구현.** 요청 id로 상태 조회(키오스크 polling용, `…tablet.handler.ts:386`). 나중에 다시 찾아 들어오는 경로는 없음 |
| 소비자 알림 | **부분 구현.** 매장이 답하면 내 알림(`user_notices`)과 메일 발송(`R:user-notice.ts`). 알림톡은 꺼져 있음(`ALIMTALK_PROVIDER=none`) | **미구현.** 소비자 계정과 연락처가 없음 |
| 단골 매장 관리 | **미구현.** 공동 찾기 조사에서 명시적으로 제외 | **미구현** |
| 처방약 구비 문의 | 해당 없음 | **미구현.** 비슷한 기능은 병동→병원약국 구비약 조회(회원 MCP)뿐. 규제 검토는 선행 IR §7에 있음 |
| 방문 구매 예약(참고) | 부분 구현(웹만, MCP 입력은 `question`·`stock_request`만) | 해당 없음 |
| 매장 안 QR·직원 호출(참고) | 구현 완료(`/pub/q/:code`, `/pub/s/:key/call`) | 구현 완료(태블릿·QR 상담 요청) |

**외부 AI에서 쓸 수 있는 소비자 기능**
- Retail: 공통 17개 묶음에만 있습니다. 실제로 노출되는 곳은 PlayMCP(retailtok)뿐이고, ChatGPT 운영은 legacy 55개라 소비자 도구가 없습니다. 운영 설정값 `MCP_TOOLSET`은 [미확인]입니다.
- 약국: 0개입니다.

---

## 5. 경영자 서비스 구현 현황

| 영역 | O4O Retail: 외부 AI 도구(없으면 웹만) | O4O 약국: 외부 AI 도구(없으면 웹만) |
|---|---|---|
| 상품 관리 | `search_products`, `list_listings`, `add_listing(s)`, `update_listing_price`, 공급자용 offers 도구. 엑셀 가져오기·정정은 웹만 | `search_products`, `get_product_context`, `set_store_listing_display`, `prepare_store_local_product`. 가격·분류 편집과 태블릿 진열은 웹만 |
| B2B 발주 | 초안 작성·수정·조회·분석(`create_order_draft` 등). **전송·결제는 웹만** | 장바구니, 초안, 주문 목록, 모집 지원. **결제·확정은 웹만** |
| 콘텐츠 제작·등록 | 초안까지만(`save_content_draft`, `save_site_draft`, `save_product_guide` 등). 게시·QR·TV·홈페이지 게시는 웹만 | 상품 설명·다국어·자료 **초안**, POP 초안. 공개·출력(PDF), QR, 사이니지, 태블릿, 홈페이지는 웹만 |
| 고객 문의 관리 | `list_customer_messages`, `reply_customer_message`(legacy ChatGPT 묶음에서는 제외). 닫기·예약 처리는 웹만 | `list_store_consultation_requests`, `process_store_consultation_request` |
| 이미지·문서 인식 | 서버 OCR 없음. **외부 AI가 사진을 읽고** `prepare_trade_document`로 정리 결과를 넘김. 확정은 웹만 | 같은 방식(`prepare_transaction_invoice`, `prepare_order_slip`). 별도로 웹 안 상품 이미지 OCR(Google Vision)과 엑셀 해석이 있음 |
| 업무 자동화 | 매장 PC 도구 5개(**`general` 연결에서만**), 정기 작업 6종(내부) | PC 도구 3개(`run_pc_task` 등, 허용 업무 4종), 자료 조회 2개. 자동화 Job은 관리자 파일럿 |
| 알림 | `get_today_tasks`에 최근 알림이 포함됨. 사업체 알림과 메일은 동작, 알림톡은 꺼짐 | 사이트 안 알림, 메일, 카카오 개인 메모(PlayMCP 클라이언트). 알림톡·푸시는 미구현. 약국용 알림 조회 도구 없음 |
| 기타 | 협업체·모집, 매출·거래 통계, 업무 안내, 개선 요청 | 공급자(Neture) 17개, 병원 3개, 약업 뉴스, 개선 요청 |

**MCP 도구 수(현재, 늘리지 않음)**
- Retail: legacy 일반 연결 62개, legacy ChatGPT 55개, 공통 17개(PlayMCP, 그리고 전환 후 ChatGPT), 공통 일반 연결 22개(17 + PC 5). 근거: `R:mcp.ts:46-95`, `docs/reference/MCP-TOOLS.md`.
- 약국: Service Connect와 Pharmacy가 같은 62개를 냅니다. 운영자 MCP 5개(기본 꺼짐), 캠페인 10개(미공개). 근거: `EA/mcp/mcp.routes.ts:32-155`.

**공통 원칙(두 서비스 동일, [코드])**
- 외부 AI로는 "조회 + 초안"까지만 합니다. 전송, 결제, 게시, 확정은 웹 화면에서만 합니다.

---

## 6. 인증과 권한 구조

| 항목 | O4O Retail | O4O 약국 |
|---|---|---|
| 회원 인증 | Better Auth 쿠키 세션 7일. 이메일(메일 인증 필수)과 카카오·Google. 관리자는 별도 인스턴스(Google, 12시간) | 자체 JWT(iss·aud 검증). 접근 15분, 갱신 7일. 매 요청마다 사용자 상태와 약관을 확인 |
| OAuth 인가 서버 | `@better-auth/oauth-provider` 1.7.29. 발급자 `{BETTER_AUTH_URL}/api/auth`. RFC 8414, OIDC, 보호 자원 안내 | MCP SDK `mcpAuthRouter` + 자체 provider(`EA/auth/oauth-provider.ts`). PKCE S256, RFC 9207 `iss` |
| 클라이언트 등록 | **인증 없는 DCR 공개**(`R:auth.ts:209-210`). `OAUTH_REDIRECT_ALLOWLIST`가 있으면 그 밖의 콜백은 거부. 운영값은 [미확인](retailtok에는 없다는 기록, `PLAYMCP-SUBMISSION-V1.md:119`). PlayMCP용 기밀 클라이언트는 운영자가 curl로 등록 | DCR 공개. 콜백은 환경변수 허용 목록과 정확히 일치해야 함. 전체 상한 1000개, 시간당 신규 100개. 비밀값은 AES 암호화 저장. 사전 등록과 CIMD는 없음 |
| 클라이언트 관리·정지 | `oauth_client.disabled`를 매 호출 확인함(`R:mcp.ts:104-112`). **정지를 켜는 화면·API는 없음.** CLI `scripts/oauth-client-remove.ts`(삭제)만 있음 | 관리 화면 있음(`apps/admin-dashboard/src/api/external-ai.ts`). 전역 끄기(`PUT /api/ai/admin/external-connections`) |
| 외부 AI 플랫폼 식별 | `aiChannelOf`(`R:ai-channel.ts:43-49`). CIMD 또는 ChatGPT 콜백이 하나라도 있으면 `chatgpt`, 콜백이 모두 PlayMCP면 `play`, 나머지는 `general`. `client_name`은 쓰지 않음. 코드 주석에 **보안 경계가 아니라 제품 범위(도구 묶음, 상품 제한)**라고 명시 | 플랫폼별 구분 칸 없음. 전역 플래그 `enabled`·`chatgptEnabled`만 있음 |
| 접근 토큰 | resource를 지정하면 audience `/mcp`의 JWT(DB 미저장), o4o-retail 1시간. resource가 없으면(PlayMCP) 불투명 토큰(SHA-256 해시 저장), retailtok **1년** | 15분(연결 만료를 넘지 않음). 모든 자격은 sha256 해시로 저장 |
| 갱신 토큰 | 라이브러리 기본 30일, 갱신할 때마다 교체, 30초 재사용 허용. `offline_access`가 있어야 발급 | 연결 만료까지. **연결 자체가 30일** |
| 범위 | `openid profile email offline_access` + 업무 7개(`retail:read/write`, `ledger:read/write`, `content:read/write`, `pc:use`, `packages/shared/src/mcp.ts:6-22`). 실제로는 토큰 범위와 현재 동의 범위의 교집합만 허용. `chatgpt`·`play`에서는 `pc:use`를 뺌(`R:mcp.ts:225-231`) | 범위 이름은 있으나 **`effectiveScopes()`가 항상 전체를 돌려줌**(`EA/contracts.ts:53-55`). 권한은 호출 시점의 역할과 관계로만 판정 |
| 사업체별 데이터 격리 | 토큰은 사용자와 클라이언트에만 묶이고 사업체에는 묶이지 않음. 도구마다 `orgId`를 받아 `resolveOrgScope`가 구성원·승인·종류·역할·구독을 확인함. 시험·심사용 사업체는 `organizations.sandbox`로 격리 | `AdapterRegistry.authorize(userId, workspaceId)`가 호출마다 역할, 관계, 약사 자격, 약관, 지정 근무자를 판정 |
| **사업자 인증(client_credentials)** | **라이브러리는 지원하지만 사용하지 않음.** 쓰려면 ① 인증된 등록(공개 DCR로는 불가, 라이브러리 `authorize-*.mjs:5372`) ② 비밀값을 가진 기밀 클라이언트 ③ 클라이언트별 `client_credentials_scopes`(DB 칸은 이미 있음, `R:db/schema/auth.ts:130`)가 필요. 발급되는 토큰에는 사용자가 없어 현재 `/mcp`는 401로 거부(`R:mcp.ts:188-198`). 모든 업무 함수가 `actor.userId`를 전제함 | **없음.** 서비스 토큰 발급은 퇴역(`P:utils/token.utils.ts:159`). site-guide API 키는 삭제(migration `20261113000000-DropSiteGuideSchema.ts`). `/api/v1/partner-support`는 회원 협업 공간이고 B2B API가 아님 |
| 이용자 인증과 사업자 인증의 분리 | 지금은 "회원 + 클라이언트" 한 가지. 같은 인가 서버에 사업자 인증 클라이언트를 따로 두는 것은 **기술적으로 가능**(위 조건) | 회원 위임 한 가지 |
| 연결 해제·권한 회수 | 회원이 `/oauth2/delete-consent`로 해제하면 토큰과 사용 기록을 지우고 감사 기록을 남김. `/mcp`는 매 호출마다 동의를 다시 확인. 탈퇴하면 전부 삭제. `/oauth2/revoke`·`/oauth2/introspect` 열림(`R:http/oauth-client-auth.ts:11`) | `GET/DELETE /api/external-ai/connections[/:id]`, OAuth `/revoke`, 관리자 전역 끄기 |
| API 호출 기록 | `ai_connection_usage`(연결마다 마지막 호출 결과 한 줄, 입력·결과·IP 없음). `audit_logs`(쓰기 성공 시에만 `mcp.write`). **PlayMCP 경로는 usage를 기록하지 않음**(`R:app.ts:313-321`, `playRoutes`에 usage를 넘기지 않음) | 구조화 로그 `mcp_tool_call`(도구, 성공 여부, 코드, ms, 바이트). `external_ai_errors`(최근 20건). 연결별 감사 표 없음 |
| 호출량 제한 | DB 공용 카운터(`R:http/rate-limit.ts:28-68`). `mcp-connection` 120/분, `mcp-user` 300/분, `mcp-unauth` IP 600/분, `oauth-token-client` 60/분, `oauth-register` 300/h, `store-search` 300/분 등. 초과하면 429 + Retry-After. **사업자 단위 한도는 없음** | DB 공용 카운터. 연결당 60/분, 쓰기는 연결당 하루 100건·사용자당 하루 300건. `RateLimit-*` 헤더 |
| 중복 요청 방지 | `requestId` + 지문 → `import_requests`. 같은 ID에 다른 내용이면 409 `REQUEST_ID_REUSED`(`R:http/idempotency.ts`). 소비자 `send_store_message`에는 requestId가 없음. HTTP `Idempotency-Key` 표준은 없음 | `requestId` + fingerprint → `external_ai_requests`(24시간). 같은 오류 코드 |
| 심사용 시험 계정 | `scripts/review-seed.ts`, `retailtok-seed.ts`(sandbox 사업체) | `REVIEW_DEMO_ENVIRONMENT=isolated`, `docs/TEST-ACCOUNTS.md` |

---

## 7. 외부 API 제공 준비도

| 공통 기반 | O4O Retail | O4O 약국 | 재사용 가능성 |
|---|---|---|---|
| API 버전 관리 | **없음**(`/v1` 없음) | 부분(`/api/v1` 관례, 정책 없음) | 새 외부 API는 별도 접두사로 시작하면 기존 경로에 영향 없음 |
| OpenAPI 명세 | **없음.** 입력 스키마는 `packages/shared`의 zod에 있어 변환 원천으로 쓸 수 있음 | 사실상 없음(Swagger UI만 있고 내용은 2개 파일). 계약 우선 원칙은 폐기됨 | Retail zod → OpenAPI 생성 검토 대상 |
| 외부 개발자 문서 | 없음(MCP 도구 문서와 업무 안내 MD뿐) | 없음(tool-catalog와 MD 안내) | 신규 |
| 외부 사업자 등록·관리 | **없음** | 없음(OAuth 클라이언트 관리 화면만) | 신규 |
| 테스트 계정·샌드박스 | 사업체 단위 `sandbox`(심사용). 외부 개발자용은 없음 | 심사 데모 격리 | Retail `sandbox` 구분은 재사용 가능 |
| 호출량 제한 | 구현됨(DB 공용, 규칙 추가 방식) | 구현됨 | 규칙 하나 추가로 사업자 단위 한도 가능(기술적 판단, 미구현) |
| 표준 오류 응답 | **통일됨.** `{ error: { code, message, nextAction?, details? } }`(`R:http/errors.ts`) | 통일 안 됨(형태 4가지) | Retail 형태가 공통 규격 후보 |
| 요청 처리 상태 확인 | 업무 필드로만 있음(문의 status, PC 작업 상태) | PC jobId polling만 | 신규 규격 필요 |
| Webhook·결과 전달 | **발신 웹훅 없음**(수신만: 토스, 카카오) | 없음 | 신규 |
| 이용 기록·감사 로그 | `audit_logs`(쓰기만), usage(마지막 한 줄) | 관측 로그만 | 제휴 API에는 호출 이력 정책이 새로 필요(개인정보 최소화 원칙과 함께) |
| 개인정보 보호 | 소비자 신원을 매장에 넘기지 않음, 민감 숫자 거부, 사용 기록에 내용 저장 안 함. 처리방침 제2판(외부 AI 조항)은 **게시 대기** | 환자 식별자 거부, 상담 요청 개인정보 미저장. 처리방침에 외부 AI 연결 조항 **없음** | 외부 API 제공 관점의 조항은 두 서비스 모두 신규 검토 필요 |
| CORS·Origin | 자기 서비스 주소만 허용. Origin이 없는 서버 간 호출은 통과(`R:app.ts:112-116`, `R:http/origin.ts`) | Origin 검사(브라우저 전제) | 제휴 API는 서버 간 호출이므로 별도 경로가 적합 |

**판단**
- 인가 서버, 요청 제한, 중복 방지, 오류 형태는 **Retail에 재사용할 기반이 있습니다.**
- 사업자 등록, 키 관리, 버전, 명세, 문서, 호출 이력, 발신 웹훅, 개발자 샌드박스는 **두 서비스 모두 없습니다.**

---

## 8. O4O 약국과 Retail 비교

| 구분 | 내용 |
|---|---|
| **같은 기능** | 회원 위임형 OAuth 2.1 + DCR + PKCE / MCP stateless JSON / "조회 + 초안만, 확정은 웹" 원칙 / 호출 시점 권한 판정(토큰에 사업체를 묶지 않음) / `requestId` 중복 방지와 `REQUEST_ID_REUSED` / DB 공용 요청 제한 / 거래명세서 사진은 외부 AI가 판독 / 매장 PC 도구 / 공개 홈페이지 SSR + JSON-LD + sitemap |
| **비슷하지만 구현이 다른 기능** | 인가 서버(Retail은 라이브러리, 약국은 자체 구현) / 범위(Retail은 7개를 실제로 구분, 약국은 전부 위임) / 토큰 수명(Retail 1시간·1년, 약국 15분 + 연결 30일) / 채널 구분(Retail은 콜백으로 3분류, 약국은 전역 플래그만) / 오류 형태(Retail 통일, 약국 4가지) / 호출 기록(Retail은 연결별 마지막 결과, 약국은 구조화 로그) / 소비자 문의(Retail은 회원의 원격 문의·답변, 약국은 매장 안 태블릿·QR 접수만) / 구비 여부(Retail은 표시 안 하고 문의로 안내, 약국은 경영자의 수동 표시) / 도구 수(Retail 공통 17개, 약국 62개. 약국은 20개 통합안이 결정 대기) |
| **Retail 고유** | 소비자 회원과 매장 문의·구비 요청·알림 / 공동 매장 찾기(서비스 간 JSON 계약) / retailtok(PlayMCP 서버, 지연 인증 공개 도구) / 협업체·모집 / 채널별 상품 제한 |
| **약국 고유** | 약사회·분회(KPA) / 공급자 허브(Neture, 공급자 MCP 17개) / 병원약국 / 사이니지, 태블릿·키오스크, POP·QR / LMS, 포럼 / 마켓 트라이얼 / 외국인 여행객 판매지원 / 약사 자격 확인 / 운영자 MCP / O4O가 PlayMCP **클라이언트**(카카오 개인 메모) / 처방약 규제 영역 |
| **공통 규격 적용 가능성** | 높음: 공개 매장·약국 찾기 응답 칸(Retail `peerHit` 스키마: `service, name, title, intro, address, products, homeUrl, inquiryUrl`), 표준 오류 형태, `requestId` 규칙, 요청 제한 응답(429 + Retry-After), OAuth 안내 주소 / 중간: 범위 이름, 문의 접수·상태 모델(약국은 소비자 계정 결정 D1 이후) / 낮음: 업무 API 본문(업무 모델이 다름) |
| **기존 구현 재사용** | 각 서비스 안에서 재사용합니다. 저장소, DB, 인증 서버를 합치지 않습니다(CLAUDE.md 구조 규칙: 약국 저장소·DB·인증에 실행 중 의존 금지). 서비스 간 연결이 필요하면 Retail 공동 찾기처럼 **공개 JSON을 서로 부르는 방식**이 이미 검증된 선례입니다 |
| **독립 유지 영역** | 회원·인증·토큰, 업무 데이터, 심사 제출본(ChatGPT 두 서비스, PlayMCP, O4O Pharmacy), 처방약 관련 정책, 개인정보 처리방침 |

---

## 9. 재사용할 수 있는 기존 기능

| 기능 | 위치 | 쓸 수 있는 곳(3계층 기획안 기준, 미확정) |
|---|---|---|
| 공개 매장 검색 JSON과 응답 스키마 | `R:modules/public-pages.ts:399-511` (`/api/public/stores`, `peerHit`) | 공개 API |
| 공개 상품 검색, 공개 홈페이지 조회 업무 함수 | `publicProductSearch`, `publicStoreSearch`, `/pub/h/*` | 공개 API |
| 소비자 문의·구비 요청·내 문의 업무 함수 | `R:modules/store-messages.ts` (`sendStoreMessage`, `listMyStoreMessages`) | 회원 API(소비자 위임) |
| 경영자 업무 함수(공통 17개가 쓰는 것) | `R:mcp/tools/*` → `R:modules/*` | 회원 API(경영자 위임) |
| OAuth 2.1 인가 서버, 동의 화면, 해제, revoke·introspect | `R:auth.ts`, `apps/web/src/pages/Consent.tsx` | 회원 API. 제휴 API(client_credentials를 켤 경우) |
| 매 호출 동의·정지 재확인 | `R:mcp.ts:104-112` (`aiConnectionOf`) | 회원 API |
| 사업체 범위 판정 | `R:http/context.ts:143-215` (`resolveOrgScope`) | 회원 API |
| 권한 표(웹·내장 AI·MCP 공유) | `packages/shared/src/permissions.ts` | 회원 API |
| 요청 제한 | `R:http/rate-limit.ts` | 세 계층 모두(규칙 추가) |
| 중복 요청 방지 | `R:http/idempotency.ts` | 제휴·회원 API |
| 표준 오류 | `R:http/errors.ts` | 세 계층 모두 |
| 채널별 상품 제한 | `packages/shared/src/product-policy.ts` | 공개·제휴 API(플랫폼별 정책) |
| sandbox 사업체 구분과 심사 시드 | `R:db/sandbox.ts`, `scripts/review-seed.ts` | 외부 사업자 시험 환경 |
| 연결 상태 API | `R:modules/ai-connections.ts` | 플랫폼별 연결 현황(채널 확장 시) |
| 약국: 환자 식별자 거부, 쓰기 하루 한도 | `EA/tools/patient-identifier.ts`, `EA/tools/write-limits.ts` | 약국 쪽 설계 참고 |

---

## 10. 새로 기획해야 하는 영역

1. **외부 AI 사업자별 연동 방식 확인**(팀장 외부 조사와 연결)
   - 피클, 네이버, 메타 뮤즈가 무엇으로 붙는지 확인해야 합니다: MCP(원격 서버), OpenAPI·플러그인, 웹 에이전트(공개 페이지 탐색), 자체 파트너 API.
   - 인증 방식(OAuth 사용자 위임, API 키, 사전 등록, CIMD, DCR)도 확인해야 합니다.
   - 저장소에는 자료가 없습니다.
2. **이용 주체별 계층 확정**: 소비자, O4O 회원, 외부 AI 플랫폼(사업자).
   - 공개 / 제휴 / 회원 3계층으로 나눌지, 그리고 각 계층에 무엇을 둘지 정해야 합니다.
   - 특히 "외부 AI가 소비자를 대신해 매장에 문의하는 것"이 회원 API(소비자 로그인 위임)인지 제휴 API(플랫폼 자격 + 익명 소비자)인지 결정이 필요합니다. 개인정보와 스팸 대응이 크게 달라집니다.
3. **제휴 API 인증 모델**
   - 후보 기술: client_credentials, API 키, mTLS 등.
   - 사업자 등록·심사·정지 절차를 누가 얼마나 자주 관리하는지도 정해야 합니다(CLAUDE.md 단순함 원칙).
4. **외부 AI 플랫폼 식별과 채널 정책**
   - 현재 3분류(`chatgpt`, `general`, `play`)를 플랫폼별로 넓힐지 정해야 합니다.
   - 새 플랫폼이 `general`로 들어오면 legacy 62개 도구와 `pc:use`를 받는 것을 유지할지도 정해야 합니다.
5. **공개 API 규격**
   - 정할 것: 버전 접두사, 응답 칸, 캐시, 호출자 식별(키 없이 공개할지, 키를 발급할지), 호출량.
   - 매장 찾기를 약국과 같은 응답 칸으로 맞출지도 정해야 합니다. 약국은 검색 자체가 없으므로 결정 D11과 연결됩니다.
6. **호출 기록·감사 정책**
   - 제휴 API에서 어떤 단위로 무엇을 얼마나 남길지 정해야 합니다.
   - 개인정보를 "가지지 않는다"는 원칙과 분쟁 대응 사이의 균형도 필요합니다.
7. **결과 전달 방식**
   - polling 상태 조회로 할지 발신 웹훅으로 할지 정해야 합니다. 예: 매장이 답했을 때 외부 AI에 알리기.
   - 웹훅은 서명, 재시도, 구독 관리라는 운영 부담이 생깁니다.
8. **외부 개발자 문서·명세·시험 환경**: OpenAPI 생성 원천(zod), 공개 위치, 개발자 샌드박스.
9. **개인정보·약관**
   - 외부 사업자에게 무엇을 제공하는지에 대한 처리방침 조항과 제3자 제공·위탁 판단이 필요합니다.
   - Retail 제2판 게시와의 관계, 약국 방침의 외부 AI 조항 공백도 다뤄야 합니다.
10. **약국 소비자 서비스의 전제 결정**
    - 소비자 계정(D1), 처방약 문의 범위(D4), 약국 위치·영업시간 정보(D11)가 정해지지 않으면 약국 쪽 외부 소비자 서비스를 설계할 수 없습니다.
11. **MCP 도구 변경 여부**
    - 이번 조사 범위에서는 도구를 늘리지 않습니다(CLAUDE.md MCP 변경 원칙).
    - 외부 AI 사업자가 MCP로 붙는 경우에도 **기존 공통 묶음을 그대로 쓰는 안을 먼저** 검토합니다.
    - 추가가 필요하다면 근거 조사 후 대표자가 결정합니다.

---

## 11. 기술적 위험과 기존 서비스 영향

| 위험 | 내용 | 대응 방향(조사 의견) |
|---|---|---|
| 심사 제출본 영향 | ChatGPT(o4o-retail legacy 55개 운영·심사본), PlayMCP(retailtok, 2026-12-19 접수, 결과 대기), 약국 O4O Pharmacy(심사 중 기록)가 모두 같은 인가 서버와 `/mcp`를 씀. OAuth 설정, 도구 이름·설명, 범위, `.well-known` 안내를 바꾸면 심사에 영향이 감 | 외부 사업자 API는 **새 경로와 새 클라이언트 종류**로 분리하고 기존 `/mcp`, 범위, 안내는 건드리지 않는 방향. 바꿀 때는 담당 세션과 조율 |
| `.well-known` 안내 변화 | client_credentials를 켜면 인가 서버 안내의 `grant_types_supported`가 달라질 수 있음(라이브러리 기본값 처리 방식은 [미확인]) | 설계 단계에서 운영 응답을 확인하고, 심사 쪽 영향을 먼저 봄 |
| 공개 DCR | 누구나 클라이언트를 등록할 수 있음. 새 플랫폼은 `general`로 판정되어 legacy 62개와 `pc:use`를 받음(사용자 동의는 필요) | 플랫폼 식별 정책을 세울 때 함께 결정(10-4) |
| 운영 통제 수단 부족 | 클라이언트 정지 화면이 없음. PlayMCP 호출 상태가 기록되지 않음 | 제휴 API 기획 때 관리 범위를 정하면서 함께 판단. 지금 수정하지 않음 |
| 긴 토큰 수명 | retailtok 접근 토큰 1년(PlayMCP 사정). 호출마다 동의를 확인하므로 해제는 즉시 반영됨 | 제휴 API에는 그대로 적용하지 않음 |
| 처방약 규제 | 약사법 §68⑥ 전문약 광고, 2026-11 대법원 판단, OpenAI 금지 상품, 의료법 개정(2026-12-24) | 약국 외부 소비자 서비스는 선행 IR §7 권고안(공개 검색에서 전문약 제외, 1:1 문의만, 유권해석 전에는 닫음)을 전제로 |
| 개인정보 | 소비자 문의 내용을 외부 AI 사업자가 중계하게 되면 제3자 제공·위탁 판단이 필요. 처방방침 제2판 미게시, 약국 조항 공백 | 대표자와 전문가 검토 대상 |
| 저장소·DB 결합 | 공통 서버를 만들면 약국 운영에 영향 | 공통 서버·저장소 통합을 전제로 하지 않음. 규격(응답 칸, 오류, 범위 이름)만 맞춤 |
| 비용 | 내장 AI(Gemini) 기능은 비용이 듦 | 외부 공개 대상에서 제외 |
| 문서와 코드 불일치 | `AI-CONNECTION-STATUS-V1.md`의 채널 값(`play` 누락), `API-ROUTES.md`에 인증·MCP 경로 누락, 약국 `unified-store-public.routes.ts`의 낡은 주석 | 외부 문서를 만들 때 코드를 기준으로 다시 정리 |

---

## 12. 후속 조사 TODO

### 12-1. 팀장 외부 조사로 받을 것 (저장소로는 알 수 없음)

- [ ] 피클, 네이버 AI 에이전트, 메타 뮤즈 각각의 연동 방식(MCP / OpenAPI / 웹 에이전트 / 파트너 API), 인증(OAuth 위임, API 키, 사전 등록, CIMD, DCR), 콜백 주소 형식, 심사·제휴 절차
- [ ] 각 플랫폼의 의료·의약품, 개인정보, 결제 관련 금지 조항
- [ ] 모두의 AI 제3자 연결 절차(Retail·약국 문서 모두 미확인)
- [ ] PlayMCP 공식 심사 기준 원문(약국 선행 IR 미확인 목록)

### 12-2. 운영 확인이 필요한 것 (병합·배포 세션 또는 로컬 세션)

- [ ] Retail 운영 환경변수 실제 값: `MCP_TOOLSET`, `OAUTH_REDIRECT_ALLOWLIST`, `RATE_LIMIT_OVERRIDES`
- [ ] Retail 인가 서버 운영 응답의 `grant_types_supported`
- [ ] 등록된 OAuth 클라이언트 현황(플랫폼별 수, 정지된 것). 값은 숫자만, 개인정보 없이
- [ ] 약국 공개 홈페이지 운영 배포 여부, 공개 약국 수, O4O Pharmacy 심사 결과
- [ ] 두 서비스의 MCP 도구별 실제 호출량(약국 `mcp_tool_call`, Retail `ai_connection_usage`·`audit_logs`)

### 12-3. 기획 단계에서 정할 것 (대표자·팀장 결정, 개발 착수 전)

- [ ] 공개 / 제휴 / 회원 3계층을 채택할지와 각 계층의 기능 범위
- [ ] 외부 AI가 소비자를 대신하는 문의의 인증 주체(소비자 로그인 위임 vs 플랫폼 자격 + 익명)
- [ ] 제휴 API 인증 방식과 사업자 등록·정지의 관리 주체와 빈도
- [ ] 외부 AI 채널 구분 확장 여부(현재 3분류)와 새 플랫폼 기본 도구 묶음
- [ ] 공개 API 호출자 식별(무키 공개 vs 키 발급)과 호출량
- [ ] 결과 전달 방식(polling vs 발신 웹훅)
- [ ] 외부 API 제공 관점의 개인정보 처리방침 조항
- [ ] 약국 선행 IR 결정 D1(소비자 계정), D4(처방약 문의), D11(위치·영업시간 정보)과의 순서

### 12-4. 추가 기술 조사 (다음 단계, 코드 변경 없음)

- [ ] Better Auth client_credentials 토큰 형식(JWT/불투명), audience, 범위 검증을 별도 리소스 경로에서 검증하는 방법 확인(라이브러리 `m2mAccessTokenExpiresIn` 기본 3600초)
- [ ] zod 스키마에서 OpenAPI를 생성하는 방법과 유지 비용
- [ ] 약국 MCP `tool-catalog.json`(오프라인 스냅샷)과 런타임 등록 도구가 같은지
- [ ] 두 서비스 MCP의 프로토콜 버전 협상 범위(약국 선행 IR 미확인)

### 12-5. 조사 누락 재확인 (작업지시서 항목별)

| 지시 항목 | 다룬 곳 | 남은 것 |
|---|---|---|
| A. 기존 외부 연동 문서 | 2장 | 외부 사업자 자료는 저장소에 없음(12-1) |
| B. 기존 API 구조 | 3장 | 운영 설정값(12-2) |
| C. 소비자 서비스 | 4장 | 약국 홈페이지 운영 배포(12-2) |
| D. 경영자 서비스 | 5장 | 도구별 실제 사용량(12-2) |
| E. 인증·권한 | 6장 | client_credentials 토큰 세부(12-4), 운영 응답(12-2) |
| F. 공통 기반 | 7장 | — |
| G. 두 서비스 비교 | 8장 | — |
| 산출물 1~12 | 1~12장 | — |

- 이 문서는 조사 결과입니다. **API 구현은 팀장 검토와 대표자 정책 결정 전에는 시작하지 않습니다.**
- MCP 도구는 이번 작업에서 추가하거나 변경하지 않았습니다.
