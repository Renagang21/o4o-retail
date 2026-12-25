# DEPLOY-O4O-RETAIL-V1 — 독립 운영환경 구성·최초 배포 준비

- 작성: 2026-12-07 (WO-O4O-RETAIL-INITIAL-DEPLOYMENT-V1, 개발 세션)
- 상태: **첫 운영 배포 완료 (2026-12-07, A안 대표자 승인)**
  - 병합·배포 세션이 대표자 계정의 Cloud Shell 구축 스크립트(저장소 밖)로 자원을 만들고, `deploy` #1(main 6c79339)을 전 단계 통과시켰다.
  - 관리형 인증서 3개 도메인 ACTIVE, 정기 작업 2개 등록(04:10·04:40 KST).
  - 실제 운영 검증(업무 통합 시험)은 아직 하지 않았다. 항목은 CHECK 4-2 에 쌓는다.
- 관련 문서
  - [ADR-0003 도메인·출처 구성](../adr/ADR-0003-domain-and-origin-layout.md)
  - [CHECK](../checks/CHECK-O4O-RETAIL-SAAS-FOUNDATION-V1.md)
- 관련 파일
  - 배포 이미지: `Dockerfile`
  - 배포 절차: `.github/workflows/deploy.yml`
  - 환경변수 예시: `.env.example`

## 1. 원칙

- **약국과 완전 분리**
  - Retail 전용 GCP 프로젝트·결제 계정 예산·DB·버킷·서비스 계정·도메인을 쓴다.
  - 약국 프로젝트(`netureyoutube`)의 자원을 함께 쓰지 않는다. 약국 설정을 바꾸지도 않는다.
  - 약국 구성(Cloud Run + Cloud Run Jobs 마이그레이션 + WIF 배포 + 부하분산기 전용 진입)은 참고만 했다.
- **최소 비용**
  - 서비스 1개와 DB 1개만 둔다.
  - 요청이 없으면 0대로 줄인다(min-instances 0).
  - 고가용성·읽기 복제본·VPC 커넥터·NAT·Redis 는 두지 않는다.
- **공개 저장소 보안**
  - 저장소에는 비밀값이 없다.
  - 비밀값은 Secret Manager 에만 둔다. 배포는 키 파일 없이 WIF 로 인증한다.
  - 버킷 이름·프로젝트 ID 같은 식별값도 저장소 변수(Variables)에 둔다.

## 2. 전체 구성

```
사용자 ─ https://o4o-retail.co.kr ───┐
QR·TV ─ https://pub.o4o-retail.co.kr ─┤→ 전역 외부 애플리케이션 부하분산기 (고정 IP 1개, Google 관리 인증서)
www. ─ 301 → 대표 주소 ───────────────┘        │  (www 이동은 URL 맵에서 처리)
                                               ▼
                         Cloud Run 서비스 o4o-retail (asia-northeast3 서울)
                           웹 화면 + /api + /mcp + /.well-known + /pub/*  (이미지 1개)
                           진입: 부하분산기만 허용(run.app 직접 접속 차단)
                             │ Cloud SQL 커넥터(유닉스 소켓)   │ ADC(서비스 계정)
                             ▼                                  ▼
                 Cloud SQL PostgreSQL 16           GCS 비공개 버킷(거래 자료)·공개 버킷(콘텐츠 이미지)
                 db-f1-micro, 자동 백업+PITR        Secret Manager / Speech·TTS / (Gemini API 키)
Cloud Scheduler ─▶ Cloud Run Jobs: 구독 갱신(매일), 파일 정리(매일)
GitHub Actions(수동 실행·승인) ─WIF▶ Artifact Registry 이미지 → 마이그레이션 Job → 서비스 배포
```

### 2-1. 자원 목록 (이름 제안)

| 자원 | 이름·설정 | 비고 |
| --- | --- | --- |
| GCP 프로젝트 | `o4o-retail-prod` (예시. 전역 고유라 생성 때 확정) | 결제 계정 연결·예산 알림 |
| 지역 | `asia-northeast3`(서울) | DB·버킷·서비스 모두 같은 지역 |
| Artifact Registry | 저장소 `o4o-retail` (Docker) | 최근 이미지 10개만 남기는 정리 정책 |
| Cloud Run 서비스 | `o4o-retail` | 아래 2-2 |
| Cloud Run Jobs | `o4o-retail-migrate`, `o4o-retail-billing-renew`, `o4o-retail-storage-purge` | 같은 이미지·다른 명령 |
| Cloud Scheduler | 매일 04:10 KST 구독 갱신(+ 자동결제 7일 전 안내·계약 해지 알림·종료, 2026-12-08), 매일 04:40 KST 파일 정리(파기 예정일 기준) | 작업 3개까지 무료 |
| Cloud SQL | 인스턴스 `o4o-retail-db`, PostgreSQL 16, Enterprise, `db-f1-micro`, SSD 10GB(자동 증가), 단일 영역 | DB `retail`, 사용자 `retail` |
| GCS | `<프로젝트>-private`(비공개 거래 자료), `<프로젝트>-public`(공개 콘텐츠 이미지) | 둘 다 공개 접근 차단·균일 권한. 앱이 `/pub/m/*` 로 대신 내므로 공개 버킷도 인터넷에 직접 열지 않는다 |
| Secret Manager | `retail-database-url`, `retail-auth-secret`, (선택) `retail-toss-secret-key`, `retail-billing-encryption-key`, `retail-gemini-api-key` | 값은 대표자·병합 세션만 입력 |
| 서비스 계정 | `o4o-retail-run`(실행), `o4o-retail-deploy`(GitHub 배포), `o4o-retail-scheduler`(작업 실행) | 아래 2-3 |
| 부하분산기 | 고정 IP 1개, 서버리스 NEG 1개, 백엔드 서비스 1개, URL 맵(www 이동 포함), 관리형 인증서 1개(3개 도메인), HTTPS 프록시, HTTP→HTTPS 이동 | 아래 3장 |

### 2-2. Cloud Run 서비스 설정 (deploy.yml 이 기준)

| 설정 | 값 | 이유 |
| --- | --- | --- |
| CPU·메모리 | 1 vCPU, 512MiB, 시작 가속(cpu-boost) | 로컬 컨테이너 기동 확인. 부족하면 1GiB |
| 인스턴스 | 최소 0, 최대 3, 동시 요청 80 | 비용 최소. 첫 요청 지연(수 초)은 감수 |
| 요청 시간 제한 | 300초 | 사진 거래장·AI 응답 대기 |
| 진입 | `internal-and-cloud-load-balancing` | run.app 직접 접속 차단(약국 실측 교훈). 앱도 등록 안 된 호스트에는 `/health` 만 응답 |
| 인증 | 공개(`allow-unauthenticated`) | 앱 자체 로그인 사용 |
| 환경변수 | `NODE_ENV=production`, `BETTER_AUTH_URL`·`WEB_ORIGINS`=`https://o4o-retail.co.kr`, `PUBLIC_ORIGIN=https://pub.o4o-retail.co.kr`, `TRUST_PROXY_HOPS=2`, `DB_POOL_MAX=5`, 버킷 2개, `GOOGLE_CLOUD_PROJECT` | 비밀이 아닌 값 |
| 비밀값 | `DATABASE_URL`, `BETTER_AUTH_SECRET` (+ 선택 토스·Gemini) | Secret Manager 참조 |
| DB 연결 | `postgres://retail:비밀번호@/retail?host=/cloudsql/프로젝트:asia-northeast3:o4o-retail-db` | 커넥터 사용, 공인 IP 승인 네트워크 없음, VPC 커넥터 불필요 |

- DB 연결 수
  - db-f1-micro 의 연결 한도는 약 25개다.
  - 서비스 최대 3대 × 5 = 15개, 작업 실행 때 5개를 더해도 한도 안이다.
  - 인스턴스를 늘리려면 DB 등급을 먼저 올린다.

### 2-3. 권한 (최소 권한)

| 서비스 계정 | 역할 | 범위 |
| --- | --- | --- |
| `o4o-retail-run` | Cloud SQL Client | 프로젝트 |
| | Secret Manager Secret Accessor | 위 비밀값 각각 |
| | Storage Object Admin | 두 버킷 각각(프로젝트 전체 아님) |
| | Cloud Speech Client (`roles/speech.client`) | 음성 인식을 쓸 때만 |
| `o4o-retail-deploy` | Artifact Registry Writer | 저장소 `o4o-retail` |
| | 사용자 지정 역할 `o4oRetailPreMigrateBackup`(백업 생성·조회, 인스턴스 조회 4개 권한, 6-4) | 프로젝트 — 마이그레이션 직전 백업. Cloud SQL Editor 같은 넓은 역할은 주지 않는다 |
| | Cloud Run Admin | 프로젝트 (첫 배포의 공개 설정에 서비스 IAM 정책 권한이 필요해 Developer 대신 사용, 실제 구축 반영) |
| | Service Account User | `o4o-retail-run` 에만 |
| `o4o-retail-scheduler` | Cloud Run Invoker | 두 정기 작업에만 |

**WIF 제한 (실제 구축)**
- 풀 `github`, 공급자 `o4o-retail`.
- 공급자 조건: 저장소 숫자 ID(`assertion.repository_id`) + `ref == refs/heads/main` + `environment == production`.
- 숫자 ID 를 써서 저장소 이름 변경·같은 이름 재생성으로 권한이 넘어가지 않는다. 다른 저장소·브랜치·포크 PR 은 배포 계정을 쓸 수 없다.
- GitHub 환경 `production` 에 필수 승인자를 둔다.

## 3. 도메인·HTTPS — 서울 지역 제약과 선택

- Cloud Run 의 **도메인 직접 연결(domain mapping)은 서울(asia-northeast3)에서 지원되지 않는다.**
  - 지원 지역은 도쿄·대만·싱가포르·미국·유럽 일부다.
  - 이 기능은 Preview 이고, Google 문서가 운영용으로 권하지 않는다.
- Firebase Hosting 을 앞에 두는 방법도 쓸 수 없다.
  - Firebase Hosting 은 `__session` 쿠키만 넘긴다.
  - 그래서 로그인 쿠키(Better Auth)가 끊긴다.

| 안 | 구성 | 월 추가 비용 | 판단 |
| --- | --- | --- | --- |
| **A. 서울 + 전역 부하분산기 (권장)** | 2장 구성 | 약 $18~20 | 데이터가 국내에 머문다(개인정보 국외 이전 고지 불필요). 운영용 정식 방식, 약국과 같은 방식. www 이동·HTTP→HTTPS·run.app 차단·향후 Cloud Armor 가 한곳에서 된다 |
| B. 도쿄 + 도메인 직접 연결 | 서비스·DB·버킷을 도쿄에 | 0 | Preview 기능(운영 비권장)이다. 고객 개인정보가 일본에 저장되어 처리방침에 국외 이전 고지가 필요하다. 왕복 지연이 수십 ms 늘어난다 |
| C. 다른 CDN(Cloudflare 등) | 무료 요금제 | 0 | Cloud Run 은 호스트·SNI 가 run.app 이어야 해서 무료 요금제로는 안정적으로 연결되지 않는다 |

**권장: A안.** 비용 차이는 월 약 $18 이다. 비용을 우선하면 B안도 가능하지만, 개인정보 국외 이전 고지와 Preview 기능 위험을 감수해야 한다. **대표자 결정 항목.**

### 3-1. DNS 레코드 (A안)

| 이름 | 종류 | 값 |
| --- | --- | --- |
| `o4o-retail.co.kr` | A | 부하분산기 고정 IP |
| `www.o4o-retail.co.kr` | A | 같은 IP (URL 맵에서 대표 주소로 301) |
| `pub.o4o-retail.co.kr` | A | 같은 IP |
| (메일 발송 정해지면) | TXT·CNAME | SPF·DKIM·DMARC — 발송 업체 안내대로 |

- 인증서: Google 관리형 인증서 1개에 위 3개 도메인을 넣는다.
- DNS 가 연결된 뒤 발급까지 보통 수십 분~수 시간 걸린다.
- `/pub/*` POST(직원 호출)는 부하분산기에서 막지 않는다. 기본 설정 그대로면 허용된다.

### 2-4. 실제 구축 때 더한 설정 (병합·배포 세션)
- 부하분산기 TLS 정책 MODERN(최소 TLS 1.2).
- Cloud SQL 삭제 보호.
- Secret Manager 서울 복제.
- Artifact Registry 정리 정책: 최근 10개 보존 + 30일 지난 것 삭제.
- 배포 워크플로 외부 액션을 Node 24 대응 버전 커밋 SHA 로 고정(2026-12-07 후속).
- 일회용 작업 `o4o-retail-ops` 정의를 배포 때 갱신(실행은 하지 않음). 운영자 지정·파일 점검에 쓴다.

## 4. 코드 준비 (이번 작업에서 완료)

| 항목 | 내용 | 확인 |
| --- | --- | --- |
| 웹 화면 서빙 | `WEB_DIST_DIR` 가 있으면 API 서버가 빌드한 SPA 를 낸다(`src/http/static.ts`) | 시작 때 파일 목록을 메모리에 올리고 목록 밖 경로는 index.html. 해시 자산 1년 캐시·index.html no-cache. 앱 화면에 `frame-ancestors 'none'`. 없는 `/assets/*`·API 경로는 404 |
| 앱·공개 출처 분리 | `PUBLIC_ORIGIN`, 호스트 검사(`src/http/hosts.ts`) | 아래 동작 목록 참고 |
| 공개 채널 주소 | 웹 '공개 채널' 화면이 API 의 `publicOrigin` 으로 주소·링크를 만든다 | QR SVG 는 원래 서버 값 사용 |
| 접속자 IP | `TRUST_PROXY_HOPS` 만큼만 X-Forwarded-For 를 믿는다 | Better Auth 에는 판정된 IP 만 별도 헤더로 넘기고, 접속자가 보낸 IP 헤더는 버린다. 운영에서 켜지는 로그인 시도 제한이 IP 위조로 우회되거나 모두 한 IP 로 묶이는 것을 막는다 |
| 상태 확인 | `/health`(살아 있음), `/health/ready`(DB 연결 확인, 실패 시 503) | 배포 후 확인에 사용 |
| 종료 처리 | SIGTERM 을 받으면 받던 요청을 마치고 DB 연결을 닫는다(8초 제한) | 컨테이너 정지 시 종료 코드 0 확인 |
| 운영 로그 | production 에서 `severity`·`message` JSON | Cloud Logging 이 심각도를 인식한다. 요청 로그에 쿠키·인증 헤더는 넣지 않는다 |
| DB 연결 | `DB_POOL_MAX`, 유휴 연결 30초 정리, Cloud SQL 소켓 주소 지원 | |
| 환경변수 검사 | 빈 값은 미설정으로 본다. `PUBLIC_ORIGIN` 은 경로 없는 출처만 받는다. production 에서 http 주소를 거부한다 | |
| 빌드 | 번들 진입점에 `scripts/storage.ts` 추가(파일 이전·정리 작업) | |
| 배포 이미지 | `Dockerfile`: 다단계 빌드, node 22 slim, 비루트 사용자, `TZ=UTC`, `PORT=8080`, 실행용 의존성만 | CI 에서 이미지 빌드 시험 추가 |
| 배포 절차 | `.github/workflows/deploy.yml`: 수동 실행·main 만·`production` 승인, WIF, 이미지 → 마이그레이션 Job → 서비스 → 정기 작업 갱신 → 부하분산기 경유 확인 | `pull_request_target` 미사용, 비밀값 출력 없음 |

호스트 검사 동작은 다음과 같다.
- 공개 HTML(`/pub/q·c·s·h`)과 직원 호출 POST 는 `pub.` 에서만 응답한다.
  - 앱 주소로 GET 이 오면 `pub.` 로 301 이동한다.
  - 앱 주소로 POST 가 오면 404 를 준다.
- `pub.` 에서는 공개 페이지·이미지·상태 확인 외에는 404 를 준다.
- 이미지 `/pub/m/*` 는 두 호스트 모두에서 응답한다.
- 등록되지 않은 호스트에는 `/health` 만 응답한다.
- `PUBLIC_ORIGIN` 을 비우면 검사하지 않는다(개발·시험).

**로컬 기술 확인 (2026-12-07)**
- 이미지 빌드 → 마이그레이션 Job 명령 → 서버 기동을 확인했다.
- 확인한 응답
  - `/health/ready` 200
  - `/`·`/stores` index.html
  - `pub.` 의 `/api/me` 404
  - 앱 주소 `/pub/q/...` → `pub.` 301
  - OAuth 메타데이터 200
- 비루트 실행과 SIGTERM 정상 종료(코드 0)도 확인했다.
- 자동 시험: `test/deploy.test.ts` 10개.

## 5. 최초 구축 순서 (대표자 승인 후 병합·배포 세션)

명령은 실행할 때 프로젝트 ID 등을 채운다. 비밀값은 명령 기록에 남지 않게 파일·표준입력으로 넣는다.

1. **프로젝트**
   - 프로젝트를 만들고 결제 계정을 연결한다.
   - 예산 알림을 둔다(예: 월 ₩10만, 50%·90%·100%).
   - API 를 켠다: run, sqladmin, artifactregistry, secretmanager, cloudscheduler, iamcredentials, compute, (speech, texttospeech).
2. **Artifact Registry** 저장소 `o4o-retail` 을 만들고 정리 정책을 건다.
3. **Cloud SQL**
   - `db-f1-micro`·PG16·서울·SSD 10GB·자동 증가로 만든다.
   - 매일 백업(7개 보관)과 PITR(7일)을 켠다. 유지보수 시간은 새벽(KST)으로 둔다.
   - DB `retail` 과 사용자 `retail` 을 만든다. 비밀번호는 무작위로 만든다.
4. **Secret Manager**
   - `retail-database-url`(소켓 주소)을 넣는다.
   - `retail-auth-secret` 을 넣는다(`openssl rand -hex 32`, **운영 중 변경 금지**).
5. **GCS** 버킷 2개
   - 서울, 균일 권한, 공개 접근 차단으로 만든다.
   - 비공개 버킷은 버전 관리 없이 소프트 삭제(기본 7일)를 둔다.
6. **서비스 계정 3개와 권한**(2-3)을 만든다.
   - WIF 풀·공급자를 만든다(저장소·main 조건).
7. **GitHub 설정**
   - 저장소 변수: `GCP_PROJECT_ID`, `GCP_REGION=asia-northeast3`, `GCP_SQL_INSTANCE=o4o-retail-db`, `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `GCS_PRIVATE_BUCKET`, `GCS_PUBLIC_BUCKET`. 선택: `RUN_OPTIONAL_SECRETS`, `TOSS_CLIENT_KEY`.
   - 환경 `production` 에 필수 승인자를 둔다.
8. **첫 배포**
   - `deploy` 워크플로를 실행한다. 이미지 빌드 → 마이그레이션(0000~0017) → 서비스·작업 생성 순으로 진행된다.
   - 부하분산기가 아직 없으므로 마지막 '부하분산기 경유 확인' 단계는 실패한다. 9 이후 다시 실행한다.
9. **부하분산기**
   - 고정 IP, 서버리스 NEG(`o4o-retail`), 백엔드 서비스, URL 맵을 만든다. URL 맵에서 `www` 는 대표 주소로 301 한다.
   - 관리형 인증서(3개 도메인), HTTPS 프록시·전달 규칙, HTTP→HTTPS 이동 규칙을 만든다.
10. **DNS**: 3-1 의 레코드를 넣고 인증서 발급(ACTIVE)을 기다린다.
11. **Cloud Scheduler**: `o4o-retail-scheduler` 계정으로 두 정기 작업 실행을 등록한다.
    - 구독 갱신 04:10 KST, 파일 정리 04:40 KST(`Asia/Seoul`).
12. **확인과 운영자 지정**
    - `deploy` 를 다시 실행해 부하분산기 경유 확인까지 통과시킨다.
    - 대표자가 회원가입하면 운영자 권한을 준다(아래 명령).

```bash
gcloud run jobs execute o4o-retail-ops --args dist/scripts/grant-admin.js,대표자메일 --region asia-northeast3 --wait
```

- `o4o-retail-ops` 는 `deploy` 가 정의만 갱신하는 일회용 작업이다(기본 명령 `storage census`, 실행할 때 `--args` 로 바꾼다).
- **서비스 전 약관 정리(2026-12-17, 대표자 지시)**: 약관·방침의 모든 판을 지우고 최신 글(초안 > 마지막 게시 판, 명칭 통일 적용)로 새 제1판을 오늘 시행으로 게시한다. 옛 판의 동의·통지 기록과 보내기 전 개정 안내 메일도 지운다. 서비스마다 한 번, 미리보기 뒤 `--apply`:
  ```bash
  gcloud run jobs execute o4o-retail-ops --args dist/scripts/policy-reset-v1.js,--by,<운영자 이메일> --region asia-northeast3 --wait
  gcloud run jobs execute retailtok-ops --args dist/scripts/policy-reset-v1.js,--by,<운영자 이메일> --region asia-northeast3 --wait
  ```
  미리보기의 `source`(새 제1판에 쓸 판)·`removed`(지울 판)·`launchLeft`(남은 '펀딩', 0이어야 함)를 확인한 뒤 같은 명령에 `,--apply` 를 붙인다. 채우지 않은 자리(〔…〕)가 있는 초안은 건너뛴다(`blocked-placeholder`). 서비스 시작 뒤에는 쓰지 않는다.
- **사업 참여 약관 적용 대상 바로잡기(2026-12-19, 대표자 지시)**: '전체 회원' 대상으로 게시된 사업 참여 약관은 매장·공급자·협업체·크리에이터 신청 화면이 찾지 못한다. 같은 본문으로 네 대상의 제1판(최초 제정, 오늘 시행)을 게시하고, '전체 회원' 판은 지우지 않고 어제로 적용을 끝낸다. 개별 통지·메일·다시 동의는 없다. 미리보기 뒤 `--apply`(retailtok 은 참여 약관이 없어 `source: null` 로 아무것도 하지 않는다):
  ```bash
  gcloud run jobs execute o4o-retail-ops --args dist/scripts/policy-participation-audience.js,--by,<운영자 이메일> --region asia-northeast3 --wait
  ```
  미리보기에서 `source`(전체 회원 판)가 하나, `created` 가 네 대상 모두 `would-create`, `endSource` 가 `would-end` 인지 확인한 뒤 같은 명령에 `,--apply` 를 붙인다. 다시 실행하면 `source: null` 로 그대로다. 앞으로 관리 화면·API 는 사업 참여 약관을 '전체 회원' 대상으로 만들거나 게시하지 않는다.
- **retailtok 개인정보처리방침 빈칸 채움(2026-12-18, 대표자 지시)**: 수탁업체(제6조)·국외 이전(제9조)·보호책임자(제15조)를 저장소 원문(`legal/retailtok-policies.ts`)에 채웠다. retailtok 에서만, 미리보기 뒤 `--apply`. 이용약관은 본문이 같으면 `unchanged` 로 그대로 둔다(동의 기록 유지):
  ```bash
  gcloud run jobs execute retailtok-ops --args dist/scripts/policy-reset-v1.js,--by,<운영자 이메일>,--retailtok-privacy --region asia-northeast3 --wait
  ```
  미리보기에서 `privacy` 가 `would-reset`·`source: repo`, `terms` 가 `unchanged` 인지 확인한다. `[게시 전 …]` 자리가 남은 글도 이제 건너뛴다.
- **명칭 통일 약관 개정(상품 런칭, 2026-12-16)**: 배포 뒤 서비스마다 한 번, 게시 중인 약관·방침의 '펀딩'을 '상품 런칭'으로 바꾼 일반 개정판(시행 7일 뒤, 개별 통지·메일 대기열)을 게시한다. 다시 동의는 받지 않는다(시행일까지 거절하지 않으면 동의로 본다). 미리보기 → 게시 순서:
  ```bash
  gcloud run jobs execute o4o-retail-ops --args dist/scripts/policy-rename-launch.js,--by,<운영자 이메일> --region asia-northeast3 --wait
  gcloud run jobs execute o4o-retail-ops --args dist/scripts/policy-rename-launch.js,--by,<운영자 이메일>,--apply --region asia-northeast3 --wait
  gcloud run jobs execute retailtok-ops --args dist/scripts/policy-rename-launch.js,--by,<운영자 이메일> --region asia-northeast3 --wait
  gcloud run jobs execute retailtok-ops --args dist/scripts/policy-rename-launch.js,--by,<운영자 이메일>,--apply --region asia-northeast3 --wait
  ```
  2026-12-16 기준 대상: o4o-retail 이용약관·개인정보처리방침·참여약관, retailtok 이용약관·개인정보처리방침. 이미 시행 예정 판이 있으면 그 종류는 건너뛴다(`scheduled-exists`). 같은 명령이 이미 저장된 알림과 보내기 전 메일의 옛 앞머리('펀딩 「…」')도 '상품 런칭 「…」'으로 바꾼다(미리보기에 건수, 「」 안 사용자 제목과 보낸 메일은 그대로).

### 5-1. 자료 이전·확인
- **DB**: 운영 DB 는 새로 시작한다. 옮길 기존 운영 자료는 없다. 스키마는 마이그레이션 Job 이 만든다.
- **파일**
  - 처음부터 버킷을 쓰므로 DB 에서 옮길 파일이 없다.
  - 첫 배포 뒤 `storage census`·`storage verify` 를 일회용 작업으로 한 번 실행해 0 건을 확인한다.
  - 개발용 DB 에 쌓인 시험 파일은 옮기지 않는다.
- **사진 정리 자동 실행**: 11 의 파일 정리 작업이다.
  - 해지 7일 지난 사업체 파일과 바뀐 지 30일 지난 거래장 사진을 지운다.
  - 처음 몇 번은 `--dry-run` 결과를 보고 켠다.

### 5-2. 배포·마이그레이션 규칙
- 마이그레이션은 서비스 배포 **전에** 실행된다.
  - 그래서 새 마이그레이션은 이전 버전 코드와 함께 동작하도록 만든다. 열·표는 추가만 하고, 삭제·이름 변경은 다음 배포로 미룬다.
- 표·칸 삭제는 두 번에 나눈다. 1차 배포에서 **schema 선언까지** 코드에서 지운다(DB 의 표·칸만 남김). drizzle 은 선언된 칸을 이름으로 골라 조회하므로, 선언이 남아 있으면 다음 배포의 DROP 직후부터 새 서비스로 바뀌기 전까지 조회가 실패한다(0029 배포 때 겪음, 2026-12-09). 2차 배포의 마이그레이션에서 DROP 한다. 1차에서 schema 선언만 지우면 drizzle-kit 이 DROP 마이그레이션을 만들려 하므로, 그 생성물은 2차 PR 로 미룬다. 지우기 계획은 `DB-CLEANUP-PLAN-V1.md` 4장.
- **마이그레이션 직전 수동 백업**: `deploy.yml` 이 `gcloud sql backups create` 로 만든다. 실패하면 배포가 멈춘다. 배포 서비스 계정 `o4o-retail-deploy` 에 사용자 지정 역할 `o4oRetailPreMigrateBackup` 이 필요하다(6-4). **건너뛰는 설정은 두지 않는다**(대표자 결정 2026-12-09, 예전 `SKIP_PRE_MIGRATE_BACKUP` 변수는 없앴다).
- 되돌리기: Cloud Run 이전 리비전으로 트래픽을 돌린다(`gcloud run services update-traffic`).
  - DB 는 되돌리지 않는다. 필요하면 PITR 로 새 인스턴스에 복원해 비교한다.

## 6. 백업·복구·로그·비용 관리

| 항목 | 설정 | 복구·확인 |
| --- | --- | --- |
| DB 백업 | 자동 일일 백업 7개 + PITR 7일 | 복구는 **새 인스턴스로 복제/복원** 후 확인하고 전환한다(운영 인스턴스 덮어쓰기 금지). 복원 연습은 통합 시험 때 1회 |
| 배포 전 백업 | 마이그레이션 직전 수동 백업(설명 `pre-migrate <커밋> run <실행 번호>`). 수동 백업은 자동 삭제되지 않음 | 한 달에 한 번 최근 5개만 남기고 지운다(`gcloud sql backups list/delete`). 마이그레이션 문제는 이 백업을 새 인스턴스로 복원해 비교한다 |
| DB 정리 | 시험 자료 정리는 `DB-CLEANUP-PLAN-V1.md` 순서로, 실행 직전 수동 백업 뒤에만 | 스크립트는 미리 보기가 기본, 실제 삭제는 확인 값과 한 트랜잭션 |
| 파일 | GCS 소프트 삭제 7일 | 실수로 지운 객체를 7일 안에 되살린다 |
| 비밀값 | Secret Manager 버전 관리 | `BETTER_AUTH_SECRET` 은 바꾸면 모든 로그인·외부 AI 토큰이 끊긴다. 유출 때만 교체 |
| 로그 | Cloud Logging 기본 보관 30일, 무료 범위(월 50GiB) 안 | 오류는 `severity>=ERROR` 로 조회. 알림 정책: 5xx 증가·작업 실패 메일 |
| 비용 | 결제 계정 예산 알림, Artifact Registry 정리 정책, 로그 무료 범위 유지 | 매달 청구서 확인 |

### 6-1. 메일 (Gmail SMTP)

- **방식**: Gmail 발신 계정으로 `smtp.gmail.com:587`(STARTTLS) 발송. 발송 업체·비용 없음.
  - **운영 상태(2026-12-08)**: 켜짐. 발신 계정은 대표자 결정으로 기존 관리자 Gmail 계정을 쓰고, **Retail 전용 앱 비밀번호**를 새로 발급했다. 약국 앱 비밀번호는 재사용하지 않는다. 계정 주소는 GitHub 비밀값 `SMTP_USER` 에만 둔다(2026-12-15부터. 저장소 변수로 두면 공개 저장소의 배포 로그에 주소가 그대로 찍힌다).
  - 앱 비밀번호 발급 화면이 안 열리면: 2단계 인증 수단만 등록되고 2단계 인증 자체가 꺼져 있는 경우다. 2단계 인증을 켜야 한다.
  - 한도: Gmail 하루 약 500통(일반 계정, Workspace 는 더 많음). 넘으면 다음 날까지 실패 → 대기열이 재시도. 사용량이 늘면 발송 업체로 교체(코드는 `Mailer` 하나만 바꿈).
- **보내는 메일**
  - 바로 보냄(본문 저장 안 함, 결과만 `mail_outbox` 기록): 가입 이메일 인증, 비밀번호 재설정(1시간, 바꾸면 다른 세션 모두 로그아웃), 구성원 초대.
  - 대기열(`mail_outbox`): 업무 알림. 알림센터 기록과 같은 트랜잭션에 넣는다. 이메일 인증을 마쳤고 알림 메일을 끄지 않은 active 구성원에게만. 매장 상담 요청은 메일 제외.
  - 응답 직후 한 번 보내기를 시도하고, 정기 작업이 남은 것을 보낸다. 실패하면 1·2·4·8분 뒤 다시, 5번 실패하면 `failed`.
- **설정 (병합·배포 세션, 대표자 승인 후)**
  1. 대표자가 Retail 전용 발신 계정을 만들고 2단계 인증을 켠 뒤 **앱 비밀번호**를 발급한다. 대표자가 Cloud Console(또는 Cloud Shell)에서 Secret Manager `retail-smtp-pass` 에 직접 넣는다. 병합·배포 세션은 실행 계정(`o4o-retail-run`)에 이 비밀의 Secret Accessor 를 준다. 값은 채팅·로그·저장소에 쓰지 않는다.
     - 순서 주의: 비밀이 있어야 2번을 할 수 있다(변수가 있으면 배포가 이 비밀을 붙이므로, 없으면 배포 실패).
  2. GitHub 비밀값 `SMTP_USER` = Retail 전용 발신 주소(저장소 변수가 아니라 비밀값. 로그에서 가려짐). 있으면 `deploy.yml` 이 `SMTP_HOST=smtp.gmail.com`·`SMTP_PORT=587`·`SMTP_SECURE=false`·`SMTP_USER` 와 비밀 `SMTP_PASS` 를 서비스·작업에 붙인다. 없으면 메일 기능이 꺼진 채로 배포된다.
  3. 배포 후 정기 작업 `o4o-retail-mail`(`dist/scripts/mail-dispatch.js`, 배포 때 정의 갱신)을 Cloud Scheduler 로 **10분마다** 실행(기존 정기 작업과 같은 방식). 비용 월 약 $0.5 이하.
     - 등록됨: 스케줄러 `o4o-retail-mail-10min`, `*/10 * * * *`, Asia/Seoul. 스케줄러 서비스 계정에 run.invoker.
  4. 실제 도착 확인(가입 인증·비밀번호 재설정·초대). 운영자 화면 '메일 발송 기록'에서 실패 확인.
  5. 이메일 가입은 항상 메일 인증을 마쳐야 끝난다(2026-12-14, 켜고 끄는 설정 없음). 메일 발송이 꺼져 있으면 이메일 가입을 받지 않는다(소셜 로그인은 그대로).
- 발신 표시 이름은 `EMAIL_FROM_NAME`(비우면 서비스 이름: `O4O Retail`·`retailtok`). 보내는 주소는 Gmail 계정 주소로 표시된다.

### 6-2. 상용화 준비 설정 (2026-12-08, 마이그레이션 0021)

- **마이그레이션 0021** `0021_commercial_readiness`: 회원 탈퇴(`auth_user.withdrawn_at`, `withdrawn_accounts`), 환불(`payments.refunded_won`, 결제 상태 `partial_canceled`, `payment_refunds`), 약관 동의·공지 기록의 회원 FK 를 cascade → no action(회원 행을 지워도 동의 증빙이 같이 사라지지 않게). 기존 자료 변경 없음.
- **보존기간 정리**: 기존 정기 작업 `o4o-retail-storage-purge`(`storage purge-closed`, 04:40)가 매일 보존기간 지난 기록을 **실제로 지운다**(스위치 없음, 2026-12-12). 출력의 `retention.counts` 와 `retention.purged` 감사 기록으로 확인한다([PRIVACY-FACTS-V1](PRIVACY-FACTS-V1.md) 3장). 예전 저장소 변수 `RETENTION_PURGE_ENABLED` 는 쓰지 않으므로 지워도 된다.
- **요청 제한**: 운영은 기본 켜짐(로그인·가입 30회/10분, 외부 AI 는 6-4, `apps/api/src/http/rate-limit.ts`). 접속자 IP 는 `TRUST_PROXY_HOPS=2` 로 판정한다. 정상 사용자가 잘못 막히는 비상시에는 저장소 변수 `RATE_LIMITS=off` 를 두고 다시 배포하면 꺼진다(문제 해결 뒤 변수를 지우고 재배포). `on`·`off` 외 값은 배포가 멈춘다.
- **PC 연결 프로그램 배포판** (2026-12-14 대표자 결정 B안, 자세한 것은 [PC-AGENT-AUTO-UPDATE-PLAN-V1](PC-AGENT-AUTO-UPDATE-PLAN-V1.md))
  - PC 는 **자기에게 고정된 공개키**(`apps/pc-agent/agent.mjs` 의 `RELEASE_PUBLIC_KEYS`)로 서명을 확인한 배포판만 받는다. 서버·저장소 변수가 침해되어도 매장 PC 에 코드를 넣을 수 없다.
  - 서명 비밀키는 GitHub 보호 환경 `pc-agent-release` 의 비밀값 `PC_AGENT_SIGNING_KEY` 와 대표자의 오프라인 백업에만 둔다. Secret Manager·저장소·문서·채팅에는 두지 않는다.
  - 배포: Actions → `pc-agent-release` → Run workflow(main) → 대표자 승인. 시험 → Node.js 포함 zip → 서명(공개키로 재확인) → 공개 버킷 `agent/` 업로드(같은 판 덮어쓰기 금지)·`agent/latest.json` → 운영 서비스 환경변수 `PC_AGENT_*` 갱신까지 한 번에 한다.
  - `deploy.yml` 은 저장소 변수 `PC_AGENT_*` 가 비어 있으면 `agent/latest.json` 을 읽어 같은 값을 유지한다. 저장소 변수 넷은 **비워 두는 것이 기본**이다(비상시 특정 판으로 고정할 때만 넣는다).
  - 연결 프로그램은 업무가 조용할 때(받은 업무·확인 대기·진행 중 절차가 없고 마지막 업무 뒤 3분) 새 판을 따로 풀어 두고 다시 시작한다. 새 판이 3번 안에 서버와 통신하지 못하면 이전 판으로 되돌린다.
  - 0.4.0 이하(공개키 없음)는 자동 업데이트할 수 없다. 첫 서명 판은 매장에서 설치 파일(install.cmd)로 한 번 새로 설치한다.
- **카카오 알림톡**: `ALIMTALK_PROVIDER=none`(기본) 고정. 대행사·템플릿 승인·휴대전화 수집 동의 전에는 바꾸지 않는다(코드에도 `none` 만 있음).
- **환불**: 운영자 화면 ‘결제 내역 · 환불’에서 실행(토스 결제 취소 API). 토스 운영 키가 있어야 동작하고, 키가 없으면 ‘설정되지 않음’ 오류.

### 6-3. 상용화 최종 통합 배포 (2026-12-09, 마이그레이션 0026·0027, 한 번에)

- **마이그레이션**: 0026(조합·커뮤니티·홈페이지·방문 수)과 0027(사진 권리 열·판매·재고 표)이 한 배포에서 이어서 적용된다. 둘 다 새 표·**값 없는(null 허용) 열 추가**와 외래키·색인뿐이고, 기존 자료를 채우는(백필) 작업이나 NOT NULL 추가가 없어 잠금이 짧다. 0027 의 `content_assets` 외래키 추가는 그 표를 짧게 검사한다(행 수만큼).
- **저장소 변수**(deploy.yml 이 넘김, 허용 값 외에는 배포가 멈춘다)
  - `SPACES_ENABLED`: 운영은 **`true` 만**(2026-12-09 대표자 결정). `deploy.yml` 이 `true` 가 아니면 배포를 거부한다. 한 주소 체계(`false`)는 대표 주소에서 운영 관리를 일반 로그인으로 열게 되므로 개발·시험 전용이다. `true` 는 `GOOGLE_CLIENT_ID` 가 있어야 배포된다. 비상 복귀는 이 변수가 아니라 **직전 배포본(Cloud Run 리비전)으로 트래픽을 되돌린다**.
  - `SUBSCRIPTION_ENFORCEMENT`: `on`|`off`. 비우면 토스 키(`TOSS_CLIENT_KEY`)가 있을 때 켜진다.
  - `DEMO_PROTECT`: `on`|`off`(기본 off). 공용 체험(Demo) 계정·매장 보호. 켜도 `pnpm --filter @o4o-retail/api demo:designate` 로 지정한 계정·Demo 매장에만 적용된다. 매장은 sandbox 사업체, 또는 구성원이 모두 공용 계정(함께 지정하는 Demo 계정·`.invalid` 내부 계정)인 공개 사업체(기존 공개 시범매장 `retailtok-demo`·시범 공급자)만 지정된다. 지정해도 계정·매장 ID·공개 주소는 그대로다. 실제 전환(지정·켜기)은 대표자 결정 뒤에만 한다. `DEMO_MAIL_ALLOW` 는 Demo 계정 앞 메일 가운데 보내도 되는 지정 운영자 주소다.
  - `DEMO_LOGIN_EMAIL`·`DEMO_LOGIN_PASSWORD`(선택, 둘 다 있어야 함): 로그인 화면 '공용 체험 계정으로 들어가기' 단추에 쓰는 공개 체험 계정이다. 비밀번호는 Secret Manager 참조로만 둔다. `DEMO_PROTECT=on` 이고, 그 이메일이 지정된 Demo 계정(이메일 인증·탈퇴 안 함)이며, 비밀번호가 실제와 맞을 때만 `/api/public/features` 의 `demoLogin` 으로 공개한다. 판정은 5분 동안 기억한다. 하나라도 아니면 단추와 값이 모두 숨는다. 실제 값은 전무·대표자가 확정한 뒤에만 넣는다.
- **`SPACES_ENABLED=true` 로 바꾸기 전 확인 목록**
  1. DNS A 7개(admin·store·supplier·coop·community·launch·campaign)와 인증서·URL 맵 호스트 규칙. 상품 런칭 공간은 2026-12-16 명칭 통일로 `launch.` 이다. 옛 `funding.` 으로 들어오면 서버가 같은 경로로 `launch.` 에 보낸다(GET·HEAD 301, 나머지 308, 대표자 지시 2026-12-17). 옛 메일·즐겨찾기 링크를 위해 `funding` A 레코드와 인증서 도메인을 `launch` 와 함께 둔다.
  2. Google OAuth 리디렉션 URI `https://admin.o4o-retail.co.kr/api/admin-auth/callback/google`, 자바스크립트 원본에 공간 주소.
  3. **대표자 운영자 계정에 Google 연결 완료**(대표 주소 로그인 → 내 계정 → Google 연결). 안 하면 관리자 화면에 들어갈 수 없다.
  4. 바꾼 뒤 admin. 로그인·store. 업무 화면·대표 주소 로그인 유지 확인.
- **토스 키 등록 전**: 운영 매장의 구독 상태를 먼저 정리한다(키를 넣으면 `SUBSCRIPTION_ENFORCEMENT` 가 비어 있어도 매장 구독 제한이 켜진다). 정리 전에 키를 넣어야 하면 `SUBSCRIPTION_ENFORCEMENT=off` 를 함께 둔다.
- **출처 확인(Origin)**: 쿠키로 인증하는 `/api/` 상태 변경 요청은 대표·공간 주소 출처만 받는다. 토스 카드 등록창은 결과를 화면 주소로 **GET 이동**시키고 화면이 같은 출처에서 POST 하므로 영향이 없다. 토스 웹훅(`/api/billing/toss/webhook`)·로그인(`/api/auth/`)은 대상이 아니다.

### 6-4. 외부 AI 요청 제한·배포 백업 권한 (2026-12-09, 마이그레이션 없음)

**배포 백업 권한 — 대표자가 Cloud Shell 에서 한 번 실행(병합·배포 세션이 같은 명령을 대표자에게 전달함)**

배포 서비스 계정에는 백업 생성·조회와 인스턴스 조회 권한만 준다. 아래 `<프로젝트 ID>` 는 저장소 변수 `GCP_PROJECT_ID`, 서비스 계정은 `GCP_DEPLOY_SA` 값이다(실제 값은 저장소에 적지 않는다).

| 권한 | 쓰는 곳 |
| --- | --- |
| `cloudsql.backupRuns.create` | `gcloud sql backups create`(마이그레이션 직전 백업) |
| `cloudsql.backupRuns.get` · `cloudsql.backupRuns.list` | 백업 결과 확인·목록 |
| `cloudsql.instances.get` | 백업 작업 완료 대기(작업 상태 조회)와 인스턴스 확인 |

```bash
PROJECT=<프로젝트 ID>
DEPLOY_SA=o4o-retail-deploy@${PROJECT}.iam.gserviceaccount.com

# 1) 최소 권한 역할 만들기
gcloud iam roles create o4oRetailPreMigrateBackup --project "$PROJECT" \
  --title "O4O Retail pre-migrate backup" \
  --description "Pre-migration Cloud SQL backup only" \
  --permissions cloudsql.backupRuns.create,cloudsql.backupRuns.get,cloudsql.backupRuns.list,cloudsql.instances.get \
  --stage GA

# 2) 배포 서비스 계정에 부여
gcloud projects add-iam-policy-binding "$PROJECT" \
  --member "serviceAccount:${DEPLOY_SA}" \
  --role "projects/${PROJECT}/roles/o4oRetailPreMigrateBackup" --condition None

# 3) 확인: 역할의 권한 4개, 서비스 계정에 붙은 역할
gcloud iam roles describe o4oRetailPreMigrateBackup --project "$PROJECT" --format "value(includedPermissions)"
gcloud projects get-iam-policy "$PROJECT" --flatten "bindings[].members" \
  --filter "bindings.members:serviceAccount:${DEPLOY_SA}" --format "table(bindings.role)"
```

확인 결과에 `projects/<프로젝트 ID>/roles/o4oRetailPreMigrateBackup` 이 보이면 병합·배포 세션이 배포한다. 예전에 백업 때문에 Cloud SQL Editor·Admin 을 임시로 주었다면 확인 뒤 회수한다(`gcloud projects remove-iam-policy-binding ... --role roles/cloudsql.editor`).

**외부 AI(MCP) 요청 제한** — 사용자가 아주 많아지는 것을 전제로 짰다.

| 규칙 | 무엇으로 세나 | 기본 한도 | 저장 |
| --- | --- | --- | --- |
| `mcp-connection` | 사용자 + 연결(OAuth 클라이언트). 토큰을 갱신해도 이어서 센다 | 120회/분 | DB(인스턴스 공통) |
| `mcp-user` | 사용자 한 명의 모든 연결 합계 | 300회/분 | DB |
| `mcp-bad-token` | 같은 틀린 토큰의 반복 | 10회/분 | DB |
| `mcp-unauth` | 토큰 없음·틀림·해제된 연결만 IP 로 | 600회/분 | DB |
| `mcp-instance` | 서버 인스턴스 하나의 전체 요청(서버 보호) | 6000회/분 | 인스턴스 메모리 |
| `oauth-register` | 연결 등록(동적 클라이언트 등록) IP 당 | 300회/시간 | DB |

- **IP 로 인증된 사용자를 막지 않는다.** ChatGPT 등은 수많은 사용자의 요청을 소수의 같은 서버 IP 로 보낸다. 인증된 요청에 IP 한도를 걸면 한 IP 뒤의 모든 사용자가 함께 막히므로, IP 는 인증에 실패한 요청에만 쓴다.
- **사용자·연결마다 행이 따로**라 사용자가 늘어도 한 행에 쓰기가 몰리지 않는다. 서버 보호 상한은 DB 한 행으로 세면 모든 요청이 그 행에 몰려 병목이 되므로 인스턴스 메모리로 센다. 인스턴스가 늘면 전체 처리량도 함께 는다(Cloud Run 최대 인스턴스 수가 전체 상한).
- 인증된 요청 하나당 DB 쓰기 2번(연결·사용자, 동시에 실행). 오래된 계수 행은 매일 정리 작업이 지운다(하루 지난 것).
- 넘으면 `429` + `Retry-After` 헤더 + `{ error: { code: 'RATE_LIMITED', message, nextAction: 'N초 뒤에 다시 시도하세요.', details: { rule, retryAfterSeconds } } }`.
- **운영 설정**: 저장소 변수 `RATE_LIMIT_OVERRIDES` 로 코드 변경 없이 바꾼다. `이름=최대횟수[/창 초]` 를 **세미콜론**으로 잇는다(예: `mcp-connection=200;mcp-user=500;oauth-register=1000/3600`). 비우면 위 기본값. 모르는 이름·형식 오류는 서버가 시작하지 않으므로(배포 확인에서 드러남) 값을 고친 뒤 다시 배포한다. 모든 규칙 이름은 `apps/api/src/http/rate-limit.ts`.
- **조정 기준**: 실제 ChatGPT 이용 로그의 `rate limited` 경고(규칙 이름 포함)를 보고 올린다. 사용자 모집이 몰리는 날 `oauth-register`(같은 OpenAI IP 에서 많은 사용자가 연결 등록)를 먼저 확인한다.

### 6-5. 이메일 인증 필수·직역 시험 계정 (2026-12-14, 마이그레이션 0040·0041)

- **이메일 가입은 메일 인증을 마쳐야 끝난다.** 가입 신청 → 인증 메일 → 링크 → 로그인. 인증 전에는 로그인 세션을 만들지 않는다(웹·외부 AI 연결·소셜 모두 같은 곳에서 막음). 메일 발송이 꺼져 있으면 이메일 가입 신청을 받지 않는다(`503 MAIL_UNAVAILABLE`, 소셜 가입은 그대로). 환경변수 `REQUIRE_EMAIL_VERIFICATION` 은 없앴다(남아 있어도 무시).
- 0040: 인증을 마치지 않은 회원에게 남아 있던 로그인 세션을 지운다. 0041: `auth_user.sandbox`(시험용 계정 표시, 기본 false).
- 인증 전 가입 신청은 운영자 회원 목록·검색·집계·약관 공지 메일에서 빠지고, 7일 뒤 매일 정리 작업이 지운다(새 작업·설정 없음).
- **직역 시험 계정**(매장 경영자·공급자·매장 직원·일반 회원): `review-env` 워크플로 `roles-preview` → `roles`.
  - 저장소 변수 `ROLE_TEST_EMAILS`: 네 이메일을 공백으로(경영자 공급자 직원 일반회원 순). 실제 주소는 저장소·문서에 적지 않는다.
  - Secret Manager `retail-role-test-password`: 대표자가 정한 비밀번호(네 계정 공통, 10자 이상). 작업에는 `roles` 때만 붙고 끝나면 뗀다. 로그에 나오지 않는다.
  - 만드는 것: 네 계정(인증 완료·시험용 표시), `[시험] 직역 시험 매장`(경영자·직원)·`[시험] 직역 시험 공급`(공급자 경영자), 시험 상품 3개·취급상품 2개·보낸 발주 1건·발주 초안 1건, 매장 구독 1년(결제·자동결제 없음). 일반 회원은 사업체가 없다.
  - 다시 실행해도 계정·사업체를 새로 만들지 않는다. **이미 있던 계정은 받은 비밀번호가 맞아야 쓴다**(맞지 않으면 멈춤 — 남의 계정을 시험 계정으로 바꾸지 않는다).
  - 시험용 계정에는 어떤 메일도 보내지 않는다(업무 알림·법적 고지·약관 공지·비밀번호 찾기·초대, 메일 기록에는 `skipped`). 시험 쪽(sandbox) 자료만 보고, 운영 집계에서 빠진다.
  - 주의: 심사 자료 정리(`cleanup`)는 시험·심사용 사업체를 모두 지우므로 시험 매장·공급자도 지워진다. 다시 `roles` 를 실행하면 만든다.

### 6-6. 모두의 AI용 매장 서비스 도메인 retailtok.co.kr (2026-12-15, 마이그레이션 없음)

- 대표자 결정: 신규 서비스 대표 도메인 `retailtok.co.kr`, PlayMCP 최초 심사 주소 `https://retailtok.co.kr/mcp`. 기존 `o4o-retail.co.kr` 은 그대로([ADR-0003 6장](../adr/ADR-0003-domain-and-origin-layout.md)).
- **환경변수**: `deploy.yml` 이 `RETAILTOK_ORIGIN=https://retailtok.co.kr` 를 고정으로 넘긴다(저장소 변수 아님). 아래 준비 전에 배포해도 그 호스트로 오는 요청이 없어 영향이 없다.
- **같은 부하분산기에 붙인다**(새 Cloud Run 서비스·IP·DB 없음, 추가 비용은 인증서 도메인 수와 무관해 사실상 없음).
  1. 도메인 등록(대표자) 후 DNS: `retailtok.co.kr` A → 부하분산기 고정 IP, `www.retailtok.co.kr` A → 같은 IP.
  2. 관리형 인증서: 기존 인증서는 도메인을 바꿀 수 없으므로 retailtok 두 도메인용 인증서를 새로 만들어 HTTPS 프록시에 **추가**한다(기존 인증서는 그대로 둠). ACTIVE 까지 수십 분~수 시간.
  3. URL 맵: `retailtok.co.kr` → 같은 백엔드, `www.retailtok.co.kr` → `https://retailtok.co.kr` 301.
  4. 확인: `curl -s https://retailtok.co.kr/health` → `{"ok":true}`, `curl -s -X POST https://retailtok.co.kr/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'` → 도구 3개, `https://retailtok.co.kr/` 소개 화면, `https://retailtok.co.kr/login` 404.
- 인증 복귀 주소: 지금 등록본은 인증이 없어 Google·카카오 콘솔에 추가할 주소가 없다. 회원 도구를 붙일 때 정한다(ADR-0003 6장).

### 6-7. retailtok 서비스 분리 (2026-12-15, 대표자 지시, 마이그레이션 없음)

- **원칙**: 저장소·이미지·GCP 프로젝트·Cloud SQL 인스턴스는 하나다. Cloud Run 서비스·데이터베이스·실행 계정·비밀값·버킷은 retailtok 전용이다. 인증 코드는 같고 계정 자료·세션은 DB 가 달라 섞이지 않는다. 기존 `deploy.yml`·`o4o-retail` 서비스는 바뀌지 않는다.
- **앱 설정**: `APP_SERVICE=retailtok` 으로 띄우면 다음과 같이 동작한다.
  - 구독 제한·구독 메뉴·구독 단계가 없다. `SUBSCRIPTION_ENFORCEMENT=on` 은 거부한다.
  - `/mcp` 는 PlayMCP 연결(공개·회원 도구 17개)이다. OAuth 안내 주소(`/.well-known/oauth-protected-resource/mcp`·`oauth-authorization-server`·`openid-configuration`)와 `/api/auth/oauth2/*` 는 이 서비스 주소(`https://retailtok.co.kr`)로 낸다. ChatGPT 용 `/mcp`·도메인 확인은 없다.
  - 관리자는 `admin.retailtok.co.kr` 의 Google 로그인으로만 들어간다. 업무 화면·공개 페이지·회원 기능은 모두 대표 주소 `retailtok.co.kr` 이다(`SPACES_ENABLED=admin`, `PUBLIC_ORIGIN=https://retailtok.co.kr`, 대표자 결정 2026-12-16).
- **배포**: `.github/workflows/deploy-retailtok.yml`(수동 실행·main 만·`production` 승인·WIF·같은 이미지 재사용·DB 백업 → 마이그레이션 → 서비스, `concurrency: deploy-production` 공유).

| 자원 | 이름 |
| --- | --- |
| Cloud Run 서비스 | `retailtok`(asia-northeast3, ingress internal-and-cloud-load-balancing) |
| 실행 계정 | `retailtok-run@<프로젝트>.iam.gserviceaccount.com` |
| 작업 | `retailtok-migrate`, `retailtok-mail`, `retailtok-storage-purge`, `retailtok-ops`(실행 안 함, 운영자 지정·시범 매장 자료) |
| 데이터베이스·사용자 | 기존 인스턴스에 DB `retailtok`, 사용자 `retailtok`(무작위 비밀번호) |
| Secret Manager | `retailtok-database-url`(소켓 주소, DB `retailtok`), `retailtok-auth-secret`(`openssl rand -hex 32`, 운영 중 변경 금지), `retailtok-google-client-secret`. 선택: `retailtok-kakao-client-secret`, `retailtok-smtp-pass` |
| 버킷 | `o4o-retail-prod-retailtok-private`, `o4o-retail-prod-retailtok-public`(서울·균일 권한·공개 접근 차단, 비공개는 소프트 삭제 7일) |
| 저장소 변수 | `RETAILTOK_GCS_PRIVATE_BUCKET`, `RETAILTOK_GCS_PUBLIC_BUCKET`, `RETAILTOK_GOOGLE_CLIENT_ID`. 선택: `RETAILTOK_KAKAO_CLIENT_ID`, `RETAILTOK_RUN_OPTIONAL_SECRETS`, 비밀 `RETAILTOK_SMTP_USER` |
| 부하분산기 | 같은 IP·HTTPS 프록시. 서버리스 NEG `retailtok-neg` → 백엔드 `retailtok-backend`. 처음에는 retailtok 호스트 규칙을 기존 백엔드(#110 동작)로 두고, 이 서비스 확인 뒤 호스트 규칙만 새 백엔드로 바꾼다 |

- **권한(IAM)**
  - `retailtok-run`: `roles/cloudsql.client`(프로젝트), `retailtok-*` 비밀값마다 `roles/secretmanager.secretAccessor`, 두 retailtok 버킷에 `roles/storage.objectAdmin`, (내장 AI·음성을 쓰면 기존 실행 계정과 같은 API 역할).
  - 배포 계정(`GCP_DEPLOY_SA`): `retailtok-run` 에 `roles/iam.serviceAccountUser`. 나머지(Cloud Run·작업 배포, 이미지 읽기·쓰기, 백업 사용자 지정 역할)는 기존 그대로다.
  - 기존 `o4o-retail-run` 에는 retailtok 비밀값·버킷 권한을 주지 않는다(서로 못 읽게).
- **DNS·인증서**: `retailtok.co.kr`, `www`, `admin` 세 개만 A 레코드로 같은 IP 에 연결한다(2026-12-16 하위 주소 축소: `pub`·`store`·`supplier` 는 쓰지 않는다). 관리형 인증서 `retailtok-cert`(apex·www)는 있으므로 `admin.retailtok.co.kr` 만 인증서에 더한다. URL 맵에서 `www` 는 대표 주소로 301, `admin` 은 `retailtok-backend` 로 보낸다.
- **Google OAuth(관리자)**: 리디렉션 URI `https://admin.retailtok.co.kr/api/admin-auth/callback/google`, 자바스크립트 원본에 `https://admin.retailtok.co.kr`. 새 클라이언트를 만들거나 기존 클라이언트에 추가한다. 추가하면 같은 비밀키를 `retailtok-google-client-secret` 에도 넣는다.
- **순서**(대표자 승인 후 병합·배포 세션)
  1. DB·사용자, 비밀값, 버킷, 실행 계정·권한을 만들고 저장소 변수를 넣는다.
  2. `deploy-retailtok` 을 실행한다. 부하분산기가 아직 기존 서비스를 가리키면 확인 단계는 안내만 하고 성공한다.
  3. 대표자가 retailtok 에 회원가입한 뒤 `retailtok-ops` 로 운영자를 지정한다(`dist/scripts/grant-admin.js,<email>`). Google 연결은 대표 주소 → 내 계정에서 한다.
     - 이어서 약관 첫 판을 게시한다(retailtok DB 에는 게시된 약관이 없다): `retailtok-ops` 를 `--args dist/scripts/retailtok-policies.js,--by,<운영자 이메일>` 로 먼저 미리보기, 이어 `,--apply` 를 붙여 실행. 이용약관·개인정보처리방침 제1판(원문 `apps/api/src/legal/retailtok-policies.ts`)을 게시하고, 이미 있으면 건드리지 않는다. 게시 전 `[게시 전 …]` 자리(수탁업체·국외 이전·보호책임자)는 대표자가 확인한다(docs/legal-review/RETAILTOK-POLICIES-V1.md).
  4. NEG·백엔드를 만들고 인증서가 ACTIVE 가 되면 retailtok 호스트 규칙을 새 백엔드로 바꾼다. 그 뒤 `deploy-retailtok` 을 다시 실행해 확인 단계를 통과시킨다.
  5. 정기 작업(Cloud Scheduler): `retailtok-mail`(기존 메일 작업과 같은 주기), `retailtok-storage-purge`(04:50 KST).
- **되돌리기**: 호스트 규칙을 기존 백엔드로 되돌리면 #110 동작(공개 도구 3종)으로 돌아간다.
- **PlayMCP 심사용 시범 매장**(`dist/scripts/retailtok-seed.js`, retailtok DB 에서만 실행된다)
  - 만드는 것: `retailtok 시범매장`(공개 조회에 나옴, 홈페이지 `retailtok.co.kr/pub/h/retailtok-demo` 게시, 상품 블록), 진열 상품 8개(판매가), `retailtok 시범 공급자`(내부 계정)와 공급 상품, 보낸 발주 1건·발주 초안 1건, 소식 초안 1건, 경영자 계정, 소비자 계정(사업체 없음)과 문의 3건(답변 1건).
  - 준비: 저장소 비밀값(Actions secret) `RETAILTOK_DEMO_EMAILS`(경영자 소비자 순, **공백 구분**, 예 `owner@example.com consumer@example.com`. 배포 기록에 찍히지 않게 변수가 아닌 비밀값으로 두고, 개인 주소가 아닌 심사 전용 주소만 쓴다)와 Secret Manager `retailtok-seed-password`(10자 이상, 두 계정 공통, `retailtok-run` 에 읽기 권한). 실제 주소·비밀번호는 저장소·문서에 적지 않는다.
  - `deploy-retailtok` 이 작업 `retailtok-demo-seed` 를 정의한다. 인수 없이 실행하면 미리보기, 정의된 인수 끝에 `--apply` 를 붙이면 만든다. 다시 실행해도 늘지 않는다.
  - 옛 이름(`O4O 시범매장`·`O4O 시범 공급자`·`o4o-demo`)으로 만든 자료는 새로 만들지 않고 이름·홈페이지 주소·제목만 바꾼다(#163). `--apply` 가 처음에 자동으로 하고, 따로 보려면 `--args dist/scripts/retailtok-seed.js,--rename` (미리보기) → `…,--rename,--apply`. 새 주소를 다른 홈페이지가 이미 쓰면 바꾸지 않고 알린다.
  - 두 계정은 시험용(sandbox) 표시를 하지 않는다(공개 조회에 나와야 하므로). 이름·자료에 '시범'을 드러낸다.

## 7. 예상 비용 (서울, A안, 2026-12 공개 가격 기준 추정)

생성 직전에 공식 가격표로 다시 확인한다. 환율은 $1 = ₩1,400 으로 계산했다.

| 항목 | 월 추정 | 근거 |
| --- | --- | --- |
| 부하분산기 전달 규칙 | 약 $18.3 | 규칙 1개 시간당 약 $0.025. 처리 용량 GB당 약 $0.008~0.01 추가 |
| Cloud SQL db-f1-micro | 약 $10~13 | 공유 코어 인스턴스, 24시간 |
| Cloud SQL 저장·백업 | 약 $2~4 | SSD 10GB + 백업·PITR 로그 |
| Cloud Run 서비스·작업 | $0~5 | 요청 기반 과금·월 무료 범위(vCPU 18만 초·2백만 요청) 안 예상 |
| Artifact Registry | $0~1 | 0.5GB 무료, 정리 정책 |
| GCS·전송 | $1~3 | 초기 수 GB, 이미지 전송량에 따라 증가 |
| Secret Manager·Scheduler·Logging | $0~1 | 무료 범위 대부분 |
| **합계** | **약 $32~45 (₩4.5~6.3만)** | B안(부하분산기 없음)은 약 $14~27 |

**초기 비용**
- 클라우드 설치비는 없다.
- 도메인 등록비는 등록 신청 완료 상태다.

**사용량 과금(별도)**
- Gemini API(내장 AI): 토큰당 과금이다. 관리자 화면 사용량으로 확인하고, Google 결제 한도를 정한다.
- Google 음성 인식·합성: 분·글자당 과금이다.
- 토스페이먼츠: 결제 수수료와 가입·연관리비(계약 조건).
- 메일·알림톡: 건당 과금(발송 업체 선정 후).

## 8. 외부 서비스 점검표

| 서비스 | 코드 상태 | 운영 설정 | 대표자 조치 |
| --- | --- | --- | --- |
| 토스페이먼츠 자동결제 | 구현(카드 등록·정기 청구·웹훅·재조회 검증) | `TOSS_SECRET_KEY`·`BILLING_ENCRYPTION_KEY` → Secret Manager, `TOSS_CLIENT_KEY` → 저장소 변수. 웹훅 주소 `https://o4o-retail.co.kr/api/billing/toss/webhook` | 가맹 계약(**자동결제(빌링) 별도 계약**), 테스트 키 → 운영 키 발급, 개발자센터에 웹훅 등록 |
| Gemini(내장 AI) | 구현 | `GEMINI_API_KEY` → Secret Manager | Retail 프로젝트에서 **유료 등급** API 키 발급(무료 등급은 입력 자료가 Google 품질 개선에 쓰일 수 있어 업무 자료에 쓰지 않음), 월 사용 한도 결정 |
| Google 음성(STT/TTS) | 구현(ADC) | Speech·TTS API 켜기, 실행 계정에 Speech Client | 없음(프로젝트 승인에 포함) |
| 메일(가입 인증·초대·비밀번호 찾기·알림) | 구현(Gmail SMTP, 6-1) | GitHub 비밀값 `SMTP_USER`, Secret Manager `retail-smtp-pass`, 정기 작업 `o4o-retail-mail` | Retail 전용 발신 계정 생성·앱 비밀번호 발급 후 Secret Manager 에 직접 입력(2026-12-08 결정, 약국 계정 재사용 안 함) |
| 카카오 알림톡 | **미구현** | 대행사 API 키 | 카카오톡 채널 개설·비즈니스 인증, 대행사 계약, 알림 문구 템플릿 심사 |
| ChatGPT·Claude 등 외부 AI | 구현(OAuth 2.1 + MCP, 동적 등록) | 주소 `https://o4o-retail.co.kr/mcp`. 별도 키 없음 | 배포 후 각 서비스 커넥터 화면에서 주소 등록·시험. ChatGPT 는 사용자 지정 커넥터를 쓸 수 있는 요금제·설정 필요 |
| Windows PC 연결 프로그램 | 구현(연결·엑셀 읽기·창 조작·절차) | 서버 주소 `https://o4o-retail.co.kr` | 시험용 Windows PC 준비. 설치 파일·자동 시작은 **미구현**(현재 Node 22 설치 후 실행). 코드 서명 인증서 필요 여부는 배포 방식 결정 때 |
| 모두의 AI | 자리만(잠금) | — | 공식 연결 규격 확인 전까지 **보류** |

## 9. 첫 배포 가능 여부와 남은 일

- **첫 배포 가능**
  - 코드·이미지·배포 절차는 준비됐다.
  - 대표자 승인과 계정 조치(10장)가 끝나면 병합·배포 세션이 5장 순서로 배포할 수 있다.
  - 메일 설정이 없어도 로그인·업무 기능은 동작한다(메일 기능만 꺼짐). 로그인 때 이메일 인증 요구는 기본 꺼짐.
- **통합 시험 전 남은 개발** (CHECK 4-3)
  - 알림톡·문자(발송 업체와 함께 나중에).
  - 탈퇴 자료 파기 자동화.
  - PC 연결 프로그램 설치 파일.
  - 앱 화면 스크립트 출처 제한(CSP)을 실제 토스 결제창으로 확인한 뒤 강화한다.
- **통합 시험 때 확인**: CHECK 4-2 표에 이 배포 항목을 더했다.
  - 부하분산기 경유 접속 IP 판정(`TRUST_PROXY_HOPS=2` 실측).
  - run.app 직접 접속 차단.
  - 인증서.
  - 콜드 스타트 지연.
  - 백업 복원 연습.

## 10. 대표자 조치 (한 번에)

1. **비용·자원 생성 승인**
   - 승인 대상: 서울 + 부하분산기(A안), 월 약 ₩4.5~6.3만과 사용량 과금.
   - 비용을 우선하면 B안(도쿄, 월 약 ₩2~4만, 국외 이전 고지 필요)을 선택한다.
2. **GCP**
   - Retail 전용 결제 계정 또는 기존 결제 계정 사용을 결정한다.
   - 새 프로젝트 생성 권한을 병합·배포 세션 담당 계정에 준다.
   - 예산 알림 금액을 정한다.
3. **도메인**: o4o-retail.co.kr 등록 완료를 확인하고, DNS 관리 화면 접근 권한을 준다. 아니면 3-1 레코드를 직접 입력한다.
4. **GitHub**: 환경 `production` 의 배포 승인자를 지정한다(대표자 본인 권장).
5. **토스페이먼츠**: 가맹·자동결제 계약, 운영 키 발급, 웹훅 등록.
6. **Gemini**: 유료 등급 API 키 발급(Retail 프로젝트), 월 한도.
7. **메일**: 켜기 승인(2026-12-08). Retail 전용 발신 계정·앱 비밀번호를 만들어 Secret Manager 에 넣는다(6-1). **카카오 알림톡**(채널·대행사·템플릿)은 나중에 정한다.
8. **약관·개인정보처리방침 본문, 사업자 정보**를 입력한다(공개 운영 전).
   - B안이면 국외 이전 항목이 필요하다.
9. ~~**운영자 계정**~~: 완료(2026-12-08).
10. **시험용 Windows PC**: 통합 시험 때 준비한다.
11. **저장소 공개 상태**: 지시 전까지 Public 을 유지한다.
    - 비밀값·식별값은 저장소에 없다. 저장소 변수·Secret Manager 에만 둔다.

### 6-8. 공동 매장 찾기 (2026-12-19, 마이그레이션 없음)

- 새 환경변수 `PEER_SERVICE_ORIGIN`(선택): 상대 서비스 대표 주소. `deploy.yml`(o4o-retail) 은 `https://retailtok.co.kr`, `deploy-retailtok.yml` 은 `https://o4o-retail.co.kr` 를 고정으로 넘긴다(저장소 변수 아님). 비우면 자기 서비스만 찾는다. 운영에서는 https 출처만 받는다.
- 동작: `/find` 화면 → `/api/public/find` 가 자기 결과에 상대의 `/api/public/stores` 결과를 1.5초 안에 받아 합친다. 상대가 늦거나 멈춰도 자기 결과는 그대로 나오고 화면에 '일부를 불러오지 못했습니다' 가 보인다. 상대의 `/stores` 는 다시 상대를 부르지 않는다.
- 끄기: 두 워크플로에서 `PEER_SERVICE_ORIGIN` 줄을 빼고 배포(또는 `gcloud run services update … --remove-env-vars PEER_SERVICE_ORIGIN`).
- 배포 뒤 확인: `curl -s 'https://retailtok.co.kr/api/public/stores?q=보리차'`·`curl -s 'https://o4o-retail.co.kr/api/public/find?q=보리차'` 가 200 이고 `peerFailed` 가 `false`.
