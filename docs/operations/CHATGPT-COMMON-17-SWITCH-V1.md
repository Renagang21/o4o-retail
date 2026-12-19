# ChatGPT 공통 17개 전환 절차 (2026-12-16)

> **대체됨(2026-12-19)**: 대표자 결정으로 모든 외부 AI 연결이 공통 20개(17개 + PC 3개)를 쓴다. 전환 절차는 [MCP-COMMON-20-SWITCH-V1](MCP-COMMON-20-SWITCH-V1.md). 스위치 값은 `MCP_TOOLSET=unified`(이 문서의 `common` 값은 없어졌다). 아래 3장 심사 확인 항목과 2-2 정리 범위는 그대로 참고한다.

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
| retailtok 과 같은 정의 | `test/chatgpt-contract.test.ts`: 전환 후 o4o-retail ChatGPT 17개가 retailtok(`retailtok.co.kr/mcp`) 17개와 **서비스 이름만 다르고** 이름·설명·입력·출력·표시·안내문이 같음. 도구 정의·업무 함수는 한 벌(`mcp/common-tools.ts`·`mcp/tools/*`·`modules/*`) | 완료(2026-12-19) |
| 웹 안내가 저절로 따라감 | `/api/public/ai-connect` 가 지금 ChatGPT 연결의 도구 이름(`chatgptTools`)을 낸다. 처음 시작하기 '첫 업무'의 'ChatGPT 에게' 안내(`firstTaskDefs.tool`)와 My Home 'AI 연결'의 업무별 예시(`AiConnections.tsx`)는 그 도구가 있을 때만 보인다. 전환하면 공급자·협업체 첫 업무는 웹 업무로, 고객 문의·매장 찾기 예시는 새로 보인다. 지금(legacy)은 화면이 그대로 | 완료(2026-12-19) |
| 동의 범위 최소화 | `integrations/chatgpt-plugin-17/mcp.json`: 처음 연결 때 17개 도구가 실제로 쓰는 범위(`retail:read`·`retail:write`·`ledger:write`·`content:write`)와 `offline_access` 만 요청(`ledger:read`·`content:read` 뺌). 시험이 도구 정의와 대조 | 완료(2026-12-19) |
| 심사본 보호 | `test/chatgpt-contract.test.ts` '[임시]' 시험: legacy 55개가 고정본(`test/fixtures/chatgpt-tools.snapshot.json`)과 같음 | **임시, 전환 때 삭제** |

전환해도 바뀌지 않는 것: 주소(`https://o4o-retail.co.kr/mcp`), OAuth(인가 서버·동의 범위·콜백·토큰), 기존 연결(다시 연결 불필요). ChatGPT `/mcp` 는 공개 도구 3개도 로그인한 연결로만 부른다(PlayMCP 는 로그인 없이).

## 2-1. 전환 영향 조사 (2026-12-19)

| 구분 | 내용 |
| --- | --- |
| ChatGPT 에서 빠지는 도구 45개 | 매장: `get_order`·`update_order_draft`·`add_listing`·`match_products`·`request_products`·`search_supply_offers`·`get_store_sales`·`get_order_analysis`·`list_store_channels`·`list_consult_requests`·`complete_consult_request`·거래장 조회 3(`get_trade_document`·`list_trade_documents`·`get_trade_stats`)·콘텐츠 조회·홈페이지 7(`list_contents`·`get_content`·`list_supplier_contents`·`get_site_kit`·`save_site_draft`·`save_product_guide`·`get_product_guide`)·`get_work_summary`·`get_org_profile`·`get_work_guide`·개선 요청 2. 공급자: `update_supplier_offers`·`submit_product_info`·`check_supplier_products`·`submit_supplier_products`·`list_supplier_offers`·`list_supplier_orders`·`get_supplier_order`·`get_supplier_order_analysis`·`list_my_supply_proposals`. 공급자·매장: 판매 매장 모집 4(`list_recruitments`·`apply_recruitment`·`list_recruitment_applications`·`decide_recruitment_application`). 협업체: `list_cooperative_notices`·`list_my_cooperatives`·`list_coop_members`·`list_coop_notices`·`list_coop_supply_proposals`·`get_coop_order_summary` |
| ChatGPT 에 새로 생기는 도구 7개 | `list_customer_messages`·`reply_customer_message`·`find_stores`·`get_store_homepage`·`search_public_products`·`send_store_message`·`list_my_store_messages` |
| 웹 기능 | 영향 없음. 빠지는 도구의 업무 함수(`modules/*`)는 웹 화면이 그대로 쓴다. 공급자·협업체 업무는 웹 화면에서 한다 |
| PC 업무 자동화 | 영향 없음. ChatGPT 연결에는 처음부터 PC 도구가 없다. PC 도구는 일반 연결(Claude 등)·내장 AI·PC 연결 프로그램 경로로만 쓴다 |
| retailtok·PlayMCP | 영향 없음. 이미 공통 17개(`toolsetOf('play') = common`, 환경변수와 무관). PlayMCP 심사본은 바뀌지 않는다(시험 `playmcp-demo17`·`retailtok-mcp-name`) |
| 일반 연결(Claude 등) | 영향 없음. `MCP_TOOLSET` 은 ChatGPT 와 일반 연결에 함께 걸리므로 **환경변수로 전환하면 일반 연결도 공통 17 + PC 5 = 22개가 된다**(지금 62개). ChatGPT 만 바꾸려면 전환 PR 에서 `toolsetOf` 의 ChatGPT 기본만 common 으로 하고 환경변수는 쓰지 않는다(아래 4장) |
| OAuth·주소 | 바뀌지 않음. 이미 연결한 토큰은 범위가 더 넓어도 그대로 쓴다. 17개 묶음으로 새로 연결한 사용자는 `ledger:read`·`content:read` 가 없어, 되돌리기(legacy) 뒤 그 범위를 쓰는 도구는 `SCOPE_REQUIRED` → 다시 연결 안내 |
| 새 MCP 도구 | 없음(17개는 PlayMCP·retailtok 과 같은 정의) |

## 2-2. 55개 관련 코드 정리 범위 (조사 2026-12-19, 정리는 전환·운영 확인 뒤)

- **ChatGPT 전환 PR 에서 지우는 것**(4장 1): 55개 고정본 시험·고정본 파일(약 160KB), `integrations/chatgpt-plugin-17`(옮긴 뒤), ZIP `--next`, `docs/reference/CHATGPT-SUBMISSION-TOOLS.md`. 55개 기준 시험 문장(`chatgpt-plugin`·`presubmit-r1`·`review-seed`·`common-mcp` 의 `mcpToolCatalog('chatgpt')` 55 기준)은 17개 기준으로 바꾼다.
- **legacy 묶음 자체**(일반 연결이 legacy 62개를 쓰는 동안은 남는다): legacy 전용 도구 정의 45개(`mcp/tools/*` 10개 파일 안), 안내문 `_mcp-instructions.md` 의 '공통'·'PC' 원본 중 legacy 전용 문장, `toolsetOf`·`MCP_TOOLSET`·`excludeFrom`, legacy workspace 결과 모양, 100만 자 결과 한도 경로, `docs/reference/MCP-TOOLS.md` 의 legacy 칸. 업무 함수·웹 API 는 지우지 않는다(화면이 쓴다). 내장 AI(`ai/tools.ts`)는 별도 정의라 영향 없음.
- legacy 묶음을 지우려면 **일반 연결(Claude 등)을 22개로 줄일지** 먼저 정해야 한다(도구를 줄이는 변경이라 대표자 결정). 정하지 않으면 legacy 묶음은 일반 연결용으로 그대로 둔다. 남겨 두는 비용은 정의 파일 유지뿐이고 운영 작업은 없다.
- 55개 심사 문서(`CHATGPT-REVIEW-DEMO-USER-FLOW-V1`·`CHATGPT-SUBMISSION-FINAL-HANDOVER-V1`·`CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2`)는 지우지 않고 첫머리에 '55개 심사본 기록(17개 전환으로 대체)'을 적는다.

## 3. 전환 전에 확인할 것 (심사 담당)
1. 지금 심사 중인 55개 제출을 **취소하고 17개로 새로 제출**하는지, **심사 중 변경(도구 목록 새로 고침)** 이 되는지, 통과 뒤 **업데이트 제출**만 가능한지 OpenAI 제출 화면·문서로 확인한다.
2. 취소·재신청 때 앱 이름·심사 계정·심사 환경(review-seed)을 그대로 쓸 수 있는지.
3. 시연 영상을 17개 기준으로 다시 찍어야 하는지(필수면 대표자 준비, `review.demo_recording_url`).
4. 위 답에 따라 전환 시점을 정한다: 재신청과 동시에 운영 전환(권장: 심사 대상과 운영이 같게).

## 4. 전환 순서 (확인 뒤, 대표자 승인 → 병합·배포)
1. **전환 PR**(개발 1)
   - `integrations/chatgpt-plugin-17/` 의 plugin.json·SKILL.md 를 `integrations/chatgpt-plugin/` 으로 옮기고 그 폴더를 지운다(ZIP `--next` 도 지움).
   - `test/chatgpt-contract.test.ts` 의 '[임시]' 55개 고정 시험과 고정본 파일을 지운다. ChatGPT 시험 기준을 공통 17개로 바꾼다: `chatgpt-plugin.test.ts`·`presubmit-r1.test.ts`·`review-seed.test.ts` 의 `mcpToolCatalog('chatgpt')` 기준을 common 으로, `review-common17.test.ts` 를 정식 심사 시험으로.
   - `integrations/chatgpt-plugin-17/mcp.json`(최소 동의 범위)도 함께 옮긴다.
   - `toolsetOf` 기본을 ChatGPT 는 common 으로(환경변수 없이도 17개). 일반 연결은 legacy 그대로(2-1 일반 연결 행). `CHATGPT-SUBMISSION-TOOLS.md` 는 `COMMON-MCP-TOOLS.md` 로 대신하고 지운다.
   - 웹 안내(첫 업무·AI 연결 예시)는 `chatgptTools` 를 따라 저절로 바뀌므로 화면 코드는 고치지 않는다.
   - CHECK·WO 갱신.
2. **배포**(병합·배포 세션): 전환 PR 배포. 급하면 PR 전 `MCP_TOOLSET=common` 환경변수만으로도 전환된다(이때는 일반 연결도 22개가 된다).
3. **운영 확인**: `o4o-retail.co.kr/api/public/ai-connect` 의 `chatgptTools` 17개, 공급자 계정의 처음 시작하기 첫 업무가 웹 업무로 바뀜, `o4o-retail.co.kr/mcp` tools/list 17개, PlayMCP 와 정의 동일(`node scripts/mcp-check.mjs` 는 로그인 필요 주소라 토큰과 함께), 심사 계정으로 사례 5개.
4. **제출**: 심사 담당이 17개 ZIP(`node scripts/build-chatgpt-plugin-zip.mjs --submit`)으로 재신청 또는 업데이트.

## 5. 되돌리기
- 전환 PR 전: `MCP_TOOLSET` 을 지우거나 `legacy` 로 → 다음 요청부터 55개.
- 전환 PR 뒤: PR 되돌리기(코드는 지운 도구가 없으므로 legacy 묶음이 그대로 남아 있다).

## 6. 사용자 영향
- 이미 연결한 사용자는 다음 요청부터 17개를 받는다. 빠진 도구(공급자·협업체 업무 등)는 웹 화면에서 한다. 웹 기능은 줄지 않는다.
- 빠진 도구를 부르던 대화는 'Tool not found' → 안내문이 17개 기준이라 AI 가 남은 도구나 웹 화면으로 안내한다.
