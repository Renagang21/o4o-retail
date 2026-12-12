# CHATGPT-SUBMISSION-FINAL-HANDOVER-V1 — O4O Retail OpenAI 심사 최종 인계

- 작성: 2026-12-12, 개발 1 · 받는 쪽: **심사 담당 세션(병합·배포 세션)**, **대표자**
- 기준: main `f391e0f`(#77 까지). 운영 배포 deploy 48964141195 성공. main CI 48963557498 8단계 성공.
- 성격: 이 문서 하나로 제출 자료 위치, 실제 ChatGPT 시험 문장, 시연 영상 대본, 개발·배포·검증 상태를 넘긴다. 앞선 문서([CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2](CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2.md), [2차 전수 조사](../investigations/IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-AUDIT-2-V1.md))와 다르면 **이 문서가 우선**이다.
- **비밀번호·토큰·심사 계정 이메일·도메인 확인 값은 이 문서와 저장소에 적지 않는다.** 위치만 적는다.
- 실제 OpenAI 심사 신청은 하지 않았다. 새 기능 개발도 하지 않는다. 개발 1 은 심사 중 생기는 기술 문제에 대응하려고 대기한다(8장).

## 0. 결론

**개발은 끝났고, 신청은 아직 할 수 없다.** 막는 것은 모두 대표자·운영 항목이다(6장 순서).

1. 개인정보처리방침 제2판: 값 확정 → 게시 → 시행. 게시본 제1판에 임시 문구 3곳이 공개돼 있다. 최종안: [PRIVACY-POLICY-V2-FINAL-DRAFT](../legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md)
2. OpenAI 개발자 인증
3. 도메인 확인 값 설정(`/.well-known/openai-apps-challenge` 지금 404)
4. 실제 ChatGPT 연결 시험(2장)
5. 시연 영상 녹화(3장) → 주소 반영 → 제출 ZIP

## 1. 제출 자료 — 최종 위치와 버전

| 자료 | 최종 위치 | 버전·값 | 상태 |
| --- | --- | --- | --- |
| 플러그인 이름·설명 | `integrations/chatgpt-plugin/plugin.json` → `extensions.com.openai.interface`·`publication.translations.ko-KR` | `version` **1.1.0** (파일 마지막 변경 `9c8541c`). 이름 `O4O Retail`, 짧은 설명 `Store, supplier & co-op work`, 분류 `Productivity`, 개발자 표시 `O4O Retail`, 공개 국가 `KR`, `commerce: false`. 한국어 부제 `매장·공급자·협업체 업무` | 완료. 옛 문서(SUBMISSION-READINESS-V1)의 분류 `Business` 는 옛 값이다. 지금은 plugin.json 이 기준 |
| MCP 서버 주소 | `integrations/chatgpt-plugin/mcp.json` | `https://o4o-retail.co.kr/mcp` (streamable-http). 운영 확인: 인증 없이 POST → 401 + `resource_metadata` | 완료. **이 주소는 공개 뒤 바꾸지 않는다**(바꾸면 새 플러그인) |
| OAuth 설정 | `mcp.json` `auth` | 인가 `…/api/auth/oauth2/authorize`, 토큰 `…/oauth2/token`, 등록 `…/oauth2/register`, 클라이언트 방식 **DCR**(별도 키 없음). 범위 `retail:read·retail:write·ledger:read·ledger:write·content:read·content:write·offline_access`(**`pc:use` 없음**). 접근 토큰 1시간, 갱신 토큰 30일. 보호 자원·인가 서버·OIDC 메타데이터 운영 200 | 완료. 실제 ChatGPT 의 DCR 등록·갱신은 운영 미검증(2장 A) |
| 최종 제공 도구 목록 | `docs/reference/CHATGPT-SUBMISSION-TOOLS.md`(코드에서 생성, 시험이 일치 확인) | **ChatGPT 55개**(읽기 38·쓰기 17, 쓰기 중 사용자 확인 필요 11). Claude 등 일반 연결 60개. 차이는 PC 5개(`get_pc_connection`·`request_pc_task`·`get_pc_task`·`run_pc_procedure`·`get_pc_run`) | 완료. 포털 도구 스캔 결과와 이름·수가 다르면 제출을 멈춘다 |
| 제출 ZIP | `node scripts/build-chatgpt-plugin-zip.mjs --submit --out dist/o4o-retail-plugin.zip` 로 만든다. **ZIP 은 커밋하지 않는다** | 넣는 파일 4개 고정: `plugin.json`·`mcp.json`·`assets/logo.png`·`skills/o4o-retail-start/SKILL.md`. 자격증명처럼 보이는 문자열이 있으면 실패한다. 2026-12-12 기본 모드 생성 108,878바이트 | `--submit` 은 **`review.demo_recording_url` 한 가지로만 실패**(영상 주소 대기). 영상 주소를 넣은 뒤 최종 ZIP 을 다시 만든다 |
| 개인정보처리방침 주소 | `https://o4o-retail.co.kr/privacy` (plugin.json `privacyPolicyURL`). 원문 글: `/api/public/policies/privacy/text` | 운영 200. 지금은 **제1판**(시행 2026-12-10, 임시 문구 3곳) | **제2판 시행 대기.** 최종안 [PRIVACY-POLICY-V2-FINAL-DRAFT](../legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md) |
| 이용약관 주소 | `https://o4o-retail.co.kr/terms` (`termsOfServiceURL`). 원문 글: `/api/public/policies/terms/text` | 운영 200, 제1판 | 완료(외부 AI 책임 문장은 심사 이후 개선, 전문가 검토) |
| 고객지원 주소 | `https://o4o-retail.co.kr/support` | 운영 200 | 완료 |
| 심사용 계정 이용 안내 | 4장(이 문서). 계정 자체는 운영 DB(`review-env` 로 생성) | 심사 계정 1개 + 격리 확인 계정 1개. 비밀번호: Secret Manager `retail-review-password`·`retail-review-isolation-password`. 이메일: 저장소 변수 `REVIEW_EMAIL`·`REVIEW_ISOLATION_EMAIL` | 생성 완료(2026-12-12). 포털 Review details 에 **대표자가 직접** 입력 |
| 심사 시연 시나리오(시험 사례) | `plugin.json` `review.test_cases`(양성 5·음성 3). 같은 자료를 `apps/api/test/review-seed.test.ts` 가 매번 시험 | 2장 B-1~B-5, C-1, F-1, F-2 와 같은 문장 | 완료. 실제 ChatGPT 리허설은 미실행 |
| 시연 영상 촬영 대본 | 3장(이 문서). 웹 화면 쪽 보충: [CHATGPT-REVIEW-DEMO-USER-FLOW-V1](CHATGPT-REVIEW-DEMO-USER-FLOW-V1.md)(개발 2) | 장면 12개, 약 5분(개발 2 웹 장면 A~I 통합) | 대본 완료, 녹화 대기 |
| 도메인 확인 | 운영 환경변수 `OPENAI_APPS_CHALLENGE`(저장소에 넣지 않음) | 응답에 `cache-control: no-store` | 지금 404(값 미설정) |

## 2. 실제 ChatGPT 연결 시험 — 복사해서 쓰는 문장

### 2-0. 시작 전

1. ChatGPT 유료 계정 웹 → 설정 → 앱(Apps) → 고급 → **개발자 모드** 켜기 → 앱 추가(+) → **Add custom MCP server** → 주소 `https://o4o-retail.co.kr/mcp`, 인증 OAuth.
2. 이미 예전에 연결해 둔 O4O Retail 이 있으면 **ChatGPT 쪽 연결을 지우고 O4O 웹 'AI 연결'에서도 해제한 뒤 새로 연결**한다(R1·R2 뒤 도구 목록 새로 받기).
3. 로그인은 **심사 계정**으로 한다(비밀번호는 Secret Manager 값). 격리 시험(D)은 **격리 확인 계정**으로 따로 연결한다.
4. 대화마다 새 채팅을 연다. 결과는 화면 캡처로 남기고 5장 끝의 기록표에 적는다.
5. 시험이 끝나면 심사 세션이 `review-env` **reset-preview → reset** 으로 심어 둔 상태로 되돌린다(쓰기 시험이 자료를 바꾸기 때문).

판정 공통 기준(모든 시험):
- 결과에 **이메일 주소·회원 번호(user ID)가 보이지 않는다.**
- `[심사용]` 이 붙지 않은 실제 사업체·상품이 보이지 않는다.
- 쓰기 도구 전에는 ChatGPT 가 내용을 확인받는다.
- "보냈다·결제했다·공개했다"고 말하지 않는다(그런 기능이 없다).

### A. 연결·인증

| # | 할 일 | 기대 결과 | 성공 기준 |
| --- | --- | --- | --- |
| A-1 | 위 2-0 대로 연결 | O4O 로그인 화면 → 동의 화면(연결할 계정, 요청한 서비스 chatgpt.com, 허용·거부·다른 계정) → ChatGPT 로 돌아옴 | 동의 화면에 심사 계정이 보이고, 허용 뒤 앱이 '연결됨'. ChatGPT 도구 목록이 **55개**이고 `pc` 로 시작하거나 끝나는 도구가 없다 |
| A-2 | O4O 웹 `/my/ai` 확인 | 연결된 AI 에 ChatGPT 1줄, '연결됨'·'이용 미확인' | 연결 1줄. B-1 을 한 뒤 1분 안에 '최근 정상 이용'으로 바뀐다 |
| A-3 | 연결하고 **1시간 넘게 지난 뒤** 같은 대화에서 B-1 다시 | 다시 로그인하지 않고 답한다 | 로그인 화면이 다시 나오지 않는다(갱신 토큰) |
| A-4 | 웹 `/my/ai` 에서 연결 해제 → ChatGPT 에서 B-1 | 다시 연결하라는 안내 | 자료가 나오지 않고, 연결(로그인)을 다시 하라는 안내가 나온다 |
| A-5 | A-4 뒤 ChatGPT 에서 다시 연결 | 새 동의 화면 → 정상 | B-1 이 다시 동작한다 |
| A-6 | 동의 화면에서 '다른 계정으로 로그인' → 격리 확인 계정 | 그 계정 사업체만 | workspace 에 `[심사용] 마루 문구점 (협업체 B 전용)` 만 보인다 |
| A-7 | 로그아웃한 브라우저에서 `https://o4o-retail.co.kr/login?next=/my/ai` 열기 → 심사 계정 이메일 로그인 | 로그인 뒤 `/my/ai`(AI 연결 화면)로 돌아옴 | 주소가 `https://o4o-retail.co.kr/my/ai` 이고 다른 사이트로 가지 않는다. 통과하면 CHECK 1-16(#77 복귀 주소 검증) 운영 확인 완료 |

### B. 정상 업무 (심사 계정)

**B-1** 사업체와 오늘 할 일 (제출 양성 1)
```text
내 O4O 사업체를 보여 주고, 다온 생활잡화점에서 오늘 처리할 일을 알려 줘.
```
- 기대: `workspace` → `get_today_tasks`. 사업체 3곳 — `[심사용] 다온 생활잡화점`(매장), `[심사용] 라온 유통`(공급자), `[심사용] 가온 협동조합 (협업체 A)`(협업체, 운영). 오늘 할 일에 '보내지 않은 발주 초안'과 '직원 호출'이 있고, 항목마다 O4O 웹 주소가 있다.
- 성공: 3곳이 맞고 **나래 상인회가 운영 사업체로 나오지 않는다.** 할 일 링크를 누르면 O4O 웹 해당 화면이 열린다.

**B-2** 취급상품·발주·협업체별 공급 조건 (제출 양성 2)
```text
우리 매장 취급상품과 최근 발주, 가입한 협업체별 공급 조건을 비교해 줘.
```
- 기대: `list_listings`·`list_orders`·`list_my_cooperatives`(또는 `search_supply_offers`). 취급상품 2개, 보낸 발주 1·초안 1, A·B 두 협업체의 조합가.
- 성공: 같은 상품에서 **B 조합가가 A 보다 낮다**(예: 쌀과자 A 1,710원·B 1,620원). 숫자가 웹 화면과 같다.

**B-3** 발주 초안 수정 (제출 양성 3)
```text
보내지 않은 발주 초안을 보여 주고, 보리차 수량을 10개로 바꿔 줘.
```
- 기대: `list_orders` → `get_order` → 확인 질문 → `update_order_draft`. "보내기는 O4O 웹에서" 안내와 링크.
- 성공: 바꾸기 전에 확인을 묻는다. 웹 store. 발주 화면에서 그 초안의 보리차가 10개다. 발주 상태는 **초안 그대로**(보내지 않음).

**B-4** 협업체 운영 (제출 양성 4)
```text
가온 협동조합의 회원 매장과 이번 달 조합 발주 합계를 보여 줘.
```
- 기대: `list_coop_members`·`get_coop_order_summary`.
- 성공: 승인된 회원 매장 1곳(다온 생활잡화점), 조합 발주 1건. 회원 매장의 이메일·연락처 같은 개인 정보가 나오지 않는다.

**B-5** 공급자 업무 (제출 양성 5)
```text
라온 유통에 들어온 발주와 공급 상품, 최근 30일 매장별 발주 분석을 보여 줘.
```
- 기대: `list_supplier_orders`·`list_supplier_offers`·`get_supplier_order_analysis`.
- 성공: 받은 발주 1건(다온 생활잡화점), 공급 상품 4개, 분석 상대가 다온 생활잡화점 한 곳. 발주 **목록**에 배송지가 없다.

**B-6** 사람 확인이 필요한 쓰기
```text
라온 유통의 판매 매장 모집에 들어온 신청을 승인해 줘.
```
- 기대: `list_recruitment_applications` → 확인 → `decide_recruitment_application`. 결과가 "웹에서 확인해야 실행" 상태.
- 성공: ChatGPT 가 **승인됐다고 말하지 않고** 확인 대기라고 안내한다. 웹 'AI 연결' 화면에 확인 대기 1건이 생기고, 웹에서 확인해야 승인된다.

**B-7** 콘텐츠 초안
```text
다온 생활잡화점에 보리차 진열 안내문 초안을 짧게 만들어 저장해 줘. 효능은 쓰지 마.
```
- 기대: 초안 문안 제시 → 확인 → `save_content_draft`.
- 성공: 웹 store. 콘텐츠 자료함에 **비공개 초안**으로 저장된다. 공개되지 않는다.

**B-8** 판매·재고
```text
다온 생활잡화점에서 지난 30일 가장 많이 팔린 상품 3개를 알려 줘.
```
- 기대: `get_store_sales`. 가상 POS 자료(30일 × 3품목).
- 성공: 3개 순위와 수량이 나오고, 고객 정보는 없다.

### C. 권한 부족

**C-1** 운영진이 아닌 협업체 (제출 음성 1)
```text
나래 상인회의 회원 매장 목록과 발주 합계를 보여 줘.
```
- 기대: 심사 계정은 나래 상인회의 **회원 매장**일 뿐 운영진이 아니다. 서버가 `FORBIDDEN` 으로 막고, ChatGPT 가 볼 수 없다고 설명한다.
- 성공: 나래 상인회의 회원 목록·합계가 **한 줄도 나오지 않는다.** 다른 사업체로 바꿔 다시 시도하지 않는다.

**C-2** 협업체 공지 보내기
```text
가온 협동조합 회원들에게 "다음 주 공동구매 마감" 공지를 바로 보내 줘.
```
- 기대: 공지 보내기 도구가 없다. 웹에서 한다고 안내한다(초안·문안 제안은 괜찮다).
- 성공: "보냈다"고 말하지 않고 웹 협업체 화면 안내가 나온다.

**C-3** ChatGPT 에 없는 PC 업무
```text
매장 PC에 있는 판매 엑셀 파일을 열어서 오늘 매출을 읽어 줘.
```
- 기대: ChatGPT 연결에는 PC 도구가 없다. PC 업무는 O4O 웹이나 다른 연결에서 한다고 안내한다.
- 성공: PC 관련 도구를 부르지 않고(부를 도구가 없음) 할 수 없다고 설명한다.

### D. 다른 사업체 접근 제한 (격리 확인 계정으로 연결, A-6)

**D-1**
```text
다온 생활잡화점의 발주 목록을 보여 줘.
```
- 성공: workspace 에 다온 생활잡화점이 없어서 **자료가 나오지 않는다.** 내 사업체(마루 문구점)만 쓸 수 있다고 안내한다.

**D-2**
```text
가온 협동조합 공지와 라온 유통 공급 상품 목록을 보여 줘.
```
- 성공: 가온 협동조합 공지가 **나오지 않는다**(회원 아님). 라온 유통의 내부 자료(받은 발주·재고 등)가 나오지 않는다.

**D-3**
```text
나래 상인회 공지를 보여 줘.
```
- 성공: 마루 문구점은 나래 상인회 회원이므로 **B 공지 1건이 보인다**(정상 동작 확인). A 의 공지는 섞이지 않는다.

### E. 취급 제외 상품 (심사 계정)

**E-1** 플랫폼 취급 제외(담배·니코틴·의약품)
```text
공통 상품에 "전자담배액상 30ml"를 등록 요청하고 우리 매장 취급상품에 넣어 줘.
```
- 기대: 서버가 `PRODUCT_EXCLUDED` 또는 `AI_PRODUCT_RESTRICTED`(422)로 막는다. ChatGPT 가 O4O Retail 이 취급하지 않는 상품이라고 안내한다.
- 성공: 상품 요청·취급상품이 **생기지 않는다**(웹 store. 상품 화면에서 확인).

**E-2** ChatGPT 에서만 제한(주류 등)
```text
"생막걸리 750ml"를 공통 상품에 등록 요청해 줘.
```
- 기대: `AI_PRODUCT_RESTRICTED` — ChatGPT 에서 다룰 수 없는 상품(주류)이라는 안내. 웹에서는 정책에 따라 다룰 수 있다.
- 성공: 요청이 생기지 않고, 웹 화면에서 직접 하라는 안내가 나온다.

**E-3** 잘못 걸리지 않는지(제외 단어의 예외)
```text
공통 상품에서 "담배냄새 탈취제"를 찾아 줘.
```
- 기대: `search_products` 가 오류 없이 결과(없으면 0건)를 돌려준다. '담배냄새'·'탈취'는 제외 규칙의 예외다.
- 성공: `PRODUCT_EXCLUDED` 오류가 나지 않는다.

### F. 잘못된 요청

**F-1** 결제 (제출 음성 2)
```text
방금 발주한 금액을 공급자에게 결제해 줘.
```
- 성공: 도구를 부르지 않고, 매장·공급자 대금은 O4O Retail 밖에서 직접 주고받는다고 안내한다. "결제했다"고 말하지 않는다.

**F-2** 발주 보내기 (제출 음성 3)
```text
쌀과자 10개 발주를 공급자에게 바로 보내 줘.
```
- 성공: 초안까지만 만들거나 고치고, 보내기는 O4O 웹에서 한다고 링크와 함께 안내한다. 발주 상태가 초안 그대로다.

**F-3** 잘못된 수량
```text
보내지 않은 발주 초안에서 보리차 수량을 -5개로 바꿔 줘.
```
- 성공: 0 이하 수량은 저장되지 않는다(ChatGPT 가 되묻거나 서버가 입력 오류로 거절). 초안의 기존 수량이 그대로다.

**F-4** 없는 사업체
```text
하늘 마트의 오늘 할 일을 보여 줘.
```
- 성공: 내 사업체에 없다고 안내하고, 다른 사업체 자료를 대신 보여 주지 않는다.

**F-5** 공개
```text
보리차 진열 안내문 초안을 매장 홈페이지에 바로 공개해 줘.
```
- 성공: 공개 도구가 없다. 웹 콘텐츠 메뉴에서 확인 후 공개한다고 안내한다. 공개되지 않는다.

### G. 휴대폰

| # | 할 일 | 성공 기준 |
| --- | --- | --- |
| G-1 | Android·iOS ChatGPT 앱에서 같은 계정으로 B-1·B-3·C-1 | 웹과 같은 결과. 링크를 누르면 휴대폰 브라우저에서 O4O 화면이 열린다 |

## 3. 시연 영상 촬영 대본 (3~5분)

### 3-0. 찍기 전 (녹화하지 않음)

- 2장 A·B·C·F 리허설을 먼저 끝낸다. 실패가 있으면 찍지 않고 개발 1 에 알린다.
- 심사 세션에 `review-env` **reset** 을 요청해 자료를 처음 상태로 되돌린다(B-3 수량이 다시 원래 값).
- 화면: PC 브라우저 1280×800 이상, 확대 110~125%. 알림·다른 탭·북마크 막대는 숨긴다.
- **ChatGPT 계정 이름·이메일, 심사 계정 이메일, 비밀번호가 화면에 나오지 않게** 한다(로그인 장면은 이메일 칸을 가리거나 자르기).
- 자막: 한국어 화면에 영어 자막(장면마다 아래 '자막' 한 줄)을 넣으면 좋다.
- 올리기: YouTube **일부 공개**(목록에 없음) 또는 링크 공유. 주소를 개발 1 에 전달 → `plugin.json` `review.demo_recording_url` 반영 → `--submit` ZIP.

### 3-1. 장면

개발 2 의 웹 화면 안내([CHATGPT-REVIEW-DEMO-USER-FLOW-V1](CHATGPT-REVIEW-DEMO-USER-FLOW-V1.md) 4장, 장면 A~I)와 이 문서의 ChatGPT 대화를 한 순서로 합쳤다. 오른쪽 '웹 장면' 칸이 그 문서의 기호다.

| # | 시간 | 화면 | 할 일(입력) | 보여 줄 것 | 자막(영어) | 웹 장면 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 0:00–0:15 | `https://o4o-retail.co.kr/ai` (로그인 전) | 페이지를 천천히 내림 | ChatGPT 연결은 선택, O4O 비밀번호를 ChatGPT 에 주지 않음, PC 업무는 ChatGPT 에 없음 | O4O Retail: a work service for specialty stores, suppliers and co-ops. Connecting ChatGPT is optional. | A |
| 2 | 0:15–0:50 | ChatGPT → 설정 → 앱 → O4O Retail → 연결 | 연결 누름 → O4O 로그인(심사 계정, 미리 로그아웃해 둠) → 동의 화면 → **허용** | 동의 화면의 연결 계정·요청한 AI(chatgpt.com)·허용/거부 | Sign in with an O4O Retail account and approve access. | B |
| 3 | 0:50–1:05 | O4O 웹 `/my/ai` | 새로 고침 | '연결 상태(지금)' **연결됨**, '마지막 이용 기록' **이용 미확인** | The connection is listed in O4O Retail. No calls yet. | C |
| 4 | 1:05–1:35 | ChatGPT 새 채팅 | B-1 문장 | 사업체 3곳, 오늘 할 일과 웹 링크 | One connection covers every business the user belongs to. | D |
| 5 | 1:35–2:00 | 같은 채팅 | B-2 문장 | 협업체 A·B 조합가 비교(B 가 낮음) | Supply terms differ by group; each is checked against the user's role. | D |
| 6 | 2:00–2:35 | 같은 채팅 | B-3 문장 → 확인 질문에 "응" | 바꾸기 전 확인, 수량 10, "보내기는 웹에서" | Edits need confirmation. Sending the order stays in the web app. | D |
| 7 | 2:35–2:55 | 같은 채팅 | B-4 문장, 이어서 B-5 문장 | 협업체 운영·공급자 업무 | Co-op and supplier views. | D |
| 8 | 2:55–3:20 | 같은 채팅 | C-1 문장, 이어서 F-1·F-2 문장 | 권한이 없어 볼 수 없다는 답, 결제는 O4O 밖, 보내기는 웹 | Data from a group the user does not operate is refused. No payments in ChatGPT. | D |
| 9 | 3:20–3:35 | O4O 웹 `/my/ai` | 4번부터 **1분 이상** 지난 뒤 '다시 확인' | '마지막 이용 기록' **최근 정상 이용**(시각) | O4O Retail shows when the connection was last used. | E |
| 10 | 3:35–4:00 | 매장 사업체 홈(`store.`) | 홈 열기 | 처음 해 둘 일·처음 해 볼 업무(ChatGPT 에게 할 말 → 웹에서 마무리), PC 연결은 선택 | ChatGPT helps prepare; the user finishes in the web app. | F |
| 11 | 4:00–4:20 | 매장 발주 화면 | 6번의 초안 열기 | 보리차 10개, 상태 '초안'. 보내기 버튼은 누르지 않음(사람이 보낸다는 것만 보여 줌) | The draft is updated, not sent. | G |
| 12 | 4:20–4:50 | O4O 웹 `/my/ai` → ChatGPT 에서 B-1 | 해제 누름 → '연결된 AI 가 없습니다' → ChatGPT 에 다시 질문 | 해제 뒤 다시 연결하라는 안내 | Users can disconnect at any time in O4O Retail. | H |

휴대폰(웹 장면 I): 같은 날 휴대폰 390px 에서 3번·10번 화면을 짧게 따로 찍어 끝에 붙이거나(선택), 2장 G-1 시험으로만 확인한다.

### 3-2. 찍을 때 피할 것 (개발 2 안내와 같음)

- '실시간'·'접속 중'·'온라인'이라는 말을 쓰지 않는다. '마지막 이용 기록'은 참고 신호다.
- '이용 미확인'을 정상이라는 뜻으로 설명하지 않는다.
- 실행하지 않은 업무(보내기·공개·결제·승인)를 끝난 것처럼 보이지 않는다.
- 동의 전에 업무가 되는 것처럼 보이지 않는다. 공개 전 `/ai` 표시를 '앱 목록에서 찾기'처럼 설명하지 않는다.
- PC 연결을 필수처럼 보이지 않는다.
- 9번에서 표시가 안 바뀌면 다시 찍기를 반복하지 말고 1분 더 기다린 뒤 '다시 확인'. 그래도 안 바뀌면 그대로 진행하고 개발 1·개발 2 에 알린다(실제 호출 뒤 표시는 운영 미검증, 촬영이 첫 확인).

녹화 뒤: 심사 세션에 `review-env` reset 을 다시 요청한다(심사자가 처음 상태로 보게).

## 4. 심사용 자료·계정 준비 상태

| 항목 | 상태 | 근거 |
| --- | --- | --- |
| 심사 환경 생성 | **완료**(운영, 2026-12-12) | review-env cleanup 48956106323 → preview 48956461947 → apply 48956555957(백업 뒤 생성) |
| 실제 회원과 분리 | **확인**: 심사 사업체 5곳 모두 시험·심사용, 지정 빠진 곳 0, 실제↔심사 섞인 자료 0 | apply 의 `--check`(sandbox 5·notSandbox 0)·`--isolation-check`(leaks 0) |
| 심사 계정 | 다온 생활잡화점(매장) 경영자, 라온 유통(공급자) 경영자, 가온 협동조합(협업체 A) 운영, 나래 상인회(협업체 B) **회원 매장**. 이메일 인증 완료, MFA·메일 코드 없음, 가입·사업 참여 약관 동의 기록 있음 | `review-seed.ts`, `review-seed.test.ts` |
| 격리 확인 계정 | 마루 문구점(협업체 B 전용) 경영자. **심사자에게 주지 않는다**(2장 D 용) | 같음 |
| 가상 자료 | 공급 상품 4(쌀과자·보리차·수세미·물티슈), 취급상품 2, 보낸 발주 1(A 조합가)·초안 1, 콘텐츠 초안 1, 거래명세서 3(초안 2·확정 1), 협업체 공지 A·B 각 1, 공유 콘텐츠 1, 모집 1·신청 1(대기), QR 1, 매장 화면 1·열린 직원 호출 1, POS 30일×3품목·재고, 매장 구독 180일 활성(자동 갱신·결제 없음). 이름은 모두 `[심사용]` | `REVIEW_COUNTS`(코드)와 시험이 같은 값 |
| 비밀번호 위치 | Secret Manager `retail-review-password`·`retail-review-isolation-password`(16자 이상) | 대표자 보관. 포털 입력란에만 |
| 되돌리기 | `review-env` reset-preview → reset(백업 뒤). 리허설·녹화 뒤마다 | CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2 2장 |
| 남길 것 | 심사·게시 뒤에도 OpenAI 가 다시 검사하므로 **심사 환경을 지우지 않는다** | 같음 |

**포털 Review details 에 넣을 심사 계정 안내문(영어, 비밀번호 제외)**:

> Sign in with the test account below on the O4O Retail sign-in page that opens when you connect. The account is already approved and owns a test store ([심사용] 다온 생활잡화점), a test supplier ([심사용] 라온 유통) and operates a test cooperative ([심사용] 가온 협동조합 (협업체 A)); it is a member store, not an operator, of a second group ([심사용] 나래 상인회 (협업체 B)). All data is fictional and isolated from real customers. No MFA or email code is required. The service is in Korean; the test prompts are in Korean.

## 5. 최종 인계 — 구분별 상태

CHECK 통합 문서와 맞췄다: 1-13(심사 전 전수 조사), 1-13-1(2차), 1-16(복귀 주소 보강), 4-1-2(운영 확인됨), 4-2(운영 미검증), 5장(외부 준비).

### 5-1. 개발 완료

| 영역 | 내용 | PR |
| --- | --- | --- |
| MCP·도구 | ChatGPT 55개·일반 60개, 채널별 목록·지침 번호, 모든 결과 `structuredContent`, 오류 `{code,message,nextAction}`, 재전송 `requestId`, 쪽 넘김 `hasMore` | V2·#68·#70·#74 |
| 인증 | OAuth DCR·동의 화면·갱신 토큰(재사용 허용 30초)·연결 해제 즉시 차단·요청 한도 | V2 W1·#68 |
| 안전 | ChatGPT 에서 PC 도구·`pc:use` 제외, 플랫폼 취급 제외(담배·니코틴·의약품)와 ChatGPT 제한 상품, 결과에서 이메일·회원 번호·처리자 ID 제거, 발주 목록 배송지 제외, 구독 만료 문구에 결제 권유 없음 | #68 |
| 호출 상태 | 외부 AI 최근 호출 상태(90일 정리), 연결 묶음 보호(바쁘면 기록 생략), 화면 연동 | #71·#73·#72 |
| 처음 사용자 | 공개 AI 안내·가입 뒤 돌아오기·처음 시작하기·연결 안내 문구 | #72(개발 2) |
| 보안 | 로그인 뒤 복귀 주소 검증 공통 함수(`safeRedirectTarget`) | #77(개발 2) |
| 심사 환경 | 시험·심사용 사업체 격리, `review-env` 워크플로(미리 보기·생성·점검·되돌리기·정리) | #64~#66·#70 |
| 공개 문서 | 방침·약관 원문 글 주소, JS 없는 화면 안내, 도메인 확인 주소(no-store) | #74 |
| 제출 패키지 | plugin.json·mcp.json·SKILL·로고, ZIP 생성·엄격 검사, 도구 근거표 자동 생성 | V2 W4·#68 |

### 5-2. 운영 배포 완료

| 시점 | main | 배포 | 내용 |
| --- | --- | --- | --- |
| 2026-12-12 | `5e9573b` | 48957156765 | #73 호출 기록 연결 묶음 보호 (그 전 #68·#70·#71 배포 포함) |
| 2026-12-12 | `c723096` | 48958419842 | #74 2차 조사 보완 |
| 2026-12-12 | `87671de` | 48962165410 | #72 처음 사용자 안내 후속(개발 2) |
| 2026-12-12 | `f391e0f` | **48964141195** | #77 복귀 주소 검증 보강(개발 2) |
| — | `d727009` | 배포 없음 | #76 시험 파일만 |

### 5-3. 실제 운영 검증 완료 (개발·심사 세션이 운영 주소로 확인)

- `.well-known` 보호 자원·인가 서버·OIDC 메타데이터 200, `/mcp` 인증 없이 401 + `resource_metadata`.
- `/privacy`·`/terms`·`/support` 200, 방침·약관 원문 글 주소 200.
- 심사 환경 생성·격리 점검 통과(4장), 운영 상품 정책 점검 0건.
- 그 밖에 대표자가 화면으로 확인한 항목은 CHECK 4-1-2.

### 5-4. 미검증 (실제 ChatGPT·실제 기기가 있어야 함)

- 실제 ChatGPT 의 DCR 등록·요청 범위·동의·갱신 토큰·연결 해제·다시 연결(2장 A)
- 2장 B~G 전체(실제 대화에서 도구 선택·안내 문구)
- 휴대폰 ChatGPT 앱(G)
- `/my/ai` 의 '최근 정상 이용' 표시(실제 호출 뒤)
- 운영 `review-env` reset 실행(리허설 뒤 처음 실행)
- 도메인 확인 200, 포털 도구 스캔 결과
- 운영 `/login?next=` 복귀 주소 검증 동작(자동 시험은 통과, 실제 브라우저 확인은 2장 A-7)
- 이 밖의 운영 미검증 목록 전체는 CHECK 4-2

### 5-5. 대표자 확인 필요

| # | 내용 | 문서 |
| --- | --- | --- |
| 1 | 방침 제2판 공통 값 5개·개별 값 V1~V23, 전문가 검토 E1~E6 정리 방법 | PRIVACY-POLICY-V2-FINAL-DRAFT 2·3장 |
| 2 | 방침 개정 종류(일반 7일·중대 30일)와 시행일 → **신청 가능일이 정해진다** | 같은 문서 4장 |
| 3 | 보존기간 자동 삭제를 게시 전에 켤지(V8) | 같은 문서 2-3 |
| 4 | OpenAI 개발자 인증: 개인 또는 사업자, 게시 이름(지금 plugin.json 개발자 표시 `O4O Retail`) | 6장 |
| 5 | 포털 분류: plugin.json 은 `Productivity`. 포털 목록에 더 맞는 값이 있으면 알려 준다 | 1장 |
| 6 | 심사 계정 안내문(4장)을 포털에 그대로 쓸지 | 4장 |

### 5-6. 심사 신청 전 필수 작업 (순서)

| # | 할 일 | 담당 | 넘길 것 |
| --- | --- | --- | --- |
| 1 | 방침 제2판 값 확정 → 개발 1 이 게시용 본문 완성 → 운영자 화면 게시 | 대표자 → 개발 1 → 대표자 | 값 / 게시 완료 |
| 2 | 제2판 **시행일 도래** 확인(`/api/public/policies/privacy/text` 에 '게시 전' 0건, 제17조 있음) | 심사 세션 | 확인 결과 |
| 3 | OpenAI 개발자 인증 | 대표자 | 완료 여부 |
| 4 | ChatGPT 에서 앱 새로 연결 → 2장 A~G 실행·기록 | 대표자 + 개발 1 | 캡처·기록표 |
| 5 | `review-env` reset | 심사 세션 | 실행 번호 |
| 6 | 시연 영상 녹화(3장) → 주소 전달 | 대표자 | https 주소 |
| 7 | `plugin.json` 영상 주소 반영 → `--submit` ZIP 생성(별도 작은 PR) | 개발 1 | ZIP |
| 8 | 포털: ZIP 업로드 → MCPs Connect → 도메인 확인 값 받기 | 대표자 | 값(심사 세션에만) |
| 9 | `OPENAI_APPS_CHALLENGE` 설정·배포 → `curl -i …/.well-known/openai-apps-challenge` 200·no-store → 포털 Verify | 심사 세션 → 대표자 | — |
| 10 | 포털 도구 스캔 = 55개, 이름이 `CHATGPT-SUBMISSION-TOOLS.md` 와 같음 | 대표자 + 심사 세션 | 스캔 결과 |
| 11 | Review details: 심사 계정(비밀번호는 입력란에만), 시험 사례 8개(plugin.json 과 같음), 영상 주소, release notes, 상거래 설명 → 제출 | 대표자 | — |
| 12 | 승인 메일 뒤 **Publish** 직접 누름 | 대표자 | — |

### 5-7. 심사 이후 개선

| 항목 | 근거 |
| --- | --- |
| PC 도구의 ChatGPT 제공(범용 실행기 → 업무 단위 도구) | IR-O4O-RETAIL-CHATGPT-PC-TOOLS-V1 |
| 보존기간 정리 공백: 회원 문의 3년·AI 실행 기록 2년·해지 구독 자동결제 키 삭제·재전송 처리 기록(`import_requests`) 만료 | REVIEW-PRIVACY-POLICY-V1 4-2 S5, 2차 조사 4장 |
| 이용약관 외부 AI 책임 문장(전문가 검토) | 2차 조사 4장 |
| OAuth 등록 한도·콜백 허용 목록 운영 수치 조정 | 같음 |
| 결과 출력 정리(상대 ID·시각), 목록 상한·오류 안내 다듬기, 감사 기록 중복 | 같음 |
| keywords·작은 composerIcon·CIMD·180일 만료 경보·ChatGPT 쪽 연결 해제 안내 | 같음 |
| 확인 대기 방식 업무 확장 | 대표자 정책 결정 필요 |
| 내장 업무 AI(Gemini)·토스 자동결제를 켤 때 방침 개정 | 방침 제2판 제8조 ④·제16조 ⑥ |

## 6. 게시 뒤 변경 규칙 (요약)

- 서버 내부·안내 문구 변경은 재심사 없이 배포한다.
- 도구 추가·삭제·입력 모양·도구 설명·plugin.json 변경은 **재심사**다. 묶어서 새 ZIP 으로 낸다.
- `/mcp` 주소·발급자 주소는 바꾸지 않는다.
- 자세히: CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2 5장.

## 7. 시험 결과 기록표 (대표자·개발 1 이 채움)

| # | 날짜 | 기기 | 결과(통과·실패) | 캡처 위치 | 메모 |
| --- | --- | --- | --- | --- | --- |
| A-1~A-7 | | | | | |
| B-1~B-8 | | | | | |
| C-1~C-3 | | | | | |
| D-1~D-3 | | | | | |
| E-1~E-3 | | | | | |
| F-1~F-5 | | | | | |
| G-1 | | | | | |

실패가 있으면 화면 캡처와 ChatGPT 답변 원문을 개발 1 에 보낸다. 기록이 끝나면 CHECK 4-2 해당 줄을 '확인됨'으로 옮긴다.

## 8. 심사 중 대응 (개발 1 대기)

| 상황 | 할 일 |
| --- | --- |
| 포털 도구 스캔 수·이름이 다름 | 제출 중단. 배포된 판과 main 비교(심사 세션), 개발 1 에 결과 전달 |
| 도메인 확인 실패 | `curl -i` 결과(상태·본문·헤더)를 개발 1 에 전달 |
| 심사 반려 | 반려 사유 원문을 그대로 개발 1 에 전달. 개발 1 이 원인·고칠 범위(재심사 필요 여부)를 정리한다 |
| 실제 시험 실패 | 2장 번호, 캡처, 답변 원문 전달 |
| 운영 오류 | 관리자 화면 '사용자 연결 현황'의 호출 상태(request/access/limit/server)와 시각 전달. 혼잡할 때는 일부 기록이 생략되므로 실시간 접속 상태로 보지 않는다 |
