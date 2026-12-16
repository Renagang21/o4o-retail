# PRODUCT-HANDLING-POLICY-V1 — 상품 취급 정책(플랫폼 제외 · 외부 AI 채널 제한)

- 작성: 2026-12-12, 개발 1 세션 (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1 R1-12)
- 결정: **대표자 2026-12-12** — 담배·니코틴 제품과 의약품은 O4O-Retail 전체에서 영구 취급 제외. 주류·건강기능식품은 영구 제외가 아니다. 약국(O4O 약국)에는 적용하지 않는다.
- 규칙 원본: `packages/shared/src/product-policy.ts` (이 파일 하나에서만 바꾼다. 시험 `apps/api/test/presubmit-r1.test.ts` 가 대표 사례를 고정)

## 1. 두 가지 층

| 층 | 대상 | 범위 | 기존 자료 |
| --- | --- | --- | --- |
| 플랫폼 취급 제외 | 담배·니코틴 제품, 의약품(일반·전문) | 웹·내장 AI·외부 AI(ChatGPT·Claude 등) **모든 경로** | **지우지 않는다.** 새 등록·취급·발주만 막는다 |
| 외부 AI 채널 제한 | ChatGPT: 주류(무알콜·잔·오프너 등 제외)·성인용품·무기·호신용품·폭죽·몰래카메라·도청·대마·마약류·흡입 도구 | 그 채널의 검색·추천·조회·등록·취급상품 추가·발주 초안만 | Retail DB·웹 취급은 그대로 |

- 판정은 상품 **이름·브랜드·규격 글자**로 한다. 공통 상품 분류에 제외 분류가 없으므로 분류를 안 고르거나 다른 분류(기타 등)로 올려도 걸린다(분류·미분류 우회 방지).
- 글자 판정이라 드물게 잘못 걸릴 수 있다. 그때는 규칙의 예외 표현(`except`)을 더한다(예: '담배 냄새 탈취제'는 제외 아님).
- 업종·회사 이름 분기는 두지 않는다. 채널은 `AiChannel`(`chatgpt`·`general`) 설정으로만 나눈다. 약국은 같은 구조에 자기 규칙을 넣어 재사용할 수 있다.

## 2. 막는 경로(플랫폼 제외, 서버 오류 `PRODUCT_EXCLUDED` 422)

| 경로 | 위치 |
| --- | --- |
| 공통 상품 등록 요청·관리자 검수 승인·상품 정보 수정 | `modules/catalog.ts` |
| 매장 취급상품 등록(단건·일괄 — 일괄은 줄별 실패) | `modules/catalog.ts`, `modules/product-data.ts` |
| 상품 일괄 요청 | `modules/product-data.ts` |
| 공급자 상품 일괄 등록(새 이름·기존 제외 상품 연결 모두 줄 오류) | `modules/product-data.ts` planSupplierRows |
| 발주 초안·발주 제출 | `modules/ordering.ts` |
| 거래장 확정 때 상품 요청(제외 품목 줄은 거래장에 남기고 상품 요청만 하지 않음) | `modules/ledger.ts` |
| 협업체 모집 상품·상품 런칭·캠페인 상품 연결, 모집 승인 때 취급상품 자동 생성 | `modules/cooperation.ts` |

외부 AI 채널 제한(ChatGPT): 결과에서 빼고(`mcp/ai-guard.ts` filterRestricted, 상품 결과 도구 8개), 입력 상품 ID·이름·공급 상품을 거부한다(assertAiInputAllowed, `AI_PRODUCT_RESTRICTED`).

## 3. 기존 자료 조사(읽기 전용)

```bash
pnpm --filter @o4o-retail/api products:policy-scan
```

- 공통 상품 전체를 읽어 플랫폼 제외 규칙에 걸리는 상품과 그 상품의 매장 취급·활성 공급 상품·작성 중 발주 수를 JSON 으로 낸다. **아무것도 바꾸지 않는다.**
- 운영 실행은 병합·배포 세션이 GitHub Actions `review-env` 의 **`policy-scan` 모드**(읽기 전용, 배포된 이미지로 Cloud Run 작업 실행)로 하고, 결과는 대표자에게 따로 보고한다. 공개 저장소 로그라 이 모드는 `--summary` 로 상품 이름을 빼고 건수·규칙·상품 ID 만 낸다(이름은 관리자 화면에서 ID 로 확인). 숨기기·지우기 같은 정리는 대표자 승인 뒤 별도 작업으로 한다.
