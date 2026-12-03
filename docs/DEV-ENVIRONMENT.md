# 개발 환경 (2026-12-03 조사)

## 1. 기준 버전

| 항목 | 이 저장소 | O4O 본체(`o4o-platform` @ `61f456a0`) | 근거 |
|---|---|---|---|
| Node | 22.23.4 (`.nvmrc`), 최소 22.18 | 22.23.4 (`.nvmrc`), `engines.node >=22.18.0` | 본체 `.nvmrc`·`package.json` |
| pnpm | 10.25.0 (`packageManager`), 최소 10.25.0 | `packageManager: pnpm@10.25.0` | 본체 `package.json` |
| React·Vite·TS (본 개발 때 맞출 값) | 아직 없음 | React 19.2.0 · Vite 7 · TypeScript ~5.9.3 · Tailwind 3 | 본체 `services/web-store/package.json` |

- 클라우드 컨테이너에는 Node 22.23.5, pnpm 10.28.0이 설치돼 있습니다. pnpm은 `packageManager`를 읽고 이 저장소 안에서 10.25.0으로 자동 전환합니다(확인함). Node 22.23.5는 패치 차이라 그대로 씁니다.
- 이전 브랜치 README의 "pnpm 9 이상"은 본체 `engines` 하한을 옮긴 것으로, 실제 고정 버전(10.25.0)과 달라 고쳤습니다.
- `.npmrc`의 `engine-strict=true`로 범위를 벗어난 Node·pnpm에서는 설치가 멈춥니다.

## 2. 점검 명령

```bash
pnpm run env:check
```

Node·pnpm 버전, 옆 폴더의 `o4o-platform` 참고 저장소와 버전 일치 여부, O4O 운영 API(`https://api.neture.co.kr/health`) 연결을 읽기만으로 확인합니다. 본체 위치가 다르면 `O4O_PLATFORM_DIR`로 지정합니다.

## 3. 클라우드 세션 구성

- 저장소: `o4o-retail`(작업)과 `o4o-platform`(읽기 전용 참고)을 함께 선택합니다. 본체는 `/home/user/o4o-platform`에 놓입니다.
- 환경 `o4o-platform`의 setup script는 본체가 있을 때만 `pnpm install`과 `build:packages`를 실행합니다. 이 저장소는 아직 설치할 의존성이 없어 setup script를 바꾸지 않았습니다.
- 네트워크: 패키지 레지스트리와 `*.neture.co.kr` 운영 호스트(api·store 등)가 허용돼 있습니다. `api.neture.co.kr/health` 응답 `alive`(production, 0.5.0)를 확인했습니다.
- GitHub: 새 이름 `Renagang21/o4o-retail`로 저장소 조회, 브랜치·PR 목록 조회가 됩니다. 이 세션의 접근 범위는 `o4o-retail`, `o4o-platform`입니다.
- 운영 DB 접속 수단(gcloud 인증, Cloud SQL Proxy)은 클라우드 세션에 없습니다. 본체 규칙(`o4o-platform/CLAUDE.md`)과 같습니다.

## 4. 본체를 쓰는 방식에 대한 조사 결과 (설계 문서에서 결정)

- 본체 `@o4o/*` 패키지는 npm에 배포되지 않고 `workspace:*`로만 연결됩니다. 별도 저장소인 이곳에서 그대로 `import`할 수 없습니다.
- 가능한 선택지: (a) 운영 API를 HTTP로만 호출하고 UI는 자체 구현, (b) 본체를 git 서브모듈·경로 의존으로 끌어와 빌드, (c) 업종 화면을 본체 `services/` 아래에 두고 이 저장소는 설계·업무 문서만 관리. 결정은 설계 문서 PR에서 대표님 확인을 받습니다.
- 로그인 쿠키는 `.neture.co.kr` 도메인에서만 동작하므로, (a)를 택하면 서비스 도메인도 `*.neture.co.kr` 아래여야 합니다.
- 본체의 소비자 직접 결제 경로는 은퇴했습니다(`O4O-RETAIL-STABLE-V1` SUPERSEDED, 주문 생성 `410`). 소매 판매 흐름은 `O4O-STORE-COMMERCE-BOUNDARY-V1`을 먼저 확인해야 합니다.

## 5. 이전 세션 브랜치

원격의 `claude/charming-mendel-8z4whw`(커밋 `23a0881`, README 새 이름 반영)에는 PR이 없었습니다. 덮어쓰지 않고 이 작업 브랜치에 병합한 뒤 버전 표기만 고쳤습니다.
