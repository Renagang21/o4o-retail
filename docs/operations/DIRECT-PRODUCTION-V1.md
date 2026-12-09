# DIRECT-PRODUCTION-V1 — 직접생산확인(소프트웨어) 기술 자료

- 작성: 2026-12-09 (WO-O4O-RETAIL-COMMERCIAL-FINAL-IMPLEMENTATION-V1, 대표자 결정 10 B)
- 용도: 중소기업 **직접생산확인**(소프트웨어 개발·패키지 SW 계열 품목) 신청 때 ‘생산 공정·생산 설비·직접 생산 증빙’ 기술 항목을 채우기 위한 사실 정리.
  개발자가 준비하고 **신청·현장 확인 대응은 대표자**가 한다. GS 인증은 보류(대표자 결정).
- 저장소에 두지 않는 것: 회사·인력 실명, 사업자번호, 사무실 주소, 4대보험 자료, 임대차 계약. 신청서·첨부 서류로 직접 낸다.
- 품목 분류·확인 기준(인력·설비·공정 요건)은 공고·고시에 따라 바뀐다. **신청 시점의 확인 기준표를 받아 아래 표와 대조**한다.

## 1. 제품

| 항목 | 내용 |
| --- | --- |
| 제품명 | O4O Retail — 동네 전문매장용 업무 SaaS(매장 단위 월 구독) |
| 제공 방식 | 클라우드 SaaS(웹) + 매장 PC 연결 프로그램(설치형, 무료 배포) |
| 기능 요약 | [SMARTSTORE-APPLICATION-V1 2장](SMARTSTORE-APPLICATION-V1.md) 표를 그대로 쓴다(상태 열 포함) |
| 소스 소유 | 전체 소스를 회사 저장소에서 직접 관리. 외부 용역 개발 없음(오픈소스 라이브러리는 의존성으로 사용, 목록은 4장) |

## 2. 생산(개발) 공정

| 단계 | 하는 일 | 증빙(저장소·CI 에서 확인 가능) |
| --- | --- | --- |
| 1. 요구 정리 | 대표자 작업지시(WO)·결정 → 개발 범위 정리 | `docs/work-orders`, `docs/checks/CHECK-…-V1.md` 이력 표 |
| 2. 설계 | 구조 결정 기록(ADR), DB 설계 | `docs/adr`, `docs/architecture`, `docs/reference/ERD.md` |
| 3. 구현 | 기능별 브랜치에서 개발, 공용 계약(zod)으로 서버·화면 입력 일치 | git 커밋 이력, PR |
| 4. 시험 | 실제 PostgreSQL 통합 시험, 브라우저 자동 시험(Playwright), 형식 검사 | `apps/api/test`, `apps/web/e2e`, CI 단계 |
| 5. 검토·병합 | PR 을 Ready 로 올린 뒤 전체 CI(비밀 검사·형식 검사·DB 변경 일관성·빌드·컨테이너 이미지·통합 시험·화면 시험) 통과 확인 → 병합 담당이 병합 | GitHub PR·Actions 기록 |
| 6. 배포 | 컨테이너 이미지 빌드 → DB 변경(Cloud Run Job) → 서비스 배포 → 정상 확인 | `.github/workflows/deploy.yml`, 배포 기록 |
| 7. 운영·개선 | 문의함·감사 기록·정기 작업 기록으로 운영, 개선 요청을 다음 작업지시로 | 운영자 화면, CHECK 4-2(운영 확인 목록) |

## 3. 생산 설비(개발·운영 환경)

| 구분 | 내용 | 비고 |
| --- | --- | --- |
| 개발 장비 | 개발자 PC(대표자가 보유 목록·사양을 첨부) | 신청서 첨부 |
| 소스 관리 | GitHub 저장소(브랜치 보호·PR 검토) | 저장소 주소는 신청서에 |
| 자동 시험·빌드 | GitHub Actions(PostgreSQL 컨테이너 포함) | `.github/workflows/ci.yml` |
| 운영 | Google Cloud 서울 리전: Cloud Run(API·화면), Cloud SQL(PostgreSQL), Cloud Storage(파일), 부하분산기(HTTPS) | [DEPLOY-O4O-RETAIL-V1](DEPLOY-O4O-RETAIL-V1.md) |
| 개발 도구 | Node.js 22, pnpm, TypeScript, Vite, drizzle-kit, Vitest, Playwright | `package.json` |
| AI 개발 보조 | 코드 작성·검토에 AI 개발 도구를 사용. 설계 결정·병합·배포 승인은 회사가 함 | 사용 여부를 묻는 항목이 있으면 사실대로 적는다 |

## 4. 사용한 공개 소프트웨어(주요)

서버: Fastify, better-auth, drizzle-orm, zod, postcss, MCP SDK, pg. 화면: React, Vite, read-excel-file, papaparse.
정확한 목록·판은 `pnpm-lock.yaml` 로 확인하고, 신청서에 라이선스 표가 필요하면 아래로 뽑는다.

```bash
pnpm licenses list --prod
```

## 5. 직접 생산 증빙으로 낼 수 있는 것

1. 저장소 커밋·PR 이력(작업 단위·시험 통과 기록) — 화면 갈무리 또는 내보내기.
2. CHECK 문서의 기능 목록·시험 수·이력 표.
3. 자동 시험 결과(최근 CI 실행 화면).
4. 운영 중인 서비스 화면(운영 주소 접속).
5. SW 저작권 등록증(등록 후) — [SW-COPYRIGHT-V1](SW-COPYRIGHT-V1.md).

## 6. 쓰지 않는 표현

- 실제 운영에서 확인하지 않은 기능을 ‘운영 중’으로 적지 않는다(CHECK 4-2·4-3).
- 외부 용역·하도급이 없다는 사실과 다르게 적지 않는다. 바뀌면 이 문서를 고친다.
