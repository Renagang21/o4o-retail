# O4O-Retail 작업 규칙 (Claude 개발 세션용)

## 소통
- 대표자에게는 **한글로** 답한다.
- 기술 판단은 개발자가 한다. 대표자에게는 큰 정책 변경과 막힌 일만 보고한다.

## 작업 단위
- 큰 작업 단위로 묶고 PR 수를 줄인다. 작은 WO·PR 로 나누지 않는다.
- 진행 현황은 `docs/checks/CHECK-O4O-RETAIL-SAAS-FOUNDATION-V1.md` 하나를 계속 갱신한다.
  미구현 기능과 실제 운영에서 검증하지 않은 기능은 구분해서 적는다.
- 외부 준비(토스 키, 메일 등)가 필요한 일은 따로 기록하고 다른 개발은 계속한다.

## 병합 절차
- 개발 세션은 **직접 병합하지 않는다**. 병합·배포는 병합·배포 세션이 한다.
- 순서:
  1. 초안 PR 을 만든다.
  2. **Ready for review** 로 올린다.
  3. Ready 이후 실행된 **전체 CI**(Typecheck·Migration consistency·Build·Integration tests)가 모두 실제로 통과했는지 단계별로 확인한다.
     초안 상태의 CI 는 Build·Integration 을 건너뛰어 성공처럼 보이므로 근거로 쓰지 않는다.
  4. 그다음 병합·배포 세션에 병합을 요청한다. 새 마이그레이션·환경변수·배포 시 주의점을 함께 알린다.
- 실제 클라우드 자원 생성·운영 이전은 병합·배포 세션과 협의한다.

## 공개 저장소 보안
- 자격증명·운영자료·고객정보·비공개 설정값을 커밋하지 않는다. `.env.example` 은 가짜 또는 빈 값만.
- 시험 자료는 가상 값만. `.gitignore` 의 `*.xlsx`·`*.xls`·`*.csv` 제외(운영자료 보호)는 풀지 않는다.
  엑셀 시험 파일이 필요하면 시험 안에서 코드로 만든다(`apps/pc-agent/test/xlsx.mjs` 참고).
- `pull_request_target` 를 쓰지 않고, CI 로그에 비밀값을 출력하지 않는다.
- 비밀값이 커밋되면 즉시 폐기·재발급하고 대표자에게 보고한다.
- 실제 결제·계약·클라우드 자원 생성·배포는 승인 없이 하지 않는다.

## 참고 저장소
- O4O 약국(`o4o-platform`)은 **읽기 전용** 참고용이다. 약국 운영에 영향을 주지 않는다.
- 약국에서 개발 중인 기능을 완료된 것으로 간주하지 않는다.

## 실제 운영 검증 (대표자 결정 2026-12-07)
- 실제 Windows PC 시험을 포함한 외부 서비스·운영환경 검증은 **전체 기능 개발을 마친 뒤 한꺼번에** 한다.
- 개별 기능의 실제 운영 시험 때문에 개발을 멈추지 않는다. 개발 중에는 자동 시험과 CI 검증을 유지한다.
- 실제 운영에서 확인할 사항은 통합 CHECK 문서(4-2)에 쌓아 관리한다.
- GCS 설정·자료 이전·사진 정리 자동 실행 등은 첫 클라우드 배포 준비 때 일괄 처리한다.

## 화면 개발 규칙 (디자인 기준서 `docs/design/RETAIL-DESIGN-SYSTEM-V1.md`, 2026-12-10)
- 화면은 지금 방식(CSS 변수 + 의미 있는 클래스 + 작은 React 부품)으로 만든다. Tailwind 등 새 스타일 프레임워크를 들이지 않는다. 주색은 로고 청록.
- 색·간격·곡률·그림자·겹침 순서는 `apps/web/src/styles/tokens.css` 의 토큰만 쓴다. hex 색은 `tokens.css` 에만, `.tsx` 에는 hex·인라인 색을 쓰지 않는다.
- 확인·사유 입력·알림은 `confirmDialog`·`promptDialog`·`noticeDialog`(`ui.tsx`). `window.alert/confirm/prompt` 는 쓰지 않는다. 화면 안 안내는 `.note` 4종.
- 모든 업무 목록은 **표준 목록** `ListWorkspace` + `DataTable`(기준서 12장): 제목·상단 버튼 → 검색·필터 → 고른 항목 작업 → 표(마지막 열 ⋯ 행 업무 메뉴) → 쪽 이동. 직접 `<table>` 을 짜지 않는다. 실제 업무 없는 고르기 칸·상태·삭제 단추는 넣지 않는다. 입력칸은 `Field`, 목록 검색·거르기 조건은 `useListQuery` 로 주소에 남긴다.
- 화면 폭 기준은 639·767·1023px 세 값만. 격자는 `minmax(0, …)` 로 만들어 가로로 넘치지 않게 한다.
- 탭은 `role="tablist"`·`role="tab"`·`aria-selected` 로 만든다(키보드 이동은 `a11y.ts` 가 붙인다). 새 클래스를 만들기 전에 `styles/` 에서 같은 모양을 찾는다.
- 새 화면 경로는 `apps/web/e2e/design.spec.ts` 화면 폭 점검에 넣는다. 화면을 바꾼 PR 은 PC(1280)·휴대폰(390) 캡처를 대표자에게 보낸다.
- 서버 공개 화면·메일 색은 `apps/api/src/design/tokens.ts`(웹 토큰과 같은 값, 시험으로 확인)만 쓴다.
- 규칙은 `apps/web/scripts/check-design.mjs`(CI, 표준 목록 밖 표·색 대비 포함)가 검사한다. 기준을 바꿀 때는 기준서·점검 스크립트·시험을 함께 고친다.

## 구조 규칙 (Core + Extension, 2026-12-11)
- 기준: `docs/architecture/RETAIL-CORE-REGISTRY-V1.md`(Core 목록·계층·변경 등급). 약국과 Retail 은 저장소·운영을 나누고 설계·성과만 서로 들인다(PLAN-O4O-CORE-EXTENSION-CROSS-PLATFORM-EVOLUTION-V1, 통합 TODO 는 CHECK 9장).
- 계층은 `packages/shared → 기반 → modules/* → 통로(app.ts·mcp.ts·내장 AI·scripts)` 아래로만. 업무 모듈끼리는 `scripts/check-structure.mjs` 의 `MODULE_LINKS` 에 적은 관계만. CI 'Structure check' 가 막는다.
- Core 경로(`scripts/core-paths.mjs`)의 **계약**(표 구조·API 응답·권한 의미·함수 모양)을 바꾸면 PR·CHECK 에 'Core 계약 변경'과 소비처 표(가져오는 파일·API 주소·화면)를 적고 소비처 두 곳 이상을 확인한다. 표 구조는 넓히기 → 옮기기 → 좁히기로 나눈다.
- 업무 모듈 안에 특정 회사·업종 이름으로 갈리는 예외를 두지 않는다. 차이는 사업체 종류·역할 표, 구독 상태, 협업체 기능 설정 같은 설정으로 둔다.
- 공통화를 위한 공통화는 하지 않는다. 이름에 core 가 붙은 약국 패키지를 그대로 가져오지 않고, 실제로 쓰이는 계약만 Retail 안에 독립적으로 만든다(약국 저장소·DB·인증에 실행 중 의존 금지).

## 확정 정책
- B2B 발주 대금은 O4O 밖에서 매장·공급자가 직접 주고받는다. O4O 는 발주 대금을 받거나 정산하지 않는다(대표자 결정 2026-12-07).
