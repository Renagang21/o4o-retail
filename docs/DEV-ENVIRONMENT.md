# 개발 환경 (2026-12-03 조사)

## 1. 기준 버전

| 항목                               | 이 저장소                                | o4o-약국(`o4o-platform` @ `61f456a0`)                  | 근거                                       |
| ---------------------------------- | ---------------------------------------- | ------------------------------------------------------ | ------------------------------------------ |
| Node                               | 22.23.4 (`.nvmrc`), 최소 22.18           | 22.23.4 (`.nvmrc`), `engines.node >=22.18.0`           | o4o-약국 `.nvmrc`·`package.json`           |
| pnpm                               | 10.25.0 (`packageManager`), 최소 10.25.0 | `packageManager: pnpm@10.25.0`                         | o4o-약국 `package.json`                    |
| React·Vite·TS (본 개발 때 맞출 값) | 아직 없음                                | React 19.2.0 · Vite 7 · TypeScript ~5.9.3 · Tailwind 3 | o4o-약국 `services/web-store/package.json` |

- 클라우드 컨테이너에는 Node 22.23.5, pnpm 10.28.0이 설치돼 있습니다. pnpm은 `packageManager`를 읽고 이 저장소 안에서 10.25.0으로 자동 전환합니다(확인함). Node 22.23.5는 패치 차이라 그대로 씁니다.
- 이전 브랜치 README의 "pnpm 9 이상"은 o4o-약국 `engines` 하한을 옮긴 것으로, 실제 고정 버전(10.25.0)과 달라 고쳤습니다.
- `.npmrc`의 `engine-strict=true`로 범위를 벗어난 Node·pnpm에서는 설치가 멈춥니다.

## 2. 구성과 명령

```
apps/web-main       k-cosmetics.site 대표 진입 (React 19.2.0 · Vite 7 · TypeScript 5.9 · Tailwind 3 · React Query · React Router 7)
apps/web-supplier   supplier.k-cosmetics.site 공급자 화면 (같은 스택)
apps/web-store      store.k-cosmetics.site    매장 화면 (같은 스택)
apps/web-admin      admin.k-cosmetics.site    운영자 화면 (같은 스택)
packages/web-shared 웹 앱 공용 — 계정 API · 세션 · 로그인 화면 · 화면 부품 · Tailwind preset (빌드 없이 소스로 쓴다)
scripts/        환경 점검 등 보조 스크립트
.github/        CI (PR·main push 때 pnpm run verify)
```

| 명령                 | 하는 일                                                                          |
| -------------------- | -------------------------------------------------------------------------------- |
| `pnpm install`       | 의존성 설치 (lockfile 고정, CI는 `--frozen-lockfile`)                            |
| `pnpm dev`           | 대표 진입 개발 서버 `http://localhost:5180`. `/api`·`/health`는 O4O API로 프록시 |
| `pnpm dev:supplier`  | 공급자 화면 개발 서버 `http://localhost:5181`                                    |
| `pnpm dev:store`     | 매장 화면 개발 서버 `http://localhost:5182`                                      |
| `pnpm dev:admin`     | 운영자 화면 개발 서버 `http://localhost:5183`                                    |
| `pnpm run verify`    | lint → format 검사 → typecheck → test → build (CI와 같음)                        |
| `pnpm run format`    | Prettier로 정리                                                                  |
| `pnpm run env:check` | 환경 점검 (아래)                                                                 |

- 스택 버전은 o4o-약국 `services/web-store`와 맞췄습니다. 테스트는 Vitest + Testing Library(jsdom), lint는 ESLint 9 flat config입니다.
- API 호출은 `packages/web-shared/src/api.ts` 하나로 모읍니다. 주소는 각 앱의 `VITE_API_BASE_URL`(비우면 같은 출처), 개발 프록시 대상은 `O4O_API_PROXY_TARGET`(기본 운영 API)입니다. 예시는 `apps/web-main/.env.example`.
- 개발 서버는 `localhost`라 `.neture.co.kr` 로그인 쿠키를 받지 못합니다. 로그인이 필요한 화면을 개발할 방법은 설계 문서에서 정합니다.

### 환경 점검

```bash
pnpm run env:check
```

Node·pnpm 버전, 옆 폴더의 `o4o-platform` 참고 저장소와 버전 일치 여부, O4O 운영 API(`https://api.neture.co.kr/health`) 연결을 읽기만으로 확인합니다. o4o-약국 위치가 다르면 `O4O_PLATFORM_DIR`로 지정합니다.

## 3. 클라우드 세션 구성

- 저장소: `o4o-retail`(작업)과 `o4o-platform`(읽기 전용 참고)을 함께 선택합니다. o4o-약국는 `/home/user/o4o-platform`에 놓입니다.
- 환경 `o4o-platform`의 setup script가 새 컨테이너마다 이 저장소의 `pnpm install`도 실행하도록 했습니다(o4o-약국 설치 단계는 그대로). 캐시된 설치가 lockfile보다 오래됐을 수 있으니, 세션 시작 뒤 실패가 보이면 `pnpm install`을 다시 실행합니다.
- 네트워크: 패키지 레지스트리와 `*.neture.co.kr` 운영 호스트(api·store 등)가 허용돼 있습니다. `api.neture.co.kr/health` 응답 `alive`(production, 0.5.0)를 확인했습니다.
- GitHub: 새 이름 `Renagang21/o4o-retail`로 저장소 조회, 브랜치·PR 목록 조회가 됩니다. 이 세션의 접근 범위는 `o4o-retail`, `o4o-platform`입니다.
- 운영 DB 접속 수단(gcloud 인증, Cloud SQL Proxy)은 클라우드 세션에 없습니다. o4o-약국 규칙(`o4o-platform/CLAUDE.md`)과 같습니다.

## 4. o4o-약국를 쓰는 방식에 대한 조사 결과 (설계 문서에서 결정)

- o4o-약국 `@o4o/*` 패키지는 npm에 배포되지 않고 `workspace:*`로만 연결됩니다. 별도 저장소인 이곳에서 그대로 `import`할 수 없습니다.
- 가능한 선택지: (a) 운영 API를 HTTP로만 호출하고 UI는 자체 구현(현재 골격이 이 방식), (b) o4o-약국를 git 서브모듈·경로 의존으로 끌어와 빌드, (c) 업종 화면을 o4o-약국 `services/` 아래에 두고 이 저장소는 설계·업무 문서만 관리. 결정은 설계 문서 PR에서 대표님 확인을 받습니다.
- 로그인 쿠키는 `.neture.co.kr` 도메인에서만 동작하므로, (a)를 택하면 서비스 도메인도 `*.neture.co.kr` 아래여야 합니다.
- o4o-약국의 소비자 직접 결제 경로는 은퇴했습니다(`O4O-RETAIL-STABLE-V1` SUPERSEDED, 주문 생성 `410`). 소매 판매 흐름은 `O4O-STORE-COMMERCE-BOUNDARY-V1`을 먼저 확인해야 합니다.

## 5. 이전 세션 브랜치

원격의 `claude/charming-mendel-8z4whw`(커밋 `23a0881`, README 새 이름 반영)에는 PR이 없었습니다. 덮어쓰지 않고 이 작업 브랜치에 병합한 뒤 버전 표기만 고쳤습니다.
