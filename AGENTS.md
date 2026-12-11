# AGENTS.md — O4O-Retail 에서 일하는 모든 개발 에이전트용

이 저장소의 작업 규칙 정본은 [CLAUDE.md](CLAUDE.md) 다. 이 파일은 도구와 무관하게 지켜야 할 구조 규칙만 짧게 모은다.

## 1. 구조 (Core + Extension)
- 정본: [docs/architecture/RETAIL-CORE-REGISTRY-V1.md](docs/architecture/RETAIL-CORE-REGISTRY-V1.md)
- 계층: `packages/shared`(계약) → API 기반(`db`·`http`·`policy`·`notify`·`audit`·`mail`·`billing`·`storage` 등) → 업무 모듈(`apps/api/src/modules/*`) → 연결 통로(`app.ts`·`mcp.ts`·`modules/ai.ts`·`ai/tools.ts`·`ai/pending.ts`·`scripts/*`). 아래로만 가져온다.
- 업무 모듈끼리의 관계는 `scripts/check-structure.mjs` 의 `MODULE_LINKS` 허용 목록만. 순환 금지.
- 화면·내장 AI·외부 AI 는 같은 업무 함수를 부른다. AI 는 조회·초안까지, 확정·결제·삭제는 사람이 한다.
- 점검: `node scripts/check-structure.mjs` (CI 'Structure check').

## 2. Core 변경
- Core 경로: `scripts/core-paths.mjs`. 계약이 바뀌면 PR·CHECK 에 'Core 계약 변경'과 소비처 표를 적고, 소비처 두 곳 이상(화면 1·API 시험 1)을 확인한다.
- 표 구조 변경은 넓히기 → 옮기기 → 좁히기.

## 3. 약국 O4O 와의 관계
- 약국 저장소(`o4o-platform`)는 읽기 전용 참고다. 코드를 들일 때는 Retail 안에 독립적으로 만든다(실행 중 의존·공유 DB·공유 인증 금지).
- Retail 에서 검증한 개선은 약국용 인계서로 남긴다(약국 변경은 약국 개발 세션이 한다).
