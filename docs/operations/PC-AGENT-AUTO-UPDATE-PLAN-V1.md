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
| 연결 프로그램 | `apps/pc-agent`(지금 0.6.0), `windows/launcher.ps1`, `windows/install.ps1`, `install.cmd` |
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
| 대표자 안내 | 6장. 키 도우미 `keykit/make-signing-key.cmd`, 설정 점검 `pc-agent-release` mode=check | keygen --show 시험 | 대표자 실행 |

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

**전체 순서** (대표자 일은 ①·②·④·⑤, 모두 합쳐 약 30분)
1. ① 서명 키 만들기
2. ② GitHub 환경 만들기와 비밀값 붙여 넣기
3. ③ 개발 세션이 공개키 PR 을 병합한다
4. ④ 점검 실행(check)
5. ⑤ 정식 배포(release)
6. ⑥ 대표자 PC 실제 시험(7장)

**지킬 것**
- 개인키(비밀키)는 채팅·메일·저장소·문서에 붙이지 않습니다.
- 개발 세션에는 **공개키 한 줄만** 보냅니다.
- 도우미는 비밀키를 어디에도 자동으로 보내지 않습니다.

### 6-1. ① 서명 키 만들기 — 도우미 사용 (한 번, 약 10분)

1. **작업할 PC**: 대표자가 평소 쓰는 개인 Windows PC. 매장 PC·공용 PC 는 피합니다.
2. **저장소 파일 받기**
   - GitHub 저장소 첫 화면에서 초록색 **Code** 단추 → **Download ZIP** 을 누릅니다.
   - 받은 zip 을 오른쪽 클릭 → **압축 풀기**.
   - git·Node.js 설치는 필요 없습니다. 도우미가 필요한 프로그램을 잠시 받아 쓰고 지웁니다.
3. **도우미 실행**
   - 압축을 푼 폴더의 `apps\pc-agent\keykit\make-signing-key.cmd` 를 두 번 누릅니다.
   - ‘Windows의 PC 보호’ 창이 뜨면 ‘추가 정보 → 실행’을 누릅니다.
4. **도우미 화면 [1/3]: 공개키 보내기**
   - 공개키(`MCow…` 로 시작하는 한 줄)가 화면에 나오고, 클립보드에 이미 복사되어 있습니다.
   - 개발 세션 채팅창에 **Ctrl+V** 로 붙여 넣어 보냅니다. 공개키는 공개되어도 됩니다.
   - 같은 값이 `O4O-signing-key\public-key.txt` 에도 저장됩니다.
5. **도우미 화면 [2/3]: 비밀키 백업**
   - 열리는 `O4O-signing-key` 폴더(사용자 폴더 안)를 USB 두 개에 각각 복사합니다.
   - USB 하나는 다른 장소에 보관합니다.
   - 클라우드 드라이브·메일·채팅에는 올리지 않습니다.
6. **도우미 화면 [3/3]: GitHub 비밀값**
   - 아래 6-2 를 이어서 합니다.
   - Enter 를 누르면 비밀키 내용이 클립보드에 복사되고 GitHub 설정 화면이 열립니다.
   - 붙여 넣고 저장한 뒤 다시 Enter 를 누르면 클립보드가 지워집니다.

도우미를 다시 실행해도 키를 새로 만들지 않습니다. 이미 있는 키의 공개키를 다시 보여 주고, [3/3] 을 다시 할 수 있습니다.
도우미가 멈추면 화면 사진을 개발 세션에 보내 주세요. 화면에는 비밀키 내용이 나오지 않습니다.

### 6-2. ② GitHub 배포 환경 만들기 (한 번, 약 5분)

저장소 관리 권한이 있는 대표자 계정으로 GitHub 공식 화면에서 직접 합니다. 개발 세션은 이 설정을 바꿀 수 없습니다.

| 화면 | 누를 곳·넣을 값 |
|---|---|
| 저장소 → **Settings**(위쪽 톱니) → 왼쪽 **Environments** | **New environment** |
| Add environment | Name: `pc-agent-release` → **Configure environment** |
| Deployment protection rules | **Required reviewers** 체크 → 대표자 계정 추가. **Prevent self-review** 는 체크하지 않음(대표자가 직접 실행·승인). **Save protection rules** |
| Deployment branches and tags | 목록에서 **Selected branches and tags** → **Add deployment branch or tag rule** → Ref type: Branch, Name pattern: `main` → **Add rule** |
| Environment secrets | **Add environment secret** → Name: `PC_AGENT_SIGNING_KEY`, Value: Ctrl+V(도우미가 복사한 비밀키 전체, `-----BEGIN PRIVATE KEY-----` 부터 `-----END PRIVATE KEY-----` 까지) → **Add secret** |
| 계정 Settings → **Password and authentication** | Two-factor authentication 이 ‘Enabled’ 인지 확인 |

**설정이 맞았는지 화면에서 확인**
- Environments 목록에 `pc-agent-release` 가 있고, 옆에 ‘1 protection rule’ 같은 표시가 보입니다.
- 환경 안에 ‘Deployment branches: main’ 과 Secret `PC_AGENT_SIGNING_KEY` 가 보입니다. 값은 다시 볼 수 없는 것이 정상입니다.

### 6-3. ④ 점검 실행 — 설정 완료 확인 (한 번, 약 3분)

개발 세션이 “공개키 PR 병합 완료”를 알린 뒤에 합니다. 배포판을 게시하지 않고 설정만 점검합니다.

1. 저장소 → **Actions** → 왼쪽 **pc-agent-release** → 오른쪽 **Run workflow** → Branch `main`, mode **check** → **Run workflow**.
2. 실행 화면에 **Review deployments** 가 뜨면 `pc-agent-release` 를 체크 → **Approve and deploy**.
   - 이 단추가 뜬다는 것 자체가 ‘승인자 설정’이 맞다는 뜻입니다.
3. 끝나면 실행 화면 아래 **요약 표**를 봅니다. 모든 항목이 ‘통과’면 준비 끝입니다.

| 항목 | 실패하면 |
|---|---|
| 환경 승인·main 실행 | — |
| 저장소 변수 | 병합·배포 세션에 전달 |
| 서명 키가 공개키와 맞음 | 6-2 비밀값을 다시 붙여 넣기(도우미 다시 실행 → [3/3]) |
| GCP 인증 | 병합·배포 세션에 전달 |
| 공개 버킷 쓰기·앱 주소로 받기 | 병합·배포 세션에 전달 |
| 운영 서비스 조회 | 병합·배포 세션에 전달 |

요약 화면을 개발 세션에 보내 주셔도 됩니다. 비밀값은 표시되지 않습니다.

### 6-4. ⑤ 정식 배포 승인 (새 판마다, 약 1분)

1. 개발 세션이 “PC 연결 프로그램 0.x.y 배포 준비 완료”를 알리면 6-3 과 같이 실행합니다. mode 만 **release** 로 고릅니다.
2. **Approve and deploy** 를 누릅니다.
3. 녹색으로 끝나면 끝입니다. 매장 PC 는 업무가 없을 때 스스로 바뀝니다.
4. 실패하면 화면 그대로 개발 세션에 알려 주세요. 매장에는 영향이 없습니다(쓰던 판 유지).

### 6-5. 개발·배포 세션이 이어서 하는 일

- **개발**: 받은 공개키를 `RELEASE_PUBLIC_KEYS` 에 넣은 PR(판 0.5.0 유지)을 만들고 병합을 요청한다.
- **병합·배포 세션**
  - 배포 서비스 계정의 공개 버킷 `agent/` 쓰기 권한을 확인한다.
  - Workload Identity 조건이 `pc-agent-release` 환경을 허용하는지 확인한다.
  - 배포 파일은 앱 주소 `/api/public/pc-agent/<파일>` 로 내려준다(버킷 익명 공개 불필요, 운영 서비스 계정이 공개 버킷을 읽음).
  - 위 점검(check)이 이 셋을 실제로 확인한다.
- **첫 release 뒤**
  - 대표자 PC 실제 시험(7장)을 한다.
  - 결과를 CHECK 4-2 에 적는다.
  - **실제 Windows 검증 전에는 운영 검증 완료로 표시하지 않는다.**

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

## 9. 배포 파일 제공 방식 검증 (2026-12-14)

공개 버킷 설정은 바꾸지 않는다(익명 읽기 403 유지). 배포 파일은 O4O 서버가 내려준다: `GET https://o4o-retail.co.kr/api/public/pc-agent/<파일>`.

| 확인 항목 | 결과 | 근거 |
|---|---|---|
| 동시 내려받기 서버 부담 | 서버는 파일을 메모리에 올리지 않고 GCS 에서 흘려보낸다(`FileStore.open`, 크기 표시). 매장 PC 는 새 판을 받아도 업무가 없고 3분 조용할 때만 받으므로 한꺼번에 몰리는 경우가 드물다. 몰려도 늘어나는 것은 전송량이고 메모리는 늘지 않는다 | `modules/pc.ts`, 시험 `pc-update.test.ts` |
| 내려받기 실패·재시도 | 연결 프로그램은 최대 15분 기다리고, 끊김·서버 오류(5xx)는 한 번 더 받는다. 404 등은 다시 받지 않는다. 그래도 실패하면 쓰던 판으로 계속 일하고 6시간 뒤 다시 시도한다(화면에 실패 표시) | `agent.mjs downloadVerified`, 시험 `agent.test.mjs` |
| 접근 권한 | 로그인 없이 받을 수 있지만, 정해진 이름(`o4o-pc-agent-x.y.z.zip`, 점검용 `_check-<번호>.txt`)만 받는다. 목록 보기·다른 폴더(`latest.json`, 사업체 파일)는 404. 배포판은 원래 공개해도 되는 설치 파일이다 | 시험 `pc-update.test.ts` |
| 서명·SHA256 | 연결 프로그램에 고정한 공개키로 (판·sha256) 서명을 먼저 확인하고, 받은 파일의 sha256 이 맞을 때만 푼다. 서버·버킷이 침해되어도 서명 비밀키 없이는 매장 PC 에 코드를 넣을 수 없다 | `agent.mjs`, 시험 `agent.test.mjs` |
| 서버 배포와 PC 프로그램 배포의 독립성 | 서버 배포(`deploy.yml`)는 버킷의 `latest.json` 을 읽어 판 정보를 유지한다. PC 프로그램 배포(`pc-agent-release`)는 파일을 올리고 서비스 환경값만 바꾼다(코드 배포 없음). 서로 기다리지 않는다. 단, 내려받는 주소가 서버에 있으므로 이 주소가 들어간 서버 판(#96)이 먼저 운영에 있어야 한다 | `deploy.yml`, `pc-agent-release.yml` |

클라우드 설정 변경이 필요할 수 있는 곳은 하나다. WIF(GitHub → GCP 인증) 조건이 `production` 환경에만 묶여 있으면 `pc-agent-release` 점검(check)의 'GCP 인증'이 실패한다. 그때는 바꿀 내용(WIF 조건에 `pc-agent-release` 환경 추가)과 영향(이 환경에서도 배포 서비스 계정 사용 가능 — 이 환경은 대표자 승인·main 전용)을 대표자에게 먼저 보고하고 승인 뒤 병합·배포 세션이 바꾼다.


### 9-1. 실제 클라우드 설정 (대표자 승인·실행, 2026-12-15)

첫 점검(check)에서 막힌 곳을 대표자 승인 뒤 Cloud Shell 에서 고쳤다.
- **WIF 공급자 조건**: `assertion.environment == 'production'` → `assertion.environment in ['production', 'pc-agent-release']`.
  - 저장소 숫자 ID 와 `refs/heads/main` 조건은 그대로다.
  - `pc-agent-release` 환경도 main 전용이고 대표자 승인이 필요하다.
- **공개 버킷 권한**: 배포 계정 `o4o-retail-deploy` 에 `roles/storage.objectAdmin` 을 주되, 조건 `pc-agent-files-only` 로 `agent/` 아래 파일에만 준다.
  - 이 조건으로는 버킷 목록(objects.list) 권한이 생기지 않는다. 그래서 `gcloud storage cp/rm` 은 실패한다.
  - workflow(점검·정식 배포)와 서버 배포(deploy.yml)의 `latest.json` 읽기는 GCS JSON API 로 파일 하나씩 다룬다(올리기·읽기·지우기).
  - 같은 판 덮어쓰기 금지는 `ifGenerationMatch=0` 으로 지킨다.
- 되돌리기
  - WIF: 조건을 `== 'production'` 으로 다시 update-oidc 한다.
  - 버킷: 같은 조건으로 `remove-iam-policy-binding` 한다.

## 10. 새 판에 문제가 있을 때 (0.6.0 부터, 2026-12-19)

**자동으로 되는 것**
- PC 에서 새 판이 시작되지 못하면(서버와 한 번도 통신 못 함) 3번 뒤 이전 판으로 되돌리고 실패를 서버에 알린다. 같은 판은 6시간 뒤 다시 시도한다.
- 서버와 한 번 통신하면 그 판으로 확정된다. 확정 뒤에는 자동으로 되돌리지 않는다(시작은 되지만 업무 중 생기는 문제는 고친 판으로 해결).
- 0.5 → 0.6: 0.6 은 0.5 연결 설정(config.server·credential)을 새 형식에 **복사만** 하고, 그 서버와 통신에 성공한 뒤(확정 뒤)에 원본을 지운다. 확정 전에 멈춰 0.5 로 되돌아가도 다시 연결할 필요가 없다. 서버가 거절한(해제된) 연결은 원본까지 지워 다시 살아나지 않는다.
- PC 는 서버가 알리는 판이 자기 판보다 **클 때만** 바꾼다. 서버 판 정보를 낮춰도 이미 바뀐 PC 는 내려가지 않는다.

**배포 멈추기(아직 바뀌지 않은 PC 보호)**
1. 배포 전에 공개 버킷 `agent/latest.json` 을 내려받아 보관한다(이전 판 정보: 판·주소·sha256·서명).
2. 멈출 때: 보관한 `latest.json` 을 공개 버킷 `agent/latest.json` 에 다시 올리고, 그 값으로 두 서비스 환경변수를 되돌린다.
   `gcloud run services update <o4o-retail|retailtok> --update-env-vars PC_AGENT_LATEST_VERSION=…,PC_AGENT_DOWNLOAD_URL=…,PC_AGENT_DOWNLOAD_SHA256=…,PC_AGENT_DOWNLOAD_SIGNATURE=…`
   - 두 서비스 배포(deploy.yml·deploy-retailtok.yml)는 `latest.json` 을 다시 읽으므로 1·2 를 함께 해야 다음 배포 뒤에도 유지된다(o4o-retail 은 저장소 변수 `PC_AGENT_*` 가 있으면 그것이 먼저).
   - 판 정보가 0.6 미만이면 화면은 한 번 실행 설치 파일 대신 압축 파일 링크를 보인다.
   - pc-agent-release 는 이미 올린 판을 다시 올리지 않으므로 되돌리기에 쓰지 않는다.

**이미 바뀐 PC 고치기: 고친 판을 앞으로 배포**
- `package.json`·`AGENT_VERSION` 을 0.6.1 로 올린 수정 PR → 병합 → pc-agent-release(대표자 승인). PC 는 업무가 없을 때 0.6.1 로 바뀐다.
- **확정된 PC 를 0.5 로 직접 내리지 않는다**: 확정 뒤 0.6 은 0.5 형식 원본을 지운다. 그 뒤 0.5 로 되돌리면 그 PC 는 다시 연결해야 한다(확정 전 자동 복구는 연결 유지).
- 새 판이 업데이트 자체를 못 하는 경우만: 그 PC 에서 화면의 설치 파일을 새로 받아 실행한다(연결은 유지).
