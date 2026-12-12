# 개발 2 인계: 외부 AI 연결 상태 API (V1)

- 보낸 쪽: 개발 1. 받는 쪽: 개발 2(처음 사용자 환경·연결 안내 화면, #69).
- 근거: PR #71(병합 완료, main), PR #73(DB 연결 풀 보호 후속). 상세 문서: `docs/operations/AI-CONNECTION-STATUS-V1.md`.
- 공유 타입: `@o4o-retail/shared` 의 `AiConnectionStatus`, `AiConnectionSummary`, `AiTokenState`, `AiCallErrorKind`. 화면에서 타입을 따로 만들지 말고 이것을 가져다 쓴다.

## 1. API

### 1-1. `GET /api/me/ai-connections` (회원 본인)

- 로그인이 없으면 401 `{ error: { code: 'UNAUTHENTICATED' } }`.
- 본인 연결만 돌려준다. 다른 회원 것은 어떤 방법으로도 오지 않는다.
- 응답: `AiConnectionStatus[]`. OAuth 동의 하나마다 한 줄이고, 최근 연결이 먼저 온다. 연결이 없으면 `[]`.

| 칸 | 형식 | 뜻 |
| --- | --- | --- |
| `consentId` | string | `/api/auth/oauth2/get-consents` 의 `id` 와 같다. 동의 목록과 맞출 때만 쓴다 |
| `clientName` | string | AI 클라이언트 등록 이름. 없으면 '이름 없는 AI 연결'. 외부가 정한 글자이므로 글로만 보인다(HTML 로 넣지 않음) |
| `channel` | `'chatgpt'` \| `'general'` | ChatGPT 이거나, 그 밖의 외부 AI(Claude 등). **`claude`·`other` 값은 없다** |
| `scopes` | string[] | 동의한 범위(`retail:read`, `retail:write`, `pc:use`, `offline_access` 등) |
| `connectedAt` | ISO 문자열 \| null | 동의한 때 |
| `clientDisabled` | boolean | 운영자가 이 AI 클라이언트를 막음 |
| `tokenState` | `'active'` \| `'expired'` \| `'revoked'` \| `'none'` | 2장 |
| `lastTokenAt` | ISO \| null | 마지막 토큰 발급·갱신 시각. 도구 호출 시각이 아니다 |
| `lastCallAt` | ISO \| null | 마지막으로 **기록된** 도구 호출 시각(서버 시각) |
| `lastCallOk` | boolean \| null | 마지막으로 기록된 호출의 성공 여부. null 은 기록 없음 |
| `lastErrorCode` | string \| null | 실패일 때만 채워진다. 3장 |
| `lastErrorKind` | `'request'` \| `'access'` \| `'limit'` \| `'server'` \| null | 실패일 때만 채워진다. 3장 |
| `lastSuccessAt` | ISO \| null | 마지막으로 기록된 성공. 실패 뒤에도 남는다 |

내보내지 않는 것: 토큰, 클라이언트 ID, 사용자 ID·이메일, IP, 질문, 도구 이름, 입력, 결과.

### 1-2. 운영자 집계: `GET /api/admin/connections` 의 `ai.callStatus`

- 권한은 `admin.system`(관리자만). 운영자·회원은 403.
- 응답 `ai.callStatus`: `AiConnectionSummary`(예전 `null` 에서 바뀜).

```json
{
  "connections": { "chatgpt": 12, "general": null },
  "tokenUnusable": 0,
  "failing7d": null,
  "called7d": 9,
  "minGroup": 5,
  "excludesSandbox": true
}
```

- 값이 `null` 이면 1~4건이라 숨긴 것이다. 화면에는 '5건 미만'으로 보인다. 0 은 실제 0이다.
- 시험·심사용 사업체 회원의 연결은 세지 않는다. 같은 응답의 `ai.users`·`ai.connections`·`ai.blocked`(#69 그대로)는 시험용을 포함한 전체 수다. 두 숫자를 섞어 계산하지 않는다.
- `AdminSystem.tsx` 의 `ConnectionsView.ai.callStatus` 타입을 `AiConnectionSummary` 로 바꾸고, '호출 오류 현황은 준비 중' 문구를 이 값으로 바꾼다.

## 2. 상태 판정 기준

### 2-1. 토큰(`tokenState`)

- 근거는 그 사용자 × 클라이언트의 가장 최근 갱신 토큰이다. 접근 토큰은 1시간짜리 서명 토큰이라 DB 에 없다.
- 판정
  - 동의 시각 이후 갱신 토큰이 없으면 `none`. 연결할 때 '로그인 유지(offline_access)'를 받지 않은 경우이고, 1시간 뒤 다시 연결해야 한다.
  - `revoked`: 연결 해제, 재사용 감지, 탈퇴.
  - `expired`: 30일 동안 갱신하지 않음.
  - 그 밖은 `active`.
- `active` 여도 동의가 해제되었거나 `clientDisabled` 이면 실제 호출은 막힌다(401).

### 2-2. 화면 표시 우선순위(권장)

1. `clientDisabled` → **연결 차단됨**(나쁨)
2. `tokenState` 가 `revoked`·`expired` → **다시 연결 필요**(주의)
3. `lastCallOk === false` 이고 `lastErrorKind` 가 `access`·`server`·`limit` → **최근 호출 오류**(주의, 코드 함께)
4. `lastCallOk === false` 이고 `lastErrorKind === 'request'` → 경고하지 않는다. AI 가 입력을 고쳐 다시 부르는 흔한 경우로, 연결 문제가 아니다. 보이려면 약하게 '최근 요청 확인 필요'.
5. `lastCallOk === true` → **최근 호출 정상** + `lastCallAt`
6. `lastCallOk === null` → **아직 이용 기록 없음**. 정상이라고 하지 않는다.
7. `tokenState === 'none'` 이면 위와 함께 '로그인 유지 없이 연결됨(1시간 뒤 다시 연결)' 안내를 붙인다.

`usageOf()` 의 현재 판정에서 바꿀 점:
- 4번: request 오류를 경고에서 뺀다.
- 7번: none 안내를 더한다.
- 키 맞추기는 `consentId` 그대로 쓰면 된다.

## 3. 오류 코드와 종류

- `lastErrorCode` 는 서버 오류 코드 그대로다(대문자·숫자·밑줄, 48자 이내). 형식이 다르면 `OTHER`.
- 코드 목록은 업무가 늘면 늘어나므로 **화면은 `lastErrorKind` 로 판정**하고, 코드는 참고로만 보인다.

| 종류 | 기준(HTTP 상태) | 자주 나오는 코드 |
| --- | --- | --- |
| `request` | 400·404·409 등 4xx(401·403·429 제외) | `INVALID_TOOL_INPUT`, `INVALID_INPUT`, `NOT_FOUND`, `RESULT_TOO_LARGE`, `CONFLICT`, 업무 상태 코드 |
| `access` | 401·403 | `FORBIDDEN`, `SCOPE_REQUIRED`(동의 범위 부족 → 다시 연결), `SUBSCRIPTION_REQUIRED`(매장 이용 기간 아님), `PC_ACCESS_ENDED` |
| `limit` | 429 | 업무 함수 안의 한도 |
| `server` | 5xx·알 수 없음 | `INTERNAL`, `OTHER` |

`/mcp` 입구에서 막힌 요청은 기록하지 않는다. 토큰 없음·틀림·연결 해제·차단(401)과 요청 제한(429)이 여기에 해당하며, 이때는 화면 기록이 바뀌지 않는다. 막힘 여부는 `tokenState`·`clientDisabled` 로 판단한다.

## 4. 꼭 지킬 해석

1. **마지막 호출 기록은 실시간 접속 상태가 아니다.**
   - ChatGPT 는 대화할 때만 호출한다. 기록이 오래되었다고 연결이 끊긴 것이 아니다.
   - 반대로 최근 성공 기록이 있어도 지금 연결된 것을 보장하지 않는다.
   - '접속 중'·'온라인'·'실시간' 같은 말을 쓰지 않는다. '최근 호출 정상(시각)'처럼 과거형으로 쓴다.
2. **일부 호출은 기록되지 않을 수 있다.**
   - 같은 결과(성공 또는 같은 오류)는 1분에 한 번만 쓴다. `lastCallAt` 은 최대 1분 늦을 수 있다.
   - DB 연결 풀 보호(#73)가 적용된다. 연결을 기다리는 요청이 있거나 빈 연결이 없으면 기록을 건너뛴다. 동시 쓰기는 운영 풀 5 기준 1개다.
   - 서버를 다시 시작하거나 기록 쓰기가 실패하면 그 호출은 빠진다.
   - 그래서 이 기록은 이용 실적·호출 횟수·과금 근거로 쓰지 않는다. 연결 문제를 알아보는 참고 신호다.
3. 다시 연결하면 그 전 기록은 보이지 않는다(null). '기록 없음'이 곧 '고장'은 아니다.
4. 운영자 집계는 건수만 쓴다. 사람·사업체를 찾는 화면을 만들지 않는다.

## 5. 시험·확인

- 서버 시험: `apps/api/test/ai-connections.test.ts`, `ai-usage-pool.test.ts`. 권한, 본인 것만, 민감 칸 없음, 토큰 상태 4가지, 재연결 경계, 인증 실패 미기록, 동시 호출, 풀 보호, 보존·탈퇴, 운영자 집계 권한·숨김·시험용 제외를 다룬다.
- 화면 쪽 e2e 에서는 `/api/me/ai-connections` 를 가로채(route) 위 상태별 응답을 넣어 표시를 확인하기를 권장한다. 실제 ChatGPT 없이 시험할 수 있다.
- 웹 시험용으로 값을 만들 때 `channel` 은 `'chatgpt'|'general'` 만 쓴다.
