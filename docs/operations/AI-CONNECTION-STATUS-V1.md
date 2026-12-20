# 외부 AI 연결 상태 API (V1)

- 배정: 팀장 코멘트(PR #68, 2026-12-12) — 개발 2(#69) 연계 요청을 개발 1이 처리. R1·R2 와 별도 PR.
- 코드: `apps/api/src/modules/ai-connections.ts`, MCP 기록 연결 `apps/api/src/mcp.ts`(`outcomeOf`·`buildServer` 의 `onOutcome`), 표 `ai_connection_usage`(마이그레이션 0038), 공유 타입 `packages/shared/src/onboarding.ts`(`AiConnectionStatus`·`AiConnectionSummary`).
- 시험: `apps/api/test/ai-connections.test.ts`.

## 1. 세 가지 상태를 따로 본다

| 상태 | 근거 | 뜻 |
| --- | --- | --- |
| 연결(동의) | `oauth_consent` 행 | 사용자가 그 AI 에 동의함. 호출이 된다는 뜻은 아님 |
| 토큰 | 가장 최근 `oauth_refresh_token` 행 | 1시간 접근 토큰은 서명 토큰이라 DB 에 없으므로 갱신 토큰으로 본다 |
| 실제 호출 | `ai_connection_usage` 한 줄 | MCP 도구 호출(`tools/call`)의 마지막 결과 |

확인 기록이 없는 상태(`lastCallOk: null`)는 **정상이 아니라 '아직 모름'** 이다. 화면은 정상으로 표시하지 않는다.

## 2. `GET /api/me/ai-connections` (로그인 필요, 본인 것만)

연결(동의)마다 한 줄, 최근 연결 순.

| 칸 | 형식 | 설명 |
| --- | --- | --- |
| `consentId` | string | `/oauth2/get-consents` 의 `id` 와 같다(화면이 동의 목록과 맞출 때만 씀) |
| `clientName` | string | 클라이언트 등록 이름(없으면 '이름 없는 AI 연결') |
| `channel` | `'chatgpt' \| 'general' \| 'play'` | 등록 콜백 주소로 판정(`ai-channel.ts`, `play` 는 카카오 PlayMCP). Claude 는 따로 판정하지 않는다(콜백만으로 확실히 알 수 없음) — `general` |
| `scopes` | string[] | 동의한 범위 |
| `connectedAt` | ISO \| null | 동의 시각 |
| `clientDisabled` | boolean | 운영자가 이 클라이언트를 막음 |
| `tokenState` | `'active' \| 'expired' \| 'revoked' \| 'none'` | 아래 3장 |
| `lastTokenAt` | ISO \| null | 마지막 토큰 발급·갱신 시각(실제 호출과 다름) |
| `lastCallAt` | ISO \| null | 마지막 실제 도구 호출(서버 시각) |
| `lastCallOk` | boolean \| null | null = 이 연결로 기록 없음 |
| `lastErrorCode` | string \| null | 실패일 때만. 대문자 코드(`NOT_FOUND`, `INVALID_TOOL_INPUT`, …), 형식이 다르면 `OTHER` |
| `lastErrorKind` | `'request' \| 'access' \| 'limit' \| 'server'` \| null | request: 입력·자료 상태(AI 가 고쳐 다시 부르면 됨, 연결 문제 아님) / access: 권한·구독·동의 범위 / limit: 요청 제한 / server: 서버 오류 |
| `lastSuccessAt` | ISO \| null | 마지막 성공(실패 뒤에도 남음) |

내보내지 않는 것: 토큰 본문, 클라이언트 ID, 사용자 ID·이메일, IP·브라우저, 질문·도구 이름·입력·결과, 예외 원문.

연결을 해제한 뒤 다시 연결하면, 새 동의 시각 이전의 토큰·호출은 새 연결의 것으로 보이지 않는다(null).

### 화면 표시 권장(개발 2)

- `clientDisabled` → 연결 차단됨
- `tokenState` 가 `expired`·`revoked` → 다시 연결 필요
- `none` → 갱신 토큰 없음. 1시간 접근 토큰이 끝나면 다시 연결해야 함(오래 쓰려면 연결할 때 '로그인 유지(offline_access)'에 동의)
- `lastCallOk === false` 이고 `lastErrorKind` 가 `access`·`server`·`limit` → 경고
- `lastErrorKind === 'request'` → 경고하지 않거나 약하게(AI 가 입력을 고쳐 다시 부르는 일반적인 경우)
- `lastCallOk === true` → 최근 호출 정상(시각 함께)
- `lastCallOk === null` → 아직 이용 기록 없음(정상이라고 하지 않음)

`ChatGptConnect.tsx` 의 예전 요청 타입과 다른 점: `channel` 값이 `'claude' | 'other'` 대신 `'general'`, 칸 추가(`clientName`·`scopes`·`connectedAt`·`lastErrorKind`·`lastSuccessAt`). 공유 타입은 `@o4o-retail/shared` 의 `AiConnectionStatus` 를 가져다 쓴다.

## 3. 토큰 상태 기준

- 접근 토큰: 1시간(`oauthProvider resources.accessTokenTtl`). 서명 토큰이라 저장하지 않는다.
- 갱신 토큰: 30일(플러그인 기본 `refreshTokenExpiresIn`), 쓸 때마다 회전(옛 토큰은 `revoked` 가 채워짐, 30초 재사용 허용).
- 판정(그 사용자 × 클라이언트의 가장 최근 갱신 토큰, 동의 시각 이후 것만):
  - 없음 → `none`
  - `revoked` 있음 → `revoked`(연결 해제·재사용 감지·탈퇴)
  - `expires_at <= 지금` → `expired`(30일 동안 쓰지 않음)
  - 그 밖 → `active`
- 토큰이 `active` 여도 동의가 해제되었거나 클라이언트가 막히면 `/mcp` 는 401 이다(매 호출 DB 확인).

## 4. MCP 최근 호출 기록

- 표 `ai_connection_usage`: 기본 키 (user_id, client_id), 칸은 시각·성공 여부·오류 코드(형식 제약)·실패 종류(값 제약)·마지막 성공/실패 시각뿐.
- 기록하는 때: 인증을 통과한 `/mcp` 요청 중 실제 도구 처리(`tools/call`)가 끝났을 때. `initialize`·`tools/list`·인증 실패(토큰 없음·틀림·해제·차단)는 기록하지 않는다.
- 덮어쓰기: 호출마다 행을 쌓지 않는다(감사 기록 아님). 업무 쓰기 도구의 감사 기록은 기존대로 따로 있다.
- 부하 대책(한 인스턴스 기준):
  - 같은 연결·같은 결과(성공, 또는 같은 오류)는 60초 안에 다시 쓰지 않는다. 결과가 바뀌면 바로 쓴다.
  - 같은 연결의 쓰기는 한 번에 하나, 진행 중에 들어온 마지막 결과만 이어서 쓴다(같은 행을 두고 다투지 않음).
  - 동시에 진행하는 기록 쓰기는 DB 연결 묶음 크기에 맞춘다: `DB_POOL_MAX` 10 미만(운영 5)이면 1개, 10 이상이면 2개(`usageWriteLimit`). 넘으면 그 기록은 건너뛴다.
  - 연결 묶음이 바쁘면(연결을 기다리는 요청이 있거나 빈 연결이 없음) 기록을 기다리지 않고 건너뛴다. 업무 요청이 먼저 연결을 쓴다. 건너뛴 결과는 기억하지 않으므로 다음 호출에 다시 쓴다(병합·배포 검토 지적 2026-12-12).
  - 여러 인스턴스가 늦게 쓴 옛 결과는 새 결과를 덮지 않는다(`last_call_at` 비교).
- 실패 격리: 응답을 보낸 뒤 기다리지 않고 쓴다. 쓰기가 실패해도 업무 응답에 영향이 없고, 로그에는 DB 오류 코드만 남긴다.
- 그래서 `lastCallAt` 은 최대 1분 늦을 수 있고, DB 가 바쁠 때 일부 기록이 빠질 수 있다(상태 확인용이며 정확한 이용 실적이 아님).

## 5. 운영자 집계: `GET /api/admin/connections` 의 `ai.callStatus`

- 새 주소를 만들지 않고 개발 2(#69)의 연결 현황 API 를 넓혔다. 권한: 서버에서 `admin.system`(관리자만. 운영자·회원 403).
- 칸(`AiConnectionSummary`):
  - `connections.chatgpt`·`connections.general`·`connections.play`: 종류별 연결 수
  - `tokenUnusable`: 쓸 수 있는 갱신 토큰이 없는 연결 수(expired·revoked·none)
  - `failing7d`: 최근 7일 안 마지막 호출이 실패인 연결 수
  - `called7d`: 최근 7일 안 호출이 있었던 연결 수
  - `minGroup`(5), `excludesSandbox: true`
- 시험·심사용 사업체에 참여한(해제 제외) 회원의 연결은 세지 않는다.
- 1~4 는 `null`(작은 무리로 사람을 알아보지 않게). 0 은 그대로.
- 사람·사업체·클라이언트 이름·ID 는 내지 않는다. 기존 칸(`users`·`connections`·`blocked`)은 #69 그대로(전체 수, 시험용 포함).

## 6. 보존·정리

- 연결이 있는 동안: 연결마다 한 줄을 덮어쓰므로 쌓이지 않는다. 지우지 않는다.
- 연결(동의)을 해제하면: 그 연결의 호출 상태를 바로 지운다(`auth.ts` `revokeConsentTokens`). 다른 길로 연결이 없어진 줄은 매일 보존기간 정리(`retention.ts`)가 지운다(2026-12-12 단순화).
- 회원 탈퇴: 토큰·동의와 함께 바로 지운다(`account.ts`).
- 클라이언트 삭제: 외래 키로 같이 지워진다.

## 7. 실제 운영에서 확인할 것(CHECK 4-2)

- ChatGPT 실제 연결로 호출 뒤 `lastCallOk` 가 바뀌는지, 갱신 뒤 `lastTokenAt` 이 바뀌는지.
- 운영 DB 부하(쓰기 횟수)와 Cloud Run 인스턴스 여러 대에서의 덮어쓰기 순서.
