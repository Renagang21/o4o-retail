# 매장 PC 업무를 ChatGPT 에서 제공하기 위한 후속 계획 (V1, 2026-12-14)

> **대체됨(2026-12-19)**: 2장의 ChatGPT 전용 PC 도구안(`list_pc_programs` 등·`pc:read`)은 쓰지 않는다. 모든 외부 AI 가 같은 PC 3개(`get_pc_connection`·`request_pc_task`·`get_pc_task`, 업무 8종 고정·`web.open` 포함 위험 업무는 사람 확인·`pc:use` 별도 동의)를 쓴다. 기준: [MCP-COMMON-20-SWITCH-V1](MCP-COMMON-20-SWITCH-V1.md) 3장.

> 지금은 **계획만** 적는다. 첫 ChatGPT 제출본의 도구 55개와 OAuth 범위는 바꾸지 않았다(PC 도구 5개와 `pc:use` 는 ChatGPT 연결에서 제외, Claude 등 다른 연결은 그대로).
> 실제로 바꾸는 시점·범위는 심사 담당 세션과 정한다.

## 1. 지금 상태 (WO-O4O-RETAIL-ENVIRONMENT-SETUP-AND-PC-AUTOMATION-V1 이후)

- PC 업무는 **사용자가 이미 실행해 둔 프로그램**에서만 한다. 프로그램 등록·실행 기능(`program.run`·별칭)은 없앴다.
- 흐름: PC 연결 확인 → 실행 중인 프로그램 목록(작업표시줄, 최소화 포함) → 이름으로 찾기 → 여러 창이면 사용자가 고름 → 창 앞으로 → 화면 요소 보기 → 누르기·입력 → 결과.
- 도구(일반 연결): `get_pc_connection`·`request_pc_task`·`get_pc_task`·`run_pc_procedure`·`get_pc_run`. 위험 업무(창 앞으로·입력·누르기·웹 열기)는 사람이 O4O 화면에서 확인해야 실행된다.
- 창 이름은 같은 프로그램 창이 여럿일 때만 앞 40자, 로그인·인증 창 이름은 가린다. 결과는 30일 뒤 지운다.

## 2. ChatGPT 에 넣을 때의 도구 구성 (안)

지금 `request_pc_task` 는 `kind` 로 여러 업무를 받는 범용 도구라 심사에서 설명·위험 표시가 어렵다(전수 조사 P0). ChatGPT 용으로는 일을 나눠 이름을 분명히 한다. 내부 업무 함수(`createPcJob`)는 그대로 쓰고 도구 껍데기만 나눈다.

| 도구(안) | 하는 일 | 표시 |
| --- | --- | --- |
| `get_pc_connection` | 지정 PC 연결 상태·폴더 별칭·저장 절차 | 읽기 |
| `list_pc_programs` | 실행 중인 프로그램·창 목록(window.check) | 읽기 |
| `observe_pc_program` | 고른 창의 버튼·메뉴·입력칸 이름(window.elements) | 읽기 |
| `request_pc_action` | 창 앞으로·누르기·입력(window.focus·invoke·input). 항상 사람 확인 대기로 남음 | 쓰기·외부 영향 |
| `read_pc_file` | 등록 폴더의 파일 목록·엑셀 읽기 | 읽기 |
| `get_pc_task`·`run_pc_procedure`·`get_pc_run` | 결과 보기·저장 절차 실행 | 읽기 / 쓰기 |

- 웹 열기(`web.open`)는 ChatGPT 용에서 뺀다(ChatGPT 가 직접 링크를 줄 수 있음).
- OAuth: `pc:use` 범위를 ChatGPT 연결에도 허용하거나, 읽기 전용 범위(예: `pc:read`)를 새로 나누는 안. 나누면 목록·관찰만 먼저 제출할 수 있다.
- 서버 안내문 `{{PC}}` 칸을 ChatGPT 에도 보내고, 업무 지식 `pc.md` 의 "ChatGPT 에는 PC 도구가 없다" 줄을 지운다.

## 3. 심사 대응 (안)

1. **단계 제출**: 1차 추가 제출은 읽기 도구(`list_pc_programs`·`observe_pc_program`·`read_pc_file`)만. 실제 조작(`request_pc_action`)은 2차.
2. **위험 설명**: 조작은 ChatGPT 가 확인할 수 없고 사용자가 O4O 화면에서 내용(프로그램·창·동작)을 보고 눌러야 실행된다. 로그인·비밀번호·인증·결제 창에서는 멈춘다. 프로그램을 실행하지 않는다.
3. **개인정보**: 창 이름 최소 수집(여럿일 때만·40자·로그인 창 가림), 파일 경로·내용은 PC 밖으로 나가지 않고 읽기 결과만, 결과 30일 뒤 삭제. 방침의 처리 항목에 반영 필요.
4. **시연**: 심사 환경용 Windows PC(또는 녹화)로 메모장·엑셀을 대상으로 목록 → 고르기 → 확인 → 입력 → 결과. 심사자가 실제 PC 없이 볼 수 있게 영상 필요.
5. **스위치**: 도구 정의에 ChatGPT 노출 여부(`excludeFrom`)만 바꾸면 되도록 지금 구조를 유지한다. 승인 전에는 끈 채로 둔다.

## 4. 먼저 끝낼 일

- 실제 Windows PC 시험(CHECK 4-2: 등록 안 한 프로그램·최소화·엑셀·여러 창·창 닫힘·절차).
- 대표자 결정: ChatGPT 에 PC 업무를 언제·어느 단계까지 넣을지, 읽기 전용 범위를 나눌지.
- 심사 담당 세션과 일정·제출 자료(설명문·영상·시험 문장) 조정.
