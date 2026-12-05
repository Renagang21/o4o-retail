# o4o-retail

o4o-화장품 — 화장품·뷰티 매장 서비스(`cosmecare.co.kr`) 저장소입니다.

- 저장소 이름: `Renagang21/o4o-retail` (이전 임시 이름 `o4o-retail-next`에서 변경. GitHub이 옛 주소를 새 주소로 넘겨 줌)
- 운영 도메인: `cosmecare.co.kr`. 서비스 기획은 [`docs/PLAN-K-COSMETICS-SITE-V1.md`](docs/PLAN-K-COSMETICS-SITE-V1.md), 개발 일정은 [`docs/SCHEDULE-K-COSMETICS-V1.md`](docs/SCHEDULE-K-COSMETICS-V1.md).
- 용어: **o4o-약국** = `Renagang21/o4o-platform`(`*.neture.co.kr`), **o4o-화장품** = 이 저장소(`*.cosmecare.co.kr`).
- API 서버·상품 원본·주문 원장은 o4o-약국 것을 같이 쓰고, 화면은 o4o-약국 코드를 참고해 필요한 부분만 새로 씁니다.

## 개발 환경 (클라우드 세션)

- 세션 시작 시 저장소로 `o4o-retail`과 `o4o-platform`(읽기 전용 참고용)을 함께 선택합니다.
- Node 22.23.4(`.nvmrc`, 최소 22.18), pnpm 10.25.0(`package.json`의 `packageManager`) — o4o-약국 고정 버전과 같습니다.
- 시작: `pnpm install` → `pnpm dev`(http://localhost:5180). 전체 검사: `pnpm run verify`. 환경 점검: `pnpm run env:check`. 자세한 내용은 [`docs/DEV-ENVIRONMENT.md`](docs/DEV-ENVIRONMENT.md).
- 배포: main 병합 → CI 통과 → Cloud Run `cosmecare-web`(화면 네 개를 주소별로 서빙). 1회 설정은 [`docs/deploy/CLOUD-RUN-SETUP.md`](docs/deploy/CLOUD-RUN-SETUP.md).
- o4o-약국에 필요한 변경은 o4o-약국 작업 규칙(전용 `claude/*` branch, 인계 기록, PR·병합은 통합 세션)에 따라 직접 합니다. `main`에는 push하지 않습니다.
