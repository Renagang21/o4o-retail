# IR-O4O-RETAIL-CORE-EXTENSION-ADOPTION-V1 — Retail 적용 적합성 조사 (STAGE 2)

- 작성: 2026-12-11, Retail 개발 세션. 계획: PLAN-O4O-CORE-EXTENSION-CROSS-PLATFORM-EVOLUTION-V1 STAGE 2
- 근거: [STAGE 1 약국 전체 조사](IR-O4O-PHARMACY-CORE-EXTENSION-FULL-AUDIT-V1.md)(약국 `6660979b`), Retail main `1e98d7c` 코드
- 범위: 약국 항목마다 Retail 대응을 찾아 6가지로 나누고, 도입할 것은 단계별 WO 로 묶는다. 디자인 시스템은 [IR-O4O-RETAIL-FULL-DESIGN-SYSTEM-ADOPTION-V1](../design/IR-O4O-RETAIL-FULL-DESIGN-SYSTEM-ADOPTION-V1.md)에서 다루며 여기서는 겹치지 않게 남은 것만 적는다(7장).

## 1. 결론

- **그대로 도입은 0건.** 약국은 Express·TypeORM·여러 서비스·여러 화면 앱, Retail 은 Fastify·drizzle·Better Auth·한 서비스·한 화면 앱이다. 약국의 실제 Core 는 api-server 안에 serviceKey·약국 기본값(예: `service_key` 기본 'kpa', 상품 원장의 식약처 칸)과 섞여 있어 코드를 옮길 수 없다. 들이는 것은 **계약의 모양과 원칙**이고, 코드는 Retail 안에 새로 짓는다(약국 저장소·DB·인증 실행 의존 없음).
- **Retail 은 이미 같은 결론의 작은 형태다**: 경로 손등록(`app.ts`), 권한 한 표(`http/permissions.ts`), 메뉴 한 정의(`shell/workspaceMenu.tsx`), 업무 함수를 화면·내장 AI·외부 AI 가 같이 씀, 협업체 기능 설정(`CoopFeatures`), 구독 상태 제한, 메일 보낼 함·감사 기록·정기 작업 기록. 많은 항목이 'Retail 기존 구현 유지'다.
- **약국보다 낫게 할 수 있는 것**: 약국은 계층 방향을 문서로만 정했다. Retail 은 CI 로 막는다(WO-A 에서 구현).

## 2. 분류 요약

| 분류 | 항목 |
| --- | --- |
| 그대로 도입 | 없음 |
| Retail 에 맞게 수정 도입 | ① Core 등록부·변경 표시(약국 core-paths·라벨 → Retail core-paths·CI 요약) ② 계층 방향 자동 점검(약국에 없음, 원칙을 강제로) ③ 파일 이해 구조 지문 → 엑셀 양식 기억 ④ 외부 AI(MCP) 도구 공통층(도구 등록 계약·영역별 도구 파일·호출 기록·응답 크기 한도) ⑤ AI 업무 확장 계약(첫 단발 AI 업무 기능과 함께) |
| 설계 원칙만 도입 | 업종 속성은 공통 상품의 1:1 확장표·판정 기준 열은 하나 / 구성 루트(Core 는 확장을 모르고 한 곳에서 묶음) / Source Adapter 명시 주입(묵시적 대체 없음) / 사본은 값 복사 + 출처, FK·자동 동기화 없음 / 주문 행 생성은 한 함수 / 역할 목록은 서버가 정본, 화면은 따르고 시험으로 맞춤 / 같은 (사용자, 역할) 활성 행 하나 + 이력 / 매장 주소 변경 이력·은퇴 주소 재사용 금지 / 결제 결과 불명확 오류 분리 / 기능 켜기는 목록 + 사업체별 행(유료 권한과 묶지 않음) / 공용 모듈 변경 절차(소비처 조사) / 넓히기→옮기기→좁히기 |
| Retail 기존 구현 유지 | 인증·권한(Better Auth + 권한 표 + `requireOrg`), 조직(사업체 종류·소속), 매장·공급자·협업체 업무, 펀딩·캠페인·모집, 결제·구독, 메일(outbox 가 약국보다 튼튼)·알림, 감사·작업 기록(기록 표 하나), 운영자 화면, 콘텐츠·자료 사본(이미 출처·값 복사), 태블릿·QR·TV 공개 화면, 커뮤니티, 공통 UI(디자인 시스템), 한 화면 앱 구조, 공통 계약(`packages/shared`) |
| 향후 검토 | 매장별 기능 끄기(대표자 결정) / 사업체별 AI 사용 한도(예약→확정, Gemini 켤 때) / QR 대상에 화면 추가·대상당 QR 하나 / 사이니지 재생 목록·일정·강제 배포 / 다중 상품 식별자(묶음·낱개 바코드가 실제로 생길 때) / 매장 판매 정책(B2C) / 실시간 알림 푸시 / 기한 있는 필수 자료(store-asset-policy) / 교육(LMS) / ChatGPT 결과 화면(위젯) |
| 도입 불필요 | 매니페스트·확장 등록부·수명주기·동적 로더·CPT 등록부·파트너 SDK·웹훅(약국도 철거·미구현) / 서비스 목록·서비스 간 권한 차단(security-core)·역할 접두사(한 서비스) / 공용 화면 패키지(앱 하나) / 프로세스 안 이벤트 허브 / B2B 결제 연동 발주·매장 기능별 유료 이용권(확정 정책과 충돌: 발주 대금은 O4O 밖, 단일 구독) / 이름만 Core 인 패키지(store-core·operator-core·hub-core·content-core·auth-core·admin-ux-core·organization-forum·organization-lms) / cms-core(워드프레스형) / 프로모션 슬롯 공통 UI(미구현) |

## 3. 도입 대상 상세

### 3-1. Core 등록부·변경 표시 (수정 도입) — WO-A

| 항목 | 내용 |
| --- | --- |
| 원본 | `scripts/ci/core-paths.mjs`, `.github/CODEOWNERS`, `scripts/ci/__tests__/core-paths.test.mjs`, `scripts/ci/pr-overlap.mjs`, `docs/baseline/O4O-CORE-REGISTRY-V1.md` |
| 약국 사용처 | Ready PR 마다 `core-change` 라벨, CODEOWNERS 리뷰 요청(강제 아님) |
| Retail 대응 | 없음(CHECK 문서로만 관리) |
| 필요성 | 업종·협업체가 늘수록 공통 계약 변경이 여러 업무에 퍼진다. 바뀐 Core 를 PR 에서 바로 보이게 한다 |
| 재사용 | 모양만. 라벨 대신 CI 실행 요약(저장소 쓰기 권한을 늘리지 않음), CODEOWNERS 없음(개발 세션 하나) |
| 의존성 | 없음(node 스크립트) |
| 정책 차이 | 등급은 A·B 만(C 분리 후보 없음) |
| API·DB | 없음 |
| 보안·권한 | CI 권한 그대로(`contents: read`) |
| 범위·검증 | `scripts/core-paths.mjs`, `docs/architecture/RETAIL-CORE-REGISTRY-V1.md`, CI 'Structure check'. 목록 경로 존재·문서 일치 확인 |

### 3-2. 계층 방향 자동 점검 (수정 도입: 약국 원칙을 강제로) — WO-A

| 항목 | 내용 |
| --- | --- |
| 원본 | 약국 `CLAUDE.md:73`(Core→Extension→Feature→Service, 역방향 금지), `EXTENSION-GENERAL-GUIDE`(확장끼리 금지). 강제 장치 없음(`appstore-guard.ts:242` 빈 껍데기) |
| Retail 대응 | 규칙 없음. 기반이 업무 모듈을 가져오는 곳 3곳, 업무 모듈끼리 관계 16개 |
| 필요성 | 업종·협업체 확장을 더할 때 Core 가 확장을 알게 되는 것을 막는다 |
| 방식 | `shared → 기반 → modules/* → 통로` 아래로만, 업무 모듈끼리는 허용 목록(`MODULE_LINKS`)만·순환 금지, shared→앱·웹→API 소스 금지 |
| API·DB | 없음. 역의존 3곳을 기반 쪽으로 옮김(`soleOwnedOrgs` → `account.ts`, 요청 제한의 공개 안내 화면은 `app.ts` 가 주입, 운영자 알림은 `modules/ops-alerts.ts` 로) |
| 검증 | 위반을 일부러 넣어 실패 확인, API 시험 327개 통과 |

### 3-3. 엑셀 양식 기억 (파일 이해 구조 지문, 수정 도입) — WO-A

| 항목 | 내용 |
| --- | --- |
| 원본 | `packages/file-understanding-core/src/fingerprint.ts`·`profile.ts`(머리글 구조 지문·신뢰도) |
| 약국 사용처 | api-server 8곳(상품 대량 등록 분석) |
| Retail 대응 | 머리글 정규식 자동 추정(`apps/web/src/sheet.ts` `guessColumn`)만. 사람이 고친 칸 맞춤은 기억하지 않음 |
| 필요성 | 매장 POS·공급자 상품표는 같은 양식을 반복해서 올린다. 자동 추정이 못 맞춘 칸을 매번 다시 고른다 |
| 재사용 | 생각만. 지문 = 정규화한 머리글 이름을 정렬한 목록의 sha256(칸 순서가 바뀌어도 같음), 칸 맞춤은 머리글 이름으로 저장 |
| 의존성 | 없음 |
| API·DB | 표 `sheet_layouts`(마이그레이션 0033, 사업체·용도·지문 기본키, 용도마다 최근 20개), `POST /api/org/sheet-layouts/find`·`POST /api/org/sheet-layouts` |
| 보안·권한 | 머리글 이름만 저장(행 내용 없음). 용도별 권한: 취급상품 `listings.write`, 공급 상품 `offers.write`, 판매·재고 `sales.write`(직원 제외). 사업체 격리 |
| 범위·검증 | 화면 3곳(엑셀로 추가·공급 상품 올리기·판매·재고). API 시험 3개(격리·권한·순서 무관·20개 보관), 화면 시험 1개(못 맞춘 칸을 한 번 고르면 순서 바뀐 같은 양식에서 불러옴) |

### 3-4. 외부 AI(MCP) 도구 공통층 (수정 도입) — WO-B

| 항목 | 내용 |
| --- | --- |
| 원본 | 약국 `modules/external-ai/mcp/*`, `adapters/registry.ts`(어댑터 등록부·출력 스키마·호출 기록·용량 제한) |
| Retail 대응 | `apps/api/src/mcp.ts` 한 파일(809줄)에 도구 36개, 쓰기 도구 감사 기록은 감싸기 한 곳(`mcp.ts:291`), 도구 설명 계약은 `mcp-reference.ts` + 시험 |
| 필요성 | 업종·협업체 도구가 늘면 한 파일이 계속 커지고 Core(인증·범위·기록)와 업무 도구가 섞인다 |
| 방식 | Core: 도구 정의 계약(이름·범위·권한·힌트·입력 스키마·처리), 인증·범위 확인, 쓰기 감사, 응답 크기 한도. Extension: 영역별 도구 파일(상품·발주·거래장·콘텐츠·협력·PC·협업체·문의) |
| API·DB | 외부 계약(도구 이름·입력·응답) 그대로. DB 없음 |
| 보안·권한 | 범위·권한 확인을 등록 한 곳으로 모아 빠뜨림을 막음(시험으로 확인) |
| 검증 | 기존 MCP 시험(`mcp.test.ts`·`chatgpt-plugin.test.ts`·`mcp-rate-limit.test.ts`·참고 문서 시험) 그대로 통과 |

### 3-5. AI 업무 확장 계약 (수정 도입, 시기 조건) — WO-C

| 항목 | 내용 |
| --- | --- |
| 원본 | `packages/ai-core/src/contracts/ai-extension.contract.ts`, `orchestration/run-extension.ts`, `services/ai-extensions/policy-runtime.ts` |
| 약국 사용처 | 비시험 9곳(번역·상품 정정 초안·상담·뉴스 등) |
| Retail 대응 | 대화형 내장 AI(`modules/ai.ts` + `ai/tools.ts`, 쓰기는 `ai/pending.ts` 승인 대기). 단발 AI 업무(문안 초안·번역 등)는 아직 없음 |
| 판단 | 소비처 없이 계약만 만들면 '공통화를 위한 공통화'다. **첫 단발 AI 업무 기능을 만들 때 함께** 계약(`prepare/parse` + 호스트 `authorize/record`, 조회·초안만, 원문 없는 기록)으로 짓는다 |
| 정책 | 운영 Gemini 꺼짐(대표자 결정 대기). AI 사용 한도는 향후 검토 |

## 4. 설계 원칙만 도입 — Retail 기준서 반영 위치

| 원칙 | 약국 근거 | Retail 반영 |
| --- | --- | --- |
| 업종 속성은 공통 상품의 1:1 확장표, 판정 기준 열은 하나 | `ProductDrugExtension.entity.ts`, `product-drug-extension.service.ts:76-160` (확장 정책 열이 저장만 되는 반면교사 포함) | Core 등록부 5장. 첫 업종 확장 때 적용 |
| 구성 루트: Core 는 확장을 모르고 한 곳에서 묶음 | `shared-space-ui/src/cooperation/core.ts`, `extensions/index.ts` | 등록부 1장 계층 규칙(Core→모듈 금지 CI) |
| Source Adapter 명시 주입 | `store-public-tablet-content-source.ts`, `store-public-screen-set-resolve.ts` | 등록부 5장. 공개 화면 자료 원천이 늘 때 |
| 사본 = 값 복사 + 출처 | ADR §5, `asset-copy-core` | 이미 같음(`copiedFromAssetId`, origin) |
| 주문 행 생성 한 함수 | `CHECKOUT-STABLE-DECLARATION-V2` | 발주는 `ordering.ts` 한 곳(이미 같음) |
| 역할 목록은 서버가 정본 | `config/operator-role-catalog.ts` + 동기 시험 | STAGE 4 후보(웹 메뉴의 역할 목록이 서버 권한 표와 중복) |
| 기능 켜기 = 목록 + 사업체별 행(유료와 무관) | `packages/capabilities`, `store_capabilities` | 향후 검토(대표자 결정) |
| 공용 모듈 변경 절차 | `O4O-SHARED-MODULE-CHANGE-PROTOCOL-V1` | CLAUDE.md·AGENTS.md·등록부 2장(소비처 표) |

## 5. 단계별 WO (STAGE 3)

| WO | 내용 | PR | 상태 |
| --- | --- | --- | --- |
| WO-O4O-RETAIL-CORE-EXTENSION-ADOPTION-A | Core 등록부·계층 점검·역의존 정리·엑셀 양식 기억·디자인 잔여·AGENTS.md·CLAUDE.md 구조 규칙 | 이번 PR | 구현·자동 시험 통과 |
| WO-…-B | MCP 도구 공통층(도구 등록 계약·영역별 도구 파일·응답 크기 한도) | 다음 PR | 구현·자동 시험 통과 |
| WO-…-C | AI 업무 확장 계약 | 첫 단발 AI 업무 기능과 함께 | 조건부 |

- STAGE 4(Retail 전체 재조사)는 WO-A·B 가 병합된 뒤의 코드로 한다. 미리 보인 후보: 웹 메뉴 역할 목록과 서버 권한 표 중복, 업무 모듈 16개 관계 중 공통 함수로 내릴 것, 공개 화면 자료 원천, 업종 확장 지점.

## 6. 대표자 결정 후보

| 항목 | 권장 |
| --- | --- |
| 매장별 기능 끄기(TV·태블릿·홈페이지·PC 연결 메뉴 숨김) | 실제 매장 의견 뒤. 지금은 하지 않음 |
| 사업체별 AI 사용 한도 | 8-2 기존 항목, Gemini 를 켤 때 함께 |

## 7. 디자인 시스템과의 관계

- 약국 `709b07fc` 이후 `6660979b` 까지 디자인 변경 없음. 다음 대조는 `6660979b` 부터.
- WO-A 에서 남은 것 마무리: 한글 입력 중 Enter 무시 규칙(`a11y.ts` `isImeComposing`, 자동 점검), 업무 본문 폭 기준서대로 1280px, 아이콘 규칙, 홈 순서를 실제와 맞춤.
- 계속 미룸: 쪽 번호 목록·토스트·휴대폰 아래 메뉴·서식 편집기·화면 캡처 비교(대표자 결정 DS-D4·D5 유지). 남은 표의 `DataTable` 전환은 화면을 고칠 때.
