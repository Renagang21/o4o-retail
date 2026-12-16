# ChatGPT 공통 17개 전환 절차 (2026-12-16)

## 1. 결정 (대표자, 2026-12-16)
- ChatGPT 용 MCP 의 최종 구성은 PlayMCP 와 같은 공통 17개다.
- 지금 55개 도구의 심사 결과를 기다리는 것을 전환 조건으로 삼지 않는다.
- PlayMCP 등록·심사 준비를 먼저 끝내고([PLAYMCP-SUBMISSION-V1](PLAYMCP-SUBMISSION-V1.md)), ChatGPT 17개 전환 코드와 시험을 준비한다.
- 지금 ChatGPT 심사본(55개)은 전환 시점까지 유지한다. **실제 전환 전에 심사 담당과 기존 심사의 취소·변경·재신청 절차를 확인한다.**
- 55개 도구 고정 시험은 심사본 보호를 위한 **임시 조치**다. 정식 전환 때 공통 17개 기준으로 바꾼다.
- ChatGPT 전용 업무 기능을 따로 만들지 않는다.

## 2. 준비된 것 (코드·시험, 운영 영향 없음)

| 항목 | 위치 | 상태 |
| --- | --- | --- |
| 전환 스위치 | 환경변수 `MCP_TOOLSET=common`(`apps/api/src/env.ts`, 기본 legacy). 재배포 없이 Cloud Run 환경변수만 바꾸면 전환·되돌림 | 완료 |
| 같은 정의 보장 | `test/chatgpt-contract.test.ts`: 전환 후 ChatGPT tools/list·안내문이 PlayMCP 와 **바이트 단위로 같음**(17개) | 완료 |
| 결과 한도 | 공통 묶음은 ChatGPT 도 PlayMCP 와 같은 20,000자 한도·마크다운 결과 | 완료 |
| 제출 묶음 17개 판 | `integrations/chatgpt-plugin-17/`(plugin.json: 설명·추천 질문·심사 사례 5+3·공개 문구, SKILL.md). ZIP: `node scripts/build-chatgpt-plugin-zip.mjs --next` | 완료 |
| 심사 사례 실제 호출 | `test/review-common17.test.ts`: 심사 환경 자료(review-seed)에 `MCP_TOOLSET=common`·ChatGPT 콜백으로 양성 5·음성 1을 실제 호출 | 완료 |
| 도구 설명서(영문) | `docs/reference/COMMON-MCP-TOOLS.md`(PlayMCP 와 공용, 코드에서 생성) | 완료 |
| 심사본 보호 | `test/chatgpt-contract.test.ts` '[임시]' 시험: legacy 55개가 고정본(`test/fixtures/chatgpt-tools.snapshot.json`)과 같음 | **임시, 전환 때 삭제** |

전환해도 바뀌지 않는 것: 주소(`https://o4o-retail.co.kr/mcp`), OAuth(인가 서버·동의 범위·콜백·토큰), 기존 연결(다시 연결 불필요). ChatGPT `/mcp` 는 공개 도구 3개도 로그인한 연결로만 부른다(PlayMCP 는 로그인 없이).

## 3. 전환 전에 확인할 것 (심사 담당)
1. 지금 심사 중인 55개 제출을 **취소하고 17개로 새로 제출**하는지, **심사 중 변경(도구 목록 새로 고침)** 이 되는지, 통과 뒤 **업데이트 제출**만 가능한지 OpenAI 제출 화면·문서로 확인한다.
2. 취소·재신청 때 앱 이름·심사 계정·심사 환경(review-seed)을 그대로 쓸 수 있는지.
3. 시연 영상을 17개 기준으로 다시 찍어야 하는지(필수면 대표자 준비, `review.demo_recording_url`).
4. 위 답에 따라 전환 시점을 정한다: 재신청과 동시에 운영 전환(권장: 심사 대상과 운영이 같게).

## 4. 전환 순서 (확인 뒤, 대표자 승인 → 병합·배포)
1. **전환 PR**(개발 1)
   - `integrations/chatgpt-plugin-17/` 의 plugin.json·SKILL.md 를 `integrations/chatgpt-plugin/` 으로 옮기고 그 폴더를 지운다(ZIP `--next` 도 지움).
   - `test/chatgpt-contract.test.ts` 의 '[임시]' 55개 고정 시험과 고정본 파일을 지운다. ChatGPT 시험 기준을 공통 17개로 바꾼다: `chatgpt-plugin.test.ts`·`presubmit-r1.test.ts`·`review-seed.test.ts` 의 `mcpToolCatalog('chatgpt')` 기준을 common 으로, `review-common17.test.ts` 를 정식 심사 시험으로.
   - `toolsetOf` 기본을 ChatGPT 는 common 으로(환경변수 없이도 17개). `CHATGPT-SUBMISSION-TOOLS.md` 는 `COMMON-MCP-TOOLS.md` 로 대신하고 지운다.
   - CHECK·WO 갱신.
2. **배포**(병합·배포 세션): 전환 PR 배포. 급하면 PR 전 `MCP_TOOLSET=common` 환경변수만으로도 전환된다.
3. **운영 확인**: `o4o-retail.co.kr/mcp` tools/list 17개, PlayMCP 와 정의 동일(`node scripts/mcp-check.mjs` 는 로그인 필요 주소라 토큰과 함께), 심사 계정으로 사례 5개.
4. **제출**: 심사 담당이 17개 ZIP(`node scripts/build-chatgpt-plugin-zip.mjs --submit`)으로 재신청 또는 업데이트.

## 5. 되돌리기
- 전환 PR 전: `MCP_TOOLSET` 을 지우거나 `legacy` 로 → 다음 요청부터 55개.
- 전환 PR 뒤: PR 되돌리기(코드는 지운 도구가 없으므로 legacy 묶음이 그대로 남아 있다).

## 6. 사용자 영향
- 이미 연결한 사용자는 다음 요청부터 17개를 받는다. 빠진 도구(공급자·협업체 업무 등)는 웹 화면에서 한다. 웹 기능은 줄지 않는다.
- 빠진 도구를 부르던 대화는 'Tool not found' → 안내문이 17개 기준이라 AI 가 남은 도구나 웹 화면으로 안내한다.
