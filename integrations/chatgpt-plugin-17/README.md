# ChatGPT 플러그인 제출 묶음 — 공통 17개 판 (전환 준비)

ChatGPT 용 MCP 의 최종 구성은 모든 외부 AI 와 같은 공통 20개(공통 17 + PC 3)다(대표자 결정 2026-12-19, 2026-12-16 의 17개안을 대체). 이 폴더는 **전환 때 바꿀 파일만** 담고, 아직 17개 기준이다. 전환 PR 에서 PC 3개 설명·추천 질문·심사 사례와 `mcp.json` 의 `pc:use` 를 더해 20개 판으로 고친다.
지금 심사본(`../chatgpt-plugin`)은 전환 시점까지 그대로 둔다.

| 파일 | 내용 |
| --- | --- |
| `plugin.json` | 목록 설명·추천 질문·심사 사례(양성 5·음성 3)·공개 문구를 17개 도구 기준으로 고친 판 |
| `skills/o4o-retail-start/SKILL.md` | 17개 기준 첫 사용 안내(매장 찾기·고객 문의·매장 업무, 사진 흐름) |
| `mcp.json` | 주소·OAuth 는 심사본과 같고, 처음 연결 때 요청하는 동의 범위만 17개 도구가 실제로 쓰는 것(`retail:read`·`retail:write`·`ledger:write`·`content:write`)과 `offline_access` 로 줄였다(`ledger:read`·`content:read` 는 17개 중 쓰는 도구가 없다). 시험이 도구 정의와 대조한다 |

- `assets/logo.png` 는 지금 심사본과 같아 두지 않는다. ZIP 은 이 폴더 파일을 우선하고 나머지는 심사본 폴더에서 가져온다.
  ```bash
  node scripts/build-chatgpt-plugin-zip.mjs --next --out dist/o4o-retail-plugin-17.zip
  ```
- 시험: `apps/api/test/chatgpt-plugin.test.ts`(두 판 모두 형식·도구 이름), `apps/api/test/review-common17.test.ts`(심사 환경에서 17개 사례를 실제 호출).
- 전환 절차: `docs/operations/MCP-COMMON-20-SWITCH-V1.md`. 전환 PR 에서 이 폴더 파일을 `../chatgpt-plugin` 으로 옮기고 이 폴더를 지운다.
