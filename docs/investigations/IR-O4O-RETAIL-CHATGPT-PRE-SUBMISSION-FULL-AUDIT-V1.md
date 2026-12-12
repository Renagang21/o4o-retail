# IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1 — ChatGPT 정식 심사 전 전수 조사

- 작성: 2026-12-12, 개발 세션. **조사·개선 설계만.** 코드·운영 자료 변경 없음, 실제 심사 신청 없음.
- 범위: MCP 도구 59개 전부, OAuth·연결, 역할별 업무 시나리오, 처음 쓰는 사람의 이용 환경, 개인정보·보안·정책, 제출 자료, PR #65·#66 과 관리자·운영자 정비(A1~A6) 영향.
- 기준(공식 문서, 2026-12-12 내려받은 판): OpenAI plugin-guidelines, plugins/deploy/app-review, plugins/deploy/submission, plugins/deploy/submission-errors. 보조로 security-privacy, build_plugins, build_mcp-server, connect-chatgpt, reference 를 참고했다.
- 방법: 코드 정적 읽기(파일:줄 근거), 기존 자동 시험, 운영 공개 주소 읽기 GET(메타데이터·방침 원문), 약국 문서(읽기만, 일반화한 교훈만 적음).
- 표기
  - **공식**: 공식 문서의 요구·반려 사유에 해당한다.
  - **내부**: 공식 요구는 아니지만 실제 사용 품질에 필요하다.
  - 확인 상태: **코드**(구현 확인) · **자동**(CI 시험으로 확인) · **운영**(실제 ChatGPT·운영에서 아직 확인하지 않음).
  - 크기: S(반나절 이하) · M(1~2일) · L(그 이상).
- 앞선 문서: [IR-V2](IR-O4O-RETAIL-CHATGPT-PLUGIN-ADOPTION-V2.md), [WO-V2](../work-orders/WO-O4O-RETAIL-CHATGPT-PLUGIN-V2.md), [운영 V2](../operations/CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2.md), [도구 목록](../reference/MCP-TOOLS.md), [도구 근거표](../reference/CHATGPT-SUBMISSION-TOOLS.md).
- 개발 계획: [WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1](../work-orders/WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1.md).

---

## 0. 결론

**최종 판정: 지금은 정식 심사를 신청할 수 없다.** 다만 구조를 바꿀 문제는 없다. 막는 것은 아래 세 가지다.

1. **코드 P0 6건**(공식 규칙 위반 가능, 모두 S~M)
   - 응답에 내부 계정 ID·이메일·연결 식별값이 나간다.
   - 도구 표시(주석)가 실제 동작과 다른 곳이 있다.
   - 구독·요금 문구가 ChatGPT 로 나간다.
   - 범용 실행기 모양의 PC 도구가 있다.
2. **대표자·운영 P0 5건**
   - 개인정보처리방침의 임시 문구와 외부 AI 전송 고지
   - 시연 영상
   - 개발자 인증
   - 심사 환경·도메인 확인·도구 스캔
   - 실제 ChatGPT 연결 시험
3. **실제 사용 전 P1**
   - 목록 도구의 개인 정보·막다른 쪽 넘김·합계 잘림
   - 심사자 로그인 화면
   - 토큰 갱신 안정성
   - 반복 질문·마무리 화면 주소
   - 금지 품목

잘 되어 있는 것

- OAuth 설정이 `mcp.json` 과 일치한다. 해당 항목: DCR, HTTPS, S256, `iss`, 보호 자원 메타데이터, 401 재인증 신호, MFA 없는 심사 계정.
- 업무 권한은 매 호출 역할 표로 다시 판정한다.
- 사업체 사이 자료 누출 경로를 찾지 못했다.
- 위험한 마무리(보내기·게시·승인·결제)는 웹에 남아 있다.
- 패키지 형식과 양성 5·음성 3 사례가 공식 규칙을 지킨다.
- 공식 양성 사례 5개는 도구 측면에서 모두 완결된다.

권장 순서는 대표자 지시대로 간다.

1. 보완 개발: [WO](../work-orders/WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1.md) R1·R2. PR 2개로 묶는다.
2. 심사 환경 재생성
3. 실제 ChatGPT 이용 시험
4. 제출 자료 완성
5. OpenAI 자동 검사
6. 최종 판정
7. 신청

---

## 1. 공식 기준 요약 (이번 조사에 쓴 것)

| 기준 | 내용 | 출처 |
| --- | --- | --- |
| 개발자 인증 | 개인 또는 사업자 인증 필수. 디렉터리의 개발자 이름은 인증한 신원에서 정해진다 | guidelines 2.1 |
| 인증 선언 | `mcp.json` `extensions["com.openai"].auth`(oauth, authorizationUrl·tokenUrl·registrationUrl, client.mode dcr) | submission |
| 도메인 확인 | `/.well-known/openai-apps-challenge` 가 토큰 글자만 돌려줄 것 | submission, submission-errors `domain_verification_required` |
| 도구 스캔 | 포털에서 OAuth 연결 후 Scan Tools. 메타데이터 스냅숏이 심사 대상이다. MCP 주소는 판 사이에 바꿀 수 없다 | submission |
| 도구 표시 | readOnly·destructive·openWorld 를 명시. 상태를 바꾸면 readOnly=false. destructive=false 는 "덧붙이기만 하고 되돌릴 수 없는 효과가 없는 쓰기"에만 | guidelines 6.3, reference |
| 도구 모양 | 모델이 부르는 작업마다 별도 도구·입력 모양. 작업 고르기 인자 + 범용 실행기 금지 | guidelines 6.2b |
| 응답 | 업무와 직접 관련된 자료만. 내부 계정 ID·추적 ID·세션 ID·불필요한 개인 식별자 제거. 사용자 식별자가 꼭 필요하면 요청할 때만 | app-review(반려 사유), guidelines 6.4 |
| 개인정보처리방침 | 수집 범주·목적·받는 자·보유·사용자 통제. 돌려주는 사용자 자료 종류를 모두 고지 | guidelines 4.1, app-review |
| 최소 권한 | 필요한 범위만 요청 | guidelines 4.4 |
| 상거래·구독 | ChatGPT 안에서 구독·요금·업그레이드 안내 금지(쓸 수 없는 이유 설명만 허용). 실물 상품만, 금지 품목(담배·니코틴·전문의약품 등) 조달 지원 금지 | guidelines 5.1·5.2 |
| 심사 자료 | 양성 사례 정확히 5개, 음성 3개, `demo_recording_url` 필수, release_notes | submission |
| 심사 계정 | MFA·메일 코드 없이 바로 로그인, 가상 자료로 모든 기능, 자격증명은 대시보드 입력란에만(ZIP 금지) | submission, guidelines 1.4 |
| 목록 정보 | displayName ≤30, shortDescription ≤30, defaultPrompt ≤3개(각 ≤128), HTTPS URL 4개(같은 발행자), 정사각 아이콘 ≥48px | submission |
| 설치 경로 | 게시 뒤 디렉터리 직접 링크 또는 이름 검색. 자동 설치·우선 노출 요청 없음 | app-review |

**공식 문서끼리 어긋나는 곳(기록)**

- `plugin-guidelines` 6.3 은 "Annotation justifications are no longer required" 라고 한다.
- `submission-errors` 는 `justification_required`("Every MCP tool annotation must include a justification")를 오류로 적는다. `app-review` 도 근거 설명을 말한다.
- 대비: 대시보드가 요구하면 [도구 근거표](../reference/CHATGPT-SUBMISSION-TOOLS.md) 의 영어 Rationale 을 붙여 넣는다. 근거표에서 사실과 다른 문구(직원 호출 완료 "adds a new record", PC 읽기 "nothing is changed")는 R1 에서 고친다.

---

## 2. 우선순위별 발견 사항

### 2-1. P0 — 정식 제출을 막음

#### 코드(개발 세션, WO R1)

| ID | 문제 | 근거 | 공식/내부 | 방향 | 크기 | 확인 방법 |
| --- | --- | --- | --- | --- | --- | --- |
| P0-1 | `workspace` 가 연결한 사용자의 **내부 사용자 ID·이메일**을 매 대화 첫 호출에 돌려준다 | `apps/api/src/mcp.ts:394` `user: actor`(`http/context.ts:16-20`) | 공식(app-review "internal account IDs", guidelines 6.4) | `user` 를 `{name}` 만 남기거나 뺀다. outputSchema 설명도 고친다 | S | MCP 시험: 결과에 시드 사용자 id·이메일 문자열이 없다 |
| P0-2 | 쓰기·목록 결과에 내부 사용자 ID 가 나간다 | `submit_improvement_request` 는 문의 행 전체(`userId`·`answeredBy`, `modules/support.ts:245-247`). `list_recruitments` 공급자 쪽은 `...r` 로 `createdBy` 가 나간다(`modules/cooperation.ts:115-119`) | 공식(같음) | 필요한 칸만 고른다. **재발 방지 시험**: 모든 도구 결과에서 시드 사용자 id·`*By`·`userId`·`email` 키를 찾는다 | S | 위 공통 시험 |
| P0-3 | 연결 식별값·기록 메타데이터가 나간다: 거래장의 `channel`(`mcp:{OAuth client id}`)·사진 `sha256`·`size`·`revision`·`duplicateOfId`, 콘텐츠의 `channel`·`publicKey` | `modules/ledger.ts:104-155`(143), `modules/content.ts:140,193`, `mcp.ts:189` | 공식(app-review "telemetry/internal identifiers") | MCP 결과에서 빼거나 사람이 읽는 값('웹'/'AI')으로 바꾼다. 사진은 개수만 둔다 | S | 거래장 3개·콘텐츠 2개 결과 키 시험 |
| P0-4 | 도구 표시가 실제와 다르다. ① `apply_recruitment`: 공급자에게 되돌릴 수 없는 알림을 보내는데 destructive=false다. ② `complete_consult_request`: 상태를 덮어쓰는데 destructive=false다. ③ **readOnly 로 알린 도구가 DB 를 UPDATE** 한다. `get_work_summary`(PC 권한 역할)와 PC 읽기 3개가 `recoverLeases`·`syncRuns` 를 부른다 | ① `modules/cooperation.ts:231`, `mcp/tools/cooperation.ts:25` ② `mcp/tools/workday.ts:139` ③ `modules/pc.ts:104-134`, `ai/tools.ts:103-110` | 공식(guidelines 6.3, app-review "annotations do not match") | ①② destructive=true 로 바꾸고 설명에 "공급자에게 알림이 갑니다"를 적는다. ③ 조회 경로에서 쓰기를 빼고, 임대 만료 처리는 PC 연결 프로그램 폴링·정기 작업으로 옮긴다. 근거표 문구도 고친다 | S~M | 주석 고정표 시험. 임대가 끝난 업무에서 읽기 도구를 부른 뒤 행이 그대로인지 확인한다 |
| P0-5 | **구독·요금 문구가 ChatGPT 로 나간다.** ① 이용 기간이 끝난 매장에서 쓰기 도구를 부르면 "'구독·결제'에서 결제수단을 등록하면… 재구독" 안내가 나간다(읽기 권한만 MCP 전용 문구로 바뀐다). ② `get_today_tasks` 알림에 `billing.price_change`·`billing.refund`(금액, "구독·결제에서 동의") 문구가 섞인다 | ① `http/context.ts:200-203`, `http/service-gate.ts:42-48`, `mcp.ts:356-360` ② `mcp/tools/workday.ts:49`, `modules/billing.ts:158-160` | 공식(guidelines 5.1) | ① MCP `scope()` 에서 `SUBSCRIPTION_REQUIRED` 를 잡아 MCP 전용 안내로 바꾼다. ② MCP 알림에서 `billing.*`·`funding.*`·`campaign.*` 를 뺀다(P1-3 과 함께) | S | 만료 매장 + 쓰기 도구, 가격 변경 알림이 있는 사업체 시험 |
| P0-6 | **PC 업무 자동화 5개를 ChatGPT 제출본에 넣을 수 없다.** ① `request_pc_task` 는 `kind`(11종) + `input: record` 범용 실행기다. `run_pc_procedure` 는 웹에서 저장한 임의 단계를 실행한다. ② 심사 계정에 PC 가 없어 모든 PC 도구가 `PC_NOT_DESIGNATED` 로 끝난다. ③ 제3자 데스크톱 프로그램 조작, 임의 https 열기, PC 앞 확인 없음. ④ 엑셀·파일 목록이 확인 없이 ChatGPT 로 간다(방침에 없음) | `mcp/tools/pc.ts:21-60`, `apps/pc-agent/agent.mjs:188-316`, `scripts/review-seed.ts`(PC 없음) | 공식(guidelines 6.2b, 1.4, 3.5, 4.1) | **ChatGPT 연결에서만 PC 5개와 `pc:use` 를 뺀다.** OAuth 클라이언트 종류에 따라 도구 묶음을 나누고, Claude·사내 연결은 그대로 둔다. `mcp.json` baseScopes 에서 `pc:use` 를 뺀다. 근거표 생성기도 같은 묶음 기준으로 만든다. PC 를 ChatGPT 에 다시 넣으려면 업무별 도구 + 심사용 가상 PC 로 재설계해야 한다(L, 보류) | M | ChatGPT 클라이언트의 `tools/list` 에 PC 도구가 없다. 다른 클라이언트에는 있다 |

> P0-6 의 나누는 기준(ChatGPT 클라이언트 판별)은 등록 정보의 콜백 주소(`chatgpt.com`)로 정한다. 업무 모듈 안에 회사 이름 분기를 두지 않는다는 구조 규칙에 맞게, 판별은 MCP 통로(`mcp.ts`) 한 곳의 **연결 종류 설정**으로 둔다.

#### 대표자·운영(코드 밖)

| ID | 할 일 | 근거 | 담당 | 확인 방법 |
| --- | --- | --- | --- | --- |
| P0-7 | **개인정보처리방침 제2판 게시**. 운영 제1판에 임시 문구 3곳이 공개되어 있다: 제6조 수탁업체, 제9조 국외 이전, 제15조 보호책임자. ChatGPT(OpenAI, 국외)로 가는 자료 고지도 없다. 제2판 수정안(`docs/legal-review/REVIEW-PRIVACY-POLICY-V1.md:324-340, 437-442`)에 이번에 찾은 항목을 더해야 한다: 배송지·전화, 거래 상대 사업자등록번호, 자유 글(가입 답변·결정 메모), 알림, MCP 쓰기 감사 730일 | 운영 `/api/public/policies/privacy`(2026-12-12 받음) | 공식(guidelines 4.1, app-review "data types not disclosed") | 대표자(값 채우기)·전문가 검토·운영자 화면 게시. 문안 보강은 개발 세션(R1 문서) | 공개 API 본문에 `[게시 전` 0건, 1-1 표 항목마다 방침 문장 대응 |
| P0-8 | `review.demo_recording_url` 시연 영상 | `integrations/chatgpt-plugin/plugin.json` review 블록에 없음 | 공식(submission "required for MCP review") | 대표자가 녹화(R1·R2 배포 뒤 심사 계정으로) → 개발 세션이 반영 | 시크릿 창 재생, 제출용 엄격 검사(R1) |
| P0-9 | OpenAI **개발자 인증**(가능하면 사업자 인증) | 운영 V2 D1~D3 미확인 | 공식(guidelines 2.1) | 대표자 | 대시보드 인증 완료 |
| P0-10 | 심사 환경 생성 → 도메인 확인 값 → 포털 연결·도구 스캔 | 심사 환경 apply 는 404(#65 로 수정)와 429(#66 으로 수정)로 실패했고 부분 자료가 남아 있다. `OPENAI_APPS_CHALLENGE` 미설정으로 운영 404(2026-12-12 확인) | 공식(submission) | 병합·배포 세션(#66 배포 → 정리 미리보기 → 대표자 승인 → 정리 → apply), 대표자(값 받기·Verify·스캔) | `review-seed --check`, `curl` 본문 일치, 포털 Issues 0 |
| P0-11 | 실제 ChatGPT 연결 시험 T1~T13 과 사례 8개 리허설 | 운영 V2 1장, CHECK 4-2 | 공식(사례가 실제로 통과해야 함) | 대표자 + 개발 세션 | 결과를 CHECK 4-2 에 기록 |

### 2-2. P1 — 실제 사용 전에 고칠 것 (제출 전에 함께 끝낸다)

| ID | 문제 | 근거 | 공식/내부 | 방향 | 크기 |
| --- | --- | --- | --- | --- | --- |
| P1-1 | 목록 행마다 매장 배송지(상호·주소·전화)·송장·시각 8종을 준다 | `list_orders`·`list_supplier_orders`(`modules/ordering.ts:459-506, 571-594`) | 공식 관련(6.4 "only directly relevant") | 목록은 id·상태·상대 이름·합계·품목 수·날짜만 준다. 상세는 get 도구로 본다 | S |
| P1-2 | `get_today_tasks` 알림 원문에 사람 이름·내부 id·MCP 밖 업무가 섞인다 | `notify.ts:44-66`, `modules/support.ts:410`, `modules/cooperation.ts:1190,1441` | 공식 관련(6.4) | `{kind, message, date, unread}` 만 남기고, MCP 대상 kind 만 허용 목록에 둔다. 사람 이름이 든 kind 는 일반 문구로 바꾼다 | S |
| P1-3 | 합계가 잘린다. `get_trade_stats` 는 500건만 합산한다(웹 /stats 도 같다). `get_work_summary` 발주 개수는 최근 50건만 센다 | `modules/ledger.ts:329, 515-569`, `ai/tools.ts:71-76` | 내부(정확성, guidelines 1.2a) | SQL 집계로 바꾼다 | M |
| P1-4 | 쪽 넘김이 없는데 "다음 쪽을 요청" 이라고 안내한다(막다른 길). `search_supply_offers`(50), `list_listings`(3000, 검색 없음), `list_supplier_orders`(50, hasMore 없음) | `ai/tools.ts:194-220`, `mcp/tools/catalog.ts:20-30`, `mcp.ts:249-263` | 내부 | offset·`q`·`barcode` 를 추가한다. list_listings 기본 200. 쪽 넘김 문구는 도구별로 둔다 | M |
| P1-5 | 덮어쓰기 동시성 확인이 선택 사항이다: `update_order_draft.expectedUpdatedAt`(비교가 트랜잭션 밖), `save_site_draft.expectedVersion` | `mcp/tools/workday.ts:57-79`, `modules/ordering.ts:255-280`, `modules/site.ts:61` | 내부 | 필수로 바꾸고 잠금 안에서 비교한다 | S~M |
| P1-6 | `submit_supplier_products` 가 재고 칸을 비운 줄의 기존 재고를 null 로 덮는다(숨은 덮어쓰기, 웹도 같다) | `modules/product-data.ts:451` | 공식 관련(1.2d 숨은 부수효과) | 비우면 그대로 둔다 | S |
| P1-7 | `decide_recruitment_application` 확인 카드에 매장 이름이 없다(모집 제목만). 다시 보내면 대기 건이 또 생긴다. 이미 결정된 신청도 요청이 생긴다 | `ai/pending.ts:36-67`, `AiConnections.tsx:260` | 내부(사람 확인 안전장치) | 매장 이름을 넣는다. 같은 결정 대기 건을 재사용한다. 상태를 미리 확인한다 | S |
| P1-8 | `list_coop_notices` 선언(`{items}`)과 실제(`{members, notices}`)가 다르다. `add_listing`·`save_product_guide` 도 선언과 실제가 다르다 | `ai/tools.ts:285-295`, `modules/support.ts:185`, `mcp/tools/catalog.ts:60` | 공식 관련(6.1·1.2d) | 선언을 실제에 맞춘다. "목록 선언 도구는 배열" 시험을 둔다 | S |
| P1-9 | 업무 안내 주제가 맞지 않는다. `cooperation` 이 펀딩·캠페인(입금 계좌 안내 포함)이다. 협업체 운영·콘텐츠·홈페이지·처음 할 일 주제가 없다. 공지 확인 문구가 낡았다 | `ai/knowledge.ts:8-117` | 내부(금융 오해 위험) | 주제를 다시 짠다 | S |
| P1-10 | 쓰기 결과에 **어느 사업체에 썼는지**가 없다 | `mcp.ts:433-440` | 공식 관련(3.3b) | 공통 등록에서 `org:{name,kind}` 를 붙인다 | S |
| P1-11 | 반복 질문: SKILL 이 "사업체가 둘 이상이면 매번 묻는다"로 되어 있다 | `skills/o4o-retail-start/SKILL.md:12`, `mcp.ts:36` | 내부 | "업무에 맞는 종류가 하나면 묻지 않음, 대화 안에서 고른 사업체는 다시 묻지 않음"으로 바꾼다. workspace 에 종류별 기본 사업체를 둔다 | S |
| P1-12 | `onboardingSkill` 미지정. 사업체 0개인 회원에게 workspace 가 빈 목록만 준다. `get_work_guide` 는 orgId 필수다 | `plugin.json`, `mcp.ts:380-397` | 내부(공식 선택 항목) | onboardingSkill 을 지정하고 첫 사용 절을 둔다. 0개일 때 사업 참여 신청 주소 안내 | S |
| P1-13 | 마무리 웹 주소(screenUrl)가 없다: 발주 초안, 콘텐츠·홈페이지·거래장 초안, 받은 발주, 모집 결정 대기. 직원 호출 링크는 QR 화면으로 잘못 간다 | `mcp/tools/catalog.ts:84`, `content.ts:87,120`, `ledger.ts:30`, `ai/pending.ts:65`, `modules/workspace.ts:114` | 내부 | update_order_draft 와 같은 방식으로 주소를 넣는다. 직원 호출은 `channel-calls` 로 보낸다 | S |
| P1-14 | 연결 안내 문구가 실제와 다르다. 웹·공개 화면은 "범위를 고른다"고 하지만 실제는 전체 허용/거부다. 안내가 개발자 모드 기준이다. 협업체 화면에 AI 연결 안내가 없다 | `AiConnections.tsx:80-81`, `chatgpt-guide.ts:17,37`, `PublicSite.tsx:417,421`, `OrgWorkspace.tsx:203-207` | 내부 | 문구를 실제에 맞춘다. 게시 뒤 안내(디렉터리 찾기)를 기본으로 하고 개발자 모드는 접는다 | S |
| P1-15 | **심사자 로그인 화면**: 운영은 Google 이 켜져 있어 이메일 칸이 "이메일로 로그인 ▼" 뒤에 접혀 있고 한국어만 있다. 심사자가 Google 로 빈 계정을 만들 수 있다 | `apps/web/src/pages/AuthPage.tsx:37,88-95`, `deploy.yml:99-101` | 공식 관련(app-review "unable to connect using test credentials", 1.4) | OAuth 연결 요청 중에는 이메일 칸을 펼친다. 영어 보조 표기를 둔다. Review details 에 영어 로그인 안내 | S |
| P1-16 | 갱신 토큰 회전 재사용 허용이 0 이다. 동시·재시도 갱신 한 번에 연결 전체가 끊긴다(약국 교훈) | better-auth oauth-provider 기본값, `auth.ts:187-195` | 내부 | `refreshTokenReuseInterval` 30~60초 | S |
| P1-17 | better-auth 자체 제한이 운영에서 `/oauth2/token` 을 **IP당 분당 20회**로 묶는다. ChatGPT 는 적은 수의 OpenAI 서버 IP 로 토큰을 갱신하므로, 공개 뒤 대량 끊김 위험이 있다 | 라이브러리 기본(운영 켜짐), `auth.ts` 설정 없음 | 내부 | oauth-provider 토큰 한도를 올리거나 끄고, 우리 DB 공용 제한에 클라이언트 기준 규칙을 둔다. #66 이 끈 것은 `RATE_LIMITS=off` 앱(심사 환경 만들기)뿐이며 운영 서비스는 그대로다 | S~M |
| P1-18 | **금지 품목**(담배·니코틴·전문의약품 등)을 외부 AI 경로에서 거르지 않는다. 생활잡화점 등은 담배·전자담배를 다룰 수 있다 | `grep 담배\|tobacco\|nicotine` 0건 | 공식(guidelines 5.2) | 공통 상품 분류에 '외부 AI 제한' 설정을 둔다. 검색·공급 상품·발주 초안·취급상품 추가 MCP 경로에서 제외·거부한다(업종 이름 분기 없이 설정으로) | M |
| P1-19 | 심사 자료로 일부 도구가 빈 결과·오류만 낸다: 홈페이지(SITE_NOT_SET), 공급자 콘텐츠(초안뿐), 모집 신청(이미 마감), 거래장 통계(확정 0건). 사례를 돌리면 자료가 바뀐다(drift) | `scripts/review-seed.ts:289-421` | 공식 관련(1.4 "fully featured demo account") | seed 에 홈페이지 주소·공유 콘텐츠·열린 모집·확정 거래장을 더한다. **되돌리기 모드**(초안 수량 원복·추가 초안 삭제·직원 호출 다시 열기) | M |
| P1-20 | 취급상품 **일괄 추가**가 없다. 엑셀 200행이면 200번 호출해야 한다(웹은 일괄) | `mcp/tools/catalog.ts:52-62`, `modules/product-data.ts:126` | 내부 | `add_listings`(최대 200, requestId, 줄별 결과). 웹과 같은 업무 함수를 쓴다 | M |
| P1-21 | `review.commerce=false` 는 맞지만 설명을 보강해야 한다 | `plugin.json:85-86` | 공식 관련(5.2 판단) | "등록 사업자 사이 B2B 발주 초안, 결제·소비자 판매 없음, 제한 품목은 AI 도구에서 제외"(P1-18 뒤) | S |

### 2-3. P2 — 제출 뒤 개선(묶어서 다음 단계)

- 출력 정리
  - 입력에 쓰지 않는 상대 ID(`storeOrgId`·`cooperativeOrgId`·`proposalId`·`batchId`)를 줄인다.
  - 시각은 날짜로 줄인다.
  - 알림 `seenAt`·`targetType/targetId` 를 뺀다.
  - 오류 `details` 를 점검한다.
- 목록 상한 표시: `list_supplier_contents`·`list_cooperative_notices`·`list_trade_documents`·`list_contents`·`list_coop_members`(상한 없음)·`get_coop_order_summary`·제안 목록. `list_improvement_requests` 는 거른 뒤 hasMore 가 틀린다. `list_supplier_offers` 는 2000건을 먼저 자른 뒤 검색한다.
- 오류 nextAction
  - ALREADY_LISTED·RECRUITMENT_CLOSED 에 기본 409 문구가 나간다.
  - `save_content_draft` 에서 expectedVersion 이 빠졌을 때의 안내가 원인과 다르다.
  - 직원(staff) 403 에 "경영자·관리자에게 요청" 안내가 없다.
- 재전송 감사 중복: 업무 함수가 재전송을 처리하는 도구는 `mcp.write` 감사가 재전송마다 또 남는다. 감사 경로 표기(channel)를 일관되게 한다.
- `update_supplier_offers` 감사에 바뀐 값·이전 값을 남긴다. 큰 변경(10줄 이상·30% 이상)은 확인 대기 검토.
- 감사 범위: 권한 거부·쓰기 실패도 남긴다. 감사 보관 730일을 방침에 적는다.
- `requestId` 재전송 결과(`import_requests`)에 만료·정리가 없다. 주석의 "24시간"과 다르다.
- 이용약관 외부 AI 책임 문장 3개를 보강한다(전문가 검토).
- 공개 법적 화면(`/privacy`·`/terms`·`/support`)이 JS 없이는 빈 화면이다. 서버 렌더 또는 `<noscript>` 본문.
- 처음 연결 범위: `pc:use` 는 P0-6 으로 빠진다. `ledger:write` 를 추가 동의로 돌릴지는 실제 ChatGPT 의 재동의 동작(T2)을 본 뒤 정한다.
- OAuth
  - 연결 요청 값 10분 제한 안내
  - 연결 등록 300/시간/IP 를 공개 전에 조정
  - 콜백 허용 목록을 켤 때의 정확한 목록(ChatGPT 고정 콜백·콜백 ID 형·Claude)
  - 이메일 인증 강제를 켜기 전 연결 이어 주기
- 업무 확장(확인 대기 방식, 정책 결정 필요)
  - 발주 보내기 요청
  - 공급자 접수·거절·출고 요청
  - 협업체 공지 초안·참여 승인·제안 결정 요청
  - 공급 제안 초안
  - 공급자 콘텐츠 가져오기
  - 콘텐츠 이미지 올리기
  - 모집 신청 철회
  - 취급 중단
  - 영상 링크
  - 다국어 안내 현황
  - 재고 조회
  - 확인 대기 목록 `list_pending_confirmations`
- 첫 사용
  - 웹 '처음 해 둘 일'에 'ChatGPT 연결(선택)' 단계
  - 접기 상태를 서버에 저장(지금은 브라우저 localStorage)
  - '연결된 AI' 에 마지막 사용 시각
- 제출용 엄격 검사(`build-chatgpt-plugin-zip.mjs --submit`): 영상 주소 필수, 번역 길이, defaultPrompt `@`, 방침 임시 문구.

### 2-4. P3 — 하지 않거나 작은 정리

- 하지 않음
  - 구독·결제·펀딩·캠페인·거래장 확정·사업체 신청을 MCP 로 열지 않는다(정책·5.1).
  - 실시간 직원 호출 알림을 두지 않는다.
  - 위젯을 만들지 않는다.
- 작은 정리
  - `release_notes` 를 첫 공개용 문장으로 바꾼다.
  - keywords·작은 composerIcon 을 둔다.
  - longDescription 의 절대 표현("never")을 완화하고 사용 조건(기존 계정·이용 기간) 한 문장을 넣는다.
  - category 를 대시보드 목록과 대조한다.
  - 도메인 확인 응답에 `Cache-Control: no-store` 를 붙인다.
  - ChatGPT 쪽에서 지운 연결의 O4O 동의 정리 안내.
  - 심사 매장 구독 180일 만료 전 경보.
  - CIMD 지원 검토.

---

## 3. MCP 도구 59개 대조표

판정은 **유지 / 수정 / 제외(ChatGPT 제출본) / 추가 / 통합 / 보류** 중 하나다. 수정 항목은 2장 ID 로 연결한다.

- 모든 도구에 해당하는 공통 사항
  - 매 호출 `orgId` 를 받는다.
  - 동의 범위(토큰 ∩ 현재 동의)를 확인한다.
  - `resolveOrgScope`(구성원·사업체 상태·종류·역할·구독)를 거친다.
  - 쓰기가 성공하면 `mcp.write` 감사를 남긴다.
  - openWorld 는 모두 false다(같은 서비스 안).
- sandbox(심사 격리)
  - 다른 사업체 자료를 읽는 모든 경로가 같은 쪽 조건을 쓴다.
  - 누출 경로는 찾지 못했다.
- 주석 표기: R=readOnly, D=destructive.

### 3-1. 공통(14)

| 도구 | 실제 업무 | 주석 | 판정 | 연결 ID · 메모 |
| --- | --- | --- | --- | --- |
| workspace | 소속 사업체·역할·쓸 수 있는 도구·화면 주소 | R | **수정** | P0-1(이메일·userId), P1-11(종류별 기본), P1-12(0개 안내) |
| get_today_tasks | 역할별 처리할 일 수·최근 알림 10 | R | **수정** | P0-5②, P1-2, P1-13(직원 호출 링크) |
| get_work_summary | 역할별 운영 요약 | R(실제 쓰기) | **수정** | P0-4③, P1-3(50건) |
| get_work_guide | 정적 업무 안내 | R | **수정** | P1-9, P1-12(orgId 없이) |
| get_org_profile | 내 사업체 연락처·영업시간 | R | 유지 | 사업자번호·대표자 이름은 이미 뺐다 |
| search_products | 공통 상품 검색(50, offset) | R | 유지 | P1-18(금지 품목) 적용 대상 |
| request_products | 없는 상품을 미검수로 등록 | 쓰기·D false | 유지 | 바코드·이름으로 중복 방지 |
| submit_product_info | 상품 AI 자료 검토 요청 | 쓰기·D false | 유지 | P2: 공급자 근거 설명 문구 |
| list_contents | 콘텐츠 목록 | R | **수정** | P0-3(channel), P2 상한 |
| get_content | 콘텐츠 하나 | R | **수정** | P0-3(channel·publicKey) |
| save_content_draft | 비공개 초안 저장·고침 | 쓰기·D true | 유지 | P1-13(주소), P2 오류 안내 |
| list_recruitments | 모집·내 신청 / 내 모집 | R | **수정** | P0-2(createdBy) |
| list_improvement_requests | 내 문의 | R | 유지 | P2 hasMore |
| submit_improvement_request | 문의 남기기 | 쓰기·D false | **수정** | P0-2(userId·answeredBy) |

### 3-2. 매장(26)

| 도구 | 실제 업무 | 주석 | 판정 | 연결 ID · 메모 |
| --- | --- | --- | --- | --- |
| add_listing | 취급상품 1개 추가 | 쓰기·D false | 유지 | P1-8(선언 불일치), P1-18, 추가 도구 `add_listings`(P1-20) |
| apply_recruitment | 모집 신청 + 공급자 알림 | 쓰기·D false→**true** | **수정** | P0-4① |
| complete_consult_request | 직원 호출 완료(상태 변경) | 쓰기·D false→**true** | **수정** | P0-4② |
| create_order_draft | 발주 초안 | 쓰기·D false | **수정** | P1-13(주소), P1-18 |
| get_order | 발주 상세 | R | 유지 | 배송지는 상세에서만(방침 고지 P0-7) |
| get_order_analysis | 기간 발주 합계 | R | 유지 | — |
| get_product_guide | 언어별 안내 | R | 유지 | P2: productId 설명 |
| get_site_kit | 홈페이지 작성 자료 | R | 유지 | P1-19(심사 자료), P2 큰 초안 |
| get_store_sales | 판매 요약·발주 추천 | R | 유지 | — |
| get_trade_document | 거래장 1건 | R | **수정** | P0-3 |
| get_trade_stats | 거래처·월별 순매입 | R | **수정** | P1-3(500건 잘림) |
| list_consult_requests | 직원 호출 목록 | R | 유지 | 손님 정보 없음 |
| list_cooperative_notices | 가입 협업체 공지 | R | 유지 | P2 상한 |
| list_listings | 취급상품 전체(3000) | R | **수정** | P1-4(검색·쪽) |
| list_my_cooperatives | 가입 협업체·조건 | R | 유지 | — |
| list_orders | 발주 목록 | R | **수정** | P1-1 |
| list_store_channels | QR·매장 화면 | R | 유지 | P2 QR 상한 |
| list_supplier_contents | 공유 콘텐츠 | R | 유지 | P1-19(심사 자료) |
| list_trade_documents | 거래장 목록 | R | **수정** | P0-3 |
| match_products | 바코드·이름 대조(200행) | R | 유지 | — |
| prepare_trade_document | 거래장 초안 만들기·고치기 | 쓰기·D true | **수정** | P0-3(결과 칸), P1-13(주소) |
| save_product_guide | 언어 안내 저장(빈 글이면 삭제) | 쓰기·D true | 유지 | P1-8(선언), P2 동시성 |
| save_site_draft | 홈페이지 초안 덮어쓰기 | 쓰기·D true | **수정** | P1-5, P1-13 |
| search_supply_offers | 공급 상품 검색(50) | R | **수정** | P1-4, P1-18 |
| update_listing_price | 판매가 변경 | 쓰기·D true | 유지 | — |
| update_order_draft | 초안 품목 교체 | 쓰기·D true | **수정** | P1-5 |

### 3-3. 공급자(10)

| 도구 | 실제 업무 | 주석 | 판정 | 연결 ID · 메모 |
| --- | --- | --- | --- | --- |
| list_supplier_orders | 받은 발주 목록 + 요약 | R | **수정** | P1-1, P1-4, P1-13 |
| get_supplier_order | 받은 발주 하나 | R | 유지 | 배송지는 업무상 필요(방침 고지) |
| get_supplier_order_analysis | 기간 합계 | R | 유지 | — |
| list_supplier_offers | 내 공급 상품 | R | 유지 | P2(2000건 먼저 자름) |
| update_supplier_offers | 공급가·재고 일괄 변경(50줄) | 쓰기·D true | 유지 | P2 감사 전후 값 |
| check_supplier_products | 일괄 등록 미리보기 | R | **수정** | P1-6(재고 지움 경고) |
| submit_supplier_products | 일괄 등록 | 쓰기·D true | **수정** | P1-6, P1-18 |
| list_recruitment_applications | 내 모집 신청 | R | 유지 | P2 상대 ID |
| decide_recruitment_application | 승인·반려 확인 대기 만들기 | 쓰기·D true | **수정** | P1-7, P1-13 |
| list_my_supply_proposals | 보낸 공급 제안 | R | 유지 | — |

### 3-4. 협업체(4)

| 도구 | 실제 업무 | 주석 | 판정 | 연결 ID · 메모 |
| --- | --- | --- | --- | --- |
| get_coop_order_summary | 조합 조건 발주 합계 | R | 유지 | 회원 매장별 매입액은 방침 고지(P0-7) |
| list_coop_members | 참여 신청·회원 | R | 유지 | P2 상한, 가입 답변은 방침 고지 |
| list_coop_notices | 이 협업체 공지 + 회원 수 | R | **수정** | P1-8 |
| list_coop_supply_proposals | 받은 공급 제안 | R | 유지 | — |

### 3-5. PC 업무 자동화(5)

| 도구 | 실제 업무 | 주석 | 판정 | 메모 |
| --- | --- | --- | --- | --- |
| get_pc_connection | 지정 PC 상태·별칭·절차 | R(실제 쓰기) | **제외(ChatGPT)** · Claude 유지 | P0-4③(공통 수정), P0-6 |
| request_pc_task | 지정 PC 에 업무 요청 | 쓰기·D true·openWorld true | **제외(ChatGPT)** · 재설계 보류 | 6.2b 범용 실행기 |
| get_pc_task | 업무 결과 | R(실제 쓰기) | **제외(ChatGPT)** | 목록 도구 없음(막다른 길) |
| run_pc_procedure | 저장 절차 실행 | 쓰기·D true·openWorld true | **제외(ChatGPT)** · 재설계 보류 | 심사 밖 단계 실행 |
| get_pc_run | 절차 실행 결과 | R(실제 쓰기) | **제외(ChatGPT)** | 같음 |

### 3-6. 집계와 추가 도구

- 59개 집계: **유지 29 · 수정 25 · 제외(ChatGPT 제출본) 5** · 통합 0.
- 추가(제출 전): `add_listings`(P1-20).
- 추가(제출 뒤 후보, 2-3 업무 확장)
  - `list_pending_confirmations`
  - 확인 대기 방식 요청 도구들
  - `import_supplier_content`
  - `cancel_recruitment_application`
- ChatGPT 제출본 도구 수: 59 − 5 + 1 = **55개**(R1·R2 뒤). Claude·사내 연결은 60개.

---

## 4. OAuth·연결 검증표

| 항목 | 현재 | 확인 상태 | 판정 |
| --- | --- | --- | --- |
| 보호 자원 메타데이터 | `/.well-known/oauth-protected-resource(/mcp)`. resource `…/mcp`, 범위 7개 + `offline_access` | 자동 + 운영 200 | 적합 |
| 인가 서버 메타데이터 | issuer `…/api/auth`, 경로 삽입형·루트형·OIDC. S256·`iss`·DCR·`none` | 자동 | 적합 |
| `mcp.json` ↔ 서버 | authorizationUrl·tokenUrl·registrationUrl 이 실제 값과 같다. 모두 HTTPS, 자격증명 없음 | 자동(형식) + 운영 200 | 적합. P0-6 뒤 baseScopes 에서 `pc:use` 를 뺀다 |
| 호스트 | `/mcp`·`/.well-known`·`/api/auth/oauth2` 는 대표 주소에서만. admin·업무 공간 호스트는 404 | 자동 | 적합(`www.` 를 쓰지 않음) |
| 첫 연결·로그인 | 이메일·Google·카카오. MFA 없음. 이메일 인증 강제 꺼짐 | 코드 | **P1-15** 이메일 칸 접힘 |
| 동의 화면 | 연결 계정·콜백 도메인·범위 설명·허용/거부·다른 계정 | 자동(e2e) | 적합. 안내 문구 P1-14 |
| 연결 중 새 가입 | 가입 → 세션 → 동의 화면으로 이어짐. 약관·만 14세 관문은 동의 화면 앞 | 코드(이메일 가입 경로 시험 없음) | R2 에서 시험 추가. 10분 제한은 P2 |
| 계정 바꾸기 | 동의 화면 '다른 계정으로 로그인' | 자동 | 적합 |
| 갱신 | 접근 1시간, 갱신 30일 회전, `offline_access` 필요 | 자동. 1시간 뒤 실제 갱신은 **운영 T7** | **P1-16**, **P1-17** |
| 해제(O4O) | 토큰·동의 삭제, 다음 호출 즉시 401 | 자동 | 적합 |
| 해제(ChatGPT 쪽)·재연결 | 새 DCR 클라이언트. O4O 동의가 남는다 | 운영 | P3 |
| 사업체 전환 | `workspace` + `orgId`, 매 호출 재판정 | 자동 | 적합. 반복 질문 P1-11 |
| 권한 회수 | 역할·소속·정지·탈퇴·동의 축소가 즉시 반영된다 | 자동 | 적합 |
| 도메인 확인 | 경로 구현, 값 없음 → 운영 404 | 자동 / **운영 미설정** | P0-10 |
| 자동 검사(scan) | tools/list 도 OAuth 필요 → 포털에서 연결 후 스캔. CORS·구독·격리가 tools/list 를 막지 않는다 | 자동 | 적합. 스캔 계정은 지우지 않는다 |
| 동시성·요청 제한 | 요청마다 새 서버. 인증된 요청은 사용자·연결별 DB 계수(IP 한도 없음). 미인증은 IP당 600/분, 등록 300/시간 | 자동 | better-auth 토큰 한도 P1-17, 등록 한도 P2 |
| 범위 고정(약국 교훈) | ChatGPT 는 첫 범위를 고정하고 step-up 을 하지 않는다는 보고가 있다. 우리는 baseScopes 로 전부 요청한다 | **운영 T2** | 토큰 scope 실제 확인 |
| 심사 계정 | 이메일·16자 이상 비밀번호, 이메일 인증 완료, 약관·나이 동의, 구독 180일, sandbox | 자동 / **운영 생성 대기** | P0-10 |

**약국 OAuth 교훈 재발 가능성(일반화한 것만)**

| 교훈 | Retail | 조치 |
| --- | --- | --- |
| 첫 범위 고정·step-up 없음 | 부분 가능 | T2 확인. ZIP 에 `mcp.json` 포함은 확인됨 |
| `offline_access` 없으면 1시간마다 재로그인 | 낮음(baseScopes 포함) | T7 |
| 회전된 갱신 토큰 재사용 → 계열 폐기 | **가능** | P1-16 |
| 도메인 값 캐시 | 낮음 | P3 no-store |
| 배포 ≠ ChatGPT 반영(옛 도구 정의) | 가능(절차 문제) | 입력 오류 안내 있음. 스캔 다시 하기 절차 유지 |
| 개발용·공개용 항목 혼재 | 가능 | 대표자: 항목 하나만 유지 |
| 역할별 계정의 업무 실패 원인 불명 | 가능 | 역할별 실제 시험(T 시험) |

**코드로 확인한 것과 실제 ChatGPT 에서 확인할 것을 나누면**

- 코드·자동 시험으로 확인한 것: 메타데이터·DCR·동의·토큰 발급·갱신·해제·권한 재판정.
- 실제 ChatGPT 에서 확인할 것: 요청 범위, 1시간 뒤 갱신, 휴대폰 로그인, 스캔 통과, 사례 실제 통과. **아직 한 건도 확인하지 않았다.**

---

## 5. 역할별 시나리오와 빈 곳

표기: ● ChatGPT 에서 끝남, ◐ 초안·요청까지(마무리는 웹, 설계 의도), ○ ChatGPT 불가.

| 역할 | 주요 시나리오 | 완결 | 빈 곳 → 조치 |
| --- | --- | --- | --- |
| 매장 경영자 | 하루 시작·상품 대조·가격·발주 초안·발주 조회·판매 요약·거래장·다국어 안내·직원 호출·공지·모집 신청 | ● 대부분, ◐ 발주·거래장·콘텐츠·홈페이지 | 일괄 추가(P1-20), 취급상품 검색(P1-4), 마무리 주소(P1-13), 반복 질문(P1-11), 직원 호출 링크(P1-13) |
| 매장 직원 | 할 일·종이 전표 → 발주 초안·직원 호출 처리·안내 보기 | ● / ◐ | 초안 결과에 "경영자에게 보내기 요청" 역할별 안내 없음(P2). 거래장·판매는 권한상 불가(정상) |
| 공급자 | 할 일·상품 일괄 등록·공급가/재고·받은 발주 조회·모집 결정·제안 상태 | ● / ◐ | 재고 지움(P1-6), 결정 카드(P1-7), 받은 발주 접수·출고는 웹(정책, P2 확인 대기 검토), 주소(P1-13) |
| 협업체 운영자 | 할 일·회원·공지 보기·공급 제안·조합 발주 합계 | ● 읽기 / ○ 결정·공지 작성 | 안내 주제(P1-9), 화면 AI 연결 안내(P1-14), 공지 초안·결정 요청(P2) |
| 일반 회원(사업체 없음) | 연결 확인·서비스 안내·사업 참여 | ◐ / ○ | 빈 목록·안내 없음(P1-12). 사업 참여는 웹 주소 안내로 충분 |
| PC 사용자 | PC 상태·엑셀 읽기·절차 실행 | ChatGPT 제출본에서 **제외**(P0-6) | Claude·사내 연결은 유지. 웹 안내·설치 단순화는 P2 |

- 공식 양성 사례 5개(경영자 하루 시작·발주 비교·초안 수정·협업체 집계·공급자 분석)는 코드상 모두 완결된다. 음성 3개(다른 협업체 회원, 결제, 발주 보내기)도 도구 구조상 거절된다.
- 남은 위험은 자료 상태 변화(P1-19)와 실제 ChatGPT 의 모델 행동(T 시험)이다.
- 병원·약국 기능은 검토하지 않았고 제안하지 않는다.

---

## 6. 처음 쓰는 사람의 이용 환경

### 6-1. 공식으로 되는 것과 안 되는 것

- 공식 경로
  - 게시 뒤 ChatGPT 디렉터리 **직접 링크** 또는 **이름 검색** → 연결(OAuth) → 설정 때 `onboardingSkill` 실행 → `defaultPrompt` 추천 질문.
  - 대화에서 `@` 로 고른다.
- 공식 문서에 없는 것(하지 않는다)
  - O4O 웹에서 ChatGPT 로 자동 설치·자동 연결
  - 질문을 미리 채운 딥링크
  - 우선 노출 요청
  - 다른 플러그인보다 먼저 쓰게 하는 지시
- 개발자 모드 "사용자 지정 MCP 서버 추가"는 시험용이다. 게시 뒤 일반 안내로 쓰지 않는다.

### 6-2. 단계별 개선안 (R2)

| 단계 | 지금 | 개선 |
| --- | --- | --- |
| 1 방문 | 공개 `/ai` 문구가 옛 내용(범위 고르기·도구 목록). 비로그인 버튼이 `/signup` 이고 돌아올 곳이 없다 | 문구를 고친다. `/signup?next=/my/ai`. 게시 뒤 "ChatGPT 에서 O4O Retail 열기"(디렉터리 링크) |
| 2 연결 안내 | My Home 'AI 연결' 이 개발자 모드 기준이다 | 게시 뒤 방식을 기본으로 하고 개발자 모드는 접는다. 역할별 첫 질문 3개씩 |
| 3 로그인·동의 | 이메일 칸이 접혀 있다. 연결 중 가입 경로 시험이 없다 | P1-15. 가입 → 동의 복귀 e2e. 동의 화면에 "사업체가 없으면 연결 뒤 사업 참여 신청" 한 줄 |
| 4 연결 확인 | 사업체 0개면 빈 결과. 웹에 마지막 사용 시각이 없다 | P1-12. 마지막 사용 시각은 P2 |
| 5 첫 업무 | onboardingSkill 미지정. defaultPrompt 3개가 모두 매장용이다 | onboardingSkill + SKILL '첫 사용' 절(workspace → 역할별 할 수 있는 일 → get_today_tasks). defaultPrompt 는 역할 공통 2개 + 발주 초안 1개 |
| 6 PC(선택) | Node.js·PowerShell 설치 | ChatGPT 제출본에서 뺀다. 웹 안내는 유지하고, 설치 단순화는 P2 |
| 7 매일 사용 | 마무리 주소가 빠진 곳이 있다 | P1-13 |
| 안내 반복 방지 | 웹 '처음 해 둘 일' 접기가 브라우저 localStorage 에만 저장된다. ChatGPT 연결 단계가 없다 | 서버 저장 + 'AI 연결(선택)' 단계(P2). onboardingSkill 은 설치 때 한 번만 실행되므로 반복되지 않는다 |

---

## 7. 개인정보·보안·정책 검토표

| 자료 | 돌려주는 도구 | 방침 제1판 | 판정 |
| --- | --- | --- | --- |
| 회원 이메일·내부 사용자 ID | workspace, 문의·모집 결과 | 수집만 고지 | **뺀다**(P0-1·2) |
| 연결 식별값·해시·리비전 | 거래장·콘텐츠 | 없음 | **뺀다**(P0-3) |
| 매장 배송지·전화 | 발주 목록·상세, 받은 발주 | 수집만 고지 | 목록에서 뺀다(P1-1). 상세는 유지 + 외부 AI 전달 고지(P0-7) |
| 공급자 연락처 | 보낸 발주 상세 | 수집만 | 유지 + 고지 |
| 거래 상대 사업자등록번호 | 거래장 | 수집만 | 유지 + 고지(P0-7). 가림은 P2 검토 |
| 알림 속 사람 이름·내부 id | get_today_tasks | 없음 | 줄인다(P1-2) |
| 구독·요금 문구 | get_today_tasks, 만료 쓰기 | — | **뺀다**(P0-5) |
| 자유 글(가입 답변·결정 메모·문의) | 협업체·모집·제안·문의 도구 | 업무자료로 수집 | 유지 + 고지 |
| 회원 매장별 매입 금액 | get_coop_order_summary | 업무자료 | 유지 + 고지 |
| PC 파일 이름·엑셀 내용 | PC 도구 | 없음 | ChatGPT 제출본 제외(P0-6). Claude 연결용으로는 방침 고지 |
| 손님 정보 | 직원 호출 | 해당 없음 | 손님 개인정보 없음(적합) |

| 정책·보안 항목 | 현재 | 판정 |
| --- | --- | --- |
| 위험한 마무리(보내기·게시·승인·결제·해지) | 웹에서만. 모집 결정은 웹 확인 대기 | 적합 |
| 되돌리기 어려운 쓰기의 확인 | destructive=true 로 ChatGPT 확인에 맡긴다 | P0-4 로 두 도구 보정 |
| 감사 기록 | 쓰기 성공만 `mcp.write`, 업무 함수 감사 별도, 730일 | 거부·실패 기록, 방침 기재(P2) |
| 상거래 | 결제·체크아웃 없음, B2B 초안만 | `commerce:false` 유지 + 설명 보강(P1-21), 금지 품목(P1-18) |
| 구독 안내 | 읽기 도구는 MCP 전용 문구 | 쓰기·알림 경로 보정(P0-5) |
| 심사 자료 분리 | 운영 DB 안 sandbox 사업체, 공용 목록 제외 | 적합. drift 되돌리기(P1-19) |
| 비밀값 | ZIP 금지 문자열 검사, gitleaks, 심사 비밀번호는 Secret Manager·대시보드 | 적합 |
| 이용약관 외부 AI | 제17조 기본 골격 있음 | 책임 문장 3개 보강(P2, 전문가 검토) |
| 한국 개인정보 보호법 | 회원이 직접 연결하지만, 제3자 정보(거래 상대·개인사업자)가 국외로 갈 수 있다 | 국외 이전 고지(제28조의8) 또는 '정보주체 요청 전송' 근거를 정리한다. 전문가 확인(P0-7) |

---

## 8. 제출 자료 점검표

| 항목 | 공식 요구 | 현재 | 판정 · 조치 |
| --- | --- | --- | --- |
| 패키지 구조 | 루트 plugin.json·mcp.json·skills·자산 | 4개 파일, 목록 밖 거부, 108KB | 적합 |
| plugin.json 기본 칸 | `$schema`·name·version | `o4o-retail`, 1.1.0 | 적합 |
| displayName / shortDescription | ≤30 | 10자 / 28자 | 적합 |
| longDescription | ≤4000, 한계 명시, 가격 금지 | 1,228자, 한계 명시 | 적합. P3 표현 완화·사용 조건 |
| developerName | 인증 신원에서 정해짐 | `O4O Retail` | **대표자 인증 결과에 따름**(사업자 인증 권장) |
| category | 대시보드 목록 | Productivity | 업로드 때 대조 |
| capabilities | ≤20, 각 ≤120 | 7개 | 적합 |
| URL 4개 | HTTPS·접속·같은 발행자 | 200, JS 로만 본문, **방침 임시 문구** | **P0-7**, P2 서버 렌더 |
| defaultPrompt | ≤3, ≤128, @ 없음 | 3개 | 적합. R2 에서 역할 공통으로 |
| brandColor·logo·composerIcon | 대비 ≥2:1, 정사각 ≥48 | #127566, 512 PNG | 적합. 작은 아이콘 P3 |
| onboardingSkill | 선택 | 없음 | P1-12 |
| skill 내용 | 정책 준수 | 위반 없음 | R2 에서 첫 사용 절·반복 질문 보정 |
| hooks·apps | 있으면 제출 불가 | 없음 | 적합 |
| mcp.json 인증 | oauth·dcr·URL | 모두 있음 | 적합. `pc:use` 제외(P0-6) |
| 양성 5 / 음성 3 | 정확히 5·3 | 5·3, 칸 모두 | 적합. PC 제외 뒤에도 영향 없음 |
| demo_recording_url | 필수 | **없음** | **P0-8** |
| release_notes | 이번 판 변경 | "Adds…" | P3 첫 공개 문장 |
| countries / 언어 | 대문자 국가 코드 | `["KR"]`, ko-KR 번역 | 적합(번역은 아직 디렉터리 표시에 반영되지 않음) |
| commerce | 선택 | false + 설명 | P1-21 |
| 심사 계정 | MFA 없이 바로, 가상 자료 | 스크립트 준비, **운영 생성 실패 2회 → #66** | **P0-10** |
| 자격증명 위치 | 대시보드 입력란만 | ZIP 금지 검사 | 적합 |
| 도메인 확인 | 토큰 글자 | 경로 있음, **값 없음** | **P0-10** |
| 개발자 인증 | 필수 | **미확인** | **P0-9** |
| 도구 근거 | 문서 불일치(1장) | 영어 근거표 자동 생성 | 문구 2곳 수정(R1) |
| ZIP 엄격 검사 | — | 영상 주소 없어도 통과 | P2 `--submit` 모드(R1 에 포함 권장) |

---

## 9. PR #65·#66 과 A1~A6 영향

- **PR #65**(병합·배포): 심사 환경 만들기의 서버 안 요청에 Host 를 붙여 404 를 고쳤다. 이 수정 뒤 두 번째 apply 가 **429** 로 실패했다.
- **PR #66**(Ready, CI 진행 중)
  - 원인: Better Auth 자체 가입 제한(운영 기본 켜짐, 10초에 3번)이 서버 안 가입 4번째를 막았다.
  - 수정: `RATE_LIMITS=off` 로 띄운 앱(심사 환경 만들기)만 이 제한을 끈다. **운영 서비스는 그대로다.**
  - `review-env` 에 정리 모드를 추가했다: `cleanup-preview`(읽기), `cleanup`(백업 → 정리 → 확인).
  - 남은 부분 자료(sandbox 사업체 4·계정 3 등)는 정리 미리보기 → 대표자 승인 → 정리 → apply 순서로 처리한다. 이어 만들기는 안 된다(심사 계정이 이미 있으면 스크립트가 거부).
- **P1-17 과의 관계**: #66 은 가입 제한만 다룬다. 운영 서비스의 OAuth 토큰 엔드포인트 한도(IP당 분당 20회)는 별개라 R1 에서 다룬다.
- **A1~A6(관리자·운영자 정비)**
  - 관리자 로그인은 admin. 호스트의 Google 전용이고 별도 쿠키(`o4o-admin`)를 쓴다. 일반 OAuth·MCP 와 분리되어 있다.
  - 심사 계정은 운영자가 아니다. 심사 환경 스크립트는 한 주소 모드로 승인 API 를 부르고 임시 운영자 행을 `finally` 에서 지운다.
  - **ChatGPT 연결·도구에 영향 없음**(자동 시험 `review-seed.test.ts`·`spaces.test.ts`).

---

## 10. 단계별 작업과 담당

| 단계 | 내용 | 담당 | 완료 기준 |
| --- | --- | --- | --- |
| 1 심사 환경 정상화 | #66 병합·배포 → 정리 미리보기 → 대표자 승인 → 정리 → apply → `--check` | 병합·배포 세션, 대표자 승인 | 심사 계정 로그인 |
| 2 전수 조사 | 이 문서 | 개발 세션 | **완료** |
| 3 보완 개발 | WO R1(제출 차단 코드 P0 + 연결·개인정보 P1), R2(업무 흐름·첫 사용·심사 자료 P1) | 개발 세션 | 전체 CI, 병합·배포 |
| 3' 방침 제2판 | 문안 보강(개발) → 값 채우기·전문가 검토·게시(대표자) | 대표자 + 개발 | 공개 API 에 임시 문구 0 |
| 4 실제 ChatGPT 이용 시험 | T1~T13, 역할별 시나리오, 사례 8개 리허설, 휴대폰 | 대표자 + 개발 | CHECK 4-2 기록 |
| 5 제출 자료 완성 | 영상, release_notes, commerce 설명, Review details(영어 로그인 안내) | 대표자 + 개발 | `--submit` 검사 통과 |
| 6 OpenAI 자동 검사 | ZIP 업로드 → 도메인 Verify → 연결·스캔 | 대표자 | Issues 0 |
| 7 최종 판정 | 이 문서 8장 표 전부 적합 | 개발 세션 | 판정 보고 |
| 8 정식 신청 | 제출 → 승인 → Publish | 대표자 | — |

**단계 1 이후 심사 환경을 다시 만들어야 하는 시점**: R1·R2 가 seed 를 바꾸므로(P1-19) R2 배포 뒤 한 번 더 정리 → apply 한다. 단계 1 의 apply 는 연결 시험 준비용이다.

## 11. 대표자 직접 수행사항

1. OpenAI 조직 Owner 확인, **개인 신원 인증**(필수). 가능하면 **사업자 인증**(디렉터리 개발자 이름과 방침 운영 주체를 맞추기 위함).
2. 개인정보처리방침 제2판의 〔대표자 확인〕 값을 채운다: 보호책임자 성명·직책, 수탁업체, 국외 이전, 시행일. 이어서 **전문가 검토**와 게시 일정(중대한 변경 공지 기간)을 정한다.
3. **금지 품목 범위 결정**: 담배·니코틴·주류·의약품 등 외부 AI 도구에서 뺄 분류를 정한다. 개발은 설정값으로 구현한다.
4. PC 업무를 ChatGPT 제출본에서 빼는 것 확인(Claude·사내 연결은 유지). 바꾸려면 재설계(L)가 필요하다.
5. 심사 계정 정리·재생성 승인(단계 1). 비밀번호는 비밀 저장소에.
6. 실제 ChatGPT 연결 시험(PC·휴대폰)과 시연 영상 녹화. 화면이 한국어면 영어 자막을 단다.
7. 포털에서 ZIP 업로드 → 도메인 확인 값 전달 → Verify → 스캔. Review details 에 심사 계정을 입력하고 영어 로그인 안내를 붙인다. 플러그인 항목은 하나만 유지한다.
8. 승인 뒤 Publish. 이후 심사 환경을 유지한다(정리하지 않음, 재검사 대비).

## 12. 심사 진행 세션(병합·배포 세션) 인계

- #66 병합 요청에 정리 절차를 함께 보냈다(새 마이그레이션·환경변수 없음).
- 운영 apply 는 단계 1 에서 한 번, R2 배포 뒤 한 번 더 한다(seed 변경).
- R1 배포 때 주의할 것
  - 도구 출력 모양이 바뀐다(**Core 계약 변경**, WO 에 소비처 표).
  - ChatGPT 연결의 도구 목록이 줄어든다(PC 5개 제외).
  - 이미 연결한 개발자 모드 시험 연결은 다시 스캔하거나 다시 연결해야 한다.
- `OPENAI_APPS_CHALLENGE` 값은 대표자에게 받아 배포 변수에 넣고 재배포한다.
- 공개 전 결정할 것: OAuth 토큰 한도(P1-17, R1 에서 코드 기본값 제안), 연결 등록 한도(P2), 콜백 허용 목록 켜기(P2).
