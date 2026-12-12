# IR-O4O-RETAIL-CHATGPT-PC-TOOLS-V1 — ChatGPT 용 업무별 PC 도구 (후속 조사 등록)

- 작성: 2026-12-12, 개발 1 세션 (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1 R1-6 후속)
- 상태: **등록만(조사·개발 미착수).** ChatGPT 첫 심사가 끝난 뒤 착수 여부를 기획·개발 팀장이 정한다.

## 1. 지금 상태(R1-6 반영 뒤)

- ChatGPT 연결(OAuth 클라이언트 콜백이 `chatgpt.com`·옛 `chat.openai.com`, 또는 CIMD `https://chatgpt.com/oauth/client.json`)에서는 범용 PC 도구 5개를 **목록과 호출 권한 모두에서** 뺀다.
  - `get_pc_connection`·`request_pc_task`·`get_pc_task`·`run_pc_procedure`(`mcp/tools/pc.ts`, `excludeFrom: ['chatgpt']`)
  - `get_pc_run`(`mcp/tools/biz.ts`, `mcpScope === 'pc:use'` 인 업무 도구)
- ChatGPT 연결은 동의를 받아도 `pc:use` 범위를 쓰지 않는다(`mcp.ts` 에서 지움). 제출 패키지 `mcp.json` baseScopes 에도 없다.
- Claude 커넥터·그 밖의 외부 AI·내장 AI 는 그대로 PC 도구를 쓴다.
- 이 구분은 **제품 범위**이지 보안 경계가 아니다. PC 업무의 권한·확인(웹 화면 확인)은 연결 종류와 관계없이 같은 서버 규칙을 쓴다.

## 2. 왜 뺐나(IR 심사 전 전수 조사 P0-6 요약)

- 범용 실행기(임의 업무 종류·폴더 별칭·절차 실행)는 심사 지침의 "목적이 분명한 도구" 기준과 맞추기 어렵다.
- PC 파일 이름·엑셀 내용이 ChatGPT 로 간다. 방침·심사 자료에 따로 설명해야 한다.

## 3. 후속에서 정할 것(조사 항목)

| # | 질문 | 메모 |
| --- | --- | --- |
| Q1 | 업무별 좁은 도구(예: "PC 의 판매 엑셀로 판매 자료 올리기 요청", "PC 연결 상태 보기")만 ChatGPT 에 둘지 | 범용 `request_pc_task` 는 계속 제외 |
| Q2 | 연결 상태 보기만 두면 실제 쓸모가 있는지 | 개발 2 의 웹 PC 연결 안내·점검 화면과 겹친다 |
| Q3 | ChatGPT 로 가는 PC 결과 범위(파일 이름·엑셀 줄)를 어떻게 줄일지 | `mcp/views.ts` 보기 함수 |
| Q4 | 방침 제2판 2-1 ② 표의 "ChatGPT 에는 제공하지 않음" 문구를 바꿔야 하는지 | 바꾸면 방침 개정 필요 |
| Q5 | 심사 재제출 필요 여부(도구 목록 변경) | OpenAI 지침 확인 |

## 4. TODO

- [ ] 첫 심사 결과 뒤 Q1~Q5 조사(개발 1)
- [ ] 개발 2 의 PC 연결 안내 화면 완성 뒤 Q2 재판단
