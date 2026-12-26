# 외부 AI 공통 MCP 20개 전환 절차 (2026-12-19)

[CHATGPT-COMMON-17-SWITCH-V1](CHATGPT-COMMON-17-SWITCH-V1.md)(ChatGPT 만 17개로 바꾸는 안)을 이 문서가 대신한다. 그 문서의 심사 확인 절차(3장)와 55개 정리 범위(2-2)는 그대로 참고한다.

## 1. 결정 (대표자, 2026-12-19, 2026-12-20 확인)
- **기준은 도구 수가 아니라 구조다.** O4O 3개 서비스(O4O 약국·O4O Retail·retailtok)는 같은 MCP 구조를 쓰고, 대상 LLM·에이전트에 연결하는 방법도 3개 서비스가 같다. 대상 LLM·에이전트에 따라 구성이 달라질 수는 있지만, 그때도 그 LLM·에이전트 연결 방법은 3개 서비스가 같다.
- 지금 구성은 모든 외부 AI 연결에 **공통 17개 + PC 3개 = 20개**다(앞으로 바뀔 수 있다).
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

## 3. PC 도구 5개 → 3개 (허용 업무·입출력을 정해 둔 형태)

| 공통 20개 | 기존 도구 | 바뀐 점 |
| --- | --- | --- |
| `get_pc_connection` | 같은 이름 | 지정 PC(이름·종류·연결·버전·등록 폴더 이름), AI 가 요청할 수 있는 업무 목록(`tasks`), 저장된 절차(`procedures`, 단계는 업무 종류·이름만) |
| `request_pc_task` | `request_pc_task` + `run_pc_procedure` | 업무 하나(`kind`) 또는 저장된 절차(`procedureId`) 중 **하나만**. 업무 칸은 아래 표의 이름 붙은 칸만 받는다(자유 `input` 객체 없음). 어긋나면 `PC_REQUEST_INVALID`·`INVALID_TOOL_INPUT` |
| `get_pc_task` | `get_pc_task` + `get_pc_run` | `id` 로 업무·절차 실행을 모두 보고, 결과는 아래 표처럼 **줄여서** 준다 |

### 3-1. 허용 업무와 입출력 (`AI_PC_TASKS`, `mcp/tools/pc-common.ts`)

| 업무(kind) | 받는 칸 | AI 에 돌려주는 결과 | 사람 확인 |
| --- | --- | --- | --- |
| `files.list` | folder, extension(xlsx·xls·csv) | 엑셀·CSV 파일 **이름·수정일, 최근 20개**와 전체 개수. 크기·경로·다른 형식 파일 없음 | 없음 |
| `excel.read` | folder, file, sheet, maxRows(1~100, 기본 100) | 표 **최대 100행**. 전화·이메일·주민·카드 번호는 `[가림]`. 넘친 행은 `truncated` 로만 알림 | 없음 |
| `window.check` | program, window | 실행 여부·창 이름 | 없음 |
| `window.elements` | program, window | 창 안 요소 이름·종류(입력한 값 본문 없음) | 없음 |
| `web.open` | url(https) | 처리 결과만 | **화면에서 확인해야 실행** |
| `window.focus` | program, window, waitSeconds | 처리 결과만 | **확인** |
| `window.input` | program, window, action(click·type·key), x, y, text, key | 처리 결과만(입력한 글자를 되돌려주지 않음) | **확인** |
| `window.invoke` | program, window, action(invoke·set), name, automationId, elementType, text | 처리 결과만 | **확인** |

- 빠진 것: `system.info`(PC 정보), 명령 실행, 임의 경로, 스크립트, 로그인·결제·최종 확정. 웹 화면의 PC 업무는 그대로다(사람이 직접 쓰는 화면은 원본을 본다).
- 저장된 절차는 매장이 웹에서 만든 것만 실행하고, 절차 결과도 같은 규칙으로 줄인다. 위험 단계가 있으면 `waiting_for_user`.
- 줄이는 규칙(`aiResult`)은 지금 일반 채널의 `get_pc_task`·`get_pc_run` 에도 바로 적용했다(병합·배포 즉시 운영 반영). 개인정보 처리방침과 동의 문구가 실제 동작과 같아지도록 하기 위해서다.
- **오류 글도 줄인다**(2026-12-22, o4o-management #45 7942837525, `aiError`). 외부 AI 로 가는 PC 업무·절차 오류(unified `get_pc_task`·`request_pc_task`, legacy `get_pc_task`·`get_pc_run`·`request_pc_task` 같은 요청 번호 재전송·`run_pc_procedure`)는 오류 코드와 원인·다시 하기 안내를 남기고, 경로 모양(드라이브·UNC·절대 경로)은 `[경로]`, 전화·이메일·주민·카드 번호 모양은 `[가림]` 으로 바꾼다. 코드를 모르거나 원문을 그대로 실은 `PC_TASK_FAILED` 는 고정 안내만 보낸다(예전 연결 프로그램이 보낸 오류 포함). 연결 프로그램은 등록 폴더를 열 수 없으면 `PC_FOLDER_UNAVAILABLE`(별칭만)을, 그 밖의 알 수 없는 오류는 고정 안내를 보내고 원문은 PC 기록에만 남긴다.
- **범위 구분**: ① 정상 결과는 사용자가 고른 업무에 필요한 것(파일 이름·표·창 이름)을 위 표대로 보낸다. 입력한 글자·주소·창 조작 값은 결과로 되돌려주지 않는다. 사용자가 요청한 파일 이름은 오류 안내(`PC_FILE_NOT_FOUND` 등)에도 남는다. ② 저장값(`pc_jobs.result`·`error`)과 웹 화면은 원문 그대로다(사람이 PC 문제를 고칠 때 본다, 결과는 30일 보관). ③ 외부 AI 로 가는 오류에는 경로·사용자 이름·연락처 모양을 싣지 않는다. 도구 이름·설명·입력은 바뀌지 않았다(55개·PlayMCP 17개·20개 계약 시험 그대로).
- 업무 함수(`modules/pc.ts`)·권한(`pc.use`)·할당량·지정 PC 규칙은 같다. 새 업무 기능은 없다. 도구 수: 일반 62→20, ChatGPT 55→20, PlayMCP 17→20.

### 3-2. 참고: O4O 약국 (읽기 전용 조사)
- Service Connect 는 2026-10-28 **PC 도구 없이** 승인됐다. PC 도구(`get_pc_connection`·`run_pc_task`(업무 4종 고정)·`manage_pc_work`)는 그 뒤 추가됐고, PC 포함 62개 제출은 아직 심사 중이다. 즉 "PC 포함으로 통과한 선례"는 아직 없다.
- 약국에서 들인 것: 정해진 업무 목록(enum), 비동기 요청·조회, 상태만 저장, "임의 컴퓨터 조작 없음" 설명. 들이지 않은 것: 원본 행 200개를 그대로 돌려주는 조회(줄이기 규칙으로 대신).

### 3-3. PC 사용 동의 (`Consent.tsx`)
- 연결 동의 화면에 **매장 PC 사용(선택)** 칸을 따로 두고 기본은 꺼져 있다. 체크하지 않으면 `pc:use` 없이 연결되고 PC 도구는 `SCOPE_REQUIRED` 로 막힌다(다른 업무는 그대로). 나중에 다시 연결할 때 허용할 수 있다.
- 칸 안에 할 수 있는 일, AI 에 전달되는 것(파일 이름·수정일 최근 20개, 최대 100행·가림), 전달하지 않는 것(원본, 다른 형식 목록, 경로, 입력 글자)을 적었다.
- 병합·배포 즉시 새 연결부터 적용된다. 이미 `pc:use` 를 허용한 연결은 그대로다.

### 3-4. 공용 체험 가상 PC (B안, o4o-management #45 8050460257, 2026-12-25)
- `DEMO_PROTECT=on` 이고 Demo 매장·Demo 계정이 함께 맞을 때만 PC 3개가 가상 체험 PC(`mcp/tools/pc-virtual.ts`, 자료 `demo-pc-data.ts`, 개발 2팀)로 답한다. 이름·입력·동의·권한 검사와 도구 정의는 같고, 출력에 `virtual: true` 와 안내 문구가 붙는다.
- 읽기 두 업무(files.list·excel.read)만 되고, 창·웹 업무와 절차는 `DEMO_PC_UNSUPPORTED` 로 거절한다. 실제 기기·작업 큐는 쓰지 않는다. 조건이 하나라도 다르면 지금처럼 `DEMO_PROTECTED` 다.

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
1. **OpenAI 앱 기준(범용 실행기)**: 대표자 결정(2026-12-19)으로 ChatGPT 만 PC 를 빼는 예외는 두지 않는다. 대신 3-1 처럼 업무 8종 고정·업무별 칸만·서버 검증·상태 바꾸는 업무는 사람 확인·결과 줄이기로 "정해진 업무만"을 분명히 했다. 심사 설명에는 3-1 표를 그대로 쓴다.
2. **개인정보 처리방침**: 실제 전달 범위는 제2판 최종안 `docs/legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md`(2-3·제2조 ④·제17조 ②③·English Summary)에 덮어써 반영했다(서비스 시작 전이라 별도 개정안 없음).
3. **PlayMCP 재심사**: 지금 심사본과 운영(17개)은 바꾸지 않는다. 결과를 받은 뒤 20개 변경 심사를 진행한다.
4. **ChatGPT 재신청**: 55개 제출을 20개로 바꾸는 절차는 CHATGPT-COMMON-17-SWITCH-V1 3장 확인 항목을 따른다. 제출 묶음(`chatgpt-plugin-17`)은 전환 PR 에서 20개 기준(설명·추천 질문·심사 사례·`pc:use`)으로 고친다.

## 7. 정리 범위 (전환·운영 확인 뒤)
- **전환 PR 에서**: 55개 고정본 시험·파일, `toolsetOf` 기본을 unified 로(환경변수 없이 20개), `legacy`·`common` 묶음 분기, `excludeFrom`, legacy workspace 결과 모양·100만 자 결과 한도 경로, 안내문의 「공통」·「PC」(legacy 용) 칸, legacy 전용 도구 정의 47개(`mcp/tools/*` 안, 업무 함수는 남김), 기존 PC 도구 정의 5개(`mcp/tools/pc.ts`·`ai/tools.ts` 의 MCP 표시), `chatgpt-plugin`(55개 판) 묶음·`CHATGPT-SUBMISSION-TOOLS.md`, `MCP-TOOLS.md` 의 legacy 칸. 55개·62개 기준 시험 문장은 20개 기준으로.
- **남기는 것**: 업무 함수·웹 API·화면 전부, 내장 AI 도구 정의, 55개 심사 기록 문서(첫머리에 '공통 20개 전환으로 대체' 표시).
- 남겨 두는 비용은 정의 파일 유지뿐이고 운영 작업은 없으므로, 정리는 전환 뒤 운영 확인을 마치고 한 PR 로 한다.
- **약국**: 같은 원칙(공통 17 + PC 3)을 약국 세션 또는 대표자가 약국 저장소에 적용한다. Retail 은 약국 코드·DB·인증에 의존하지 않는다.

## 8. 전환 순서 (대표자 승인 → 병합·배포)
1. 대표자 결정: 6장 위험 확인, PlayMCP 심사 결과 수령, ChatGPT 재신청 방식 확인.
2. 제출 묶음 20개 판 준비(개발): `chatgpt-plugin-17` → 20개 기준(설명·추천 질문·심사 사례에 PC 사례, `mcp.json` 에 `pc:use`), PlayMCP 제출 문서 20개 기준.
3. 방침 문구 수정·게시(대표자).
4. 배포(병합·배포 세션): `MCP_TOOLSET=unified` 는 서비스마다 따로 켠다. retailtok 만 켜면 retailtok `/mcp`(PlayMCP)만 20개가 되고 o4o-retail(ChatGPT 55·일반 62·`/mcp/play` 17)은 그대로다. 코드 재배포는 필요 없다.
   - **주의(2026-12-25 확인)**: `deploy.yml`·`deploy-retailtok.yml` 은 배포마다 `--set-env-vars` 로 환경변수 전체를 다시 쓴다. 콘솔이나 `gcloud run services update --update-env-vars` 로만 넣은 `MCP_TOOLSET`(그리고 `DEMO_PROTECT`)은 **다음 배포 때 말없이 지워져 17개로 돌아간다**. 그래서 배포 워크플로가 저장소 변수를 읽어 넣는다(#233): retailtok 은 `RETAILTOK_MCP_TOOLSET=unified`·`RETAILTOK_DEMO_PROTECT=on`·`RETAILTOK_DEMO_BASE_UNTIL`(ISO 시각, 공용 Demo 기본 자료 보호), o4o-retail 은 `MCP_TOOLSET=unified`. 변수가 비면 지금과 같고, 다른 값이면 배포가 멈춘다. **retailtok 만 전환하는 안에서는 o4o-retail 의 `MCP_TOOLSET` 을 비워 둔다**(넣으면 o4o-retail 의 ChatGPT 55·일반 62·`/mcp/play` 17 도 모두 20개가 된다). `DEMO_MAIL_ALLOW` 는 넘기지 않는다: 비면 Demo 계정 앞 메일을 보내지 않는 것이 안전한 기본이고(개인정보를 받지 않는 원칙), 운영자 주소 목록을 저장소 변수로 둘 이유가 아직 없다. 필요해지면 같은 방식으로 더한다(값은 쉼표 대신 공백 구분, 배포 명령의 구분자가 쉼표라서). **전환**: 저장소 변수를 넣고 배포(또는 같은 값을 `--update-env-vars` 로 바로 넣고 변수도 함께 넣기). **원복**: 변수를 지우고 배포(또는 `--remove-env-vars MCP_TOOLSET` 과 함께 변수 지우기).
   - 전환 판에서 `BETTER_AUTH_SECRET` 을 바꾸지 않는다. JWKS 비밀키가 이 값으로 암호화돼 DB 에 있어, 바꾸면 기존 토큰 확인이 실패한다.
5. 운영 확인: `/api/public/ai-connect` 의 `chatgptTools` 20개, `o4o-retail.co.kr/mcp`·`/mcp/play`·`retailtok.co.kr/mcp` tools/list 20개로 같음, 심사 계정으로 사례 호출, 매장 계정 첫 업무 'PC 연결'이 ChatGPT 예시로 보임.
6. 심사 제출(심사 담당): ChatGPT 재신청·PlayMCP 변경 심사.
7. 정리 PR(7장).

## 9. 되돌리기
- `MCP_TOOLSET` 을 지우면 다음 요청부터 지금 운영 그대로(ChatGPT 55·일반 62·PlayMCP 17).
- retailtok 격리 검증(`test/retailtok-switch20.test.ts`, 같은 DB·같은 비밀값으로 ① 지금 → ② 전환 → ③ 원복 세 판): 20개 중 기존 17개 정의는 해시까지 같고 PC 3개만 더해진다. OAuth resource·인가 서버 메타데이터·401 안내도 세 판 모두 같다. 전환 전 카카오 콘솔 Scope(`pc:use` 없음)로 받은 토큰과 새로 고침 토큰은 ②·③에서 그대로 쓰이고, ②에서는 PC 3개만 `SCOPE_REQUIRED` 다. 로그인 없는 공개 도구도 그대로다. `pc:use` 를 더해 다시 동의하면 경영자는 정상 PC 경로, 소비자는 `FORBIDDEN` 이다. ③ 원복 뒤에는 17개로 돌아가고, 전환 중 받은 토큰도 17개 업무에 쓰인다.
- PlayMCP 사용자가 PC 3개를 쓰려면 카카오 콘솔 Scope 에 `pc:use` 를 더하고 사용자가 다시 연결해야 한다(변경 심사 자료에 적는다). 더하지 않으면 PC 3개만 동의 안내로 막히고 나머지 17개는 그대로다.
- 20개로 새로 연결한 ChatGPT 사용자의 토큰 범위는 그대로 쓸 수 있다(되돌린 뒤 legacy 에서 쓰는 `ledger:read`·`content:read` 가 없으면 다시 연결 안내).
