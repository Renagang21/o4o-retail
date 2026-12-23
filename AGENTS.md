# AGENTS.md — O4O-Retail 에서 일하는 모든 개발 에이전트용

이 저장소의 작업 규칙 정본은 [CLAUDE.md](CLAUDE.md) 다. O4O Retail과 retailtok의 모든 개발·병합·배포 세션은 작업 전에 정본을 읽는다.

## 먼저 적용할 원칙
- 필수 업무를 끝낼 수 있고 권한·개인정보·데이터 무결성을 지키는 범위에서, 사소한 편의보다 코드와 운영 관리의 단순함을 우선한다. 대표자·관리자가 반복해서 처리할 일을 만들지 않는다.
- 기존 화면·업무 함수·표준 목록을 먼저 사용한다. 웹 기능을 추가해도 MCP 도구는 늘리지 않는다. 예외는 [MCP 변경 원칙](CLAUDE.md#mcp-변경-원칙)에 따라 사전 조사 후 대표자가 필요성과 개발 시점을 결정한 뒤에만 진행한다.
- 관련 코드와 문서를 조사하고 하나의 작업 목록으로 변경·검증·보완한다. 자동 시험과 실제 운영 확인을 구분해 보고한다.
- 정식 서비스 시작 전 문서(약관·방침·동의 문구·심사 문서)는 개정안·새 판을 만들지 않고 기존 문서를 덮어쓴다([서비스 시작 전 문서](CLAUDE.md#서비스-시작-전-문서-대표자-지시-2026-12-20)).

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
