# IR-O4O-RETAIL-CORE-EXTENSION-ADOPTION-V1 — 약국 O4O Core + Extension 전체 조사와 Retail 선별 도입

- 작성: 2026-12-11, 개발 세션
- 대상: 약국 O4O `o4o-platform` origin/main `6660979b`(읽기만, 변경 없음), Retail `o4o-retail` main `1e98d7c`
- 범위: 약국의 Core·Extension 문서(규칙·계약)와 실제 코드(실행되는 장치), 도메인 Core 패키지 30개를 Retail 과 대조하고, Retail 에 들일 것을 고른다. 디자인 시스템 최신 대조(7장)도 함께 적는다.

## 1. 결론 요약

1. **약국의 Core + Extension 은 문서와 코드가 크게 다르다.** 문서는 `Core → Extension → Feature → Service` 계층, 확장 등록부(`ExtensionRegistry`), 매니페스트·수명주기(설치·활성·비활성), 이벤트 구독을 약속한다. 그러나 코드에서는 등록부와 `@o4o/core` 가 없고, 모듈 로더·서비스 자동 준비·CPT 등록부는 운영 로그("0개 모듈 로딩")를 근거로 **약국 스스로 철거**했다. 매니페스트 10여 개는 CI 형식 점검에만 쓰이고 실행 중에는 아무도 읽지 않는다. 계층 방향을 강제하는 CI·lint 규칙도 없다(프로즌 Core 의존 점검은 빈 껍데기).
2. **약국에서 실제로 돌아가는 것**: 손으로 쓴 경로 등록(공장 함수), 서비스 목록 설정(serviceKey → 영역·업무 공간 플래그), 엔티티 한 목록·마이그레이션 소유, `서비스:역할` 권한 + 소속 확인, 매장별 기능 켜기(`store_capabilities`) + 메뉴 거르기, 서비스별 메뉴 설정, 퇴역 서비스 410, 결제 이벤트 허브 1개, Core 경로 목록(`core-paths.mjs`)·자동 표시·CODEOWNERS 일치 시험, 공용 모듈 변경 절차(소비처 조사 도구), AI 확장 계약(`prepare/parse` + 호스트 `authorize/record`, 읽기·초안만).
3. **Retail 은 이미 같은 결론의 작은 형태를 쓰고 있다.** 한 API 에 손으로 쓴 경로 등록(`app.ts`), 권한 한 표(`http/permissions.ts`, 사업체 종류 × 역할), 메뉴 한 정의(`shell/workspaceMenu.tsx`), 업무 핵심 함수를 화면·내장 AI·외부 AI(MCP)가 같이 쓰는 구조(ARCH "Business core"), 협업체 기능 켜기(`CoopFeatures`), 구독 상태 제한(`service-gate.ts`), 메일 보낼 함(outbox)·감사 기록·정기 작업 실행 기록. 약국이 여러 서비스·여러 화면 앱 때문에 둔 장치(공용 화면 패키지, 서비스 간 권한 차단, 서비스 목록)는 Retail 에 필요 없다.
4. **들일 것(이번 작업)**: 약국의 좋은 생각 중 **Retail 이 강제까지 할 수 있는 것**만 고른다.
   - (도입 1) **Retail Core 등록부**: Core 영역·경로·변경 등급을 한 문서와 기계용 목록으로 두고, 목록의 경로가 실제로 있는지 시험, PR 마다 바뀐 Core 경로를 CI 요약에 표시.
   - (도입 2) **계층 방향 자동 점검**: 약국은 문서만 있고 강제하지 않는다. Retail 은 `공통 계약(shared) → 기반(db·http·정책·알림·감사·메일·저장소·결제) → 업무 모듈 → 연결 통로(경로 등록·MCP·내장 AI·공개 화면·정기 작업)` 방향을 CI 로 막는다. 지금 거꾸로 된 곳 3곳을 바로잡는다.
   - (도입 3) **엑셀 양식 기억**(약국 `file-understanding-core` 의 구조 지문): 같은 머리글 구조의 파일을 다시 올리면 지난번 칸 맞춤을 사업체별로 불러온다.
   - (도입 4) **공용 모듈 변경 절차 간소판**: Core 경로를 바꾸는 PR 은 소비처 표를 CHECK·PR 에 적는다(규칙만, 도구는 `rg` 로 충분).
5. **들이지 않을 것**: 매니페스트·수명주기·동적 로더·CPT 등록부·앱 설치 흐름(약국이 만들고 철거함), 서비스별 유료 기능 권한(ADR-0001 단일 구독과 충돌), 서비스 간 권한 차단(security-core), 공용 화면 패키지, 디지털 사이니지 재생 목록·LMS·설문, 일반 이벤트 허브(Retail 은 `notify.ts`·outbox 로 충분).
6. **대표자 결정 후보**: 매장별 기능 끄기(TV·태블릿·홈페이지를 쓰지 않는 매장에서 메뉴 숨기기), 사업체별 AI 사용 한도(8-2 기존 항목과 같음).

## 2. 약국 문서상 구조 (규칙·계약)

| 항목 | 약국 문서 | 실제 강제 |
| --- | --- | --- |
| 계층 | `CLAUDE.md:73` Core → Extension → Feature → Service, 역방향 금지. `EXTENSION-GENERAL-GUIDE` Extension→Core 만 허용, Core→Extension·Extension→Extension 금지 | 없음(lint·CI 규칙 없음, `appstore-guard.ts:242` 프로즌 Core 점검은 stub) |
| Core 정의 | `O4O-CORE-REGISTRY-V1`: 이름과 무관하게 여러 서비스가 기대는 계약. 등급 A(일반)·B(계약 변경 시 승인)·C(분리 후보) | `scripts/ci/core-paths.mjs` 목록, PR 에 `core-change` 표시(병합 차단 아님), CODEOWNERS 일치 시험 |
| Core 동결 | `O4O-CORE-FREEZE-V1` F10: 인증·소속·승인·권한 구조 변경은 WO 승인, 버그·성능·문서·시험만 자유 | 문서 규칙 |
| 공용 모듈 변경 | `O4O-SHARED-MODULE-CHANGE-PROTOCOL-V1`: 변경 전 9문항, 소비처 4축 조사(이름·API 주소·화면 주소·소스 읽는 시험), 소비처 분류, 변경 후 소비처 2곳 이상 확인, CHECK 에 영향 표 | `check-literal-consumers.mjs`(CI 미연결) |
| 데이터 소유 | Extension 은 자기 자료만, Core 자료는 Core API 로. 콘텐츠 단일 출처, 사본은 값 복사 + 출처 기록(FK·자동 동기화 없음) | 문서 규칙. 대신 `check-forbidden-tables.mjs`(새 `*_orders`·`*_payments` 표 금지), 엔티티 한 목록 점검은 CI 에서 막음 |
| 경계 | 영역별 경계 키(serviceKey·organizationId·storeId), UUID 만으로 조회 금지, 모든 조회에 경계 조건, 영역 간 JOIN 금지 | 일부 CI(`check-unsafe-routes.mjs`: GET 에서 쓰기 금지 등) |
| 이벤트 | Core 가 내고 Extension 이 듣는다 | 결제 이벤트 허브 1개만 실제 |
| 작업 순서 | 확장 → 이전 → 축소(expand→migrate→contract), 순수 이동 PR 분리, 병합 순서 Core→마이그레이션→서비스→문서 | 운영 규칙(AGENTS.md) |

## 3. 약국 코드상 실제 장치

| 장치 | 위치 | 상태 | Retail 대응 |
| --- | --- | --- | --- |
| 경로 등록 | `apps/api-server/src/bootstrap/register-routes.ts`(1222줄, `app.use` 약 148개, 순서 의존) | 실제 | `apps/api/src/app.ts`(207줄, 업무 모듈 30개 등록). 같은 방식, 더 작음 |
| 모듈 로더·매니페스트·수명주기 | `packages/*/src/manifest.ts`, `lifecycle/activate.ts`(로그만) | **철거·미사용** | 들이지 않음 |
| 앱 등록부 | `app_registry`(읽기 전용 6행), `appsCatalog.ts`(설명용) | 관리자 화면 메뉴 가리기에만 | 해당 없음(한 제품) |
| CPT 등록부 | `packages/cpt-registry` | 등록만, 읽는 곳 없음 | 들이지 않음 |
| 서비스 목록 | `config/service-catalog.ts` `O4O_SERVICES`(약 10개) | 실제 | `packages/shared/src/spaces.ts`(주소 공간)·`site`. 서비스가 하나라 목록 불필요 |
| 권한 | `role_assignments`(`서비스:역할`), `security-core` `createServiceScopeGuard`, 소속 재확인 | 실제(87곳) | `http/permissions.ts` 한 표 + `requireOrg`(소속·역할·구독). 서비스 간 차단 불필요 |
| 매장 기능 켜기 | `packages/capabilities`(10개 키), `store_capabilities` 표, 채널 만들 때 403 | 실제지만 거의 1곳만 막음, 메뉴 연결은 대부분 주석 | 없음(협업체만 `CoopFeatures`). 대표자 결정 후보 |
| 엔티티 한 목록 | `database/entities.ts` + CI | 실제 | `db/schema/index.ts` + 마이그레이션 일치 CI(이미 있음) |
| 이벤트 허브 | `PaymentEventHub`(듣는 곳 1개) | 실제·좁음 | `notify.ts`·메일 outbox(업무 처리 단위로 기록) |
| 퇴역 서비스 410 | `retired-service.middleware.ts` | 실제 | 옛 주소 호환(웹)으로 대응. 불필요 |
| 정기 작업 목록 | `jobs/batch-job-registry.ts` | 실제 | `jobs.ts` + 실행 기록(이미 있음) |
| AI 확장 계약 | `packages/ai-core/src/contracts/ai-extension.contract.ts`, `run-extension.ts` | 실제 | `ai/tools.ts`(도구 = 업무 함수 호출), 쓰기는 `ai/pending.ts` 승인 대기, 사용 기록 `aiUsageLogs`·`aiActionLogs`. 같은 원칙(AI 는 읽기·초안, 확정은 사람) |

## 4. 도메인 Core 패키지 대조 (30개)

| 분류 | 패키지 | 판단 |
| --- | --- | --- |
| Retail 에 이미 있음 | content-core·asset-copy-core(콘텐츠 원본·사본·출처), operator-core(운영 신호), action-log-core(작업 실행 기록 = `jobs.ts` `recordJobRun`), mail-core(Retail outbox 가 더 튼튼), payment-core(구독 결제·환불 상태), ai-core(도구·승인 대기·사용 기록), hub-core·store-ui-core·shared-space-ui·store-products-ui(메뉴·화면), tablet-kiosk-core·screen-content-core(태블릿·화면), forum-core·organization-forum(커뮤니티·협업체 게시판), market-trial(펀딩·캠페인·모집), security-core·auth-core(권한), appearance-system(디자인 토큰) | 유지 |
| 생각을 들일 만함 | **file-understanding-core**(머리글 구조 지문·신뢰도) | 도입 3 |
| | ai-prompts(지시문 한 곳) | Retail 은 시스템 지시문이 1개(`modules/ai.ts` `systemPrompt`)와 업무 안내(`ai/knowledge.ts`)뿐이라 이미 한 곳. 들이지 않음 |
| | ai-policy(전역→서비스→사업체 AI 한도) | 대표자 결정 후보(8-2 'AI 비용 상한'과 같음) |
| | store-asset-policy-core(기한 있는 필수 자료) | 공급자·협업체가 기한 있는 필수 자료를 매장에 내려야 할 때만. 지금은 필요 없음 |
| | store-core(판매 자료 규칙형 분석) | 약국에서 쓰는 곳 0. Retail `workspace.ts` 처리 신호·`store-data.ts` 발주 추천으로 충분 |
| 관련 없음 | cms-core(워드프레스형 CPT), block-renderer, digital-signage-core(재생 목록·일정), lms-core·organization-lms·interactive-content-core(교육·설문), guide-catalog(Retail 은 `mcp-reference.ts`·`chatgpt-guide.ts`) | 들이지 않음 |

- 약국에서 **쓰는 곳이 0인 패키지**: store-core, content-core, hub-core, organization-forum, organization-lms, auth-core, operator-core, admin-ux-core. 참고만 한다.

## 5. Retail 현재 구조 점검 (도입 전)

- 계층: `packages/shared`(계약·zod) → `apps/api/src` 기반(`db`, `http`, `policy.ts`, `notify.ts`, `audit.ts`, `mail/`, `storage.ts`, `billing/`, `content/`, `design/`) → `modules/*`(업무 30개) → 통로(`app.ts`, `mcp.ts`, `ai/tools.ts`, `ai/pending.ts`, `jobs.ts`, `scripts/`).
- **거꾸로 된 의존 3곳**(기반이 업무 모듈을 가져옴):
  - `account.ts` → `modules/support.ts` `soleOwnedOrgs`
  - `ops-alerts.ts` → `modules/support.ts` `adminOverview`
  - `http/rate-limit.ts` → `modules/public-pages.ts` `temporaryErrorPage`
- 업무 모듈끼리 가져오기 13곳(예: `catalog → ordering`, `ordering → coop`, `cooperation → content`, `public-pages ↔ site`). 약국 규칙(Extension 끼리 금지)을 그대로 적용하면 같은 기능을 두 번 쓰게 된다. Retail 은 **허용 목록**으로 지금 관계를 고정하고, 새 관계는 목록을 고쳐야만 생기게 한다(순환은 금지).
- 통로(`mcp.ts`, `ai/tools.ts`)가 업무 모듈을 부르는 것은 설계대로다(화면·AI 가 같은 업무 함수를 씀).

## 6. 도입 계획 (이번 PR 하나로 묶음)

| 묶음 | 내용 | 시험 |
| --- | --- | --- |
| 도입 1 Core 등록부 | `docs/architecture/RETAIL-CORE-REGISTRY-V1.md`(영역·경로·등급·변경 규칙), `scripts/core-paths.mjs`(기계용 목록), CI 단계: 목록 경로 존재 확인 + PR 에서 바뀐 Core 경로를 실행 요약에 표시(차단 아님) | 스크립트 자체 시험 |
| 도입 2 계층 점검 | `scripts/check-layers.mjs`: 기반→업무 모듈 금지, 업무 모듈 간은 허용 목록만, 순환 금지, `packages/shared` → `apps/*` 금지, 웹 → API 소스 금지. 거꾸로 된 3곳을 기반으로 내림 | CI(Typecheck 작업에 추가), 기존 API 시험 |
| 도입 3 엑셀 양식 기억 | 머리글 구조 지문(머리글 이름 정규화 + 칸 수) → 사업체·용도별 칸 맞춤 저장·불러오기. 표 `sheet_layouts`(마이그레이션 0033), API `GET/PUT /api/org/sheet-layouts`, 화면 4곳(상품 엑셀 취급·공급자 상품 올리기·송장 CSV·판매 자료) | API 시험(격리·권한), 화면 시험 |
| 도입 4 변경 절차 | Core 경로를 바꾸는 PR 은 소비처 표(가져오는 파일·API 주소·화면)를 PR·CHECK 에 적는다. CLAUDE.md 에 한 줄 | — |
| 디자인 잔여 | 7장 | design 점검 |

## 7. 디자인 시스템 최신 대조

- 약국 `709b07fc`(Retail 디자인 조사 기준) 이후 `6660979b` 까지 4개 커밋 중 **디자인 변경 없음**(토큰·부품·규칙 문서·접근성·반응형 모두 그대로). 다음 대조는 `6660979b` 부터 한다.
- Retail 계획에서 남은 것 중 이번에 마무리: ① 한글 입력 중 Enter 처리 막기 규칙(`isComposing`)과 점검 ② 업무 본문 폭(기준서 1280px, 코드 `.work-main` 1240px) 일치 ③ 아이콘 규칙 한 줄 ④ 업무 홈 순서(기준서 "상태→처리할 일→지표→바로 가기", 실제 "처리할 일→처음 해 둘 일→요약")를 기준서에 맞게 적음.
- 계속 미룸(대표자 결정 DS-D4·D5 등 유지): 쪽 번호 목록, 짧은 알림(토스트), 휴대폰 아래 메뉴, 서식 편집기, 화면 캡처 비교. 남은 목록의 `DataTable` 전환은 화면을 고칠 때 함께.

## 8. 대표자 결정 후보

| 항목 | 내용 | 권장 |
| --- | --- | --- |
| 매장별 기능 끄기 | TV·태블릿·홈페이지·PC 연결 등 쓰지 않는 기능을 매장이 메뉴에서 숨김(약국 `store_capabilities` 의 작은 형태: 사업체에 기능 목록 칸 1개) | 실제 매장 의견을 들은 뒤. 지금은 하지 않음 |
| 사업체별 AI 사용 한도 | 하루·월 요청 수 또는 비용 상한(약국 ai-policy) | 8-2 기존 항목, Gemini 를 켤 때 함께 |
