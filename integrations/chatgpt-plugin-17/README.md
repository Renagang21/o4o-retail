# ChatGPT 플러그인 제출 묶음 — 공통 20개 후보판 (2.0.0, 검증 후보)

ChatGPT 용 MCP 구성은 모든 외부 AI 와 같은 공통 20개(공통 17 + PC 3)다(대표자 결정 2026-12-19). o4o-management #45(2026-12-22)에서 이 폴더를 **검증 후보**로 서버 20개와 맞췄다. 개수와 제출 범위의 최종 확정은 별도이며, 지금 심사본(`../chatgpt-plugin`, 55개)과 카카오 PlayMCP 심사본은 그대로 둔다. 폴더 이름은 옛 이름(-17)을 그대로 쓴다.

| 파일 | 내용 |
| --- | --- |
| `plugin.json` | 목록 설명·추천 질문·심사 사례(양성 6·음성 4, PC 사례 각 하나)·공개 문구를 20개 기준으로 고친 판. PC 는 선택 동의·사람 확인·고정 업무만이라고 적는다 |
| `skills/o4o-retail-start/SKILL.md` | 20개 기준 첫 사용 안내(첫 요청 역할 분기(사업 요청은 역할별 가이드 링크 1회, 소비자는 바로 조회)·매장 찾기·고객 문의·매장 업무·같은 계정 다시 연결·사진·매장 PC) |
| `mcp.json` | 주소·OAuth 는 심사본과 같고, 처음 연결 때 요청하는 범위는 20개 도구가 실제로 쓰는 것(`retail:read`·`retail:write`·`ledger:write`·`content:write`·`pc:use`)과 `offline_access`. `pc:use` 는 동의 화면에서 따로 고르는 선택 항목(기본 꺼짐)이라 고르지 않으면 PC 도구만 막히고 나머지는 그대로다 |

- `assets/logo.png` 는 지금 심사본과 같아 두지 않는다. ZIP 은 이 폴더 파일을 우선하고 나머지는 심사본 폴더에서 가져온다.
  ```bash
  node scripts/build-chatgpt-plugin-zip.mjs --next --out dist/o4o-retail-plugin-20.zip
  ```
- 시험: `apps/api/test/chatgpt-plugin.test.ts`(두 판 형식·도구 이름·범위), `apps/api/test/review-common17.test.ts`(심사 환경에서 사례 실제 호출), `apps/api/test/chatgpt-candidate-pc.test.ts`(PC 동의 요청·거절·철회, 조직 권한, 지정 PC·확인 대기), `apps/api/test/chatgpt-account-ab.test.ts`(연결 계정 유지), `apps/api/test/review-baseline.test.ts`(패키지와 서버 대조).
- 서버 쪽은 `MCP_TOOLSET=unified` 일 때만 이 20개를 낸다(운영 기본값은 그대로). 전환 절차: `docs/operations/MCP-COMMON-20-SWITCH-V1.md`.
