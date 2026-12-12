# IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-AUDIT-2-V1 — ChatGPT 심사 전 2차 전수 조사

- 날짜: 2026-12-12 · 작성: 개발 1
- 기준: 최신 main `d58438d`(R1 #68·R2 #70·호출 상태 API #71 포함, 운영 배포 성공) + 병합 대기 #73(연결 풀 보호, CI 8단계 통과)·#72(개발 2, R2-9 포함)
- 갱신(2026-12-12): main `f391e0f` 기준으로 다시 맞춤 — #73·#74·#72·#76·#77 병합, #77 까지 운영 배포 성공(deploy 48964141195). **최종 인계는 [CHATGPT-SUBMISSION-FINAL-HANDOVER-V1](../operations/CHATGPT-SUBMISSION-FINAL-HANDOVER-V1.md)**, 방침 제2판 최종안은 [PRIVACY-POLICY-V2-FINAL-DRAFT](../legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md)
- 대조 대상: [1차 IR](IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1.md) P0~P3, [WO R1·R2 결과](../work-orders/WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1.md)
- 분류: **해결 완료**(코드·시험으로 확인) / **부분 해결**(코드는 끝, 운영 적용·다른 세션 작업 남음) / **미해결**(제출 전에 필요) / **심사 이후 개선**
- 실제 OpenAI 심사 신청은 하지 않았다.

## 0. 결론

> **갱신(2026-12-12, 병합·배포 세션 보고):** 심사 환경을 운영에 다시 만들었다(cleanup 48956106323 → apply 48956555957, check: 사업체 5곳 sandbox·notSandbox 0, isolation-check leaks 0). 막는 항목은 아래 5개 중 '심사 환경'이 빠지고 도메인 확인만 남았다.

**지금은 심사 신청 불가.** 개발팀이 고칠 코드 차단 항목은 모두 해결했다(P0 코드 6건, P1 21건 모두 — R2-9 는 개발 2 #72 로 해결. 이후 #77 로 로그인 복귀 주소 검증도 보강). 신청을 막는 것은 **대표자·운영 항목 5개**다.

| 막는 항목 | 근거 | 담당 |
| --- | --- | --- |
| 개인정보처리방침 제2판 게시 | 운영 `/api/public/policies/privacy` 제1판 본문에 임시 문구 3곳(제6조 수탁업체, 제9조 국외 이전, 제15조 보호책임자), ChatGPT·OpenAI(국외 이전) 고지 없음 | 대표자(값 P1~P4·전문가 검토 E1~E4) → 게시 |
| 시연 영상 주소 | `build-chatgpt-plugin-zip.mjs --submit` 이 `review.demo_recording_url` 하나로만 실패 | 대표자 녹화 → 개발 1 반영 |
| OpenAI 개발자(사업자) 인증 | 확인 기록 없음 | 대표자 |
| 도메인 확인 | **심사 환경은 생성 완료(2026-12-12, 아래 갱신)**. `/.well-known/openai-apps-challenge` 404(`OPENAI_APPS_CHALLENGE` 미설정) | 대표자(제출 화면 값) → 병합·배포 세션 |
| 실제 ChatGPT 연결 시험 T1~T13·사례 8개 | 실행 기록 없음 | 대표자 + 개발 1 |

위 다섯이 끝나고 실제 시험이 통과하면 신청할 수 있다. 순서는 6장.

## 1. 특별 확인 11항목

| 항목 | 결과 | 분류 | 근거 |
| --- | --- | --- | --- |
| 최종 ChatGPT 도구 수·목록 | **55개**(읽기 38·쓰기 17). 일반(Claude 등) 60개, 차이는 PC 5개 | 해결 완료 | `mcpToolCatalog('chatgpt')`, 근거표 `docs/reference/CHATGPT-SUBMISSION-TOOLS.md`(코드 생성, 시험이 일치 확인). 전체 목록 부록 A |
| 개인정보 노출 | 결과에서 사용자 ID·이메일·`*By`·해시·revision·연결 식별값 제거, 발주 목록 배송지 제외, 알림 4칸 | 해결 완료 | `presubmit-r1.test.ts`(전 도구 결과 키 검사) 통과 |
| 상품 취급 제외 정책 | 담배·니코틴·의약품 전체 경로 제외(기존 자료 보존), ChatGPT 추가 제한 | 해결 완료 | 시험 통과, 운영 `review-env policy-scan` 결과 0건(병합·배포 세션) |
| OAuth·토큰 갱신 | DCR·PKCE·보호 자원 메타데이터 운영 200, `/mcp` 401 + `WWW-Authenticate resource_metadata`, 갱신 회전 재사용 30초·같은 토큰 동시 갱신 순서화·토큰 한도 | 해결 완료(코드) / 실제 ChatGPT 1시간 뒤 갱신(T7)은 미검증 | `oauth-refresh-pool`·`presubmit-r1` 시험, 운영 `.well-known` 4종 직접 조회 |
| ChatGPT·Claude 도구 구분 | OAuth 클라이언트 콜백(`chatgpt.com`)·CIMD 로 판정, ChatGPT 는 PC 5개를 목록·호출 모두 제외, 안내문에서도 PC 항목 제외 | 해결 완료 | 시험 통과. **이번 보완:** 안내 번호가 ChatGPT 에서 11 이 비던 것 → 차례 번호 |
| 시험·심사용 사업체 격리 | `organizations.sandbox` 로 공용 목록·운영자 집계 제외 | 해결 완료(코드) / 운영 isolation-check 는 심사 자료 생성 뒤 다시 | `review-sandbox`·`review-seed*` 시험 |
| 심사 환경 정상 동작 | 운영 생성 완료, check·isolation-check 통과 | 해결 완료(갱신) | apply run 48956555957, sandbox 5·leaks 0 |
| 제출 패키지 = 실제 도구 | SKILL·양성 사례 5개의 도구 이름이 모두 ChatGPT 55개 안 | 해결 완료 | **이번 보완:** 패키지 시험이 일반 60개 기준이라 PC 도구가 들어가도 통과했음 → ChatGPT 묶음 기준으로 강화 |
| 개인정보처리방침 제2판 | 초안(`docs/legal-review/DRAFT-PRIVACY-POLICY-V2-EXTERNAL-AI.md`)만, 미게시 | **미해결(대표자)** | 운영 제1판 임시 문구 2곳 |
| 실제 ChatGPT 연결 시험 준비 | 시험 항목 T1~T13·사례 8개·시연 순서(개발 2 `CHATGPT-REVIEW-DEMO-USER-FLOW-V1`, #72) 준비, 실행 전 | **미해결(실행)** | CHECK 4-2 |
| OpenAI 자동 검사 준비 | 모든 도구 3가지 표시 있음, 설명 길이·필수 주소 시험, `--submit` 엄격 검사 | 부분 해결 | 영상 주소·도메인 확인 값만 남음. **이번 보완:** 확인 응답 `no-store`, 스크립트 없이 여는 검사기도 법적 고지를 읽게 함 |

## 2. 1차 IR P0 대조

| 번호 | 내용 | 분류 | 근거 |
| --- | --- | --- | --- |
| P0-1 | workspace 사용자 ID·이메일 | 해결 완료 | R1-1, `user:{name}` |
| P0-2 | 결과의 내부 사용자 ID | 해결 완료 | R1-2 공통 정리·공통 시험 |
| P0-3 | 연결 식별값·기록 메타데이터 | 해결 완료 | R1-3 |
| P0-4 | 도구 표시 불일치·읽기 도구의 숨은 쓰기 | 해결 완료 | R1-4, 55개 모두 표시, 쓰기 11개 destructive |
| P0-5 | 구독·요금 문구 | 해결 완료 | R1-5 |
| P0-6 | PC 범용 실행기 | 해결 완료 | R1-6, ChatGPT 55개·`pc:use` 미요청 |
| P0-7 | 방침 제2판 게시 | **미해결(대표자)** | 1장 |
| P0-8 | 시연 영상 | **미해결(대표자)** | `--submit` 실패 사유 1건 |
| P0-9 | 개발자 인증 | **미해결(대표자)** | — |
| P0-10 | 심사 환경·도메인·스캔 | **부분 해결** | 심사 환경 운영 생성 완료(갱신). `OPENAI_APPS_CHALLENGE`·포털 스캔 남음 |
| P0-11 | 실제 연결 시험 | **미해결** | — |

## 3. 1차 IR P1 대조

| 번호 | 분류 | 근거 |
| --- | --- | --- |
| P1-1 발주 목록 배송지 | 해결 완료 | R1-7 |
| P1-2 알림 원문 | 해결 완료 | R1-5 |
| P1-3 합계 잘림 | 해결 완료 | R2-1(501건 시험) |
| P1-4 쪽 넘김 | 해결 완료 | R2-2 |
| P1-5 덮어쓰기 동시성 | 해결 완료 | R2-3 |
| P1-6 빈 재고 칸 덮어쓰기 | 해결 완료 | R2-4 |
| P1-7 모집 결정 확인 카드 | 해결 완료 | R2-5 |
| P1-8 선언·실제 결과 | 해결 완료 | R1-9 |
| P1-9 업무 안내 주제 | 해결 완료 | R2-6 |
| P1-10 쓰기 결과 사업체 | 해결 완료 | R1-8 |
| P1-11 반복 질문 | 해결 완료 | R2-7 |
| P1-12 onboardingSkill·사업체 0개 | 해결 완료 | R2-7 |
| P1-13 마무리 주소 | 해결 완료 | R2-8 |
| P1-14 웹 연결 안내 문구 | 해결 완료(갱신) | R2-9 개발 2 #72 병합·배포(87671de). AI 연결 화면 문구·협업체 안내·`/signup?next=` |
| P1-15 심사자 로그인 | 해결 완료 | R1-11, e2e |
| P1-16 갱신 토큰 재사용 | 해결 완료 | R1-10 |
| P1-17 토큰 한도 | 해결 완료(코드) / 운영 429 0건은 공개 뒤 확인 | R1-10, CHECK 4-2 |
| P1-18 금지 품목 | 해결 완료 | R1-12, 운영 조사 0건 |
| P1-19 심사 자료 빈 결과 | 해결 완료(갱신) | R2-11 자료로 운영 생성(홈페이지·모집·확정 명세서·판매 30일 등) |
| P1-20 일괄 추가 | 해결 완료 | R2-10 `add_listings` |
| P1-21 commerce 설명 | 해결 완료 | R1-13 |

## 4. 1차 IR P2·P3 대조

| 항목 | 분류 | 메모 |
| --- | --- | --- |
| `--submit` 엄격 검사 | 해결 완료 | R1-13 |
| '연결된 AI' 마지막 사용 시각 | 해결 완료(갱신) | API #71 + 화면 #72(`/my/ai`·처음 시작하기·관리자 연결 현황이 `AiConnectionStatus`·`AiConnectionSummary` 사용, '실시간·접속 중' 표현 없음) |
| 공개 법적 화면 JS 없이 빈 화면 | **해결 완료(이번)** | `index.html` noscript → `/api/public/policies/{privacy,terms}/text`(지금 판 원문 글). 화면 서버 렌더는 하지 않음 |
| 도메인 확인 `Cache-Control: no-store` | **해결 완료(이번)** | P3 |
| release_notes 첫 공개 문장 | 해결 완료 | R1-13 |
| longDescription 절대 표현·사용 조건 | 해결 완료 | "never" 0건, 기존 계정·활성 사업체 조건 문장 있음 |
| 출력 정리(상대 ID·시각·seenAt) 나머지 | 심사 이후 개선 | 개인정보 아님(업무 ID) |
| 목록 상한 표시·오류 nextAction 다듬기 | 심사 이후 개선 | |
| 감사 중복·감사 범위·730일 방침 기재 | 심사 이후 개선 | 730일 문구는 방침 제2판 초안에 포함 |
| `import_requests` 만료 정리 | 심사 이후 개선 | 보존기간 정리 작업에 추가 예정 |
| 이용약관 외부 AI 책임 문장 | 심사 이후 개선(전문가 검토) | |
| OAuth 등록 한도·콜백 허용 목록·10분 안내 | 심사 이후 개선 | 공개 전 운영 수치로 조정 |
| 업무 확장(확인 대기 방식) | 심사 이후 개선 | 대표자 정책 결정 필요 |
| keywords·작은 composerIcon·category 대조·CIMD·180일 만료 경보·ChatGPT 쪽 연결 해제 안내 | 심사 이후 개선 | |
| 구독·결제·펀딩·캠페인 MCP 미개방, 실시간 호출 알림·위젯 없음 | 하지 않음(정책) | |

## 5. 이번 보완 (개발 결함)

| 결함 | 고침 | 시험 |
| --- | --- | --- |
| 패키지 시험이 일반 60개로 도구 이름을 확인 → SKILL·사례에 PC 도구가 들어가도 통과 | ChatGPT 묶음 55개로 확인 | `chatgpt-plugin.test.ts` |
| ChatGPT 안내문 번호가 10 → 12(PC 항목 빠짐), 원본에 `9-1.` | 내보낼 때 차례 번호로 다시 매김 | `presubmit-r1.test.ts` 두 연결 종류 모두 1..N |
| 도메인 확인 응답에 캐시 지시 없음 | 200·404 모두 `no-store` | `mcp.test.ts` |
| 공개 법적 화면이 스크립트 없이 비어 있음(자동 검사·검색기) | `GET /api/public/policies/:kind/text` 추가(내려받기와 같은 글, 첨부 아님), `index.html` noscript 링크 | `legal.test.ts` |

새 마이그레이션·환경변수 없음. 새 공개 API 1개(넓히기, 기존 응답 변경 없음).

### 5-1. 이후 병합된 보완 (2026-12-12 갱신)

| PR | 내용 | 심사 관련 | 검증 |
| --- | --- | --- | --- |
| #73 | 외부 AI 호출 기록이 DB 연결 묶음을 막지 않게(동시 쓰기 상한·바쁘면 건너뜀) | 공개 뒤 호출이 몰릴 때 업무 응답 보호 | CI 8단계, 운영 배포 |
| #76 | 호출 기록 시험을 '실제 동시 호출'과 '조용해진 뒤'로 나눔(간헐 실패 원인 제거, 동시 호출 검증 수준 유지·강화) | — | CI 8단계, main CI(d727009) 8단계 |
| #72 | (개발 2) R2-9 웹 연결 안내, AI 연결 상태 화면 연동 | P1-14 해결 | CI 8단계, 운영 배포 |
| **#77** | **(개발 2) 로그인·가입 뒤 복귀 주소 검증 보강(safeNext → 공통 `safeRedirectTarget`)** | 열린 리다이렉트 방지(로그인 화면을 거친 외부 사이트 유도) | 아래 |

**#77 보안 개선 결과** (대표자 승인 WO-O4O-RETAIL-SAFE-REDIRECT-SECURITY-FIX-V1, 개발 2 수정·개발 1 교차 검토)

- 전에는 `/` 로 시작하고 `//` 가 아니면 그대로 받았다. 그래서 `/\evil.com` 처럼 브라우저가 다른 사이트로 해석하는 값, 탭·줄바꿈이 섞인 값, 정규화 뒤 `//` 가 되는 경로를 막지 못할 수 있었다.
- 이제는 공통 함수 `packages/shared/src/redirect.ts` `safeRedirectTarget` 이 검사한다.
  - 역슬래시·제어문자·공백류가 들어간 값과 2048자를 넘는 값은 풀어 보기 전에 거절한다.
  - 브라우저와 같은 규칙(WHATWG URL)으로 풀어 본 뒤 같은 출처 경로만 받는다. 정규화 뒤 `//` 로 시작하면 거절한다.
  - 절대 주소는 같은 출처나 서비스 공간 주소일 때만, http·https 이고 계정 정보가 없을 때만 받는다.
  - 받을 수 없는 값은 기본 경로로 보낸다(`/`, `/signup` 은 `/my`).
- 시험: API `safe-redirect.test.ts`(받는 주소·거절 주소·결과 형태), e2e `redirect.spec.ts`(로그인 상태 `/signup?next=`, 이메일 로그인 뒤 next). 개발 2 보고로 API 529개·`consent.spec.ts`(연결 중 가입 → 동의 → ChatGPT 복귀 code·state) 통과.
- 교차 검토(개발 1): OAuth 연결 중 로그인은 서버 `loginPage` → better-auth 동의 화면 주소로 이어져 safeNext 를 거치지 않는다. 같은 출처 `/consent?…` 가 next 로 와도 쿼리가 보존된다. 소셜 로그인 `callbackURL` 은 서버 trustedOrigins 검사가 그대로다. **로그인·OAuth 복귀 계약과의 호환성 문제 없음.** 참고 사항(막는 사항 아님): 허용 출처가 http 면 http 도 통과한다(운영 공간 주소는 모두 https). 서버 리다이렉트에 쓸 때는 origin 을 설정값으로 넘긴다.
- 병합 f391e0f, 운영 배포 성공(deploy 48964141195). main CI 48963557498 8단계 성공.

## 6. 신청까지 순서

1. ~~병합: #73 → 이번 PR → #72. 배포.~~ **완료**(#77 까지 배포, 5-1).
2. 대표자: 방침 제2판 값(P1~P4) 확정 → 전문가 검토(E1~E4) → 관리자 화면에서 게시. 게시 뒤 `/api/public/policies/privacy/text` 에서 임시 문구 0 확인.
3. 대표자: OpenAI 개발자(가능하면 사업자) 인증.
4. ~~대표자 승인 → 병합·배포 세션: `review-env` cleanup-preview → cleanup → apply → check → isolation-check.~~ **완료(2026-12-12).** 이어서 ChatGPT 연결 새로 고침(R1·R2 도구 반영).
5. 대표자: OpenAI 제출 화면에서 도메인 확인 값을 받아 병합·배포 세션에 전달 → `OPENAI_APPS_CHALLENGE` 설정·배포 → 확인 200.
6. 대표자 + 개발 1: 실제 ChatGPT(개발자 모드) 연결 T1~T13, 양성 5·음성 3 사례 리허설 → CHECK 4-2 기록 → `review-env reset`.
7. 대표자: 심사 계정으로 시연 영상 녹화 → 주소 전달 → 개발 1 이 `plugin.json` 반영, `--submit` 통과 ZIP.
8. 대표자: 포털 업로드·Verify·도구 스캔 → 신청.

## 7. 심사 담당 세션(병합·배포 세션) 인계

- 제출물: `integrations/chatgpt-plugin/`(plugin.json·mcp.json·SKILL·로고). ZIP 은 `node scripts/build-chatgpt-plugin-zip.mjs --submit` 으로만 만든다(영상 주소가 들어가기 전에는 실패하는 것이 정상).
- 도구 근거표: `docs/reference/CHATGPT-SUBMISSION-TOOLS.md`(55개, 코드에서 생성). 포털 도구 스캔 결과와 이 표의 이름·수가 같아야 한다. 다르면 배포된 판이 main 과 다른 것이므로 제출을 멈춘다.
- 심사 환경 순서: cleanup-preview → (대표자 승인) cleanup → apply → check → isolation-check → 리허설 → reset. apply 전 DB 백업 단계는 워크플로가 한다.
- 도메인 확인: `OPENAI_APPS_CHALLENGE` 는 비밀값이 아니지만 저장소에 넣지 않고 운영 환경변수로만. 설정 뒤 `curl -i https://o4o-retail.co.kr/.well-known/openai-apps-challenge` 가 200·`cache-control: no-store`.
- 방침 확인: 게시 뒤 `https://o4o-retail.co.kr/api/public/policies/privacy/text` 에 `[게시 전` 문구가 없고 OpenAI(국외 이전) 항목이 있어야 한다.
- 제출 직전 재확인: 운영 policy-scan 0, isolation-check 통과, 실제 연결 T1~T13 결과가 CHECK 4-2 에 있음.
- 호출 상태: 관리자 연결 현황의 `ai.callStatus` 로 심사 중 오류 종류(request/access/limit/server)를 볼 수 있다. 혼잡할 때는 일부 기록이 생략되므로 마지막 호출 시각을 실시간 접속 상태로 보지 않는다.

## 8. 대표자 직접 수행사항

| 순서 | 할 일 | 넘겨 줄 것 |
| --- | --- | --- |
| 1 | 방침 제2판 값 확정(P1 수탁업체·P2 보호책임자 성명·직책·P3 국외 이전·P4 연락처) → 전문가 검토 → 관리자 화면 게시 | 게시 완료 알림 |
| 2 | OpenAI 개발자(사업자) 인증 | 완료 여부 |
| 3 | 운영 심사 자료 정리·생성 승인 | 승인(병합·배포 세션) |
| 4 | OpenAI 제출 화면의 도메인 확인 값 | 값(병합·배포 세션) |
| 5 | 실제 ChatGPT 연결 시험 참여(심사 계정 로그인·휴대폰 연결) | 화면 캡처 |
| 6 | 시연 영상 녹화(시연 순서: `docs/operations/CHATGPT-REVIEW-DEMO-USER-FLOW-V1.md`, 개발 2) | https 주소(개발 1) |
| 7 | 포털 업로드·Verify·스캔·신청 | — |

## 부록 A. ChatGPT 도구 55개

workspace, search_products, list_listings, list_orders, get_order, add_listing, add_listings, update_listing_price, create_order_draft, update_supplier_offers, match_products, request_products, submit_product_info, check_supplier_products, submit_supplier_products, prepare_trade_document, get_trade_document, list_trade_documents, list_contents, get_content, list_supplier_contents, save_content_draft, get_site_kit, save_site_draft, save_product_guide, list_recruitments, apply_recruitment, list_recruitment_applications, decide_recruitment_application, get_work_summary, get_org_profile, search_supply_offers, list_supplier_orders, get_supplier_order, list_cooperative_notices, list_my_cooperatives, list_coop_members, list_coop_notices, list_coop_supply_proposals, get_coop_order_summary, list_consult_requests, get_product_guide, get_trade_stats, get_store_sales, list_supplier_offers, get_work_guide, submit_improvement_request, list_improvement_requests, get_today_tasks, update_order_draft, get_order_analysis, get_supplier_order_analysis, list_my_supply_proposals, list_store_channels, complete_consult_request

- 쓰기 중 destructive(사용자 확인 필요) 11개: update_listing_price, update_supplier_offers, submit_supplier_products, prepare_trade_document, save_content_draft, save_site_draft, save_product_guide, apply_recruitment, decide_recruitment_application, update_order_draft, complete_consult_request
- ChatGPT 에서 빠진 5개(Claude 등 일반 연결만): get_pc_connection, request_pc_task, get_pc_task, run_pc_procedure, get_pc_run
- 요청 범위: retail:read·retail:write·ledger:read·ledger:write·content:read·content:write·offline_access(`pc:use` 없음)

## 부록 B. 이번 조사에서 실행한 확인

- 로컬 시험: presubmit-r1·r2, review-sandbox, review-seed 3종, oauth-refresh-pool, mcp·mcp-v2·mcp-rate-limit 10파일 135개 통과. 보완 뒤 legal·mcp·presubmit-r1·chatgpt-plugin·reference·mcp-v2 6파일 86개 통과.
- 운영 읽기 조회(쓰기 없음): `.well-known` 보호 자원·인가 서버·OIDC 200, `/mcp` 401 + resource_metadata, `openai-apps-challenge` 404, 공개 방침 목록·본문, 공개 사업자 정보.
- 운영 OAuth 클라이언트 등록(DCR)은 운영 자료를 만들므로 실행하지 않았다(실제 연결 시험 T1 에서 확인).
