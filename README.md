# o4o-retail

O4O 플랫폼 위에서 운영할 일반 소매업(약국 외 업종) 서비스 저장소입니다.

- 저장소 이름: `Renagang21/o4o-retail` (이전 임시 이름 `o4o-retail-next`에서 변경. GitHub이 옛 주소를 새 주소로 넘겨 줌)
- 운영 도메인: `k-cosmetics.site`. 서비스 기획은 [`docs/PLAN-K-COSMETICS-SITE-V1.md`](docs/PLAN-K-COSMETICS-SITE-V1.md).
- 회원·관리자·상품 원본·공급자는 O4O 본체(`Renagang21/o4o-platform`)의 공통 기능을 사용하고, 이 저장소에는 업종 고유 화면과 업무만 둡니다.

## 개발 환경 (클라우드 세션)

- 세션 시작 시 저장소로 `o4o-retail`과 `o4o-platform`(읽기 전용 참고용)을 함께 선택합니다.
- Node 22.23.4(`.nvmrc`, 최소 22.18), pnpm 10.25.0(`package.json`의 `packageManager`) — O4O 본체 고정 버전과 같습니다.
- 시작: `pnpm install` → `pnpm dev`(http://localhost:5180). 전체 검사: `pnpm run verify`. 환경 점검: `pnpm run env:check`. 자세한 내용은 [`docs/DEV-ENVIRONMENT.md`](docs/DEV-ENVIRONMENT.md).
- `o4o-platform`에는 직접 push하지 않습니다. 본체 변경이 필요하면 요청 목록으로 정리합니다.
