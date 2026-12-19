# 외부 AI 공통 MCP 20개 전환 절차 (2026-12-19)

[CHATGPT-COMMON-17-SWITCH-V1](CHATGPT-COMMON-17-SWITCH-V1.md)(ChatGPT 만 17개로 바꾸는 안)을 이 문서가 대신한다. 그 문서의 심사 확인 절차(3장)와 55개 정리 범위(2-2)는 그대로 참고한다.

## 1. 결정 (대표자, 2026-12-19)
- 외부 AI 연결은 모두 같은 MCP 구조를 쓴다: **공통 17개 + PC 3개 = 20개**.
- ChatGPT·Claude 등 일반 연결·PlayMCP·그 밖의 외부 LLM 에 똑같이 적용한다. 채널별 업무 로직과 도구 구성을 따로 두지 않는다.
- 도구 정의·이름·입출력·권한·업무 처리를 통일한다. 외부 플랫폼의 필수 기술 제약만 예외로 둔다(4장).
- 기존 웹 서비스 기능은 그대로 둔다.
- 심사본과 운영 환경의 실제 전환은 별도 승인 뒤에 한다.
- O4O 약국·O4O Retail·retailtok 모두 같은 원칙을 따른다. 약국 저장소는 읽기 전용이라 이 저장소에서는 고치지 않는다(7장).

## 2. 준비된 것 (코드·시험, 운영 영향 없음)

| 항목 | 위치 | 상태 |
| --- | --- | --- |
| 전환 스위치 | 환경변수 `MCP_TOOLSET=unified`(`apps/api/src/env.ts`). 설정이 없으면 지금 운영 그대로(ChatGPT 55·일반 62·PlayMCP 17). 켜면 `/mcp`(ChatGPT·일반)와 `/mcp/play`·retailtok `/mcp`(PlayMCP)가 모두 20개 | 완료 |
| 20개 정의 | 공통 17개(`mcp/common-tools.ts`, 기존 정의 그대로) + PC 3개(`mcp/tools/pc-common.ts`). 이름·설명·입출력 모양·표시는 공통 묶음 규칙(영어 요약 + 원래 설명, 결과는 마크다운 + structuredContent) | 완료 |
| 같은 정의 보장 | `test/unified20.test.ts`: 세 채널의 tools/list 와 AI 안내문이 바이트 단위로 같다. ChatGPT(`/mcp`)와 PlayMCP(`/mcp/play`) 실제 호출로도 확인 | 완료 |
| AI 안내문 | `_mcp-instructions.md` 의 「공통 묶음」(17개) + 「공통 PC」(PC 3개). 모든 채널이 같은 글을 받는다 | 완료 |
| ChatGPT `pc:use` | 전환하면 ChatGPT 연결도 `pc:use` 동의가 있으면 PC 도구를 쓴다(지금은 ChatGPT 콜백이면 `pc:use` 를 지운다, `mcp.ts`) | 완료 |
| 웹 안내 | 첫 업무 'PC 연결'과 AI 연결 화면의 PC 예시가 `chatgptTools` 를 따른다. 지금은 'Claude 등, 지금 ChatGPT 연결에는 없음'으로 보이고, 전환하면 ChatGPT 예시로 바뀐다. 지금 ChatGPT 에 PC 도구가 없다는 문제 해결 안내도 전환하면 저절로 빠진다 | 완료 |
| 기존 시험 | `common-mcp`·`review-common17`·`getting-started` 의 전환 조건을 `unified` 로. 55개 고정본 시험(심사본 보호)은 그대로 | 완료 |

## 3. PC 도구 5개 → 3개

| 공통 20개 | 기존 도구 | 바뀐 점 |
| --- | --- | --- |
| `get_pc_connection` | 같은 이름 | 결과에 저장된 절차(`procedures`)가 들어 있다(기존과 같음) |
| `request_pc_task` | `request_pc_task` + `run_pc_procedure` | 업무 하나(`kind`+`input`) 또는 저장된 절차(`procedureId`) 중 **하나만** 넣는다. 둘 다 없거나 둘 다 있으면 `PC_REQUEST_INVALID`. 결과에 `type`(task·procedure) |
| `get_pc_task` | `get_pc_task` + `get_pc_run` | `id`(요청 결과의 id)로 업무·절차 실행을 모두 본다. `type` 을 주면 그쪽만 찾는다 |

- 업무 함수(`modules/pc.ts` 의 `createPcJob`·`runPcProcedure`·`getPcJob`·`getPcRun`)는 그대로 쓴다. 사람 확인(위험 업무·위험 단계가 있는 절차는 `waiting_for_user`), 권한(`pc.use`), 동의(`pc:use`), 할당량, 지정 PC 규칙도 같다.
- 새 업무 기능은 없다. 기존 5개 중 둘을 합친 것이라 도구 수는 채널마다 줄어든다(일반 62→20, ChatGPT 55→20). PlayMCP 만 17→20 으로 늘어난다.

## 4. 채널별 예외 (필수 기술 제약만)

| 채널 | 예외 | 이유 |
| --- | --- | --- |
| 모두 같음 | 인증·연결 주소만 다르다(`/mcp` = OAuth JWT, `/mcp/play`·retailtok `/mcp` = PlayMCP 불투명 토큰 + 공개 도구는 로그인 없이) | 플랫폼 인증 방식 |
| ChatGPT | 플랫폼 취급 제외 상품 결과 거르기(`filterRestricted`·`aiView`) | OpenAI 앱 정책(제품 제한) |
| retailtok | 서비스 이름만 바꿔 보인다(`brandFor`) | 같은 이미지를 두 서비스로 운영 |

도구 목록·설명·입력·출력·권한·안내문은 채널별 차이가 없다.

## 5. 전환 영향 조사

| 구분 | 내용 |
| --- | --- |
| ChatGPT(55→20) | 빠지는 도구 45개(17개 안 때와 같음, CHATGPT-COMMON-17-SWITCH-V1 2-1). 새로 생기는 도구 10개: 고객 문의 2·공개 매장·문의 5(17개 안과 같음) + PC 3 |
| 일반 연결(62→20) | 빠지는 도구 47개: ChatGPT 에서 빠지는 45개와 같은 목록 + `run_pc_procedure`·`get_pc_run`(PC 3개로 합침). 고객 문의 2개·PC 3개는 지금도 있다. 새로 생기는 도구 5개: 공개 매장·문의(`find_stores`·`get_store_homepage`·`search_public_products`·`send_store_message`·`list_my_store_messages`) |
| PlayMCP·retailtok(17→20) | PC 3개가 늘어난다. 카카오 한도 20개에 딱 맞는다. 결과 한도(24,000자, 우리는 20,000자)는 그대로 |
| 웹 기능 | 영향 없음. 빠지는 도구의 업무 함수·화면·API 는 그대로 쓴다. 공급자·협업체·거래장 조회·콘텐츠 조회 등은 웹에서 한다 |
| 내장 AI | 영향 없음(`ai/tools.ts` 는 별도 정의, `get_pc_run` 도 내장 AI 에는 남는다) |
| PC 연결 프로그램 | 영향 없음. 서버 업무 함수·PC 쪽 계약이 같다 |
| OAuth·주소 | 주소는 바뀌지 않는다. ChatGPT 제출 묶음(`integrations/chatgpt-plugin-17/mcp.json`)의 baseScopes 에 `pc:use` 를 더해야 ChatGPT 에서 PC 도구를 쓴다(전환 PR 에서). 카카오 PlayMCP 콘솔의 요청 범위에도 `pc:use` 를 더한다(대표자·심사 담당) |
| 새 MCP 업무 기능 | 없음(기존 PC 도구 5개를 3개로 합침) |

## 6. 심사·정책 위험 (전환 전에 대표자·심사 담당 확인)
1. **OpenAI 앱 기준**: 앞선 조사(IR 심사 전 전수 조사 P0-6)에서 "작업 종류를 인자로 고르는 범용 실행기"를 피하라는 기준(6.2b)이 PC 도구를 ChatGPT 에서 뺀 이유였다. `request_pc_task` 는 정해진 업무 종류·저장된 절차만 받고 위험 업무는 사람이 화면에서 확인해야 실행되지만, 심사에서 지적될 수 있다. 지적되면 ChatGPT 만 PC 3개를 빼는 예외(4장에 추가)를 검토한다.
2. **개인정보 처리방침**: PC 파일 목록·엑셀 내용이 ChatGPT 로 간다. 방침 제2판 2-1 ②의 'ChatGPT 에는 제공하지 않음' 문구를 고쳐야 한다(대표자 게시).
3. **PlayMCP 재심사**: 도구가 17→20 으로 바뀌므로 지금 심사 결과를 받은 뒤 변경 심사가 필요하다. **지금 PlayMCP 심사본과 운영은 바꾸지 않는다.**
4. **ChatGPT 재신청**: 55개 심사 중인 제출을 20개로 바꾸는 절차는 CHATGPT-COMMON-17-SWITCH-V1 3장 확인 항목을 그대로 따른다. 제출 묶음은 17개 판(`chatgpt-plugin-17`)을 20개 기준으로 고쳐야 한다(설명·추천 질문·심사 사례·`pc:use`).

## 7. 정리 범위 (전환·운영 확인 뒤)
- **전환 PR 에서**: 55개 고정본 시험·파일, `toolsetOf` 기본을 unified 로(환경변수 없이 20개), `legacy`·`common` 묶음 분기, `excludeFrom`, legacy workspace 결과 모양·100만 자 결과 한도 경로, 안내문의 「공통」·「PC」(legacy 용) 칸, legacy 전용 도구 정의 47개(`mcp/tools/*` 안, 업무 함수는 남김), 기존 PC 도구 정의 5개(`mcp/tools/pc.ts`·`ai/tools.ts` 의 MCP 표시), `chatgpt-plugin`(55개 판) 묶음·`CHATGPT-SUBMISSION-TOOLS.md`, `MCP-TOOLS.md` 의 legacy 칸. 55개·62개 기준 시험 문장은 20개 기준으로.
- **남기는 것**: 업무 함수·웹 API·화면 전부, 내장 AI 도구 정의, 55개 심사 기록 문서(첫머리에 '공통 20개 전환으로 대체' 표시).
- 남겨 두는 비용은 정의 파일 유지뿐이고 운영 작업은 없으므로, 정리는 전환 뒤 운영 확인을 마치고 한 PR 로 한다.
- **약국**: 같은 원칙(공통 17 + PC 3)을 약국 세션 또는 대표자가 약국 저장소에 적용한다. Retail 은 약국 코드·DB·인증에 의존하지 않는다.

## 8. 전환 순서 (대표자 승인 → 병합·배포)
1. 대표자 결정: 6장 위험 확인, PlayMCP 심사 결과 수령, ChatGPT 재신청 방식 확인.
2. 제출 묶음 20개 판 준비(개발): `chatgpt-plugin-17` → 20개 기준(설명·추천 질문·심사 사례에 PC 사례, `mcp.json` 에 `pc:use`), PlayMCP 제출 문서 20개 기준.
3. 방침 문구 수정·게시(대표자).
4. 배포(병합·배포 세션): Cloud Run o4o-retail·retailtok 두 서비스에 `MCP_TOOLSET=unified`. 재배포 없이 환경변수만으로 바뀐다.
5. 운영 확인: `/api/public/ai-connect` 의 `chatgptTools` 20개, `o4o-retail.co.kr/mcp`·`/mcp/play`·`retailtok.co.kr/mcp` tools/list 20개로 같음, 심사 계정으로 사례 호출, 매장 계정 첫 업무 'PC 연결'이 ChatGPT 예시로 보임.
6. 심사 제출(심사 담당): ChatGPT 재신청·PlayMCP 변경 심사.
7. 정리 PR(7장).

## 9. 되돌리기
- `MCP_TOOLSET` 을 지우면 다음 요청부터 지금 운영 그대로(ChatGPT 55·일반 62·PlayMCP 17).
- 20개로 새로 연결한 ChatGPT 사용자의 토큰 범위는 그대로 쓸 수 있다(되돌린 뒤 legacy 에서 쓰는 `ledger:read`·`content:read` 가 없으면 다시 연결 안내).
