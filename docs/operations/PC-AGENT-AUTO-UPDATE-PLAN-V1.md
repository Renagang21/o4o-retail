# PC 연결 프로그램 자동 업데이트 체계 (V1, 2026-12-14)

**목표**
- 매장 사용자가 연결 프로그램의 판 번호를 직접 관리하지 않는다.
- 처음 한 번 설치하면 그 뒤로는 자동으로 업데이트한다.
- 업무 중에는 업데이트하지 않는다.
- 업데이트에 실패해도 쓰던 판으로 계속 일한다.

**대표자 결정 (2026-12-14): B안**
- 서명 비밀키는 GitHub 보호 배포 환경의 비밀값으로 관리한다.
- 정식 배포는 대표자가 승인한다.

**기준 코드**

| 구분 | 위치 |
|---|---|
| 연결 프로그램 | `apps/pc-agent`(0.5.0), `windows/launcher.ps1`, `windows/install.ps1`, `install.cmd` |
| 배포판 만들기 | `scripts/package.mjs` |
| 배포 | `.github/workflows/pc-agent-release.yml`, `deploy.yml` |
| 서버 | `apps/api/src/modules/pc.ts` heartbeat |

## 1. 구조

```
%LOCALAPPDATA%\O4ORetailAgent\
  launcher.ps1      로그인 때 예약 작업이 띄우는 실행기. 연결 프로그램이 끝나면 다시 띄운다
  o4o-agent.cmd     명령 도우미(status·folder add 등)
  state.json        { current, previous, pending, attempts, failed }
  agent.log         실행 기록(1MB 넘으면 한 번 돌려 씀)
  versions\0.5.0\   agent.mjs · windows\ · node_modules\ · node\node.exe(함께 배포한 Node.js)
  versions\0.5.1\   새 판(확정 전에는 pending)
%APPDATA%\o4o-retail-agent\   설정·연결 자격증명(업데이트와 무관, 그대로 유지)
```

### 업데이트 흐름

1. 서버 heartbeat 응답에 새 판 정보가 온다(`update`). 진행 중인 업무가 있으면 `hold: true` 도 함께 온다.
2. 연결 프로그램은 아래가 **모두** 맞을 때만 업데이트한다(`updateDecision`).
   - 고정 공개키 서명이 맞다.
   - Windows 설치본이다.
   - 자동 업데이트가 켜져 있다(기본 켬).
   - 받은 업무가 없고, `hold` 가 아니다.
   - 마지막 업무 뒤 3분이 지났다.
   - 같은 판이 6시간 안에 실패한 적이 없다.
3. 새 판을 내려받고 세 가지를 확인한다: 서명, https 주소, sha256.
4. `versions\<새 판>` 에 **따로** 푼다. 실행 중인 판의 파일은 건드리지 않는다.
5. `state.json` 의 `pending` 에 새 판을 적고 종료 코드 3 으로 끝낸다.
6. 실행기가 바로 `launch-plan` 을 묻고, 새 판을 띄운다(시도 횟수 +1).
7. 새 판이 서버와 처음 통신에 성공하면 `current` 로 확정한다. 이전 판은 `previous` 로 남기고, 나머지 판 폴더는 지운다.
8. 새 판이 확정되지 못한 채 3번 끝나면(시작 오류 등) 실행기는 이전 판으로 되돌린다.
   - 실패를 `state.json` 에 남긴다.
   - 이전 판이 그 실패를 서버에 알린다(매장 PC 화면에 ‘업데이트 실패’ 표시).
   - 같은 판은 6시간 동안 다시 시도하지 않는다.

### 종료 코드와 재시작(실행기)

| 종료 코드 | 뜻 | 실행기 동작 |
|---|---|---|
| 3 | 새 판을 받아 둠 | 바로 다시 띄운다 |
| 2 | 연결 해제·권한 끝 | 5분 뒤 다시 띄운다 |
| 그 밖 | 기타 종료 | 30초 뒤 다시 띄운다 |

- 실행기 자체가 끝나도 예약 작업이 1분 뒤 다시 띄운다.
- 0.4 이하의 “정상 종료 뒤 다시 켜지지 않을 수 있음” 문제가 이 구조로 없어진다.

## 2. 요구사항별 구현 상태

| 요구 | 구현 | 자동 시험 | 실제 PC 확인 |
|---|---|---|---|
| 배포 승인 사용 가능 여부 | 이 저장소는 이미 `production` 환경 승인을 쓴다(`deploy.yml`). 같은 방식 | — | 환경 생성 후 첫 실행 |
| 비밀키를 환경 비밀값으로 | `pc-agent-release.yml` 이 환경 `pc-agent-release` 의 `PC_AGENT_SIGNING_KEY` 만 읽는다 | 문법 점검 | 첫 실행 |
| 일반 CI·개발 브랜치 접근 차단 | 아래 4장 참고 | — | 환경 설정 확인 |
| 백업·교체 절차 | 5장 | — | — |
| 빌드·서명 자동화 | 시험 → Node 포함 zip → 서명 → 공개키로 재확인 → 버킷 업로드(같은 판 덮어쓰기 금지) → `latest.json` → 서비스 환경변수 갱신. `deploy.yml` 은 `latest.json` 을 읽어 유지 | package.mjs 로컬 실행·서명 불일치 거부 확인 | 첫 실행 |
| 업데이트 후 자동 재시작 | 실행기(종료 코드 3 → 즉시) | launch-plan 시험 | 4-2 ④ |
| 실패 시 이전 판 복구 | 3번 안에 확정되지 않으면 되돌림, 실패 보고, 6시간 대기 | launch-plan·confirm 시험 | 4-2 ⑤ |
| 업무 중 업데이트 금지 | 받은 업무·서버 `hold`(확인 대기·실행 중 업무·진행 중 절차)·마지막 업무 뒤 3분 | updateDecision 시험, API hold 시험 | 4-2 ④ |
| Node.js 포함 설치판 | `node-runtime.json`(22.24.0, sha256 고정) → zip 안 `node\node.exe` | 로컬 패키징(35MB) | 4-2 ① |
| 사용자 조작 최소화 | `install.cmd` 두 번 누르기 → 연결 코드 입력. 자동 업데이트 기본 켬. 화면 안내 갱신 | 화면 시험 | 4-2 ① |
| 대표자 안내 | 6장 | — | — |

**설치 스크립트 인코딩**
- PowerShell 스크립트는 UTF-8 BOM 으로 저장한다.
  - Windows PowerShell 5.1 은 BOM 없는 파일을 한국어 Windows 의 기본 코드페이지로 읽어 한글 문자열이 깨질 수 있다.
  - 0.4 까지는 BOM 이 없었다.
- `.cmd` 파일은 영문만 쓴다.
- 둘 다 시험이 확인한다.

## 3. 사용자(매장)가 하는 일

- **처음 한 번**
  1. 매장 PC 화면에서 ‘PC 연결 코드 받기’를 누른다.
  2. 설치 파일을 받아 압축을 푼다.
  3. `install.cmd` 를 두 번 누르고 코드 8자리를 넣는다.
  - Node.js 설치, 명령 입력, 관리자 권한은 필요 없다.
- **그 뒤**: 할 일이 없다. PC 를 켜고 로그인하면 자동으로 시작한다. 새 판은 업무가 없을 때 자동으로 바뀐다.
- **0.4.0 이하 → 0.5.0**: 한 번만 위 설치를 다시 한다.
  - 옛 판에는 공개키가 없어 자동 업데이트가 안 된다.
  - 연결 정보는 남아 있으므로 연결 코드 없이 설치만 하면 된다.
  - 화면의 ‘새 버전’ 표시로 알린다.

## 4. 비밀키 접근 차단 (B안)

| 막는 것 | 방법 |
|---|---|
| 다른 브랜치·PR 의 workflow 가 키를 읽음 | 환경 `pc-agent-release` 의 배포 브랜치를 **main 만**(Selected branches → `main`). 환경 비밀값은 그 환경을 쓰는 job 에만 주어진다 |
| 누군가 main 에서 몰래 실행 | 필수 승인자 = 대표자. 승인 전에는 job 이 시작되지 않아 비밀값이 주어지지 않는다 |
| 외부 기여 PR | `pull_request_target` 를 쓰지 않는다(저장소 규칙). 포크 PR 에는 비밀값이 주어지지 않는다 |
| 로그 노출 | 키를 출력하지 않는다. GitHub 이 비밀값을 가린다. 키는 `$RUNNER_TEMP` 의 권한 600 임시 파일로만 쓰고 단계가 끝나면 지운다(`if: always()`) |
| 잘못된 키로 서명된 배포판 | `package.mjs` 가 서명 직후 `RELEASE_PUBLIC_KEYS` 로 다시 확인하고, 맞지 않으면 실패한다 |
| main 에 악성 코드가 섞임 | main 병합은 병합·배포 세션의 CI 8단계 확인을 거친다. 대표자 승인 화면에서 실행 커밋을 확인한다 |

남는 위험: 대표자 GitHub 계정이 탈취되면 서명이 가능하다. 대표자 계정 2단계 인증을 필수로 한다.

## 5. 키 백업·교체

**백업**
- 키를 만든 PC 에서 `.pem` 파일을 USB 등 오프라인 저장장치 두 곳에 복사한다.
- 하나는 다른 장소에 둔다.
- 클라우드 드라이브·메일·채팅에는 올리지 않는다.
- GitHub 비밀값은 다시 읽을 수 없으므로 백업이 유일한 사본이다.

**정기 교체** (필요할 때, 예: 담당자 변경)
1. 새 키를 만든다(6장).
2. 새 **공개키**를 `RELEASE_PUBLIC_KEYS` 에 **추가**하는 판을 옛 키로 서명해 배포한다.
3. 매장 PC 들이 그 판이 되면(PC 화면의 판 번호로 확인), 환경 비밀값을 새 키로 바꾼다.
4. 다음 판에서 옛 공개키를 지운다.

**키 유출이 의심될 때**
1. 즉시 환경 비밀값을 지운다.
2. 서명 판의 배포를 멈춘다. 버킷의 `latest.json` 을 지우면 새 판 알림이 멈춘다.
3. 옛 키를 아직 가진 사람이 공격자뿐인지 판단한다.
   - 그렇지 않다면: 새 공개키만 들어간 판을 옛 키로 서명해 배포한 뒤 새 키로 교체한다.
   - 옛 키 사본까지 잃었다면: 새 공개키 판을 매장에서 설치 파일로 다시 설치하게 한다.
4. 대표자에게 보고하고 CHECK 에 기록한다.

## 6. 대표자 조치 안내 (순서대로)

개인키는 채팅·메일·저장소·문서에 붙이지 않습니다. 개발 담당에게는 **공개키 한 줄만** 알려 주시면 됩니다.

### 6-1. 서명 키 만들기 (한 번, 약 10분)

1. **작업할 PC**
   - 대표자가 평소 쓰는 개인 PC(Windows·Mac 모두 가능).
   - 매장 PC·공용 PC 는 피합니다.
2. **필요한 것**
   - Node.js LTS(nodejs.org → LTS 설치).
   - 저장소 파일: GitHub 저장소 화면 ‘Code → Download ZIP’ 으로 받아 압축을 풉니다(git 은 필요 없음).
3. **명령**: 압축을 푼 폴더(`o4o-retail-main`)에서 PowerShell 을 엽니다. 탐색기 주소창에 `powershell` 입력 후 Enter.
   ```
   node apps/pc-agent/scripts/keygen.mjs "$env:USERPROFILE\o4o-pc-agent-signing.pem"
   ```
   (Mac: `node apps/pc-agent/scripts/keygen.mjs ~/o4o-pc-agent-signing.pem`)
   - 화면에 `공개키(RELEASE_PUBLIC_KEYS 에 추가): ` 뒤로 긴 글자 한 줄이 나옵니다.
   - 비밀키는 저장소 폴더 밖(사용자 폴더)에 저장됩니다. 저장소 안이면 명령이 거부합니다.
4. **백업**: `o4o-pc-agent-signing.pem` 을 USB 두 개에 복사합니다(5장).
5. **공개키 전달**: 화면의 **공개키 한 줄만** 개발 세션에 채팅으로 보냅니다. 공개키는 공개되어도 됩니다.

### 6-2. GitHub 배포 환경 만들기 (한 번, 약 5분)

저장소 관리 권한이 있는 대표자 계정으로 합니다. 개발 세션은 이 설정을 바꿀 수 없습니다.

1. GitHub 저장소 → **Settings → Environments → New environment** → 이름 `pc-agent-release` → Configure.
2. **Required reviewers** 를 체크하고 대표자 계정을 넣습니다. ‘Prevent self-review’ 는 끕니다(대표자가 직접 실행하고 승인할 수 있게).
3. **Deployment branches and tags** → ‘Selected branches and tags’ → **Add rule** → `main`.
4. **Environment secrets → Add secret**
   - Name: `PC_AGENT_SIGNING_KEY`
   - Value: 메모장으로 `o4o-pc-agent-signing.pem` 을 열어 `-----BEGIN PRIVATE KEY-----` 부터 `-----END PRIVATE KEY-----` 까지 전부 붙여 넣습니다.
5. 저장한 뒤 메모장은 저장하지 않고 닫습니다.
6. 대표자 GitHub 계정 2단계 인증이 켜져 있는지 확인합니다(Settings → Password and authentication).

### 6-3. 정식 배포 승인 (새 판마다, 약 1분)

1. 개발 세션이 “PC 연결 프로그램 0.x.y 배포 준비 완료”를 알리면, GitHub 저장소 → **Actions → pc-agent-release → Run workflow**(Branch: main) → Run.
2. 실행 화면의 ‘Review deployments’ → `pc-agent-release` 체크 → **Approve and deploy**.
3. 녹색으로 끝나면 끝입니다. 매장 PC 는 업무가 없을 때 스스로 바뀝니다.
4. 실패하면 화면 그대로 개발 세션에 알려 주세요. 매장에는 영향이 없습니다(쓰던 판 유지).

### 6-4. 개발·배포 세션이 이어서 하는 일

- 개발: 받은 공개키를 `RELEASE_PUBLIC_KEYS` 에 넣은 PR(판 0.5.0 그대로 또는 0.5.1)을 만들고, 병합을 요청한다.
- 병합·배포 세션이 확인할 것:
  - 배포 서비스 계정(`GCP_DEPLOY_SA`)이 공개 버킷 `agent/` 에 쓸 수 있는가.
  - Workload Identity 조건이 `production` 환경만 허용하지 않는가(허용 조건에 `pc-agent-release` 추가 필요 여부).
  - 공개 버킷 객체가 https 로 읽히는가.
- 첫 배포 뒤: 실제 Windows PC 시험(7장 안내서)을 하고 CHECK 4-2 에 적는다.

## 7. 실제 PC 시험

[PC-AGENT-REAL-PC-TEST-GUIDE-V1](PC-AGENT-REAL-PC-TEST-GUIDE-V1.md) — 대표자 PC 에서 직접 하는 단계별 안내.

## 8. 검증 기록

- 0.4 조사(2026-12-14)에서 확인한 문제와 처리
  - 공개키 없음: 6장 키 생성 뒤 해결.
  - 자동 업데이트 기본 꺼짐: 기본 켬으로 바꿈.
  - 정상 종료 뒤 재시작 불확실: 실행기로 해결.
  - 시작 실패 판의 되돌림 없음: launch-plan 으로 해결.
  - 확인 대기 중 업데이트 가능: `hold` 로 해결.
  - Node 별도 설치: 함께 배포로 해결.
  - 수동 배포: workflow 로 해결.
  - 설치 문구가 낡음: 고침.
- 시험 결과
  - `apps/pc-agent` 시험 22건 통과.
  - API `pc-update.test.ts` 의 hold 시험 통과.
  - `scripts/package.mjs` 로 Node 포함 배포판을 실제로 만들었다(35MB, `node/node.exe`·`LICENSE` 포함).
  - 시험 키로 서명하면 “고정 공개키와 맞지 않음”으로 거부되는 것을 확인했다.
- 이 컨테이너에는 Windows 가 없어 아래 PowerShell 스크립트는 실행해 보지 못했다. 실제 PC 시험(7장)에서 처음 확인한다.
  - `launcher.ps1`
  - `install.ps1`
  - `update.ps1`
  - `o4o-agent.cmd`
