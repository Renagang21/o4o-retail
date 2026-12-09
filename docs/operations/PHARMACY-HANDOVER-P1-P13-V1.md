# PHARMACY-HANDOVER-P1-P13-V1 — 약국 O4O 개선 후보 인계 (C10)

- 작성: 2026-12-09 (WO-O4O-RETAIL-COMMERCIAL-FINAL-IMPLEMENTATION-V1, 대표자 결정 C10)
- 받는 곳: 약국 O4O(`o4o-platform`) 개발 세션. **Retail 개발 세션은 약국 저장소를 읽기만 했고 고치지 않았다.**
- 출처: IR 보완판 2 5장(P1~P12, 약국 저장소 읽기 조사)과 2026-12-09 협동조합 대조(P13). 원문 표를 그대로 옮기고, Retail 에서 같은 문제를 어떻게 풀었는지 참고 위치를 붙였다.
- 원칙
  - Retail 개발과 의존 관계가 없다. 약국 운영에 영향을 주지 않도록 약국 쪽 절차(delivery·promote)를 따른다.
  - 약국에서 개발 중인 기능을 완료로 보지 않는다. 각 항목은 약국 세션이 현재 코드로 다시 확인한 뒤 진행한다(조사 뒤 약국 코드가 바뀌었을 수 있다).
  - 권장 순서: P3·P4·P7·P8·P11(작음) → P6·P12 → P1·P2 → P5. P9·P10·P13 은 검토 후 필요할 때.

## 1. 개선 후보

| # | 항목 | 조사 당시 약국 | 제안 | 근거 | 규모 | Retail 참고 |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | 웹 토큰 저장 | localStorage 접근·갱신 토큰 | 갱신 토큰은 httpOnly 쿠키, 접근 토큰은 메모리 | 약국 IR V13 X-B4·D1(미착수) | 큼(웹 8개) | 세션 쿠키(httpOnly·Secure, better-auth) — `apps/api/src/auth.ts` |
| P2 | 쿠키 범위 | 대표 도메인 전체(`Domain=.…`), SameSite=None | 쿠키를 실제로 쓰는 admin 과 API 로 좁힐 수 있는지 검토 | 조사 | 중 | 주소 공간·쿠키 이름 분리 — ADR-0003 |
| P3 | CSP | 대부분 Report-Only | 관찰 기간이 끝났으면 강제로 전환 | 약국 IR V13 D3 | 작음 | 강제 CSP — `apps/api/src/http/static.ts`, 공개 화면 `modules/public-pages.ts` `csp()` |
| P4 | QR slug 불변 | `/qr/{slug}` slug 변경 가능 → 인쇄 QR 깨짐 | 인쇄한 뒤에는 slug 변경을 막거나, 별칭·이력 + 301 | 약국 QR 정책 V1 §0과 불일치 | 작음 | QR 은 바뀌지 않는 code 로 연결(`/pub/q/:code`), 내용만 바꿈 |
| P5 | 공개 HTML 격리 | 같은 출처 DOM 삽입, block-renderer 는 DOMPurify 기본값 | 정제 허용 목록을 하나로 통일. 장기적으로 공개 화면을 공개 전용 출처로(새 화면부터) | IR 4-6 | 중~큼 | 서버 정제 하나(`content/sanitize.ts`, `content/site-sanitize.ts`), 공개 전용 출처 `pub.` |
| P6 | 공개 미디어 버킷 | 전체 공개, 수명주기 규칙 없음, 해지 뒤에도 URL 유효 | 앱 경유 응답 또는 해지 시 객체 삭제 보장 | 조사 | 중 | 앱 경유 `/pub/m/:id`(공개 판단·미리보기 서명 URL), 해지 7일 뒤 파일 정리 작업 |
| P7 | 매장 QR noindex | 후속 작업으로 남음 | 공개 QR 화면에 noindex | 약국 ADR-0004 | 작음 | `x-robots-tag` — `modules/public-pages.ts` `page()` |
| P8 | 다국어 MCP 불일치 | 신규 작성 중단 정책인데 MCP `save_product_content_draft` 가 그 원장에 초안 생성 | 도구 설명·저장 위치를 정책에 맞춤 | 약국 다국어 정책 V1 | 작음 | — |
| P9 | QR 통계 개인정보 | 스캔 1건당 행(IP 해시, 1년) | 일별 익명 합계로 줄이는 방안 검토 | Retail 대조 | 작음 | `qr_scan_daily`·`public_views_daily`(일별 합계, 방문자 정보 없음, 검색 로봇 제외) |
| P10 | 공개 화면 오류 안내 | (확인 범위 밖) | 사람이 읽는 오류 화면과 TV 자동 재시도 | Retail 대조 | 작음 | 공개 오류 화면·TV 5분 재확인 — `modules/public-pages.ts` |
| P11 | 주소 문서 정합 | 서빙 앱·partner 상태, 폐지 호스트의 CORS·CNAME 잔재 | URL map 을 내보내 정본 문서 갱신 | 조사 | 작음 | ADR-0003(주소 공간 표) |
| P12 | CSRF | CORS 허용 목록에만 의존, Origin 없는 요청 허용 | 쿠키 인증 경로(admin)에 Origin 검사 | IR 3-4 | 작음 | `apps/api/src/http/origin.ts`(쿠키 업무 요청 Origin 확인) |
| P13 | 협동조합 공급 제안 | 협업체 여러 곳을 골라 협업체별 초안으로 제안하는 화면은 있음. 없는 것: 서버 검색(이름·업종·지역)·나눔(활성 전체를 한 번에 내려받음), 여러 상품 묶음 제안(제안 한 건이 상품 하나), 조합 소개 정보(업종·지역). 승인된 조합 가격이 조합원(개인)의 약국에 닿는 경로가 정의되지 않음(조합 운영자의 약국 가입 처리가 막힘) | 서버 검색·나눔, 묶음 제안, 조합 소개 정보, 조합 가격이 참여 약국 발주에 닿는 경로 정의 | 2026-12-09 Retail 대조 | 중 | `modules/coop.ts`(조합 소개·검색·복수 조합 공급 제안·승인), 발주 화면의 조합 공급 조건 표시 |

## 2. 공통 정책 (양쪽 문서에 같은 문구로)

IR 보완판 2 10-3 의 공통 정책을 약국 문서에도 같은 문구로 둔다.

1. 관리자·운영자 화면은 `admin.` 전용이다. 대표 주소에서는 열지 않는다.
2. 권한은 서버가 판정한다. 주소는 권한이 아니다.
3. 공개 콘텐츠는 로그인 앱과 다른 출처에서, 스크립트 없이, 정제해서 보인다.

## 3. 넘길 때 함께 보낼 것

- 이 문서 링크와 Retail 참고 파일 경로(위 표 마지막 열). Retail 은 공개 저장소라 코드를 그대로 읽을 수 있다.
- Retail 쪽 시험: `apps/api/test/spaces.test.ts`(주소 공간·Origin), `content.test.ts`·`storage.test.ts`(미디어 공개 판단), `site.test.ts`(공개 화면 정제·격리 헤더), `coop.test.ts`(조합 공급 제안).
- 약국 세션이 진행 여부·순서를 정한다. Retail 세션은 약국 저장소에 쓰지 않는다.
