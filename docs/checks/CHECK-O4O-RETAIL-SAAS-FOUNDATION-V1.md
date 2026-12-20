# CHECK-O4O-RETAIL-SAAS-FOUNDATION-V1 — 통합 개발 진행 보고

- 대상 WO: [WO-O4O-RETAIL-SAAS-FOUNDATION-V1](../work-orders/WO-O4O-RETAIL-SAAS-FOUNDATION-V1.md)
- 이 문서 하나를 계속 갱신한다 (ADR-0002 2.6). 구현하지 않은 기능은 완료로 표시하지 않는다.
- 상태 표기: **완료**(실행 시험 통과) · **부분** · **미착수**

## 갱신 이력

| 날짜 | 범위 | 요약 |
| --- | --- | --- |
| 2026-12-20 | 잘린 판매 자료 저장 방지(개발 1, 공용 #37) | #31 조사에서 찾은 무결성 결함: 매장 PC 엑셀 읽기가 기본 500줄만 읽으면 잘린 표도 '판매·재고 수집으로 보내기'·저장이 돼, 마지막 날 판매가 빠진 채 그 기간 기록을 바꿀 수 있었다. **수정**: 서버가 가져오기 때 연결된 PC 업무 결과(연결 프로그램이 센 전체 줄 수·잘림 표시)를 보고 끝까지 읽지 못했으면 `STORE_DATA_SOURCE_TRUNCATED` 로 거절(기존 기간 기록 그대로, 화면을 거치지 않은 요청 포함). PC 결과는 잘렸으면 판매·재고로 보내기 대신 '파일 전체 다시 읽기'(최대 2000줄) 또는 2000줄 초과 시 POS 에서 기간을 줄여 다시 내보내라고 안내. 판매·재고 화면은 잘린 표(예전 경로·브라우저 5000줄 초과 포함)를 저장하지 못하게 막고 안내. 미리보기·취급상품 정리·256KB 초과 실패 처리는 그대로. 웹 화면에 xls 선택지는 재현되지 않음(공용 계약은 그대로). 시험: API `store-data-pc`(실제 연결 프로그램·가상 CSV: 500 정상·501 거절·기존 보존·전체 다시 읽기 후 교체·2000 정상·2001 거절·PC 외 정상 가져오기), 연결 프로그램 경계(정확히 한도=끝까지), e2e `pc-sales`(PC 결과 안내·보내기 숨김·판매 화면 저장 막힘·전체 다시 읽기 후 저장). 마이그레이션·환경변수·MCP 변경 없음 |
| 2026-12-20 | 매장 업무 전 과정 점검·결함 정비(개발 2, o4o-management #32) | **정상**: 취급상품·거래장·판매·재고 권한이 화면과 서버에서 같음, 다른 사업체 자료 안 보임, 할 일 신호마다 탭이 있음, 발주 추천 → 발주 연결, 휴대폰 표준 목록. **수정**: ① 알림 누르면 열 탭이 없던 종류(고객 문의·상담 요청·구독·계약 해지·공급 제안·마감 임박 캠페인)를 해당 탭으로 ② 업무 탭을 옮길 때 앞 목록의 검색·거르기 조건이 주소에 남아 다음 목록에 섞이던 것 ③ 바코드 검색에서 UPC-12·0으로 시작하는 14자리를 저장값(13자리)으로 맞춰 찾음(상품 검색·취급상품) ④ 할 일 'PC 확인 대기' 건수가 다른 사람이 요청한 업무까지 세던 것(목록처럼 내가 요청한 것만, AI 업무 요약 도구는 값만 바뀌고 계약 그대로) ⑤ 방문 예약을 메시지 없이 확정해도 '답장 기다림'으로 남던 것 ⑥ 엑셀 추가 다시 시도 뒤 성공한 상품이 계속 실패로 보이고, 새 파일을 열어도 앞 실패 목록이 남던 것 ⑦ 판매 수량 0·소수 허용 → 1 이상 정수, 날짜 열 없이 여러 날 기간이면 안내하고 저장 막음 ⑧ 발주·받은 발주 처리 실패(다른 사람이 먼저 처리) 뒤 화면이 옛 상태로 남던 것 → 다시 불러옴 ⑨ My Home 내 알림(문의 답장·반려·직원 승인)에 이동 링크 ⑩ 홈페이지 콘텐츠 '게시 중'이 완성 전·홈페이지 꺼짐도 게시로 보이던 것 ⑪ POP 상품 고르기에 취급하지 않는 상품이 나와 만들기 실패하던 것. **판단 필요**: 받은 발주 탭에 취소·거절·배송 완료 거르기 없음, 알림이 기록이 아닌 탭만 엶, '받음' 표기가 매장 수령 확인 전에도 쓰임, 처리 완료로 닫아도 예약 상태 유지·닫힌 문의에 답장해도 다시 안 열림, 상품 QR 이 미게시 콘텐츠를 가리킬 때 '켜짐' 표시(스캔 410)·TV 편성 시간 미반영, 콘텐츠 공개 주소를 웹에서 볼 곳 없음, 상품 검색 50건 제한 안내 없음, 거래장 충돌 뒤 다시 불러오기·상세에서 줄 추가/삭제 없음, 거래장 CSV 에 문서 종류 없음, 발주 추천이 재고 기록 기준만, retailtok 계약 해지 알림 문구, 판매·재고 수집 켜기 단계가 관리자에게도 보임. 시험: PC 확인 대기 건수·예약 확정 답장 상태·UPC 검색 API 시험. **운영 확인 남음(4-2)**: 실제 POS 파일·바코드 스캐너 값, 휴대폰 실기기 알림 이동 |
| 2026-12-20 | MCP·매장 PC 점검 결함 고침(개발 1, 심사본 무관분) | IR 6장 D2·D3·D4·D5·D9·D12 고침, D6 은 확인 결과 결함 아님. AI 파일 형식 xlsx·csv·txt(PC 가 못 읽는 xls 제외), 256KB 넘는 PC 결과는 거절 대신 `PC_RESULT_TOO_LARGE` 실패로 기록(같은 업무 반복 방지), 확인 대기·대기열 PC 업무와 확인 대기 절차는 하루 지나면 `PC_EXPIRED` 취소, 다시 연결한 PC 를 지정 PC 로, 문서 생성 판정 서버와 일치, 일회용 연결 코드 보관 정리. 연결 프로그램 **0.6.1**: 결과 전송이 서버·네트워크 오류면 두 번 더 보냄. 마이그레이션·환경변수 없음. **배포 뒤 할 일**: pc-agent-release 로 0.6.1 배포(대표자 승인). D1·D7·D8·D10 은 PlayMCP 결과 뒤 |
| 2026-12-20 | 첫 이용 흐름 전수 조사·정비(개발 2, WO-O4O-RETAIL-FIRST-USER-JOURNEY-V1) | **정상 구현**: 역할별 시작 화면 → 가입(`?next=` 유지, 소셜 포함), 사업체 종류 자동 선택(바꿀 수 있음), 신청 항목 5개 모두 뒤에서 쓰임, 참여 약관 없으면 막지 않고 있으면 판 ID 확인, 운영자 대기 건수와 승인 목록 같은 조건, 승인·반려·보완 요청·처리 이력, 승인 알림 링크, 업무 공간 진입·새로고침 유지·남의 사업체 주소 안내, 여러 사업체 전환, 직원 초대(가입·인증을 거쳐도 초대 유지), 처음 시작하기 단계 링크, 빈 화면 안내. **수정**: ① 이메일 가입 인증 링크가 `/?verified=1` 고정 → 가려던 곳(`next`, 없으면 My Home)으로, 인증 전 로그인 때 다시 보내는 메일도 같음 ② 같은 회원·같은 종류·같은 이름의 승인 대기 신청 중복 막음(409, 여러 매장은 이름이 달라 가능) ③ 반려 사유가 닫힌 사업체 알림에만 있어 화면에서 못 보던 것 → My Home '내 알림'(`org.rejected`, 메일은 기존 알림 하나만)에 남기고, 종료 화면·My Home 목록에 사유 위치와 다시 신청 링크 ④ 보완 요청을 받아도 승인 전이라 사업체 정보를 못 고치던 것 → 보완 응답에서 신청 정보를 고쳐 보냄(바뀐 칸만, 이력엔 항목 이름만) ⑤ 승인 대기 화면에 보완 요청은 My Home 에서 본다는 안내 ⑥ 승인 목록 업무 상태 거르기 때 '대기 N곳'과 행 수가 달라 보이던 것 표기 ⑦ retailtok(캠페인 꺼짐)에서 업무 공간 선택에 '크리에이터'가 보이던 것 ⑧ 직원 초대 '링크 복사'를 대표 주소로. 시험: 공급자 시작 화면→가입→인증→신청 화면 복귀→신청→중복 안내→승인→업무 공간을 잇는 화면 시험, 반려 알림·재신청·중복·보완 정보 API 시험. **추가 결정 필요**: 신규 신청 즉시 운영자 알림(지금은 하루 한 번 요약 메일·운영 홈 건수, 새 알림 체계는 만들지 않음 원칙), 사업자등록번호 중복 허용 여부, 업무 공간 안 탭 이동의 뒤로 가기(지금은 주소만 바꿔 뒤로 가면 공간 밖으로), retailtok 공개 메뉴의 크리에이터 안내(`/start/creator`, 시작 단추는 My Home 으로). **운영 확인 남음(4-2 통합 시험)**: 실제 메일의 인증 링크 복귀(업무 공간 주소에서 시작한 가입 포함), Google·카카오 가입 뒤 복귀, 반려·보완 요청 메일 수신 |
| 2026-12-20 | MCP·매장 PC 전수 점검(개발 1, WO-O4O-MCP-PC-INTEGRATION-REVIEW-V1, 조사·문서) | [IR-O4O-MCP-PC-INTEGRATION-REVIEW-V1](../investigations/IR-O4O-MCP-PC-INTEGRATION-REVIEW-V1.md). 공통 20개 도구별 업무·권한·연결 흐름, 전환 때 빠지는 업무(분석 조회·공급자·협업체, 쓰기 11개), 매장 PC(로컬 SQLite 없음, 결과는 서버 30일), 업무 시나리오 7개. 결함 13건(D1 PC 확인 대기를 할 일·알림에 안 띄움, D2 AI 엑셀 형식 xls 불일치, D3 큰 결과 전송 실패 원인 안 보임 등)은 기능 변경 후보로 결정 대기(K1~K5). 현행 문서의 틀린 도구 수·범위·설명 21곳 수정(reference 생성 원본, ADR-0003, 플러그인 README, PlayMCP·PC 계획 문서, CHECK 2장·4-2 의 `program.run`·업데이트 방식), 과거 심사·이력은 보존. 기능·운영 MCP·심사본 변경 없음 |
| 2026-12-20 | 사업 참여 약관 운영 적용(병합·배포, 대표자 실행) | #183 `policy-participation-audience` 를 o4o-retail-ops 에서 미리보기 → `--apply`. 매장·공급자·협업체·크리에이터 제1판(2026-12-20 시행) 생성, '전체 회원' 1판은 2026-12-19 로 종료. 공개 API `/api/public/participation-policies/{store,supplier,cooperative,creator}` 각 1건 확인. retailtok 은 참여 약관이 없어 실행하지 않음. **사람 확인 완료(대표자 2026-12-20)**: 매장 신청 화면(`/my/services?apply=store#apply`)에 사업 참여 약관 제1판 상자와 동의 칸이 나오고, 체크 전에는 신청하기가 꺼짐 |
| 2026-12-20 | 서비스 시작 전 문서는 덮어쓰기(대표자 지시, 문서) | CLAUDE.md·AGENTS.md 에 규칙 추가: 정식 서비스 시작 전 약관·방침·동의 문구·심사 문서·운영 안내서는 개정안·새 판·사전 공지 기간 없이 기존 문서를 고친다. 매장 PC 업무의 외부 AI 전달 범위는 따로 만든 개정안 문서를 지우고 [PRIVACY-POLICY-V2-FINAL-DRAFT](../legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md)에 덮어씀(2-3 사실, 제2조 ①④, 제17조 ②③, English Summary, 4장 '제1판 바로 교체'). 남은 것: 운영 약관 관리는 시행 중인 판이 있으면 7일·30일 전 게시를 요구해 바로 교체가 안 됨(교체 스크립트 또는 서버 보완 필요) |
| 2026-12-19 | 상용 준비 조사 판정 형식 보완(개발 2, 문서) | IR-O4O-RETAIL-SAAS-READINESS-V1 에 작업지시서 15장 6항목 판정(유료 SaaS 제공 **불가**, 신규 업무 시작 **조건부**, 상용화 증빙 **불가/판단 보류**, 신청 준비 **조건부**, 필수 해결 P0, 추가 개발 불필요 **가능**), 공고 필수 요건·평가 참고·내부 개선 구분, 가입·매장 세부 행(비밀번호 재설정·로그인 유지·소셜 실패 복귀·기존/신규·여러 사업체), 후속 조치 현황(#181 배포, #183 운영 적용 대기, 가격 미등록 재확인) 추가 |
| 2026-12-19 | #188 배포 확인(문서) | 병합 9a3cb30, o4o-retail·retailtok 배포. PlayMCP 심사본 tools/list·initialize 배포 전과 바이트 동일, `chatgptTools` 55, `/mcp` 무토큰 401, `.well-known` 그대로. `MCP_TOOLSET` 미설정 유지. 동의 화면 PC 칸은 4-2 에 로그인 확인 항목으로 추가 |
| 2026-12-19 | 공통 20개 PC 업무 범위·전달 자료·별도 동의(개발 1, 대표자 지시: ChatGPT 도 같은 20개, 범용 실행기 기준 충족) | **PC 허용 업무 고정**(`AI_PC_TASKS` 8종: 파일 목록·엑셀 읽기·창 확인·창 요소·웹 열기·창 앞으로·창 입력·요소 누르기, `system.info` 제외). `request_pc_task` 가 자유 `input` 객체 대신 업무별 이름 붙은 칸만 받음(maxRows 1~100, https 주소, 서버 엄격 검사). **AI 로 가는 결과 줄이기**(`aiResult`): 파일 목록은 엑셀·CSV 이름·수정일 최근 20개(크기·경로·다른 형식 없음), 엑셀은 최대 100행·전화/이메일/주민/카드 번호 `[가림]`, 입력 글자 되돌려주지 않음. 웹 화면은 원본 그대로. **지금 일반 채널(Claude 등) `get_pc_task`·`get_pc_run` 에도 바로 적용**(배포 즉시). **동의 화면 ‘매장 PC 사용(선택)’** 따로 체크(기본 꺼짐, 안 하면 `pc:use` 없이 연결·PC 도구 `SCOPE_REQUIRED`), 보내는 것·안 보내는 것 표시. 약국 조사: Service Connect 는 PC 없이 승인, PC 포함 62개는 심사 중(선례 아님) — 고정 업무 목록·상태만 저장은 들이고 원본 200행 반환은 들이지 않음. 개인정보 처리방침은 2026-12-20 [제2판 최종안](../legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md)에 덮어써 반영(제2조 ④ 부정확한 문구 바로잡기 포함, 별도 개정안 없음). 시험: unified20(고정 목록·자유 입력 거절·100행/20개·가림·웹 원본·동의 없을 때 막힘·가림 단위 시험), e2e consent(체크 안 하면 `pc:use` 없음, 체크하면 추가). API 704·e2e 통과. 마이그레이션·환경변수 없음. PlayMCP 심사본·운영(17) 변경 없음 |
| 2026-12-19 | 외부 AI 공통 MCP 20개 준비(개발 1, 대표자 결정: 모든 외부 AI 연결에 공통 17 + PC 3) | 운영 동작은 그대로(`MCP_TOOLSET` 미설정: ChatGPT 55·일반 62·PlayMCP 17). 스위치 값을 `unified` 하나로(옛 `common` 값 없앰): 켜면 ChatGPT·일반(Claude 등)·PlayMCP·retailtok 이 같은 20개 정의·AI 안내문을 받는다(`toolsetOf`). PC 도구 5→3(`mcp/tools/pc-common.ts`): `request_pc_task` 가 업무 하나(kind) 또는 저장된 절차(procedureId) 중 하나(`PC_REQUEST_INVALID`), `get_pc_task` 가 업무·절차 실행 결과를 함께 본다. 업무 함수·사람 확인·권한 그대로, 새 업무 기능 없음. 안내문 「공통 PC」 칸 추가. 전환하면 ChatGPT 도 `pc:use` 동의로 PC 도구 사용. 웹 안내: 첫 업무 'PC 연결'과 AI 연결 PC 예시가 `chatgptTools` 를 따름(지금은 'Claude 등, 지금 ChatGPT 연결에는 없음'), ChatGPT 에 PC 가 없다는 문구는 전환 때 저절로 빠지게. 시험: unified20(세 채널 바이트 동일·20개·기본값 그대로·ChatGPT/PlayMCP 실제 호출·PC 요청 두 경로·결과 보기), 기존 common-mcp·review-common17·getting-started 를 unified 로, e2e 예시 전환. 영향(ChatGPT 빠짐 45·새 10, 일반 빠짐 47·새 5, PlayMCP +3, 웹·내장 AI·PC 프로그램 무영향)·심사 위험(OpenAI 범용 실행기 기준, 방침 PC 문구, `pc:use` 범위, PlayMCP 재심사)·정리 범위는 [MCP-COMMON-20-SWITCH-V1](../operations/MCP-COMMON-20-SWITCH-V1.md). PlayMCP 심사본·운영 변경 없음 |
| 2026-12-19 | ChatGPT 공통 17개 전환 준비(개발 1, WO-O4O-RETAIL-MCP-COMMON-17-V1) | 운영 동작은 그대로(`MCP_TOOLSET` 미설정, ChatGPT 55·일반 62). 웹 안내가 전환을 저절로 따라가게: `/api/public/ai-connect` 에 지금 ChatGPT 도구 이름(`chatgptTools`) 추가, 처음 시작하기 첫 업무(`firstTaskDefs.tool`)와 My Home 'AI 연결' 업무별 예시가 그 도구가 있을 때만 'ChatGPT 에게' 안내(전환하면 공급자·협업체 첫 업무는 웹 업무, 고객 문의·매장 찾기 예시 표시). 두 상태 모두에서 맞는 문구로: 매장 첫 업무 발주 예시('자주 주문하는 상품으로'), ChatGPT 쓰기 안내('판매가 바꾸기'), 공개 /ai '맡길 수 있는 일'. 17개 제출 묶음 `mcp.json` 은 17개가 쓰는 동의 범위만(`ledger:read`·`content:read` 뺌). 시험: retailtok 17개와 서비스 이름만 다르고 정의 동일, 동의 범위=도구 정의, 예시 도구 이름 실재, MCP_TOOLSET=common 에서 공급자 첫 업무 웹 전환, e2e 예시 전환. 영향 조사(빠지는 45·새 7, 웹·PC·PlayMCP·retailtok 무영향, **환경변수 전환은 일반 연결도 22개로 바꿈**)와 55개 정리 범위는 [CHATGPT-COMMON-17-SWITCH-V1](../operations/CHATGPT-COMMON-17-SWITCH-V1.md) 2-1·2-2. 새 MCP 도구 없음, PlayMCP 심사본 변경 없음 |
| 2026-12-19 | 사업 참여 약관 적용 대상 바로잡기(개발 2, 대표자 지시: 관리 화면이 아니라 코드로) | 운영 o4o-retail 의 '사업 참여 약관 · 전체 회원 1판'(2026-12-17 시행)은 신청 화면이 유형별로 찾아 매장·공급자·협업체·크리에이터 신청 때 동의를 받지 못했다(retailtok 은 참여 약관 없음). **운영 스크립트** `policy-participation-audience`(미리보기 → `--apply`, 다시 실행해도 같음): 같은 제목·본문·해시로 네 대상 제1판(최초 제정, 오늘 시행) 게시, 전체 회원 판은 지우지 않고 어제로 적용 종료(원문·동의 기록 보존, DB 원문 잠금 규칙 안), 감사 기록 `policy.participation_audience`. 본문이 매장·공급자·협업체·크리에이터를 함께 다루는 글이라 네 대상 모두 같은 글. 개별 통지·다시 동의 없음(다음 신청 때 동의). **재발 방지**: 공통 `participationAudiences`, 초안 저장 API 검증(참여 약관 + 전체 회원 = 400), 게시 때도 막음(`POLICY_AUDIENCE`, 예전 초안), 관리 화면 대상 목록에서 '전체 회원' 뺌(참여 약관 고르면 '매장'으로). 시험: policy-participation-audience(미리보기·적용·재실행·API·게시 거절). 마이그레이션·환경변수 없음. **운영 작업**: 대표자 `o4o-retail-ops` 미리보기·적용(DEPLOY 문서). **운영 미확인**: 적용 뒤 `/api/public/participation-policies/store` 에 1판, 매장 신청 화면 동의 칸 |
| 2026-12-19 | 상용 준비 조사 운영 확인 반영(개발 2, 문서) | IR-O4O-RETAIL-SAAS-READINESS-V1 5장: 대표자 Cloud Shell 읽기 전용 결과. 토스·빌링 암호화·Gemini 키, `RETENTION_PURGE_ENABLED`, `SUBSCRIPTION_ENFORCEMENT` 모두 없음(결제·내장 AI·자동 삭제 꺼짐 확정). 갱신 결제 Scheduler `o4o-retail-billing-renew-daily` 04:10 등록됨. 토스 키가 없으면 결제 클라이언트가 없어 청구 경로가 없다(코드 확인). Cloud Monitoring 경보 0개 → 만들지는 대표자 판단(P2). 매장 참여 약관: 대상 '매장' 최초 제정판 게시만 하면 되고, '전체 회원' 판은 회원을 막지 않으므로 그대로 둔다(철회 불가, 새 판은 통지·강제 동의 없음) |
| 2026-12-19 | 상용 준비 조사 결함 3건 수정(개발 2, IR-O4O-RETAIL-SAAS-READINESS-V1 P1-1·2) | ① 결제 실패(past_due) 상태에서 해지하면 결제되지 않은 기간이므로 **바로 만료하고 재시도를 멈춤**(`billing/service.ts`, 해지·환불 정책 제4조). 화면은 이 상태에서 '지금 해지(재시도 중단)' + 확인 창, 만료·구독 전에는 해지 단추를 숨김 ② 계약 해지 신청(`stopRenewal`)이 past_due 구독도 만료시켜 재시도 결제를 멈춤(`contract.ts`) ③ 발주 추천 일평균을 **판매 자료가 있는 날 수**로 나눔(자료 없는 날을 판매 0으로 세지 않음), 자료 있는 날이 기간보다 적으면 안내(`store-data.ts`, 응답 모양 그대로·`notes` 에 한 줄). 시험: billing(재시도 중 해지 → 만료·추가 청구 없음), contract(재시도 중 계약 해지 → 만료), store-data(7일 중 3일 자료 → 3으로 나눔·안내). API 전체 688 통과. 마이그레이션·환경변수·MCP 변경 없음. **운영 미확인**: 실제 토스 결제 실패 상태(결제 가동 후) |
| 2026-12-19 | 상용 SaaS 준비 상태 전수 조사(개발 2, WO-O4O-RETAIL-SAAS-READINESS-V1, 문서) | [IR-O4O-RETAIL-SAAS-READINESS-V1](../investigations/IR-O4O-RETAIL-SAAS-READINESS-V1.md). 기준 커밋 928d0fb. **종합: 기능은 상용 수준에 가깝지만 결제를 받을 수 없음.** 운영 `/api/public/pricing` `priceWon: null`(월 이용료 미등록), 토스 미가동(문서 기록·운영 값 확인 불가), 갱신 결제 Scheduler 등록 미확인 → P0. 토스 키를 넣으면 구독 제한이 자동으로 켜지므로 가격 등록·기존 매장 정리 뒤 켤 것. **오류 확인**: 결제 실패(past_due) 상태 해지 예약 불가(`billing/service.ts:551`), 계약 해지가 past_due 재시도를 멈추지 않음(`contract.ts:81-86`), 발주 추천이 자료 없는 날을 판매 0으로 평균(`store-data.ts:268`). 홈페이지 소개에 판매 분석·발주 추천·고객 문의 누락, 매장 참여 약관이 '전체' 대상이라 매장용으로 안 잡힘. 시험: API 686·e2e 108·PC 30 모두 통과. 운영은 공개 화면·API 만 읽음. 제품 코드 변경 없음(수정은 팀장 검토 후 결정) |
| 2026-12-19 | My Home 매장 찾기 메뉴(개발 1, 공동 매장 찾기 후속) | My Home 메뉴 첫 묶음(내 홈·알림·내 문의 아래)에 ‘매장 찾기’(`/find`) 추가. 같은 메뉴를 PC 옆 메뉴·태블릿/휴대폰 ‘전체 메뉴’가 함께 써 일반 회원·사업 참여 회원 모두 PC·모바일에서 보인다. ‘내 문의’ 상단 ‘매장 찾기’ 단추는 그대로. 새 화면·MCP·관리 기능·환경변수·마이그레이션 없음. **시험**: e2e find.spec(문의 뒤 My Home 메뉴 → `/find`), spaces.spec 휴대폰 전체 메뉴에 `/find` 링크. **공동 매장 찾기 잔여 점검**: 서버·화면·진입 4곳(대표 홈·매장 홈페이지·My Home 메뉴·내 문의) 완료, 운영 API 확인 완료. 남은 것은 4-2 의 실제 사람 시험(상대 서비스 매장 문의 → 그 서비스 로그인·첫 동의 → 원래 문의 화면 복귀, 휴대폰)과 별도 작업인 o4o-retail 회원 카카오 로그인뿐 |
| 2026-12-19 | 공동 매장 찾기 배포 확인·PlayMCP 심사 접수(문서) | **#175 두 서비스 배포(554c5c4) 확인**(병합·배포 세션): retailtok `/api/public/stores?q=보리차` 200(시범매장), `/api/public/find` 양방향 200·`peerFailed:false`, `/find` 200, 기존 주소·`.well-known` 4종·`/mcp` 무토큰 401·도구 17개(양쪽) 그대로. 남은 운영 확인: 상대 매장 문의 → 그 서비스 로그인·첫 동의 → 원래 문의 화면 복귀(실제 사람 시험)·휴대폰 화면. **PlayMCP 심사 요청 접수**(2026-12-19 16:40경, 대표자): 콘솔 '심사 중'·Tools 17, 심사 결과 전까지 도구 이름·설명·동작 변경 금지. 참고: 시범매장 주소 비어 있음(반려 시 보완) |
| 2026-12-19 | 공동 매장 찾기 개발(개발 1, WO-O4O-RETAIL-JOINT-STORE-SEARCH-V1, IR 2안) | **완료(자동 시험)**: ① 서비스마다 자기 공개 매장 찾기 `GET /api/public/stores?q=`(매장명·홈페이지 제목·소개·공개 주소·공개 상품명, 상품은 상품 목록을 게시한 홈페이지만, 띄어 쓴 낱말 AND, 최대 20곳, 공개 기준은 sitemap 과 같음: 켜짐·운영 중·시험 아님·이용 제한 아님, 공개 값만 — 내부 ID·전화 없음) ② 합치기 `GET /api/public/find?q=`: 자기 결과 + 상대 서비스 `/api/public/stores` 한 번(1.5초 제한, 실패·지연·이상한 응답이면 자기 결과만 + `peerFailed` 안내, 상대 줄은 모양 검사·http(s) 링크만). 상대 쪽 `/stores` 는 다시 부르지 않음(순환 없음) ③ 화면 `/find`(대표 주소, 로그인 불필요): 표준 목록(ListWorkspace+DataTable), 검색어 주소 유지(`find.q`), 매장명·소개(여러 줄 3줄까지)·지역·서비스·관련 공개 상품, 매장명=그 서비스 홈페이지, 행 ‘문의하기’=그 서비스의 기존 문의(로그인·가입·첫 동의 뒤 원래 매장 문의 화면 복귀), 결과 없음·일부 못 불러옴 안내, ‘재고는 매장에 문의’ ④ 진입: 대표 홈 ‘매장 찾기’, 매장 홈페이지 바닥 ‘다른 매장 찾기’. My Home ‘내 문의’ 상단 ‘매장 찾기’(#160 병합 뒤 그 위에 붙임) ⑤ 홈페이지 소개 입력을 여러 줄(6줄)로, 글자 수·안내 문구(‘고객이 매장을 쉽게 찾을 수 있도록…검색에도 사용됩니다’), 기존 소개 유지(구조 변경 없음). 서버 기본 홈페이지 소개 줄바꿈 표시 ⑥ 환경변수 `PEER_SERVICE_ORIGIN`(선택, 운영 https·출처 형식 검사): deploy.yml=`https://retailtok.co.kr`, deploy-retailtok.yml=`https://o4o-retail.co.kr` 고정 ⑦ 요청 제한 `store-search` 분당 300. **시험**: API `joint-store-search.test.ts` 11개(상품 목록 미게시 상품 제외·AND·비공개/중지/시험/구독 제한 제외·공개 값만·실제 두 서비스 서버 합치기와 순환 없음·같은 slug 두 서비스 구분·상대 3초 지연 시 2.5초 안 자기 결과·상대 500/이상 응답·위험 링크 버림), e2e `find.spec.ts`(찾기 → 문의하기 → 로그인 → 만 14세 확인 → `/my/messages?store=` 복귀 → 문의 보냄), design.spec 화면 폭에 `/find`. ChatGPT·PlayMCP 계약 시험(chatgpt-contract·retailtok-mcp-name·playmcp-demo17·mcp-check) 그대로 통과, `publicDirectory`·`publicProductSearch`·OAuth 변경 없음. 마이그레이션 없음. **운영 미검증**: 4-2 ‘공동 매장 찾기’ |
| 2026-12-18 | My Home 공통 정비 · 개발 2 | PC 그룹 메뉴·태블릿 전체 메뉴·모바일 하단 5개. 일반 회원 내 문의, 사업체별 역할·처리할 일·알림, PC 설정과 AI 계정 상태. 홈 조회로 읽음 처리하지 않음. 매장 찾기(B안)는 별도 개발 후 일반 회원 하단 두 번째 교체. 신규 API·DB·MCP 변경 없음. 운영 미검증: 두 서비스에서 모바일 뒤로 가기, 역할 변경·이용 제한, 실제 연결 상태 및 복수 사업체 전환 확인. 약국 인계는 개인/사업체 알림·업무 분리, 소속 수에 따른 이동, 메뉴 접근성을 기준으로 하며 약국 소스는 변경하지 않음. |
| 2026-12-19 | PC 연결 프로그램 0.6.0 배포 전 검토: 자동 복구 시 연결 유지(개발 2) | **조사**: 0.6.0 이 시작하자마자(서버 통신 전) 0.5 의 `config.server`·`credential` 을 지워, 확정 전에 멈춰 실행기가 0.5 로 되돌리면 0.5 가 '아직 연결되지 않았습니다'로 멈춤(매장이 다시 연결해야 함). **수정(0.6.0 배포 전, 판 번호 그대로)**: 0.5 설정은 새 형식에 복사만 하고 원본은 그 서버와 통신 성공(확정) 뒤 정리, 남은 원본이 그 서버의 최신 연결(되돌린 0.5 에서 다시 연결한 경우 반영), 서버 거절·같은 서버 재연결 때 원본도 지워 해제된 자격증명이 살아나지 않음. 새 기능·관리 장치 없음. 시험: 연결 프로그램 30(새 3: 확정 전 멈춤→0.5 복구 뒤 연결 유지·확정 뒤 정리·해제 자격증명 부활 방지). **실제 운영 미검증(4-2)**: 실제 PC 0.5→0.6 자동 업데이트 |
| 2026-12-18 | PC 연결 과정 정비(개발 2, WO-O4O-RETAIL-PC-CONNECTION-V1) | **조사 결과**: ① 연결 코드를 설치 전에 받아 2분이 지나기 쉬움 ② retailtok 배포(deploy-retailtok.yml)에 연결 프로그램 판 정보(`PC_AGENT_*`)가 없어 설치 파일 링크 없이 '설치 파일' 글자만 보이고 자동 업데이트도 없음, pc-agent-release 는 o4o-retail 서비스에만 새 판을 알림 ③ 설치 프로그램 기본 서버가 o4o-retail.co.kr 이라 retailtok 은 PowerShell 명령을 직접 입력해야 함 ④ 두 서비스가 설치 폴더·자격증명 파일·예약 작업을 함께 써서 한 PC 에서 다른 서비스로 연결하면 앞 연결을 덮어씀. **해결**(약국 한 번 연결 방식 계승·단순화): 연결 프로그램 **0.6.0** — 서버마다 연결·자격증명을 따로 두는 한 설치본(0.5 설정은 자동으로 옮김, 한 서비스 연결이 거절돼도 그 연결만 지움), 127.0.0.1:47831 **연결 창구**(`local.mjs`: 서비스 주소 Origin 만, 같은 서비스 서버로만, 일회용 nonce, 연결 코드 외 아무것도 받지 않음), 설치 창은 서버 지정 없이 코드만 넣으면 맞는 서비스를 찾음, **한 번 실행하는 설치 파일** `o4o-pc-agent-<판>-setup.cmd`(배포판 zip 을 실은 자기 풀림 cmd, sha256 확인). 화면: **[PC 연결]** → 이 PC 에 프로그램이 있으면 바로 연결(이미 이 사업체에 연결됐으면 알림) → 없으면 설치 파일 받기·한 번 실행·자동 연결(2초마다 10분) + 연결 코드(4자리씩 표시·코드 복사·별도 보관 안내·남은 시간 mm분 ss초·새 코드 받기), 파일이 없으면 '준비 중' 안내, 브라우저가 로컬 네트워크 접근을 막으면 안내. 서버: 공개 배포 경로에 `-setup.cmd` 허용, `GET /api/org/pc` 에 `agentSetupUrl`(0.6.0 이상 판만) 추가(**넓히기**, 소비처 Pc.tsx 하나). 배포: deploy-retailtok 이 O4O Retail 공개 버킷 `agent/latest.json` 을 읽어 같은 판 정보를 씀, pc-agent-release 가 설치 파일도 올리고 retailtok 서비스에도 새 판을 알림. 시험: 연결 프로그램 27(새 5: 주소 판단·옛 설정 옮김·서비스 따로 연결·창구·설치 파일), API pc-update(설치 파일 경로·주소), e2e pc-connect(실제 연결 프로그램을 띄워 화면 자동 연결·이미 연결됨). 마이그레이션 없음. **배포 뒤 할 일**: pc-agent-release 로 0.6.0 배포(대표자 승인). **실제 운영 미검증(4-2)**: Windows 에서 setup.cmd 내려받기 경고·SmartScreen·실행, Chrome 로컬 네트워크 접근 허용 창, 0.5 설치본의 0.6 자동 업데이트 뒤 연결 유지, 한 PC 에 두 서비스 연결 |
| 2026-12-18 | 잔여 비표준 목록·거르기 조건 정비(개발 2, WO-REMAINING-LISTS-DESIGN) | **전체 조사(두 서비스 공통 화면)**: 직접 `<table>` 은 0(점검 스크립트), 남은 반복 행 목록과 주소에 남지 않는 거르기 조건을 추림. **표준 목록으로 바꿈**: My Home 문의·개선 요청의 운영자 문의 내역(상태 거르기, 행 아래 내용·답변), 매장 협업체 공지(받은 공지, 행 아래 본문), 커뮤니티 공지·소식·자료(종류 거르기), 매장 판매 매장 모집(검색·거르기, 행 메뉴 신청하기·신청 취소, 신청 양식은 목록 밖). **거르기 조건을 주소에 남김(useListQuery)**: 콘텐츠 자료함 상태, 거래장 상태 탭, 직원 호출 탭, 포럼 글 검색, 조합 찾기·공급 제안 상태·조합 발주 집계 기간, 관리자 상품 정정 요청 상태·AI 이용 월·이용실적 기간. **점검 강화**: check-design 8번(목록 `filters` 가 있는 화면은 useListQuery, 찾아서 고르는 도구·안내만 둔 곳은 예외 파일), 바꾼 목록 4곳을 표준 표 필수 목록에 추가. 시험: e2e list-workspace(문의 내역·공지 소식, 1280·390, 주소 보존·새로고침 유지), e2e 전체 104 통과. **목록으로 두지 않은 것(기준서 12장 ‘목록이 아닌 것’)**: 크리에이터 캠페인 둘러보기·공급자 캠페인 지원자 카드(카드 안 지원·대화·제출 양식), 알림·보완 요청 안내, 상품 찾기(등록할 상품 검색). **조율**: My Home 메뉴 B안 #160 과 겹치지 않게 MyHome.tsx 는 건드리지 않음. API·DB·배포 설정 변경 없음. **운영 미확인**: 실제 계정 화면 |
| 2026-12-19 | 공동 매장 찾기 사전 조사(개발 1, 팀장 지시) | **조사·구현안만, 코드 변경 없음.** [IR-O4O-RETAIL-JOINT-STORE-SEARCH-V1](../investigations/IR-O4O-RETAIL-JOINT-STORE-SEARCH-V1.md). DB 변경 없이 가능(제목·소개 500자·주소·공개 상품명이 이미 있음). 권장 2안: 서비스마다 공개 매장 JSON 하나 + 서버가 상대 JSON 을 1.5초 제한으로 합치는 공개 찾기 화면(실패 시 자기 결과만), 환경변수 1개. 상대 서비스 문의는 기존 흐름(홈페이지 → 문의 → 소셜 로그인·가입 → 동의 → 원래 매장 복귀)으로 이미 동작, 회원 통합·동기화 불필요. MCP 17개·ChatGPT 계약 불변(`publicDirectory` 는 고치지 않고 새 함수). **결정 대기**: 2안/1안(팀장). **외부**: o4o-retail 회원 카카오 로그인 연결 |
| 2026-12-19 | PlayMCP 심사 제출 준비 완료·문서 현행화(개발 1) | **개발·운영 준비 완료, 심사 요청은 대표자 지시까지 보류.** 처음 시작 인스턴스 판단: '20분 쉬기'로는 표본을 못 얻음(인스턴스 2시간 넘게 유지), 배포 직후 새 인스턴스 첫 처리 51ms, Cloud Run 시작 확인 7일 10건 모두 첫 시도 성공 → 최소 인스턴스(비용) 없이 진행, 반려 때만 시작 시간 줄이기 → 심사 기간 최소 1. PLAYMCP-SUBMISSION-V1 에 **0장 대표자 수행 사항**(콘솔 확인 → 지연 인증 끔·Client ID 확인 → 정보 불러오기 → 1문장 확인 → 심사 요청 → 결과 전달 → 전체 공개) 추가, 1·2·3·5·6·8장과 CHECK 1-22 의 과거 '미확인·미실행' 줄을 현행화(클라이언트 A 는 12-17 에 이미 삭제됨을 바로잡음). 추가 기능 개발 없음. **남음**: 심사 요청(대표자), ChatGPT 17개 전환(승인 후) |
| 2026-12-19 | 홈페이지 기능 소개 보강(개발 2, IR-SAAS-READINESS P1-3) | **수정(문구만)**: `content.ts` 매장 시작 화면에 '판매 요약과 발주 추천'(POS 판매·재고 파일 → 계산값 → 공급자별 발주 초안), '고객 문의 응대'(문의·구비 요청·방문 구매 예약, 손님 연락처 받지 않음) 추가, '사진으로 거래장 쓰기'는 회원이 연결한 AI 가 읽고 연결이 없으면 요청문으로 다른 AI 를 쓴다고 명시. 첫 화면 '여기서 하는 일'에 '판매·재고 자료' 추가, '카메라 거래전표'에 AI 주체 명시. 구현된 기능만 적음(POS 직접 연결·내장 AI 판독 없음). **운영 확인 남음**: 반영 뒤 공개 화면 문구 |
| 2026-12-19 | PlayMCP 심사 준비 마무리(개발 1·병합 배포·대표자) | **운영 확인**: 서울 응답 시간 측정 통과(tools/list 평균 32ms·p99 101ms, find_stores 평균 24ms·p99 93ms, 이어진 호출 기준). 시험 8번('이미 등록' 정상)·9번(내용 넣은 문장으로 성공) 마무리, 9번 시험 문장은 마감일을 빼 확인 질문 없이 끝나게 함. 동의 화면 'retailtok PlayMCP 연결 요청' 확인, 남은 PlayMCP 클라이언트 하나(콘솔 값을 먼저 확인하고 지운다는 주의를 문서에 남김). **수정**: PlayMCP 점검 스크립트가 설명의 서비스 이름으로 O4O Retail 만 찾아 retailtok 주소에서 17개 모두 실패로 나오던 것 → 두 서비스 이름을 받게 하고 retailtok 주소 전체 통과 시험 추가. **남음**: 처음 시작 인스턴스 표본(8-4 ②), 심사 요청(대표자 승인) |
| 2026-12-19 | PlayMCP 비공개 시험(개발 1·병합 배포·대표자) | **운영 확인**: 시범 자료 `--rename --apply`(새 주소 200·옛 주소 404, 시범 소비자 생성), 콘솔 이름 `retailtok(리테일톡)`(식별자 `o4oRetail` 유지). PlayMCP AI 채팅(지연 인증 끔)으로 4장 문장 시험: 1~7·10 성공, 쓰기 도구는 모두 확인 질문 뒤 실행, 거절 3문장 정상, 오류 문구 없음, 코드 수정 없음. 9번은 문장에 내용이 없어 AI 가 되물음 → 시험 문장에 내용 추가. **결정**: 심사 요청 때 지연 인증 끔(켬이면 AI 채팅에서 회원 도구 401). 동의 화면 제목이 클라이언트 이름(O4O Retail PlayMCP)으로 나와 `retailtok PlayMCP` 클라이언트를 새로 등록·교체, 옛 B·probe-dev1·Secret 노출 클라이언트는 `oauth-client-remove` 로 삭제(노출 Secret 폐기 완료). **남음**: 8번 확인 뒤 결과·9번 새 문장 재시험(대표자), 국내 응답 시간 측정(8-4), 심사 요청(대표자 승인). 기록: PLAYMCP-SUBMISSION-V1 5-5 |
| 2026-12-18 | retailtok 이름 정리(개발 1, 대표자 결정) | PlayMCP 심사는 **retailtok 하나**로 하고 O4O Retail 은 다른 카카오 서비스로 연결한다. 시범 자료는 그대로 쓰고 이름만 바꾼다. **코드(#163)**: `APP_SERVICE=retailtok` 일 때 MCP 서버 이름 `retailtok`, 안내·도구 설명·제목의 서비스 이름 `retailtok(리테일톡)`, OAuth 리소스 이름 `retailtok MCP`. 도구 17개 이름·입출력 구조와 O4O Retail 의 ChatGPT·일반 도구 목록은 그대로(시험). 시범 자료 `retailtok 시범매장`·`retailtok 시범 공급자`·주소 `retailtok-demo`, 옛 자료는 `--rename` 으로 이름·주소만 바꿈. **문서(이 PR)**: PlayMCP 제출 문서(콘솔 이름·설명·대화 예시·시험 문장·클라이언트 이름)와 배포 문서 시범 자료 설명을 retailtok 기준으로. 이전 기록(이력·조사 문서)의 옛 이름은 그때 사실이라 그대로 둔다. **운영 미확인**: 배포 뒤 `--rename --apply`, 콘솔 이름·설명 변경과 '정보 불러오기' 재실행(대표자). MCP 식별자 `o4oRetail` 변경 여부는 콘솔이 허용할 때 대표자 판단 |
| 2026-12-18 | 사이트 정비 세션 2 · 두 매장 서비스 목록 | 회원 및 조회용 표도 현재 쪽 선택·상단 작업을 지원. 내 사업체·글·댓글, 홈페이지 콘텐츠, 보낸 공지 전환. 송장 파일과 부분 실패 재시도는 수동 선택과 분리. 로컬 타입·디자인 검사와 모의 브라우저 시험 통과. 실제 계정 및 운영 확인은 미실시. 약국 인계 사항은 공통 표의 현재 쪽 선택과 단건 열기, 게시 설정과 선택 분리. |
| 2026-12-18 | retailtok 처리방침·메일·관리자 화면(개발 2) | **retailtok 개인정보처리방침 빈칸 채움**(#152): 제6조 위탁(Google Cloud 서울 리전·Gmail 메일 발송), 제9조 국외 이전(Gmail, Google LLC 미국 등, 항목·목적·시기·방법·보유기간·거부 방법), 제15조 보호책임자. ChatGPT·Claude 연결이 없어 그 항목은 넣지 않음. `policy-reset-v1 --retailtok-privacy`(retailtok 에서만, 저장소 원문으로 새 제1판, 이용약관은 unchanged 로 동의 유지)로 게시, 운영 게시본이 저장소 원문과 같음 확인(시행 2026-12-18, '[게시 전' 0). 이제 `[게시 전 …]` 자리도 게시를 막는다. **retailtok 메일 켬**(대표자 결정): 비밀값 `retailtok-smtp-pass`(O4O Retail 값 복사)·`RETAILTOK_SMTP_USER`, 보내는 사람 이름 기본값을 서비스 이름으로(`EMAIL_FROM_NAME` 비우면 O4O Retail·retailtok). 대표자가 시험 메일 수신 확인(운영 확인). **관리자**: 약관 이름을 누르면 원문 보기(#149, 대표자 운영 확인), 시스템 상태 '시험 메일 보내기'(`POST /api/admin/system/test-mail`, 본인 주소로 1통, 감사 기록 `system.test_mail`)와 연동 설정은 배포 설정에서 바꾼다는 안내, 한 줄 거르기 입력칸이 세로로 늘어나던 CSS(#153). **로그인 뒤 대표 홈**(#144): retailtok 도 로그인 뒤 / 는 대표 홈, 업무 화면 '내 매장'. **심사 계정 주소**: `RETAILTOK_DEMO_EMAILS` 를 대표자 Gmail `+` 별칭(경영자·소비자)으로 — 대표자 본인 계정과 분리, 기존 경영자 계정은 같은 user id 로 메일만 변경(병합·배포). **운영 미검증**: 소비자 심사 계정 생성(다음 seed 실행), 회원 화면 로그인 뒤 동의 화면 |
| 2026-12-18 | 운영 확인: 메일·retailtok 카카오 로그인(개발 1·병합 배포) | **메일 발송 운영 확인**: O4O Retail·retailtok 관리자 시스템 상태에서 보낸 시험 메일이 각 서비스 이름·관리자 주소로 정상 수신. **retailtok 카카오 로그인 운영**: 클라이언트 시크릿 재입력(첫 값 불일치 KOE010) 뒤, kauth.kakao.com 연결 간헐 시간 초과(10초)가 있어 카카오 주소만 시도당 5초·연결 실패 시 2회 재시도(#154, `http/outbound-retry.ts`). 이후 카카오 콜백 0.38초 정상, 같은 이메일 기존 회원은 의도대로 자동 합치지 않음(account_not_linked) — 안내 문구를 현재 화면 경로(My Home → 내 정보 → 로그인 수단)로 고침. **운영 확인(같은 날)**: 데모(심사) 경영자 계정 로그인 메일을 대표자 카카오 메일에서 별칭 주소로 옮김(운영 작업 `user-email-change`, #156 — 같은 user id·비밀번호 유지) → 대표자 카카오로 새 회원 가입·로그인, 내 정보 → 로그인 수단에 카카오(유일한 로그인 수단) 표시. 데모 계정은 이메일·비밀번호로 로그인(Gmail 별칭은 Google 로그인으로 구분되지 않음). 화면 보완: 비밀번호가 없는(소셜로만 가입한) 회원은 내 정보에서 비밀번호 바꾸기 칸을 숨기고 '이름'만 보임(e2e spaces.spec). **운영 미검증**: 기존 회원의 카카오 연결, 카카오 연결 해제 웹훅(콘솔에 테스트 단추 없음 → 전체 개발 뒤 운영 일괄 검증 때 시험용 카카오 계정으로 실제 연결 끊기) |
| 2026-12-17 | retailtok 하위 주소 구조(개발 1, 대표자 결정) | retailtok 도 O4O Retail 과 같은 하위 주소(store.·supplier.·coop.·community.·pub.·admin.). 상품 런칭·캠페인은 약국 공동 공간을 쓰므로 launch.·campaign. 은 만들지 않는다: 새 설정 `SPACES_OFF`(funding·campaign 만, 쉼표·공백 구분) — 그 공간의 하위 주소를 받지 않고(옛 funding. 이동 포함) 출처·로그인 뒤 돌아갈 곳에서 빼며, 화면은 My Home·서비스 전환·업무 메뉴·옛 진입 값(?go=creator)에서 그 공간을 내지 않는다. 관리자만 나누던 때의 업무 주소 /work?org= 는 맞는 공간으로 보낸다. 배포: 저장소 변수 `RETAILTOK_SPACES_ENABLED`(비우면 admin = 지금과 같음, true = 하위 주소 + PUBLIC_ORIGIN pub.retailtok.co.kr). 시험: API spaces-off.test.ts, e2e spaces-off.spec.ts(네 번째 시험 서버). **운영 전환 완료(2026-12-18)**: 대표자 가비아 A 레코드 5개 → 인증서 retailtok-spaces-cert ACTIVE·부하분산기 규칙 → RETAILTOK_SPACES_ENABLED=true 배포. 확인: /api/site 하위 주소·offSpaces·pub. 공개 주소, store·supplier·coop·community 200, 대표 주소 /pub/… → pub. 301, OAuth issuer 그대로, /mcp 도구 17개. **운영 미검증**: 회원 로그인 뒤 store. 업무 화면 실제 사용, 카카오 로그인(대표자 값 대기), PlayMCP 재연결 없이 계속 쓰이는지 |
| 2026-12-17 | 도메인·공동 공간 조사(개발 1, 대표자 질문) | **조사·설계만.** [IR-O4O-SHARED-SPACES-AND-DOMAINS-V1](../investigations/IR-O4O-SHARED-SPACES-AND-DOMAINS-V1.md). 권장: 강의·상품 런칭(launch.)·캠페인은 약국 neture 공동 공간 하나를 쓰고, Retail·retailtok 회원은 자기 계정으로 로그인 연결(OAuth/OpenID, 회원 DB 통합 없음). retailtok 은 대표 주소 하나+admin. 유지. 커뮤니티는 공동 공간 아님·서비스별 유지. **대표자 확정 S1=C(약국 공동 공간 + 계정 연결).** 다음: 약국 개발 세션에 로그인 연결 요청(IR 8장), 약국 콜백 주소를 받으면 Retail 클라이언트 등록 |
| 2026-12-17 | 대표 초기화면 PC·외부 AI 연결 | 두 서비스 공통 홈: 소개 바로 아래 PC 연결·설정(기존 매장 업무 경로/비회원 로그인/사업 참여 안내), ChatGPT 연결 안내·공개 앱 주소, 모두의 AI(PlayMCP) 승인 요청 중 버튼 및 공개 링크 전환, 공급자·매장 권한 검사와 서비스별 주소 유지. **Core 계약 넓히기**: 공개 GET /api/public/ai-connect 에 선택 playmcpAppUrl 추가(화면 HomeConnections, API getting-started.test), 기존 필드 유지. 배포 선택 변수 4개(미설정 기본 동작 유지), DB·인증·MCP 계약 변경 없음. 자동 시험/CI 및 실제 운영 검증 대기. [통합 TODO 및 약국 인계](../work-orders/WO-O4O-HOME-CONNECTION-ENTRY-V1.md) |
| 2026-12-16 | 사업 명칭 통일: 펀딩 → 상품 런칭(개발 2) | 대표자 지시. 공식 사업 명칭 '매장 참여형 상품 런칭', 서비스 '상품 런칭', 공급업체 메뉴 '상품 런칭 등록', 매장 메뉴 '상품 런칭 참여'. o4o-retail·retailtok 공통: 화면·메뉴·버튼·상태·안내, 관리자 메뉴·오늘 할 일·업무 이름, 알림·마감 안내·오류 글, 공개 소개·기능 안내, 활동 기록 이름, CSV 파일 이름(상품런칭.csv·상품런칭참여.csv), 업무 지식 MD(내장 AI), retailtok 약관 원문, 현재 운영 문서(docs/operations)·게시 대기 개인정보처리방침 제2판. 게시 중인 약관은 `policy-rename-launch` 명령으로 일반 개정판 게시(시행 7일 뒤, 다시 동의 없음, DEPLOY 문서). 내부 식별자(DB·API·권한·`funding` 공간 키·funding. 주소)는 그대로, 관계표는 디자인 기준서 13장. 다시 들어오지 않게 디자인 점검(웹)·launch-name 시험(서버·공통) 추가. **보류**: 외부 AI 연결 안내(_mcp-instructions.md) 1줄은 ChatGPT 심사 계약이라 개발 1과 조정 후. 사업 절차·참여 조건·권한·결제 구조 변경 없음. 지난 기록(이 표의 과거 행·조사·작업 지시·법률 검토 기록)은 역사 기록이라 그대로 둔다 3차(병합·배포 점검): 지침 밖 금융 느낌 용어 정리('목표 달성'→'런칭 확정', '참여금'→'참여금액', 지침의 '목표 금액'·'최소 참여금액'·'참여금액'은 유지), 저장된 알림·보내기 전 메일의 옛 앞머리 바꾸기를 같은 명령에 추가. 주소: 상품 런칭 공간 `launch.o4o-retail.co.kr`(공간 키 funding 유지, 옛 funding. 은 같은 경로로 launch. 에 301·308(2026-12-17 대표자 지시로 되살림, funding DNS·인증서 필요)), 업무 항목 id `launches`·`supplier-launches`(옛 id 주소도 열림). 대표자가 DNS 를 launch 로 바꿈(2026-12-17), 인증서·URL 맵은 병합·배포 |
| 2026-12-16 | retailtok 오늘 할 일 구독 카드 정리(개발 2) | 대표자 화면 확인 후속. retailtok 운영 관리 '오늘 할 일'에서 '결제 실패(갱신 미납) 사업체' 카드를 뺌(구독 관리자 화면 목록과 같은 기준). '펀딩 승인 대기'·'펀딩 계좌 확인 대기'는 유지: 펀딩은 구독이 아니라 협업체 업무이고 retailtok 에도 협업체 사업체를 만들 수 있다. o4o-retail 변경 없음, API·MCP 계약 변경 없음 |
| 2026-12-16 | retailtok 정기 작업 점검·관리자 구독 항목 정비(개발 2) | retailtok 운영 관리의 '정기 작업 지연' 긴급 경고 해소. 점검 대상 정기 작업을 서비스별로 정한다(`expectedJobs`, 요청 문맥 `ctx.jobs`): 구독 없는 retailtok 은 자동결제(billing-renew)·마감 알림(reminders)을 점검·화면·운영 알림에서 뺀다. 메일(SMTP)이 꺼진 서버는 메일 발송(mail-dispatch)을 빼고, 메일 켜짐/꺼짐은 시스템 상태 화면에 이미 나온다. o4o-retail 운영(메일 켜짐)은 6개 그대로. retailtok 관리자 화면에서 '구독·결제·이용실적'·'이용료·환불' 메뉴, 약관 화면의 PG 신청 전 점검과 환불정책 종류, 사업체 상세의 구독·최근 결제 줄, 시스템 상태의 결제(토스) 줄을 숨김(계약·해지 관리는 유지). 시험: API(ops·retailtok-service)·e2e(rt 운영 관리). 마이그레이션·환경변수 없음, ChatGPT 55 도구·PlayMCP 17 도구 계약 변경 없음. storage-purge 는 retailtok 첫 실행(매일 04:50) 전까지 지연으로 보일 수 있다 |
| 2026-12-16 | AI 검색 최적화 (WO-O4O-RETAIL-AI-SEARCH-OPTIMIZATION-V1, 개발 2) | 경영자 설정 없이 공개 홈페이지를 검색·AI 에 맞춤. 상품 300개 제한 해소(홈페이지 60개씩 쪽 나눔 `?p=`, MCP `search_public_products` 내부를 DB 이름 검색으로 — 도구 계약 그대로), 상품 구조화 정보에서 재고 단정(availability) 제거·브랜드·검증 바코드·매장 @id, 공개 콘텐츠 canonical·Article·매장 링크, 공급자 글 매장 사본 noindex, 홈페이지 '이 매장에 문의하기'·상품별 '문의' → My Home 내 문의 새 문의 작성(기존 문의 API·알림), robots AI 학습 수집기 제외(검색·AI 검색 허용), sitemap lastmod 상품·소식 반영·상품 쪽 수록, IndexNow(운영 https 만, 1분 모아 보내기, 실패 무시), llms.txt 시범, retailtok 공개 화면 아이콘·서비스 이름. 새 개발 의존성 schema-dts(타입만). 시험: API ai-search 9건·retailtok-service 1건 추가, e2e 홈페이지→문의 1건, API 전체·e2e 전체 통과, Lighthouse(개발 확인) SEO 100. 상세 [IR](../investigations/IR-O4O-RETAIL-AI-SEARCH-OPTIMIZATION-V1.md). **실제 운영 미검증**: 검색 노출·IndexNow 수신(4-2) |
| 2026-12-16 | retailtok 확정 브랜드 v4 적용(개발 2) | 대표자 확정 가로형 로고·업무 공간별 아이콘 9종 적용. 대표 주소 하나 체계에서 열린 업무(매장·공급자·협업체·커뮤니티·펀딩·크리에이터 캠페인·공개 홈·My Home)에 따라 탭 아이콘·제목 변경(`tabBrand.ts`), 공간 주소(admin., 추후 서브도메인)는 서버가 주소별 index.html·/favicon.ico(`http/static.ts`). 공유 정의 `brandSpaceKeys`·`brandTitle`(packages/shared). PlayMCP 대표 이미지 `integrations/playmcp/assets/icon.png`. O4O Retail 로고·파비콘 변경 없음. 시험: API brand.test 4건, e2e spaces-admin-only(관리자 주소 아이콘·제목, 공간별 탭 아이콘·제목). **실제 운영 미검증**: 실제 브라우저 탭·휴대폰 홈 화면 아이콘 |
| 2026-12-16 | retailtok R11 전체 서비스 공간 정비·로고 분리(개발 2) | 관리자만 하위 주소인 체계(retailtok)에서 커뮤니티·크리에이터 캠페인·펀딩·My Home 커뮤니티 글 링크가 대표 주소 `/` 로 가며 진입 값을 잃던 결함을 고쳤다(`splitSpaces()` 로 SaaS 공간 주소 체계와 구분). 로그인 전 진입 값(`?go=`·`?org=`)은 로그인 뒤로 이어 가고, 로그인 후 로고는 공개 홈(`/about`). '업무(개발용 한 주소)' 표시 제거. 로고·파비콘·매니페스트·공유 정보 서비스별 분리(retailtok 임시 표식, 공식 그림 대기). 시험: e2e spaces-admin-only 5건(브랜드·전체 공간 이동·글 링크·권한·로그인 이어 가기), API brand.test, SaaS spaces.spec 그대로 통과. 상세 IR-RETAILTOK 7-1. **실제 운영 미검증**: retailtok.co.kr 실제 브라우저 확인 |
| 2026-12-16 | R10 매장 방문 구매 예약(개발 2) | 대표자 결정: 문의 대화방을 써서 상품·수량·방문일을 보내고 매장이 확인·답한다. 예약은 주문·결제와 다르고 결제는 매장 방문 때 한다. SaaS·retailtok 공통. 마이그레이션 0048(store_messages 에 items·visit_date·reservation, 종류 visit_purchase). 매장: 예약 확인·방문 구매 완료·예약 거절(`POST /api/org/store-messages/:id/reservation`), 고객: My Home 내 문의에서 예약 취소. 확인·거절은 고객 내 알림·메일, 고객 예약·취소는 매장 알림. 매장 자체 결제 링크는 답변에 넣어 쓴다. MCP 도구 계약(storeMessageKinds)은 그대로 두어 PlayMCP 최초 심사에 영향 없음, 넓히기는 개발 1. **실제 운영 미검증**: 알림 메일 발송 |
| 2026-12-16 | retailtok R6·R9(개발 2) | R6: 동의 화면에서 redirect_uri 가 PlayMCP 콜백일 때만 카카오 개인정보 제3자 제공 고지(개발 1 기준), playmcp.kakao.com 을 잘 알려진 AI 주소로. R9: 포럼 글 초안 `saveForumPostDraft`(작성자만 보는 draft, 읽을 수 있는 포럼만, 버전 확인), 화면 게시 `POST /api/community/posts/:id/publish`, 마이그레이션 0047. **Core 계약 변경**: community_posts 상태에 draft·version 추가. 소비처: 커뮤니티 목록·글 보기·내 활동(초안은 작성자만), 운영 신고 목록(published·hidden 만 그대로), review-seed(영향 없음). 외부 AI 도구 연결은 개발 1 |
| 2026-12-16 | retailtok R4·R5 문의 대화방(개발 2) | 고객 문의를 대화방으로: `store_messages`(종류 question·stock_request, 상품명, 상태 open·closed, 마지막 글쓴이·때) + `store_message_entries`(글). 마이그레이션 0045(넓히기+기존 답변 옮기기)·0046(답변 열 지우기). 매장: 답할 차례·전체, 종류 거르기, 여러 번 답하기, 처리 완료(`POST /api/org/store-messages/:id/close`). 고객: My Home '내 문의'(`GET·POST /api/me/store-messages`), 이어 쓰기(닫힌 문의 다시 열림), 답변 오면 내 알림·메일. 1시간 한도는 새 문의·이어 쓰기 합산. **Core 계약 변경**: 함수 응답에 `entries`·`status`·`kind` 등 추가, 예전 `reply`·`repliedAt` 은 마지막 매장 답으로 유지. 소비처: mcp/play.ts(send_store_message·list_my_store_messages), mcp/tools/messages.ts(list_customer_messages·reply_customer_message, '한 번만 답' 설명 고침), scripts/retailtok-seed.ts, 웹 고객 문의·내 문의. **실제 운영 미검증**: 답변 메일 발송(SMTP 없음) |
| 2026-12-16 | retailtok 개발 상태 조사(개발 2) | 대표자 지시로 조사: [IR-RETAILTOK-DEVELOPMENT-STATUS-V1](../investigations/IR-RETAILTOK-DEVELOPMENT-STATUS-V1.md). **운영 환경은 준비, 전체 개발은 미완료.** MCP 17개는 운영 주소에서 동작. 미완료: 화면·공개 페이지가 하위 주소(store.·pub.·admin.)에 묶여 DNS 전에는 확정 화면·홈페이지 링크 불가, retailtok 화면·메뉴·처리방침 정리, 구비 요청(문의로 대신), 동의 화면 카카오 제3자 제공 안내(K5), 응답 속도 측정(K8). TODO R1~R8 |
| 2026-12-16 | retailtok 운영 구성·첫 배포(병합·배포, 기록 개발 2) | 대표자 승인 범위로 같은 GCP 프로젝트·Cloud SQL 인스턴스에 구성: Cloud Run `retailtok`(APP_SERVICE=retailtok, 주소 공간 켬, 내부+부하분산기만), 실행 계정 `retailtok-run`(자기 비밀값·버킷만), DB `retailtok`(기존 DB 와 서로 접속 불가), 비밀값 `retailtok-database-url`·`retailtok-auth-secret`·`retailtok-google-client-secret`·`retailtok-seed-password`, 버킷 `o4o-retail-prod-retailtok-private`·`-public`, 정기 작업 `retailtok-mail`·`retailtok-storage-purge`, 인증서 `retailtok-cert`(apex·www). 배포 run 49686952133(main 592c534). 확인: `/health`·`/health/ready`·`/` 200, `/api/site` service=retailtok, www→apex 301, `/mcp` 도구 17개, 토큰 없는 회원 도구 401, 기존 o4o-retail.co.kr 정상. 첫 배포 때는 부하분산기 전환 전이라 연결 확인이 안내만 내고 넘어갔다. 전환이 끝났으므로 이제 retailtok 이 아니면 배포를 실패시킨다. **아직 하지 않음**: pub·admin·store·supplier 하위 주소 DNS(가비아)·두 번째 인증서·호스트 규칙, 관리자 Google 복귀 주소 추가(대표자), 시범 자료 실행(`RETAILTOK_DEMO_EMAILS` 비밀값 미입력). **실제 운영 미검증**: 카카오 로그인(비밀값 없음), 관리자 로그인, 메일(SMTP 없음), 회원 도구 OAuth 실제 연결 |
| 2026-12-15 | retailtok 고객 문의·PlayMCP 심사용 시범 매장(개발 2) | 대표자 지시: 신규 서비스에 심사용 시범 매장 구성. 개발 1과 합의한 도구 17개(공개 3·매장 10·문의 4) 중 문의 4개의 업무 함수를 만들었다. **고객 문의**: 표 `store_messages`(마이그레이션 0044, 새 표만), `modules/store-messages.ts` 의 sendStoreMessage·listMyStoreMessages·listStoreMessages·replyStoreMessage. 홈페이지가 켜진 active·비시험 매장만 받음, 숫자 9개 이상 이어진 번호(전화·계좌·카드·주민번호 꼴) 거절, 회원당 1시간 10건, 매장에는 '고객'만(연락처 없음), 답변 한 번, 새 문의 알림(`message.received`)·처리할 일·매장 웹 '매장 운영·활용 → 고객 문의'. 권한 `messages.read`·`messages.write`(매장 경영자·관리자·직원, **Core 계약 변경: 권한 추가만**, 소비처 permissions.test·workspaceMenu·store-messages). 탈퇴 때 삭제, 답변(미답변은 작성) 뒤 180일 정리. **시범 매장**: `scripts/retailtok-seed.ts`(retailtok DB 에서만, 다시 실행해도 늘지 않음) — `O4O 시범매장`·홈페이지·진열 8개·시범 공급자·발주 2건·소식 초안·경영자/소비자 계정·문의 3건(답변 1). 작업 `retailtok-demo-seed`(저장소 비밀값 `RETAILTOK_DEMO_EMAILS` 공백 구분·심사 전용 주소, 비밀 `retailtok-seed-password`). MCP 도구 연결은 개발 1. **아직 하지 않음**: 운영 실행, 시범 상품 이름·가격 대표자 확인(지금은 일반 상품·임의 가격), retailtok 개인정보처리방침에 고객 문의 항목(보관 180일) 반영 |
| 2026-12-15 | retailtok 서비스 분리 준비(개발 2) | 대표자 지시: 저장소·이미지·SQL 인스턴스는 하나, Cloud Run 서비스·DB·실행 계정·비밀값·버킷은 retailtok 전용. 앱: `APP_SERVICE=retailtok`(구독 제한·구독 메뉴·구독 단계 없음, `/mcp`=PlayMCP 연결, ChatGPT OAuth `/mcp` 없음, 관리자는 admin. Google 로그인). `/api/site` 에 `service` 추가(웹이 구독 메뉴를 숨김, Core 계약 넓히기: 필드 추가만, 소비처 web site.ts·workspaceMenu·spaces.test). 배포 `deploy-retailtok.yml`, 자원·IAM·DNS·순서는 DEPLOY 6-7(자원 생성은 대표자 승인 후 병합·배포). 기존 deploy.yml·o4o-retail 동작 변경 없음. **아직 하지 않음**: 실제 자원 생성·배포, 심사용 시범 매장 자료(개발 1과 도구 목록 조율 중), retailtok 에 필요 없는 메뉴(협업체·펀딩 등) 정리. 마이그레이션 없음 |
| 2026-12-15 | 모두의 AI용 매장 서비스 도메인 retailtok.co.kr(개발 2) | 대표자 결정: 신규 서비스 대표 도메인 `retailtok.co.kr`, PlayMCP 최초 심사 주소 `https://retailtok.co.kr/mcp`, 기존 `o4o-retail.co.kr` 유지. retailtok 에는 기존 SaaS 업무 화면·구독제가 없다. 같은 서버·부하분산기에서 호스트로 나눈다: retailtok 은 `/mcp`(대표 주소 `/mcp/play` 와 같은 공개 도구)·소개 첫 화면·처리방침/약관 이동·상태 확인만, 나머지 404. 환경변수 `RETAILTOK_ORIGIN`(deploy.yml 고정값). 대표 주소 `/mcp`·55개·OAuth 변경 없음. DNS·인증서·URL 맵은 병합·배포(DEPLOY 6-6). 회원 도구 OAuth 발급자·카카오 인증 복귀 주소는 회원 도구를 붙일 때 결정(ADR-0003 6장). 마이그레이션 없음 |
| 2026-12-15 | 카카오 PlayMCP 연동 조사(개발 1) | **조사만, 코드 변경 없음.** [IR-O4O-RETAIL-KAKAO-PLAYMCP-INTEGRATION-V1](../investigations/IR-O4O-RETAIL-KAKAO-PLAYMCP-INTEGRATION-V1.md). 지금 그대로는 등록 불가: 서버당 도구 20개 이하, annotations 5종, 응답 2만4천 자, `resource` 없는 토큰. 결론은 전용 주소 `/mcp/kakao`(매장 업무 17개, OAuth)·`/mcp/shop`(소비자, 공개 정보만). 기존 `/mcp`·55개·OAuth 계약은 그대로. 개발 TODO K1~K8, 대표자 할 일, 카카오 문의 9건은 1-22 |
| 2026-12-15 | 마무리 정비(개발 1) | 로그인 뒤 복귀 주소: https 화면에서 다른 출처로 https 만(1-16 후속 TODO 1·2 완료). CHECK 오래된 표기 정리(외부 AI 호출 상태·관리자 오류 수 구현됨, 배포판 서명·위치, 7장 남은 일). 연결 전 안내 기획 [PLAN-CHATGPT-PRE-CONNECTION-GUIDANCE-V1](../operations/PLAN-CHATGPT-PRE-CONNECTION-GUIDANCE-V1.md)(코드·제출물 변경 없음). 마이그레이션·환경변수 없음 |
| 2026-12-14 | ChatGPT 업무 지식·연결 안내 보완(가입 상태 안내 연속, 개발 1) | **기존 기능 확인 후 문구·MD만 보완.** 이미 있던 것: 사업체 없음·승인 대기는 workspace nextAction 이 먼저, My Home ‘처음 시작하기’는 아직 안 한 환경 설정만 보임, PC 미연결 오류 `PC_NOT_DESIGNATED`, 휴대폰 안내. 보완: (1) `get_pc_connection` 결과에 웹 매장 PC 화면 주소 `screenUrl` 추가(Claude 등, ChatGPT 에는 PC 도구 없음) (2) 지정 PC 응답 없음 안내를 ‘다시 설치하지 말고 PC 전원·연결 프로그램 실행 확인’으로 (3) pc.md: 미연결·응답 없음·연결됨 세 경우를 나눔, 바로가기는 독립된 줄의 Markdown 링크, PC 가 필요 없는 업무에는 연결을 권하지 않음, ChatGPT 는 PC 상태를 알 수 없으니 추측하지 않고 PC 업무 요청 때만 웹 매장 PC 화면(workspace screenUrl + `&item=pc`) 안내 (4) getting-started.md: 가입·승인 대기 안내 먼저, 확인 못 한 연결 상태는 추측하지 않음. ChatGPT 도구 목록·OAuth·제출물·공통 MCP 안내 변경 없음(PC 칸만, ChatGPT 에는 안 감). **두 상태를 나눈다**: ① **플러그인 자체 미연결**(ChatGPT 에 O4O 앱을 추가·사용 설정하지 않음) — ChatGPT 가 O4O 서버를 부르지 않으므로 O4O 는 아무 안내도 보낼 수 없다. 앱 소개·연결 유도 문구는 심사 제출물이라 바꾸지 않고, 연결 전 안내 개선은 **별도 기획 과제**로 남긴다(대표자 지시 2026-12-14). ② **OAuth 인증 필요**(앱은 있으나 로그인 안 함·토큰 만료·회수) — 도구 호출에 O4O 가 401·WWW-Authenticate 로 답하고 ChatGPT 가 기본 로그인(OAuth) 화면을 띄운다(구현됨, 바꾸지 않음). 로그인 뒤에는 workspace 의 가입·승인 상태 안내부터 이어진다. 약국 지시의 neture.co.kr 주소는 Retail 에 해당하지 않아 Retail 웹 매장 PC 화면을 씀. 마이그레이션·환경변수 없음 |
| 2026-12-14 | 병합·배포 기록: #97·#96·#98 (개발 1) | #97 포럼 개설 결과 알림(6f63f3b, run 49300790766), #96 서명 키 도우미·release check 모드·배포판 앱 주소(46095ae, run 49304158741), #98 운영 포럼 목록·보관·되살리기(e1b06dd, run 49306800213) 모두 성공. #96 운영 확인: `/api/public/pc-agent/o4o-pc-agent-0.0.0.zip`·`latest.json`·`..%2F` 모두 404. #99(ChatGPT 업무 지식 PC·처음 시작하기 문구)·#94 는 심사 담당 결정 전까지 보류(CI 8단계 통과). 마이그레이션·환경변수 없음 |
| 2026-12-14 | PC 연결 프로그램 자동 업데이트(대표자 결정 B안, 개발 1) | 1-21. 연결 프로그램 0.5.0: 판별 폴더+실행기, 새 판 확정/3회 실패 시 되돌림, 자동 업데이트 기본 켬, 업무 중 미룸(서버 `hold`), Node.js 포함 설치판·install.cmd, 배포 workflow `pc-agent-release`(보호 환경 승인·서명·버킷·서비스 갱신), deploy.yml 의 latest.json 유지. 약국 의견 P1~P8 독립 문서. 대표자 키 생성·GitHub 환경 설정·실제 PC 시험 안내서. 마이그레이션·환경변수 없음. **실제 Windows 시험 전** |
| 2026-12-14 | 최초 이용 환경 설정·매장 PC 자동화 (WO-O4O-RETAIL-ENVIRONMENT-SETUP-AND-PC-AUTOMATION-V1, 개발 1 — 이전 PC-ACTIVE-APPLICATION WO 통합) | 1-20. **PC: 프로그램 등록·실행 없앰, 실행 중인 프로그램에서 일함.** 연결 프로그램 0.4.0(작업표시줄 프로그램 목록·최소화 포함·이름 찾기·여러 창 고르기), `program.run`·프로그램 별칭·등록 검사 제거, 예전 판 창 조작은 업데이트 안내, 절차의 실행 단계는 확인 단계로 바꿈(마이그레이션 0042), PC 업무 결과 30일 보관. **환경 설정: 처음 시작하기 = PC·ChatGPT·카카오톡**(업무 프로그램 매뉴얼 항목 뺌), 회원 카카오톡 알림(운영자 연결 재사용, 새 알림 건수만, 마이그레이션 0043). ChatGPT 도구 55개·OAuth 그대로. **실제 Windows PC·카카오 시험 전** |
| 2026-12-14 | 관리자 알림 → 처리 화면 바로 연결 (WO-O4O-RETAIL-ADMIN-NOTIFICATION-ACTION-LINK-V1, 개발 1) | **기존 기능 유지, 링크만 정리.** 운영 알림(메일·운영자 카카오톡, `ops-alerts.ts`) 링크: 모두 같은 화면에서 처리하는 알림이면 그 대기 목록, 여러 종류 요약이면 운영 홈 `/operations`(오늘 할 일: 종류별 건수와 각 목록 링크), 정기 작업 실패·지연은 시스템 상태 `/admin/system`(예전: 요약도 첫 업무 화면, 정기 작업은 관리자 홈). 관리자 Google 로그인은 처음 연 관리자 화면(주소·목록 조건)으로 돌아옴(예전: 관리자 홈) — 같은 사이트 관리자 경로만 보내고 서버는 better-auth trustedOrigins(admin.)로 검사, 인증 구조 변경 없음. 첫 적용 업무 '답변 대기 문의': 문의함·도입 문의 상태 조건을 주소에 남김(`inq.status`·`pinq.status`). 처리 결과는 기존 처리 화면·대기 건수(`/api/admin/overview`·`/api/admin/alerts`)에 바로 반영, 읽음·상태 DB 없음. Dots: 관리자 업무 조회 API 는 관리자 Google 세션(12시간)이 있어야 해 외부에서 직접 조회는 안 됨 — 최소 연결 방법은 완료 보고에 적고 만들지 않음. 시험: ops-alerts(링크 규칙)·spaces(관리자 로그인 복귀 주소)·e2e spaces(대표 주소 알림 링크 → admin. 같은 화면 → 로그인 → 같은 화면·조건). 실제 메일·카카오 수신과 관리자 로그인 뒤 실제 처리는 배포 뒤 대표자 확인(4-2). 마이그레이션·환경변수 없음 |
| 2026-12-14 | 관리자 업무 접근·프로그램 문제 정비(WO-O4O-RETAIL-ADMIN-TASK-ACCESS-AND-WORKFLOW-FIX-V1, 개발 2) | 1-20. 1-19 의 프로그램 문제 4건 수정(채널 목록 화면 주소, ‘직원 호출’ 이름, 직원에게 받음 확인 할 일 숨김, 주문 조회 안내), 공급자 재고 적음 기준을 설정값 하나로 통일. 관리자 처리 뒤 대기 건수 감소 시험 추가. Dots 연결·신규 기능은 조사만. 마이그레이션·환경변수 없음 |
| 2026-12-14 | AI 대화 개선(WO-O4O-RETAIL-AI-CONVERSATION-IMPROVEMENT-V1, 개발 2) | 1-19. 13개 업무 지식을 실제 프로그램(메뉴 이름·권한·결과 값·오류)과 대조해 고쳐 씀. 결과 설명·다음 업무·사용자 확인 칸을 채워 성공 결과에 `workGuide` 가 붙기 시작함. ALREADY_LISTED 오류 안내 추가. **실제 ChatGPT 대화 시험 전이라 대화 품질 개선은 미완료.** |
| 2026-12-14 | AI 업무 지식 Markdown 전환 1단계 (WO-O4O-RETAIL-MD-WORK-GUIDE-CORE-V1, 개발 1) | **관리 방식만 변경, 응답 동일.** 업무 지식 원본을 `apps/api/src/ai/guides/*.md` 로 통일(외부 AI 업무 13·내장 AI 전용 1·공통 3: MCP 연결 안내·오류 안내·내장 AI 규칙). 작은 변환기(`ai/knowledge-md.ts`, 의존 없음) → 생성 파일 `ai/knowledge.generated.ts`(`knowledge:gen`, 직접 수정 금지), 도구·자료 모양 유지. 전달: 업무 시작 전 `get_work_guide`, 성공 결과에는 그 업무의 확인·상태·결과·다음 칸만 `workGuide`, 오류에는 프로그램 nextAction 이 없을 때만 실패 업무의 그 코드 안내 — 지금 원본에는 그 칸이 없어 모든 응답이 이전과 같음. 시험 `knowledge-md.test.ts`(원본↔생성 일치, 기준 파일로 기존 응답 동일, 실제 도구·오류 코드, ChatGPT·기타 AI 구분, 전달 시점, 형식 오류 거부). 약국 #1898·#1899·#1905 방식 참고(코드·의존 가져오지 않음). 중복 조사·다음 단계(개발 2 내용 반영, instructions 축소·ChatGPT `pc` 주제는 심사 담당 세션 조정): [AI-WORK-GUIDE-MD-V1](../operations/AI-WORK-GUIDE-MD-V1.md). 작성법: `ai/guides/README.md`. 마이그레이션·환경변수 없음 |
| 2026-12-14 | 표준 목록 전체 적용(WO-O4O-RETAIL-STANDARD-LIST-FULL-ADOPTION-V1, 개발 2) | 1-18. 모든 업무 목록을 표준 목록(`ListWorkspace`+`DataTable`, 행 ⋯ 메뉴·쪽 이동)으로 통일. 회원 찾기(우선 화면) 열 재구성·탈퇴 처리 행 메뉴로. 손으로 쓴 표·`tables.ts`·옛 `Pager` 제거, 디자인 점검 규칙을 '표는 DataTable 로만'으로. 웹만 변경(마이그레이션·환경변수 없음) |
| 2026-12-14 | 가입·직역 시험환경 (WO-O4O-RETAIL-SIGNUP-AND-ROLE-TEST-ENVIRONMENT-V1, 개발 1) | **이메일 인증 필수**: 가입 신청 → 인증 메일 → 링크 → 가입 완료. 인증 전에는 로그인 세션을 만들지 않음(`auth.ts` 세션 생성 훅, 웹·OAuth 인가·소셜 공통), 인증 전 로그인 시도는 403 + 인증 메일 다시 보냄, 남아 있던 인증 전 세션은 0040 으로 삭제, 외부 AI 토큰도 인증 전 회원이면 거절(`mcp.ts`). 메일 발송이 꺼져 있으면 이메일 가입 신청 거절(503 `MAIL_UNAVAILABLE`), 설정 `REQUIRE_EMAIL_VERIFICATION` 없앰. 약관 동의·만 14세 확인은 인증 뒤 첫 동의 화면에서 기록(ChatGPT 연결 중 가입은 인증 링크가 같은 연결 요청으로 돌아가 동의 화면으로 이어짐). **회원 조회**: 운영자 회원 목록·검색·집계·처음 사용자 집계·약관 공지 수신자에서 인증 전 신청 제외(서버 쿼리, 응답 모양 그대로 — 개발 2 화면 변경 없음). **정리**: `retention.ts` `unverifiedSignups: 7`(신청 7일 뒤, 소셜·구성원·운영자·탈퇴·업무 기록 계정 제외). **직역 시험 계정**: `scripts/role-test-seed.ts` + `review-env` `roles-preview`·`roles`. 네 계정(경영자·공급자·직원·일반 회원)은 인증 완료·시험용 표시(`auth_user.sandbox`, 0041), 시험 매장·공급자는 승인 전 sandbox 지정, 직원은 초대 메일 없이 같은 매장 구성원, 시험 상품 3·취급상품 2·발주 2(보냄·초안), 구독 1년(결제 없음). 시험용 계정은 시험 쪽 목록만 보고 메일을 받지 않으며(메일 대기열·직접 메일 모두 `skipped`) 집계에서 빠짐. 비밀번호는 Secret Manager `retail-role-test-password` 로만, 기존 계정은 비밀번호가 맞아야 씀. 일반 회원가입에 우회 기능 없음(시험 서버 e2e 전용 주소만). 시험: API(signup-verification·role-test-seed·mail 등) + e2e(가입 → 인증 메일 → 첫 동의, ChatGPT 연결 중 가입). 배포 뒤 보완: 배포 번들 진입점에 `role-test-seed` 가 빠져 `roles-preview` 가 실패 → 진입점 추가 + 운영 작업이 부르는 `dist` 스크립트가 모두 번들에 있는지 보는 시험(`build-entries.test.ts`) |
| 2026-12-12 | 개인정보 단순화 개발(대표자 지시: 정식 서비스 전, 이전·호환·삭제 승인 절차 없이) | **없앤 저장**: 탈퇴 회원 원래 이메일·이름 보관 표 `withdrawn_accounts`·운영자 조회 API(`/api/admin/withdrawn-accounts`)·화면·권한 `admin.users.withdrawn`·탈퇴 사유 입력(회원), 약관 동의·가격 변경 동의의 IP·브라우저 칸, 회원 세션 IP·브라우저(운영자 세션은 유지), 보낸 메일 본문(보낸·포기 즉시 비움), 일반 알림 메일 내용(‘새 알림’ 안내만, 법정 통지는 내용 포함). **중복 기록**: 설정 변경 감사 기록의 입력값 사본 → 바뀐 칸 이름만(공급자 설정·공급 상품·매장 자료 설정). **외부 AI 최소 전달**: 발주 상세의 배송지·공급자 연락처·송장, 홈페이지 자료의 매장 주소·전화·영업시간 제외. 연결 해제 때 호출 상태 바로 삭제. **자동 정리**: 스위치(`RETENTION_PURGE_ENABLED`)·운영자 수동 보존기간 정리 없앰 → 매일 실제 삭제(만료 세션·인증 코드·만료/폐기 토큰 1일, 재전송 기록·기한 지난 AI 확인 7일, 메일 기록 30일, 화면 알림 90일, 공개 문의·처리 끝난 회원 문의·AI 이용량 1년, 감사 기록 2년). 법정 기록(거래·결제·발주·약관 동의)·심사용 계정·사업체·시험자료·OAuth 연결 기능은 그대로. 방침 제2판 최종안·PRIVACY-FACTS 갱신. **마이그레이션 0039**(표 1개·칸 4개 삭제) |
| 2026-12-12 | 개인정보 최소 보유 구조 조사 [IR-O4O-RETAIL-PRIVACY-SIMPLIFICATION-V1](../investigations/IR-O4O-RETAIL-PRIVACY-SIMPLIFICATION-V1.md) | 읽기 전용 조사(삭제·설정 변경·배포·방침 게시 없음). 대표자 원칙(보유 자체를 줄임) 적용. 제거 후보: 탈퇴 회원 이름·이메일 5년 보관(쓰는 기능은 운영자 검색뿐), 해제한 AI 호출 상태 90일(읽는 곳 없음), 메일 본문(발송 뒤 미사용), 세션 IP·브라우저(읽는 곳 없음), 사유 글 4중 저장, 외부 AI 결과의 주소·전화·배송지. 정리 코드 없는 표 9종, 수동 백업 자동 삭제 없음, 정리 스위치 꺼짐. 법적 질문 L1~L9, 개발 묶음 P1·P2 제안, 개발 지시 대기 |
| 2026-12-12 | 개인정보 단순화 조사 — 관리자 화면·운영 절차(IR-O4O-RETAIL-PRIVACY-SIMPLIFICATION-V1, 개발 2, 읽기 전용) | [IR-…-ADMIN](../investigations/IR-O4O-RETAIL-PRIVACY-SIMPLIFICATION-V1-ADMIN.md). 대표자 원칙('보유하지 않음이 먼저') 적용: 화면 14개 대상 보유 판정(제거 후보·일시 처리·법정 분리·유지), 개선 후보 R1~R12, 심사 영향(시험용 삭제·심사 계정 탈퇴만 금지). 코드·자료 변경 없음, 개발 지시 대기 |
| 2026-12-12 | AI 업무 지식 구조 조사 [IR-O4O-AI-MARKDOWN-WORKFLOW-ARCHITECTURE-V1](../investigations/IR-O4O-AI-MARKDOWN-WORKFLOW-ARCHITECTURE-V1.md) | 조사·설계 제안만(코드·DB·MCP 계약·심사 패키지 변경 없음). 권장: 혼합형(얇은 Skill·512자 instructions + 서버가 도구 결과로 보내는 Markdown 업무 지식, OpenAI 공식상 결과 변경은 재심사 불필요). 결함 4건(ChatGPT 채널 `pc` 주제 노출, 자체 AI 프롬프트 모순, 변경 등급표 instructions 정정, CIMD 후속) 기록. PoC·후속 WO 는 대표자 결정 대기(9장 STAGE AI-MD) |
| 2026-12-12 | 최종 인계 문서 3장 영상 대본에 개발 2 웹 장면(#78, A~I)·피할 표현 통합(장면 12개), 실제 시험 A-7 로그인 뒤 복귀(`/login?next=/my/ai`, 1-16 운영 확인) 추가. 문서만 |
| 2026-12-12 | 처음 사용자 안내·연결 상태 관리 최종 완료 보고(1-17, 개발 2) | #72·#77 운영 배포 확인, 사용자 관점 남은 결함 없음(심사 전 필수 기준), 미검증·심사 후 개선 구분, 시연 영상 안내(개발 1 용) 추가, 1-16 후속 TODO 2건 등록 |
| 2026-12-12 | 최종 인계(1-13): [CHATGPT-SUBMISSION-FINAL-HANDOVER-V1](../operations/CHATGPT-SUBMISSION-FINAL-HANDOVER-V1.md)(제출 자료 위치·버전, 실제 ChatGPT 시험 문장 A~G 와 판정 기준, 시연 영상 대본, 개발·배포·운영 검증·미검증·대표자 확인·신청 전 필수·심사 이후 구분), [PRIVACY-POLICY-V2-FINAL-DRAFT](../legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md)(게시본 제1판 대조, 제2판 전문, 대표자 값·전문가 검토 목록, 게시 일정). 새 기능 개발 없음. 문서만 |
| 2026-12-12 | 2차 전수 조사 갱신(1-13-1, AUDIT-2 5-1) | #72(R2-9·AI 연결 상태 화면)로 P1-14 해결, P1 21건 모두 해결. **#77 로그인 복귀 주소 검증 보강**(개발 2, 공통 `safeRedirectTarget`)과 개발 1 교차 검토(로그인·OAuth 복귀 계약 호환 문제 없음)를 보고서에 기록. #73·#76 정리. 문서만 |
| 2026-12-12 | 로그인 뒤 복귀 주소 검증 보강(1-16, WO-O4O-RETAIL-SAFE-REDIRECT-SECURITY-FIX-V1, 개발 2, **심사 신청 전 필수**) | 웹 `safeNext` 가 일부 형식의 값을 같은 사이트 경로로 잘못 받던 결함을 고침. 검사를 공통 함수 `safeRedirectTarget`(packages/shared)로 옮겨 브라우저와 같은 규칙으로 풀어 본 최종 주소가 같은 출처(또는 허용한 공간 주소)일 때만 받고, 아니면 기본 경로. 회귀 시험(단위 34·e2e 2). 마이그레이션·환경변수 없음 |
| 2026-12-12 | 처음 사용자 안내 후속 검증(1-15, WO-O4O-RETAIL-ONBOARDING-FOLLOWUP-AND-VALIDATION-V1, 개발 2) | 역할 5종(일반·매장 경영자·직원·공급자·협업체)×PC 1280·휴대폰 390 화면 점검. 고침: 로그인 뒤 `/signup?next=` 무시, 끝난 항목의 나중에·해당 없음 단추, **직원에게 사업체 홈 안내가 한 번도 안 보이던 것**(필수 없음 = 처음부터 완료), 직원에게 보낼 수 없는 '첫 발주 보내기', 사업체 없는 회원의 ChatGPT 안내, AI 연결 안내의 범위 표기→역할 표기·협업체 업무 추가·문제 해결 2건, PC 점검의 업무 실패·확인 필요·해제 안내, AI 연결 상태(지금)·마지막 이용 기록 분리. 시험 추가(매뉴얼 관리자·퇴사, 다른 기기, PC 상태 흉내). 시연 순서 문서, AI 연결 화면 제목 중복 정리, **#71 AI 연결 상태 API 화면 연결**(연결 상태와 마지막 이용 기록 분리·6상태 시험·관리자 집계, 해제 뒤 배지가 남던 결함, PC 표 줄바꿈). 시험 API 493·e2e 81. 마이그레이션·환경변수 없음 |
| 2026-12-12 | 심사 환경 운영 생성(1-11 10번·1-13 1단계, 병합·배포 세션·대표자 승인) | 옛 심사 자료 정리 후 재생성 완료, check(sandbox 5·notSandbox 0)·isolation-check(leaks 0) 통과. 만든 자료: 상품 4·취급 2·발주 2(보낸 1·초안 1)·거래명세서 3·협업체 공지 2·모집 1·신청 1·홈페이지 1·QR 1·화면 1·열린 직원 호출 1·판매 30일. 남은 일: ChatGPT 연결 새로 고침, 실제 연결 시험 T1~T13, 처리방침 외부 AI 항목(제2판 게시), 도메인 확인 값. 문서만 |
| 2026-12-12 | ChatGPT 심사 전 2차 전수 조사(1-13-1, [IR-…-AUDIT-2-V1](../investigations/IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-AUDIT-2-V1.md)) | 최신 main 기준 1차 IR P0~P3·R1·R2 재대조. **판정: 아직 신청 불가 — 코드 차단 항목은 모두 해결, 대표자·운영 5개(방침 제2판 게시: 운영 제1판 임시 문구 2곳, 시연 영상, 개발자 인증, 심사 환경·도메인 확인, 실제 연결 시험) 남음.** ChatGPT 도구 55개 확정. 보완: 패키지 시험을 ChatGPT 묶음 기준으로, 안내 번호 차례 매김, 도메인 확인 `no-store`, 공개 방침 원문 글 `GET /api/public/policies/:kind/text`(새 공개 API, 넓히기)·`index.html` noscript. 개발 2 인계 문서 `HANDOVER-DEV2-AI-CONNECTION-STATUS-V1`. 마이그레이션·환경변수 없음 |
| 2026-12-12 | 외부 AI 호출 기록 연결 묶음 보호(병합·배포 검토 지적, #71 후속) | 호출 기록 동시 쓰기 상한을 4 → `DB_POOL_MAX` 기준 1(10 미만, 운영 5)·2(10 이상)로 낮추고, DB 연결 묶음이 바쁘면(대기 요청 있음·빈 연결 없음) 기록을 기다리지 않고 건너뜀. 작은 풀(2) 동시 호출 시험 추가. 마이그레이션·환경변수 없음 |
| 2026-12-12 | 외부 AI 연결 상태 API(팀장 배정, 개발 2 #69 연계, [AI-CONNECTION-STATUS-V1](../operations/AI-CONNECTION-STATUS-V1.md)) | **`GET /api/me/ai-connections`**(본인 연결마다 동의·토큰 상태·실제 마지막 호출을 따로, 확인 못 한 상태는 null), **MCP 최근 호출 기록**(사용자 × 클라이언트 한 줄 덮어쓰기, 성공 여부·정리된 오류 코드·실패 종류만, 같은 결과 1분 간격·연결별 한 번에 하나·동시 쓰기 4개 상한, 기록 실패가 업무 응답에 영향 없음, 인증 실패·목록 조회 제외), **운영자 집계**는 `/api/admin/connections` 의 `ai.callStatus` 로 넓힘(admin.system, 시험·심사용 회원 제외, 1~4 숨김). 보존: 해제 후 90일·탈퇴 즉시. 연결 종류 판정을 기반 계층 `ai-channel.ts` 로 옮김(가져오는 쪽 그대로). **마이그레이션 0038**(새 표 1개, 넓히기만). 환경변수 없음. **Core 계약 변경**(넓히기): schema 새 표, `account.ts` 탈퇴 삭제 대상 1개 추가(함수 모양 그대로), API 응답 `GET /api/admin/connections` `ai.callStatus` null → 집계 객체 — 소비처: `apps/web/src/pages/AdminSystem.tsx`(타입만 null, 값은 읽지 않음 → 개발 2 반영), `apps/api/test/getting-started.test.ts`·`ai-connections.test.ts` |
| 2026-12-12 | ChatGPT 심사 전 보완 R2(1-13, WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1, R2-9 는 개발 2) | **R2 11개 구현.** 거래 통계·업무 요약 합계 SQL 집계, 쪽 넘김(`search_supply_offers` offset, `list_listings` 검색·바코드·offset, `list_supplier_orders` hasMore)·도구별 다음 쪽 안내, 발주 초안·홈페이지 초안 동시성 값 필수, 공급자 일괄 등록 빈 재고 칸은 기존 재고 유지, 모집 결정 확인 카드(매장 이름·대기 재사용·상태 확인), 업무 안내 주제(협업체 운영·콘텐츠·홈페이지·처음 할 일), workspace 기본 사업체·사업체 없음 안내·SKILL 첫 사용·`onboardingSkill`, 마무리 주소 보강, **새 도구 `add_listings`**(ChatGPT 55·일반 60개), 심사 자료 보강(홈페이지 주소·공유 콘텐츠·모집 중·확정 명세서)과 **되돌리기 `--reset`·`review-env` reset 모드**, 연결 중 가입 → 동의 화면 복귀 e2e. **Core 계약 변경(도구 입력):** `update_order_draft.expectedUpdatedAt`·`save_site_draft.expectedVersion` 필수(소비처: ChatGPT·Claude 연결 — 도구 설명·SKILL 이 이미 넘기도록 안내, 웹은 같은 API 를 쓰지 않음). 마이그레이션·환경변수 없음 |
| 2026-12-12 | ChatGPT 심사 전 보완 R1(1-13, WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1) | **R1-1~14 구현.** 외부 AI 결과의 사용자 ID·이메일·내부 식별값 공통 정리(업무 이어가기 ID 는 유지), 발주 목록 배송지 제외, 쓰기 결과 사업체 이름, 알림 허용 목록, 구독 문구 제거, 읽기 도구의 숨은 쓰기 제거(PC 임대 회수 → 정기 작업 `pc-leases`), **ChatGPT 연결 판정과 PC 5개 제외(목록·호출, Claude 유지)**, **상품 취급 정책**(대표자 결정: 담배·니코틴·의약품 Retail 전체 영구 제외 — 모든 경로, 기존 자료 보존·읽기 전용 조사 명령 / ChatGPT 채널 추가 제한), OAuth 갱신 재사용·동시 갱신 잠금·토큰 한도, OAuth 로그인 이메일 칸·영어 표기, 제출 패키지 엄격 검사, 방침 제2판 외부 AI 문안 초안. 마이그레이션·환경변수 없음 |
| 2026-12-12 | 처음 사용자 환경·연결 안내(1-14, IR-O4O-RETAIL-USER-ONBOARDING-AND-CONNECTION-V1, 개발 2) | **처음 시작하기**(`/my/start`·My Home 요약·사업체 홈 카드, 상태 6가지, 완료·재점검은 서버 상태로만, 나중에·해당 없음·접기는 사용자별 서버 기록 — localStorage 숨김 대체), 사업체 종류별 **첫 업무**(ChatGPT 로 할 일·웹에서 마무리 구분), 재사용 **ChatGPT 연결 안내 부품**(공개 전·후는 새 선택 환경변수 `CHATGPT_APP_URL`, 계정 미연결·연결·오류/해제, 호출 상태는 개발 1 API 전까지 '확인 준비 중'), **PC 연결 점검**(등록만으로 완료 아님, 멈춘 작업 최대 10분 안내), **업무 프로그램 매뉴얼**(선택, 민감정보 차단), **관리자 연결 현황**(숫자만). **마이그레이션 0037**(새 표 2개, Core 계약 넓히기). 시험 API 443·e2e 75 |
| 2026-12-12 | ChatGPT 정식 심사 전 전수 조사(1-13, IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1) | 공식 문서 4종 기준으로 도구 59개·OAuth·역할 시나리오·첫 사용·개인정보·제출 자료 전수 점검. **판정: 아직 신청 불가.** 코드 P0 6건(응답의 내부 사용자 ID·이메일·연결 식별값, 도구 표시 불일치·읽기 도구의 숨은 쓰기, ChatGPT 로 가는 구독 문구, PC 범용 실행기 → ChatGPT 제출본에서 제외), 대표자·운영 P0 5건(방침 임시 문구·외부 AI 고지, 시연 영상, 개발자 인증, 심사 환경·도메인·스캔, 실제 연결 시험), P1 21건. 보완 개발 WO(R1·R2) 설계. 코드·운영 자료 변경 없음 |
| 2026-12-12 | 관리자·운영자 A5·A6(1-12-5·1-12-6) | **재점검**: 관리자 API 92개 업무 키 전수(빠짐 0), 화면 등록부 28개 × 부품별 API 업무 키 대조, **담당 업무 하나만 맡은 운영자 6명으로 볼 수 있는 모든 화면 자동 점검**(403·오류 안내 0, e2e `operator.spec.ts`), 문의함·도입 문의 **쪽 나누기**(200건 넘으면 옛 문의를 볼 수 없던 것). **약국 인계** [PHARMACY-HANDOVER-ADMIN-OPERATOR-V1](../operations/PHARMACY-HANDOVER-ADMIN-OPERATOR-V1.md)(HA1~HA10, 임시 문서). **머리글 업무환경 전환**(대표자 의견): 두 곳을 다 쓰는 관리자에게만 '전체 관리자 ↔ 업무 운영' 전환을 머리글에 보이고 지금 위치를 강조, 업무 운영만 맡은 계정에는 숨김(e2e). 마이그레이션·환경변수 없음 |
| 2026-12-12 | 관리자·운영자 A3·A4(1-12-3·1-12-4) | **업무 상태**(대기·확인 중·보류·보완 요청 중, 처리하면 완료, `admin_task_marks` **마이그레이션 0036**, 감사 기록 색인 3개), 대상별 **처리 이력**, **보완 요청**(신청자 알림·My Home ‘보완 요청’ 답하기), **반려·거절·즉시 해지 사유 필수**, 사업 참여 **거절**, 사업체 목록 **쪽 나누기·검색**, **사업체 상세 서랍**, 승인·검수 화면 DataTable·고르기·일괄 처리 결과, **감사 기록 조회**, **내가 처리한 일**, **시스템 상태**, **최종 삭제 3구분**(시험용·해지 사업체·보존기간 만료, OAuth 연결 설정은 언제나 남김), **막아 둔 QR 목록**, **지원사업 기간 고치기·지우기**, 할 일 요약 5종 추가. 새 환경변수 없음 |
| 2026-12-12 | 관리자·운영자 A1·A2(1-12) | 전체 관리자·업무 운영자 2단계(`platform_admins` 넓히기, **마이그레이션 0035**), 관리자 업무 등록부·화면 등록부 하나로 서버 판정·메뉴·알림, 14개 모듈 가드 교체(`requireAdminWork`), 초대(7일·본인 수락·Google 필수)·역할·담당 변경·해제·마지막 관리자 보호·감사·알림, 관리자 재로그인 원인 해결(쿠키 연장 누락 → 유휴 12시간·절대 24시간), `/admin`·`/operations` 주소 화면·담당 업무만 보이는 메뉴·건수·알림, 관리자·운영자 지정 화면, 초대 수락(My Home), 시험·심사용 표시·지정. 시험 API 412·e2e 65 |
| 2026-12-12 | 관리자·운영자 전면 정비 조사·설계(1-12, IR-O4O-RETAIL-ADMIN-OPERATOR-FULL-RESTRUCTURE-V1) | 약국 관리자 체계(읽기 전용)·Retail 관리자 전수 조사, 전체 관리자/업무 운영자 2단계 설계, `/admin`·`/operations` 메뉴안, 화면·Core·권한 개선안, 단계 WO A1~A6, 약국 역도입 후보, 대표자 결정 D1~D8. **조사·설계만 — 권한 구조·운영 환경 변경 없음** |
| 2026-12-12 | 심사 환경 실행 워크플로(1-11-2) | `review-env` workflow_dispatch(preview·check·isolation-check·apply, main·production 승인, 배포된 이미지, apply 전 Cloud SQL 백업, cleanup 없음, 이메일 가림), `review-seed --isolation-check`(읽기 전용 운영 격리 점검, 섞임 0 아니면 종료 1), `--check` 의 notSandbox>0 이면 종료 1. 외부 준비: Secret Manager `retail-review-password`(·`retail-review-isolation-password`)+실행 계정 읽기 권한, 배포 계정 logging.viewer |
| 2026-12-12 | 시험·심사용 사업체 격리(1-11-2) | 사업체 설정 `organizations.sandbox`(운영자만, 승인 전에만 바꿈). 켜진 사업체와 그 자료는 공통 상품 검색·바코드 대조·공급 상품·발주·발주 추천·공급자 콘텐츠·조합 찾기·가입·공급 제안·모집·펀딩·캠페인·이용실적 증빙·사이트맵에서 실제 회원 쪽과 양방향으로 갈린다. 공개 화면은 주소로만 열리고 색인 안 됨. `review-seed` 는 승인 전에 지정하고, 칸이 없는 DB 에서는 실행 거절. **마이그레이션 0034**. 시험 `review-sandbox.test.ts` |
| 2026-12-12 | ChatGPT 플러그인 V2 개발 (WO-V2 W1~W6, 1-11장) | 연결·인증: 갱신 토큰(`offline_access`·baseScopes), 해제 때 접근·갱신 토큰 함께 폐기·활동 기록, 없는 사용자 401 인증 안내, iss 확인, 콜백 허용 목록(배포 변수 `OAUTH_REDIRECT_ALLOWLIST`, 비우면 제한 없음), 동의 화면 연결 계정·다른 계정 로그인·범위 설명. 도구 계약(**Core 계약 넓히기**): 모든 도구 outputSchema·structuredContent·도구별 OAuth 표시(securitySchemes)·추가 동의 요청(`mcp/www_authenticate`)·입력 오류 안내·모든 오류 nextAction·목록 hasMore·만드는 도구 requestId 재시도. 새 도구 8개(계획 7 + 약국 재대조로 `request_products`) → **도구 59개**. 제출 패키지: skill·composerIcon·brandColor·사례 5+3·상거래 설명·도구 근거표 자동 생성·ZIP 스크립트. 심사 스크립트: 약관 동의 기록·가상 자료·확인/정리·차단 계정. 마이그레이션 없음 |
| 2026-12-11 | ChatGPT 플러그인 도입 V2 조사 (1-11장) | 약국 플러그인 성과(읽기만)·Retail 현재 상태·OpenAI 최신 기준(2026-12-11) 대조. 결론: 구조(플러그인 1·MCP 1·호출마다 권한 판정)는 맞고, 실제 연결·심사 빈 곳은 갱신 토큰(`offline_access`)·구조화 결과·도구별 인증 표시·해제 때 갱신 토큰 폐기·동의 화면 문구·제출 패키지(skill·baseScopes)·심사 자료. 새 도구 7개 첫 제출 전 추가 권장. WO V2·연결 시험·심사 환경·대표자 조치·제출 목록 작성. Dec-9 제출 문서 16곳 불일치 표시 |
| 2026-12-11 | Core+Extension STAGE 6 (9장) | Retail→약국 도입 조사·인계서(약국 읽기만, 역도입 개발용 임시 문서 — 약국 완료 뒤 삭제). 우선 권장: 협업체 참여 자격 판정 통일, 요청 ID 판정 공용 함수, 해지 자료 반환 누락 시험. STAGE 5 병합·배포·기본 운영 확인 기록 |
| 2026-12-11 | Core+Extension STAGE 5 (9장) | 대표자 결정 반영(8-1 권장대로, 8-2 4번째 사업체 종류 없음·인플루언서는 회원 누구나·강의 만들지 않음, 8-3 다섯 묶음). S5-A~E: 권한 표 원본 shared 로·웹 메뉴 같은 표, 협업체 회원 자격·기능 판정 한 곳·기능 끄기 적용, 요청 ID 재사용 판정 한 곳, 자료 내보내기 등록부(파일 5종 추가), 기반 정리(시간·저장소·외부 AI 도구 목록). 앱 안 표기 '협동조합'→'협업체' |
| 2026-12-11 | Core+Extension WO-B·STAGE 4 (9장) | 외부 AI 도구 공통층(도구 정의 계약·영역별 파일 8개·공통 등록·응답 크기 한도). STAGE 4 Retail 자체 재조사 보고서(후보 약 40개 → STAGE 5 권장 묶음 5개, 조건부·하지 않음 구분), 대표자 결정 요청 3건. 조사에서 발견한 결함 수정: 자료 묶음 ZIP 에 판매·재고 기록·협업체 발주 집계 추가, 활동 기록·내장 AI 영어 이름 보완(시험으로 고정), 엑셀로 추가의 PC 넘김에도 칸 기억 적용, 정지 협업체 공지 숨김, 양식 기억 API 로그인 확인 먼저 |
| 2026-12-11 | Core + Extension 교차 발전 STAGE 1·2·3(WO-A) (9장) | 약국 Core·Extension 전체 조사(STAGE 1), Retail 적용 6분류·단계별 WO(STAGE 2). WO-A 구현: Retail Core 등록부·`scripts/core-paths.mjs`·계층 자동 점검 `scripts/check-structure.mjs`(CI 'Structure check', 바뀐 Core 경로를 실행 요약에 표시), 역의존 3곳 정리, 엑셀 양식 기억(표 `sheet_layouts`, 마이그레이션 0033, 화면 3곳), 한글 입력 Enter 규칙·본문 폭 1280, AGENTS.md·CLAUDE.md 구조 규칙. 전체 API 시험 327개 통과 |
| 2026-12-11 | 약관 관리 정책 확정 · 사업 참여 약관 공통 적용(B안) 조사·설계 | 대표자 확정: 게시 약관 같은 행 덮어쓰기·초기화(PRELAUNCH 방법 A·B) 철회, 개시 전에는 초안에서 자유 수정, 게시한 문서 ID·본문·해시·동의 기록 보존, 게시 후 변경은 판 관리(개정), 운영 DB 임의 변경 금지. 운영 DB 건수 확인용 읽기 전용 조회문 [`policy-scope-counts-readonly.sql`](../operations/sql/policy-scope-counts-readonly.sql)(시험 계정 자동 구분, 건수만). 사업 참여 약관 '전체' 판이 신청 동의·공개 화면에 안 쓰이고 일반 회원 약관 상태·개정 통지에는 섞이는 원인을 코드로 확인 → [설계](../design/PARTICIPATION-POLICY-SCOPE-DESIGN-V1.md): 전용 판 우선·없으면 공통 판, 제시한 판 id·해시·적용 대상으로 기록, 사업체·역할별로만 인정, 과거 신청자 동의 받기 방안, 시험 10종. 구현은 별도 WO(대표자 승인 뒤). 코드·운영 DB·게시 약관 변경 없음 |
| 2026-12-11 | 5차 보완(8-6) | 8-5 ‘다음 후보’ 6개 개발: 취급상품 **가격표 여러 장 인쇄**(골라서 A4 작게 24장·크게 8장), 발주 추천에서 **바로 발주 초안**(공급자·공급가 고르기, 공급자별 초안), **공통 상품 정보 정정 요청**(매장·공급자 → 운영자 반영·반려, 알림, 요청 1건씩), **자료 묶음 ZIP**(종류별 CSV + 거래장 사진·콘텐츠 이미지 원본, 한 파일씩 흘려 보내 메모리 적게), **약관 게시 취소 안내 메일**(개정 안내 메일 받은 사람에게), **발주·판매 분석**(매장: 공급자·상품·날짜별, 공급자: 매장·상품·날짜별), **콘텐츠 틀** 6종. 함께 고친 것: 휴대폰 카드 표에서 ‘모두 고르기’가 안 보이던 것, 오늘 날짜에 걸려 실패하던 운영자 알림 시험. 마이그레이션 0032(정정 요청 표), 환경변수 없음 |
| 2026-12-11 | 디자인 시스템 DS-3(서버 공개 화면)·DS-4(마무리) — 디자인 시스템 도입 마침 | **DS-3**: 매장 홈페이지·QR·TV/태블릿·조합/콘텐츠 공개 페이지와 메일 서식을 웹과 같은 색 토큰으로(`api/src/design/tokens.ts`, 웹 값과 일치를 시험), 끝남·쉼·없음·일시 오류 상태 화면 통일, 휴대폰 오류 화면 '다시 시도', TV 일시 오류 때 30→300초로 늘려 다시 읽기, 상담 호출 실패 시 화면으로 복귀, TV 포인터 숨김. **DS-4**: 머리글 없는 표 34개 휴대폰 카드(`table-stack`) → 웹 모든 표가 휴대폰 카드, 자동 점검에 표 휴대폰 보기·색 대비(35쌍 WCAG AA) 추가, 입력칸 이름 시험(이름 없는 칸 0개)·200% 확대 시험. DS-2 운영 확인 중 발견한 `/privacy` 320px 4px 넘침(원인은 표가 아니라 약관 본문의 끊을 곳 없는 긴 줄) 수정·회귀 시험. 업무 기능·API 응답·DB 변경 없음, 마이그레이션 없음. [기준서](../design/RETAIL-DESIGN-SYSTEM-V1.md) 11장 |
| 2026-12-11 | 디자인 시스템 2단계 DS-2 (목록·업무 화면) | 목록 표 부품 `DataTable`(머리글 정렬·고르기·일괄 작업 줄·펼침·휴대폰 카드) → 운영 관리 회원 표. 머리글 있는 기록형 표 36개에 휴대폰 카드 보기(`table-cards`, 칸 이름표 자동). 입력칸 부품 `Field`(도움말·오류를 칸에 연결) → 로그인·가입·비밀번호 찾기·새 비밀번호. 목록 조건 주소 저장 `useListQuery` → 발주 목록·받은 발주·운영 관리 회원(새로 고침·뒤로 가기에 유지). 운영 관리 바로가기를 왼쪽 메뉴로, 1023px 이하 서랍. 운영에서 발견한 `/privacy` 320px 표 넘침 수정. 발주처럼 서버가 나눠 주는 목록은 화면 정렬을 두지 않음(기준서 6장). 업무 기능·API·DB 변경 없음, 마이그레이션 없음. [기준서](../design/RETAIL-DESIGN-SYSTEM-V1.md) |
| 2026-12-10 | 디자인 기반 DS-1 (디자인 시스템 1단계) | 대표자 결정 "화면 꾸미는 방식은 지금 방식, 나머지는 개발 판단" → 확정 기준서 [RETAIL-DESIGN-SYSTEM-V1](../design/RETAIL-DESIGN-SYSTEM-V1.md). 전역 CSS 한 파일을 토큰·기본·부품·틀·화면·공개·터치 7개로 나눔(색 hex 는 토큰 파일에만, 글자 대비 보강), Pretendard 글꼴 자체 제공(npm 패키지를 빌드에 묶음, CDN 없음), 키보드 포커스 표시, 아이폰 안전 영역, 화면 폭 기준 639·767·1023 통일, 탭 줄 화살표·Home·End 이동, 계정·서비스 메뉴 키보드 이동·Esc 복귀, 브라우저 기본 창 6곳 → 화면 대화상자(사유 입력). **함께 고친 문제**: 조합 공급 반려·종료와 운영자 커뮤니티 반려에서 '취소'를 눌러도 처리되던 것, 768px 업무 화면·320px 로그인 화면 가로 넘침, 링크가 기본 파란색. 자동 점검 `check-design.mjs`(CI) + `design.spec.ts`(5개 폭·키보드·글꼴). CLAUDE.md 에 화면 개발 규칙. 업무 기능·API·DB·권한 변경 없음, 마이그레이션 없음. DS-2(목록 표·Field·관리자 서랍)·DS-3(서버 공개 화면·QR·TV)은 남음 |
| 2026-12-10 | 약국 디자인 자산 전체 조사·Retail 디자인 시스템 도입 계획 | IR-O4O-RETAIL-FULL-DESIGN-SYSTEM-ADOPTION-V1(반응형 한정 조사를 대체) → [보고서](../design/IR-O4O-RETAIL-FULL-DESIGN-SYSTEM-ADOPTION-V1.md). 약국 기준서 17종·디자인 패키지 15개·레이아웃·반응형·공개/TV/태블릿 화면과 Retail 현황을 대조해 41개 항목을 도입·수정 도입·유지·향후·불필요로 분류. 권장: 약국의 토큰 값·규칙·부품 동작을 들여오고 Tailwind·약국 패키지는 들여오지 않음, 청록 브랜드 유지. 단계 DS-1 기반·DS-2 목록·DS-3 공개/디스플레이(PR 3개 예상), 대표자 결정 DS-D1~D6. 저장소는 당분간 공개 유지(대표자 결정). 문서만, 코드 변경 없음 |
| 2026-12-10 | 검토 문서의 실제 연락처를 자리표시로 | 대표자 결정: 저장소의 코드·검토 문서에는 운영상 바뀔 수 있는 실제 연락처를 적지 않는다. 약관 검토 문서 4개의 고충 접수 이메일(6곳)과 고객센터 전화번호(같은 원칙, 7곳)를 `〔고충 접수 이메일〕`·`〔고객센터 전화번호〕`로 바꿈. 실제 값은 관리자 사업자 정보·운영 DB 약관 판에서 관리. 이전 PR 커밋 이력의 값은 회사 공개용 연락처라 이력 삭제는 하지 않음. 약관 내용·정책 변경 없음 |
| 2026-12-10 | 가입 동의 분리·만 14세 확인·필수 알림·이용료 인상 동의 (대표자 지시) | **가입**: 이용약관만 동의(필수), 개인정보처리방침은 안내만(동의 대상에서 뺌), 만 14세 이상 확인(필수). 소셜 가입자·기존 가입자는 첫 동의 화면에서 한 번 확인(`auth_user.age_confirmed_at`). **알림**: 사업 참여 승인·거절·이용 제한(`org.status`)·경영자 변경을 수신 설정과 무관한 필수 알림에 추가, 설정 화면에 필수 안내 목록 표시. 광고성 발송 기능은 없음(마케팅 동의 불필요). **이용료 인상·무료→유료 전환**: 구독별 동의 금액(`agreed_amount_won`) 기준으로 오른 금액이 처음 결제되는 날 전 30일 안에만 '동의합니다/동의하지 않습니다'(경영자), 하루 작업이 1회 요청, 무응답·거부면 결제하지 않고 그 결제일에 종료, 동의 기록 쌓기(`subscription_price_consents`). 마이그레이션 0031. 자동 시험 통과, **운영 검증 전**(토스 키·가격 미설정) |
| 2026-12-10 | 정부 표준·지침 기준 약관 전면 재검토 | IR-O4O-RETAIL-KOREAN-STANDARD-TERMS-COMPLIANCE-V1(상용화 필수 검증 기준) → [KOREAN-STANDARD-TERMS-COMPLIANCE-V1](../legal-review/KOREAN-STANDARD-TERMS-COMPLIANCE-V1.md) 종합, 정부 기준 자료 목록(sources 3종), 약관 4종 조항별 비교표·수정안 전문, 동의서·안내문 10종 수정안. 주요 발견: 처리방침 '동의' 구조(안내로 바꿔야 함)·만 14세 확인 없음, 사업 참여 약관 신청 동의 누락, 결제 실패 상태 해지 거부와 계약 해지 후에도 결제 실패 구독 재시도 결제 가능(`contract.ts:81-85` 새 발견), 장애 보상 재량 조항, 커뮤니티 임시조치·이의 절차 없음, 운영자 정지·해지 사유 입력 없음. 시스템 보완 12개(게시 전 6·약속 전 6), 대표자 결정 15개, 전문가 검토 12개. 정부 사이트(법제처·공정위) 원문은 개발 환경에서 열리지 않아 공식 도메인 검색 근거로 작성, 원문 대조 필요. 코드·운영 DB·게시 약관 변경 없음 |
| 2026-12-10 | 약관 수정안 원문 대조(2차) | 대표자 제공 원문 6건 대조 → [SOURCES-ORIGINAL-CHECK-V2](../legal-review/SOURCES-ORIGINAL-CHECK-V2.md). 표준약관 제10023호 전 조문 대조로 1차 기재 1건 정정, 이용약관 수정안 보완(소명 30일, 중단 손해 입증책임, 처리 일정 통보, 소비자 전속관할, AI 생성 표시 주체, 같은 화면 해지). 정기결제 인상·유료 전환 동의는 **적용 전 30일 안의 명시적 동의**로 확정(시행령 제20조의2, 지침 8) → 환불 정책 제5조·동의 화면 문안 고침. 새 결정 D-16(개정 약관의 기존 회원 적용). 분쟁해결기준 별표는 아직 없음. 문서만, 코드·운영 DB 변경 없음 |
| 2026-12-10 | 펀딩 성격 확정·약관 작업 현 상태로 진행 | 대표자 결정: 유통참여형 펀딩은 유사수신·금융상품과 무관(회사가 돈을 받지 않고 원금·수익 약속이 없는 유통 참여 구조). 전문가 검토 대상에서 뺌. 약관 조항(원금·수익 약속 금지, 회사 비수취)은 유지. 남은 원문 대조를 기다리지 않고 현재 수정안으로 진행 |
| 2026-12-10 | 상용화 준비 단계 전환 · 상용화 준비 조사 · 시험 운영 기간 약관 관리 조사 | IR-O4O-RETAIL-COMMERCIAL-READINESS-V1 → [COMMERCIAL-READINESS-REPORT-V1](../operations/COMMERCIAL-READINESS-REPORT-V1.md)(A 약관·개인정보, B Google·카카오, C ChatGPT, D 구독·결제, E 실제 업무, F 스마트상점, 통합 상용화 TODO). IR-O4O-RETAIL-PRELAUNCH-POLICY-MANAGEMENT-V1 → [PRELAUNCH-POLICY-MANAGEMENT-V1](../operations/PRELAUNCH-POLICY-MANAGEMENT-V1.md)(게시 판은 DB 트리거로 고칠 수 없음, 외부 회원 0명이면 초기화 후 재게시 가능, 운영 DB 확인 조회문). 주요 발견: 운영 월 이용료 미등록(`priceWon: null`)·토스 키 없음 → 구독 제한 꺼짐(전 매장 무료), 환불 정책 제4조 1항·제5조 2항·제6조 1항과 구현 불일치, ChatGPT 동의 화면 범위 선택 없음·시연 영상·challenge 값 미비, MCP 도구 51개(6장 46개 정정). 코드·운영 DB·게시 약관 변경 없음 |
| 2026-12-10 | 약관 4종 게시 확인 · 개인정보처리방침 대조 | 대표자 게시(2026-12-10 최초 시행) 4종을 운영 공개 화면·API 로 확인, 실제 처리환경(코드·최근 배포 설정)과 대조 → [PRIVACY-POLICY-AUDIT-V1](../operations/PRIVACY-POLICY-AUDIT-V1.md). 발견: ① 사업 참여 약관이 대상 '전체 회원'으로 등록되어 공개 화면에 안 보이고 사업 참여 신청 때 동의를 받지 않음(대상별 구조와 불일치) ② 개인정보처리방침 제6조(위탁)·제9조(국외 이전)·제15조(보호책임자)에 임시 문구가 그대로 공개, 하단 보호책임자 표기와 불일치 ③ 운영 설정상 Gemini·토스·PlayMCP 꺼짐, 운영 중 위탁은 Google Cloud(서울)·Gmail ④ 보존기간 자동 삭제 꺼짐(`RETENTION_PURGE_ENABLED` 비어 있음) ⑤ 방침에 없는 처리 항목·탈퇴 후 보관 항목. 게시 약관은 고치지 않음(대표자 결정·개정 절차 대기). PRIVACY-FACTS 틀린 곳 정정(매장 홈페이지에 대표자·사업자등록번호 표시, 메일 본문 저장, 백업 기간 등). 코드 변경 없음 |
| 2026-12-10 | 대표자 운영 화면 확인 반영 · 화면 개편 완료 | PR #41(로그인 인증 오류) 해결, My Home → TEST 매장 진입·경영자 권한, PR #40 내 매장 업무 영역 6개와 영역별 화면, PR #42 로고·파비콘, Google·카카오 브랜드 이미지 확인 → 4-1-2 에 기록. 업무환경 재정비 화면 구조 개편 완료 처리, 추가 화면 개편 중단, 상용화 준비로 전환. 구독 만료 상태·개별 업무 기능은 4-2 운영 검증 항목으로 유지 |
| 2026-12-10 | 공식 로고·파비콘 적용 (WO-O4O-RETAIL-BRAND-ASSET-APPLICATION-V1) | 대표자 제공 공식 로고 원본(`apps/web/brand-source/o4o-retail-logo.png`, 1254px) 하나에서 `scripts/brand/generate.py` 로 파비콘(.ico·16·32·48)·애플 홈 화면 아이콘·PWA 아이콘(192·512·모양 맞춤 512)·웹 공유 이미지(1200×630)·화면 로고를 만듦(로고는 그대로, 여백 자르기·크기 조절만). 주소에 판 번호(`/brand/v1/`)를 넣어 브라우저에 남은 옛 아이콘 대신 새 파일을 받게 함, `/favicon.ico` 도 제공. 화면: 대표 홈 머리글·My Home·모든 업무 공간 상단 바·운영 관리 왼쪽 메뉴는 공통 `BrandMark`(그림+글자, 휴대폰 업무 화면은 그림만), 로그인·가입·동의·메일 확인·운영 관리 첫 화면은 `BrandLogo`. 공개 매장·조합 페이지(`/pub`)는 매장 자체 브랜드라 O4O 파비콘을 쓰지 않음(빈 아이콘). ChatGPT 제출 로고도 공식 로고(512 PNG)로 교체. 함께 받은 압축 파일은 약국 로고라 쓰지 않음(대표자 확인: 잘못 보냄). 기능·권한·DB 변경 없음, 약국 변경 없음 |
| 2026-12-10 | BUG-O4O-RETAIL-STORE-ENTRY-AFTER-APPROVAL-V1 (승인 후 매장 진입 실패) | 원인: 서브도메인 로그인 공유(SPACES_ENABLED, 2026-12-09 KST 22:35 배포) **전에** 대표 주소에서 만든 대표 주소 전용(host-only) 로그인 쿠키가 남아, 같은 이름의 공유 쿠키(Domain=o4o-retail.co.kr)와 함께 보내짐. 대표 주소는 옛 쿠키(관리자 겸 경영자 계정)를, store. 는 공유 쿠키(다른 계정)를 읽어 My Home 에는 매장이 보이는데 store. 에서는 ‘이용할 사업체가 아직 없습니다’. 관리자 예외·권한 문제 아님(쿠키가 하나면 관리자 계정도 정상 진입, 자동 시험). 수정: 공간 모드에서 회원 로그인 쿠키가 같은 이름으로 여럿 오면 마지막(공유 쿠키)만 읽고, 응답에서 대표 주소 전용 쿠키를 지움(`apps/api/src/http/session-cookies.ts`, 관리자 `o4o-admin` 쿠키는 건드리지 않음). 화면: 주소의 사업체가 이 계정 것이 아니면 로그인한 계정 이메일과 로그아웃 안내, 다른 종류 사업체면 맞는 공간으로 이동, ‘사업체 없음’ 화면에 로그인한 계정 표시. 권한 정책 변경 없음. 자동 시험: 일반 회원·관리자 겸 경영자(매장·공급자·협업체) 신청→승인→My Home→실제 서브도메인 진입, 옛 쿠키 공존(수정 전 실패 확인), 남의 사업체 주소 안내. DB·환경변수 변경 없음 |
| 2026-12-10 | 업무환경 재정비 PR-B (사업체 업무 화면) | 내 매장: 위쪽 업무 영역 6개(매장 홈·상품·거래·매장 콘텐츠·매장 운영·활용·사업 협력·AI·업무 자동화) → 영역의 세부 항목 → 기존 업무 화면 그대로. 매장 관리(사업체 정보·구성원·활동 기록·구독·결제·계약·해지)는 오른쪽 보조 메뉴. 매장 홈은 처리할 일·첫 사용 안내(기존 API)·영역별 업무 바로 가기(새 통계 없음). 왼쪽 사업체 메뉴 제거 → 이름 옆 ‘다른 매장’ 선택(같은 공간 사업체가 하나면 숨김). 펀딩·크리에이터 캠페인은 해당 공간으로 이동하는 링크만(중복 화면 없음). 공급자(상품·주문·콘텐츠·사업 협력·AI + 공급자 관리)·협업체(공급·발주·회원 매장·자료·공지·AI + 협업체 관리)도 같은 틀. 콘텐츠·공개 채널 안쪽 탭은 항목 줄로 올림. 메뉴 정의는 `apps/web/src/shell/workspaceMenu.tsx` 한 곳. 옛 `?tab=`·카드 등록 뒤 `?billing` 은 새 위치로, 주소는 `?org=&area=&item=`. 역할별 노출은 기존 권한 기준 그대로(서버가 최종 판단). DB·API·정책 변경 없음 |
| 2026-12-10 | 업무환경 재정비 PR-A (WO-O4O-RETAIL-WORKSPACE-ARCHITECTURE-V2) | 대표 홈은 로그인 전후 같은 소개 틀(로그인 후 상단에 서비스 전환·My Home·계정 메뉴, 본문에 ‘내 업무 공간’ 바로 가기). My Home(`/my`): 홈(내 업무 공간·즐겨찾기·최근 이동·내 현황 요약)·알림·서비스 이용·신청(참여 상태·공동 서비스·사업 참여 신청·초대 수락)·커뮤니티 활동(내 글·댓글)·내 정보·AI 연결·계정 설정·문의·개선 요청. 즐겨찾기·최근 이동은 **서버 저장**(D7: 기존 개인 설정 저장소는 메일 수신 설정 전용이라 재사용 불가 → 작은 표 `user_preferences` 1개 추가, 마이그레이션 0030). 업무 공간 상단 공통 바, 왼쪽에는 그 공간 사업체만(개인 메뉴·공간 링크·관리자 링크 제거). 옛 주소(`?go=account·ai`, `?apply`, `?invite`, `?org`) 새 주소로. 화면 용어 ‘협업체’(coop. 주소 유지). 검토 보완: 즐겨찾기는 한 곳씩 켜고 끄는 요청(행 잠금 거래)으로 바꿔 여러 기기 동시 변경에도 유실 없음(시험), 소속이 해제·탈퇴된 사업체는 조회 때 즐겨찾기·최근 이동에서 지움(소속 아닌 사업체 키는 처음부터 저장 안 함), 서비스 전환 뒤 운영 승인 대기·구성원 최종 승인 대기·이용 정지는 업무 메뉴 없이 안내만(서버도 거절), 구독 만료는 업무 화면 상단 안내와 My Home ‘이용 제한’ 표시, 로그인 전 옛 주소는 로그인 뒤 원래 목적지로, 휴대폰에서 My Home 9개 화면 가로 넘침 없음. 내 매장 재배치는 PR-B |
| 2026-12-09 | 관리자 화면 admin. 한 곳으로 | 원칙: 대표 주소 로그인 → 서비스 화면, admin. 로그인(Google 전용) → 운영 화면. 대표 주소의 운영 관리 화면 분기 제거(`/admin` 은 admin. 으로 보냄), 알림·공지 링크(`?go=`·`?org=`)는 해당 공간 주소로 보냄. 운영자의 일반 세션 커뮤니티 특권 제거(숨은 글·비공개 포럼 우회 없음) → 관리는 admin. 의 `/api/admin/community/posts`·`comments`·`moderate` 로 이동, 운영 화면에 ‘커뮤니티 글 관리’(고정·숨기기·가린 댓글 복구) 추가. 운영 배포는 `SPACES_ENABLED=true` 만 허용(한 주소 방식은 개발·시험 전용). API 주소 제한은 그대로. 구현·자동 시험 완료, 운영 배포는 병합 후 |
| 2026-12-09 | 카카오 웹훅 운영 켜짐·연결 끊기 보완 | 운영: 대표자가 어드민 키(Secret Manager)·`KAKAO_APP_ID`·웹훅 주소(POST, 사용함)를 등록했고, 재배포 run 48320524955 를 바깥에서 확인했다(인증 없는 GET·POST·틀린 키 401, 공간 주소 404). 보완: 회원 탈퇴·내 계정 카카오 해제 때 카카오 **연결 끊기 API**(어드민 키)로 카카오 쪽 앱 연결도 끊는다. 실패해도 탈퇴·해제는 유지하고 감사 기록 `auth.kakao_unlink_api` 를 남긴다. 운영 화면 회원 목록에 **로그인 수단**을, 그 아래에 **로그인 연결 기록**(웹훅 수신·연결·해제·끊기 결과, 최근 50건)을 더했다. 시험 4개 추가(API 300개). 마이그레이션 없음. 실제 웹훅 수신·끊기는 시험용 카카오 계정으로 확인한다([SOCIAL-LOGIN 4장 7·8](../operations/SOCIAL-LOGIN-V1.md)) |
| 2026-12-09 | 카카오 연결 해제 웹훅 | `/api/kakao/unlink`(GET·POST, `KakaoAK` 대표 어드민 키 확인, 3초 안 200). 그 카카오 회원번호의 로그인 연결만 지우고 마지막 수단이면 세션 종료, 감사 기록 `auth.kakao_unlinked`. 배포 변수 `KAKAO_APP_ID`(있으면 비밀 `retail-kakao-admin-key` 를 붙임). 등록 절차 [SOCIAL-LOGIN 1-4](../operations/SOCIAL-LOGIN-V1.md). 마이그레이션 없음. 실제 카카오 발송은 운영 검증(4-2) |
| 2026-12-09 | 로그인 화면 소셜 우선·로고 자리 | 일반 로그인·가입: 소셜(카카오·Google) 버튼을 맨 위에 크게, 이메일 로그인·가입은 펼쳐 쓰는 보조로(소셜 설정이 없으면 이메일 양식만, 하나만 켜지면 그 버튼만). admin. 은 Google 전용 그대로(같은 Google 버튼 모양). 로고는 `apps/web/src/brand.tsx` 한 곳에서 바꾸게 함 — 승인된 공식 로고 파일은 대표자 자료 대기(지금은 글자 로고). DEPLOY 5-2 에 삭제 마이그레이션 2단계 규칙 보강(schema 선언까지 1차에 제거). 마이그레이션 없음 |
| 2026-12-09 | ChatGPT 플러그인 심사 제출 준비(WO-O4O-RETAIL-CHATGPT-SUBMISSION-READINESS-V1, 1-10) | MCP 도구 51개 목록·분류 문서 자동 생성(`MCP-TOOLS.md`), OpenAI 지침에 맞춘 도구 표시(덮어쓰기 9개 `destructiveHint`)·구독 만료 안내 문구(권유 없음), 도메인 확인 주소, 다중 협업체 6개 시나리오 시험(탈퇴 뒤 차단 포함), 심사 환경 스크립트(`review-seed`), 제출 패키지(`integrations/chatgpt-plugin`). **마이그레이션 0029(제거 기능의 표·칸 삭제)**, 배포 변수 `OPENAI_APPS_CHALLENGE`. 보고: [CHATGPT-SUBMISSION-READINESS-V1](../operations/CHATGPT-SUBMISSION-READINESS-V1.md) |
| 2026-12-09 | 외부 AI 요청 제한·배포 준비(WO-O4O-RETAIL-MCP-RATE-LIMIT-AND-DEPLOY-READINESS-V1, 1-9) | 대규모 사용자 전제의 외부 AI 요청 제한(사용자+연결·사용자 합계·틀린 토큰·인증 실패 IP·인스턴스 메모리 서버 보호, 인증된 요청에 IP 한도 없음), 연결 등록 300/시간, 운영 설정 `RATE_LIMIT_OVERRIDES`, ChatGPT 연결 안내 화면(요금제 조건은 `chatgpt-guide.ts`), 배포 백업 최소 권한 역할 `o4oRetailPreMigrateBackup`·건너뛰기 설정 제거. 마이그레이션 없음 |
| 2026-12-09 | 통합 개선·기능 정리(WO-O4O-RETAIL-FINAL-IMPROVEMENT-V1, 1-8) | 제거: 일부 수량 접수, QR 통계, 협업체 공지 확인 추적. 업무환경: 그룹 메뉴, 운영자 알림(화면·메일·카카오 PlayMCP), 협업체 이벤트 공급·자체 발주 집계·자료 공유·유형 설정, 콘텐츠 이용 권리, 하루 점검 신호, 목적별 첫 사용 안내. 다중 협업체 공통 MCP(도구 51개, 사업체별 쓸 수 있는 도구 안내, 격리 시험), 구독 정합(등급 없음, 종료 시 업무·AI 중단·자료 반환 유지), PC 업데이트 실패 되돌림, 공개 중단/삭제·탈퇴 3경로 구분, 배포 전 DB 백업, DB 정리 계획·스크립트. API 시험 263개(38파일), 화면 시험 21개, PC 프로그램 시험 11개. **마이그레이션 0028(추가만)**, 제거 기능의 표·칸 삭제는 다음 배포 0029 |
| 2026-12-09 | 상용화 최종 통합 개발 3단계(업무·마감, 1-7) | 공급자 이미지 사용 권리 확인·동의(문안 판·확인자·시각 기록, 매장 사본이 이어받음, C20), 매장 판매·재고 수집(POS 내보내기·매장 PC 엑셀 → 날짜별 기록, 경영자가 켜고 금액 수집 허용, 같은 기간 다시 가져오면 바꿈, 판매 요약·발주 추천·CSV·가져오기 취소, `get_store_sales`, 결정 12 A), 사업체 종류·역할별 첫 사용 안내, 종이 주문전표 → 외부 AI 발주 초안 안내, SW 저작권·직접생산확인 기술 자료(결정 10 B), 약국 개선 P1~P13 인계 문서(C10). API 시험 249개(35파일), 화면 시험 21개(+1). **마이그레이션 0027**. 단계 1~3 완료 |
| 2026-12-09 | 상용화 최종 통합 개발 2단계(사업, 1-7) | 협동조합 실운영(공개 소개·가입기준 판·재동의·검색), 여러 조합 일괄 공급 조건 제안(조합별 가격·배송비·무료배송 기준·최소주문, 조합별 독립 승인, 회원 매장 발주 때 서버 확인), 협업체 사업 안내·문의, 커뮤니티(공개·회원 전용·조합 전용 포럼, 신고·운영 글), 매장 홈페이지(초안·미리보기·확인 후 게시·되돌리기, 자리표시로 매장 자료 분리, Schema.org·sitemap·robots, 외부 AI 초안 도구), 공개 콘텐츠(이미지 공개 판단·하루 캐시, TV 외부 영상·일정·연결 확인, 익명 방문 통계). API 시험 247개(34파일), 화면 시험 20개(+3). **마이그레이션 0026** |
| 2026-12-09 | 상용화 최종 통합 개발 1단계(기반, 1-7) | 서비스별 주소 공간(admin.·store.·supplier.·coop.·community.·funding.·campaign., `SPACES_ENABLED`), 대표 주소 한 번 로그인으로 모든 업무 공간 사용, 가입·외부 AI·결제 웹훅은 대표 주소만, 상태 변경 요청 출처 확인, 관리자 admin. Google 전용(가입 없음·운영자 서버 확인·12시간·호스트 한정 쿠키), 업무 공간 하단 사업자 표기, 매장 구독 제한(미구독·만료 시 조회·내보내기·재구독·해지·양도만, 공개 화면 중지, 재구독 시 복원, 결제 실패 7일 재시도·안내). 공급자·협동조합 무료. 마이그레이션 없음 |
| 2026-12-08 | 4차 보완 todo W10~W12(8-5) | 재조사(기획안 대조·Retail 코드 자체 점검·약국 main e2a1737c)로 만든 todo 진행. W10 정확성: 발주 담은 품목 보관(검색을 바꿔도 유지, 초안 만든 공급자만 빼서 중복 초안 방지), 캠페인·펀딩 목록 SQL 거르기, 동시 처리 잠금(조합 승인·제명·탈퇴, 운영자 사업체 상태, 탈퇴↔경영자 넘기기, 결과물 가져오기, 구성원 승인·해제), 접수 뒤 취소는 실제로 뺀 재고만 되돌림(`stock_taken`), 상태 변경·감사·알림 한 처리 단위(펀딩·모집·캠페인·결과물), 빠진 감사(직원 호출 처리·펀딩 안내 확인), 알림 읽음은 화면에 본 것까지(`upTo`), 받은 발주 ‘더 보기’, CSV 가 화면 거르기를 따름, 취소·삭제 확인. W11 업무: 공급자 일부 수량 접수(줄별 줄이기·품절, 사유 필수, 매장 알림), 내 알림(`user_notices`: 구성원 승인·해제·역할 변경, 메일도 감, 크리에이터 소식도 메일), 공급자 연락처(보낸 발주만)·발주서 인쇄, 송장 파일로 여러 발주 출고 채우기(브라우저 안에서만 읽음), 이름·비밀번호 바꾸기(이름만 받는 확인·감사), PC 절차 고치기, AI 도구 `get_org_profile`·상품 분류 거르기·발주 목록 거르기. W12: API 시험 222개(+7), 화면 시험 14개(+2). **마이그레이션 0025** |
| 2026-12-08 | 3차 보완 todo W7~W9(8-4) | 재조사(기획안 대조·Retail 코드 자체 점검·약국 main a1426353)로 만든 todo 진행. W7 정확성: 펀딩·콘텐츠·AI 합계 정수 넘침, 한국 날짜 경계(QR·콘텐츠·거래장), 알림을 업무와 같은 처리 단위로 + 빠진 알림 5종(`org.status`·`org.owner_changed`·`funding.reviewed`·`funding.joined`·`product.reviewed`, 메일도 감), 활동 기록 이름, PC 절차 보관 권한·감사, 색인 5개·목록 상한, 발주 보내기·접수 일괄 처리, 초대 수락 잠금, 정지 공급자 펀딩 참여 막기. W8 업무: 사업체 정보(사업자등록번호·대표자·전화·주소·영업시간, 신청 때 선택 입력·운영자 승인 목록 표시), 구성원 역할 바꾸기, 발주 배송지 보관(보낼 때 스냅숏, 공급자 화면·CSV), 매장 홈페이지 주소·전화·영업시간, 카드 영수증 링크, 공통 상품 분류·규격·과세 구분(공급자 엑셀 열, 빈 값만 채움)·공급 상품 분류 거르기, 화면 확인 창, 취급상품 ‘일부만 표시’. W9: 문서 불일치(ADR-0002·3장·6장·공개 소개 문구), API 시험 +6(시험 없던 경로 포함), 화면 시험 12개. PR #26 배포 완료(run 48063255295). **마이그레이션 0024** |
| 2026-12-08 | 2차 보완 todo W4~W6(8-3) | 재조사(기획안·Retail 자체 점검·약국 main)로 만든 todo 진행. W4: 취급상품 판매가 고치기·취급 중지(MCP `update_listing_price`), 공급자 발주 조건(최소 주문 금액·안내, 결제는 다루지 않음), 초대 취소·구성원 버튼 정리, 크리에이터 캠페인 진행 알림(공급자 알림센터 + 크리에이터 개인 알림 `creator_notices`) + 제출 마감 하루 전, 판매 매장 모집 목록 SQL 거르기·검색, 운영자 공통 상품 고치기·반려 상품 재검토(감사 기록), 계약 종료 자료 반환 확대(공급 상품·콘텐츠·조합 참여 매장·공지 CSV), 운영자 이용 실적(기능별·기간·CSV). W5: 공개 화면 오류를 HTML 로(일시 오류·요청 제한 503/429 + 자동 다시 시도, 꺼진 화면 5분마다 재확인, QR 조회수 기록 실패가 화면을 막지 않음, 잘못된 호출은 화면으로), 공개 이미지 `/pub/m` 요청 제한 제외, 공개 사이트·업무 화면 불러오는 중·실패·다시 시도(70곳), 휴대폰 표 넘김·누르는 곳 44px·입력칸 이름. W6: 화면 자동 시험 11개, 코드에서 만든 [API 목록](../reference/API-ROUTES.md)·[ERD](../reference/ERD.md)(+일치 시험), 약국↔Retail 쿠키 분리 시험. API 시험 209개. **마이그레이션 0023** |
| 2026-12-08 | 보완 todo W1~W3(8장) | 기획안·Retail·약국 조사로 만든 todo 진행. W1: 서버 공유 요청 제한(`RATE_LIMITS`), 외부 AI 위험 업무 화면 확인 후 실행·MCP 쓰기 감사, 정기 작업 실행 기록, 빠진 격리 시험. W2: 발주 목록 거르기·쪽 나눔, 보내기 품목 대조(`CART_CHANGED`), 엑셀 실패 행 재시도, 공급자 일괄 접수·출고, 협동조합 탈퇴·제명, 활동 기록, 처리 대기 신호, 마감 하루 전 알림, 로그인 전 공개 문의, 재고 적음 기준, MCP 개선 요청 조회. W3: 웹 화면 자동 시험(Playwright 8개, CI 단계), 의존성 고정, 문서 정리. **마이그레이션 0022** |
| 2026-12-08 | 소셜로그인(WO-O4O-RETAIL-SOCIAL-AUTH-V1) | 1-6장. 카카오·Google 로그인(Better Auth, Retail 전용 앱·클라이언트, 설정 값 있을 때만 켜짐), 첫 로그인 새 회원 → 약관 동의 화면(외부 AI 동의 화면 앞 포함), **이메일 같아도 자동 병합 없음**, 내 계정에서 연결·여러 제공자·해제(최근 10분 로그인만, 마지막 수단 해제 거절), 미인증 이메일 가입 거절, 제공자 토큰·사진 저장 안 함, 연결·해제 감사 기록, 한국어 오류 안내, PC·휴대폰 로그인 화면. [SOCIAL-LOGIN-V1](../operations/SOCIAL-LOGIN-V1.md)(대표자 설정 목록·수집 항목). 마이그레이션 없음 |
| 2026-12-08 | 병합·배포 세션 지적 보완 | PR #21 배포(마이그레이션 0021) 후: PC 자동 업데이트에 **고정 공개키(Ed25519) 서명 확인** 추가(서버·저장소 변수 침해 시 코드 주입 방지, 서명 키 만들기·서명 포함 배포판 만들기, `PC_AGENT_DOWNLOAD_SIGNATURE`). 0.3.0 은 공개키가 비어 업데이트하지 않음. 탈퇴 시 인증 코드 삭제를 LIKE → 정확 일치로(비밀번호 재설정 코드가 실제로 지워지지 않던 것도 수정), 탈퇴 보존 정보 조회 검색어 이스케이프 |
| 2026-12-08 | 상용화 준비 통합(WO-O4O-RETAIL-COMMERCIAL-READINESS-V1) | 1-5장. 회원 탈퇴(본인·운영자, 익명화 + 연락처 분리 보관 5년, 동의 증빙 유지), 보존기간 정리 작업(기본 건수 보고), 환불(전액·일할·부분, 이중 환불·결과 불명 재시도), 응답 유실 결제 주문번호 재조회(**이중 청구 버그 수정**), 토스 취소 웹훅, PC 연결 프로그램 0.3.0(Windows 설치·자동 시작·업데이트·창 요소 인식/누르기), 알림톡 준비(꺼짐), 운영자 바로가기·회원 관리·결제/환불 화면, 공개 하단 3열 배치, 개인정보 처리 현황·스마트상점 신청 정리. 마이그레이션 0021 |
| 2026-12-08 | 약관·동의·계약 해지·자동결제 안내 통합 | [POLICY-LIFECYCLE-V1](../operations/POLICY-LIFECYCLE-V1.md). 약관 종류·적용 대상(전체·매장·공급자·협동조합·크리에이터)별 판, 초안 수정·삭제, 게시 원문 잠금(DB 트리거), 시행일·적용 종료일, 일반 7일·중대 30일 공지 검사, 개정 사유·신구 비교(대조 설명+자동 줄 비교), 개별 통지(메일·수신 설정 무관), 동의·거절 기록(IP·브라우저, 쌓기만), 간주 동의, 시행 전 게시 취소, 이전 판 공개·내려받기, 회원별 조회, 사업 참여 약관 동의(사업체 신청·크리에이터 등록). **약관 변경으로 접근을 막지 않음**(처음 가입 동의만). 이용계약 해지(구독 해지와 구분): 신청·철회·운영자 지정, 자료 반환 기간(30일 또는 결제 기간 끝), 종료 7일 전 알림, 자동 종료, 파기 예정일(+7일). 자동결제 7일 전 안내·이용료 인상 30일 전 공지. 마이그레이션 0020 |
| 2026-12-08 | 메일 운영 켜짐 | 병합·배포 세션: Secret Manager `retail-smtp-pass`(Retail 전용 앱 비밀번호, 발신은 기존 관리자 Gmail — 대표자 결정), `SMTP_USER` 설정 후 배포, 스케줄러 `o4o-retail-mail-10min`. 비밀번호 재설정 메일 실제 도착 확인. 하단 팩스·저작권 표시 배포(#19) |
| 2026-12-08 | PG 신청 준비 | 공개 홈페이지 통합 점검([PG-TOSS-READINESS-V1](../operations/PG-TOSS-READINESS-V1.md)). 보완: 공개 이용요금(`/pricing`), 해지·환불 정책 문서(`/refund`, 운영자 판 관리·동의 대상 아님, 마이그레이션 0019), 고객센터(`/support`)·운영시간, 하단 링크·사업자정보확인·결제 구조 문구 정정, 정기결제 고지·동의(서버 강제·감사 기록), 운영자 ‘PG 신청 전 점검’. 메일은 Retail 전용 발신 계정으로 정정(대표자 결정) |
| 2026-12-08 | 메일 발송 | Gmail SMTP(Retail 전용 발신 계정, 대표자 결정 — 약국 계정 재사용 안 함)로 가입 이메일 인증·비밀번호 재설정·초대 메일·업무 알림 메일. 알림 메일은 발송 대기열(`mail_outbox`)에 업무와 같은 트랜잭션으로 넣고 응답 뒤·10분 정기 작업으로 보냄(최대 5번 재시도). 계정 화면 인증 상태·알림 메일 끄기, 운영자 발송 기록(주소 가림). 운영: 대표자 계정 운영자 지정 완료, 파일 점검(census·verify) 0건·실패 없음 |
| 2026-12-07 | 첫 운영 배포 | A안(서울+부하분산기) 대표자 승인 → 병합·배포 세션이 o4o-retail-prod 에 구축·`deploy` #1 성공(인증서 3개 ACTIVE, 정기 작업 2개). 후속: 워크플로 외부 액션 Node 24 버전 SHA 고정, 일회용 운영 작업 정의, 문서 반영. 업무 통합 시험은 전 기능 개발 후 |
| 2026-12-07 | 최초 배포 준비 | 독립 운영환경 설계([DEPLOY-O4O-RETAIL-V1](../operations/DEPLOY-O4O-RETAIL-V1.md): 서울 Cloud Run 1개·Cloud SQL 최소 등급·GCS 2개·부하분산기·정기 작업·비용·외부 서비스 점검·대표자 조치), 배포 준비 코드(웹 화면 서빙, `PUBLIC_ORIGIN`·호스트 검사, 접속자 IP 판정, 상태 확인, 종료 처리, 운영 로그, Dockerfile, 수동 승인 배포 워크플로, CI 이미지 빌드). 클라우드 자원은 만들지 않음 |
| 2026-12-07 | 발주 대금 결정 | B2B 발주 대금은 O4O 밖에서 매장·공급자가 직접 주고받는 방식 유지(대표자 확정) |
| 2026-12-07 | 도메인 결정 기록 | 대표 도메인 o4o-retail.co.kr, 앱 한 출처 + 공개 출처 pub. 분리([ADR-0003](../adr/ADR-0003-domain-and-origin-layout.md)), 배포 준비 항목 추가 |
| 2026-12-07 | 업무 04 (전체 기능 점검·보완) | 통합 요청서·약국 최신 기능 대비 누락 조사 후 큰 단위 3개 개발: B2B 발주 흐름·알림센터·공급자 재고 일괄수정(04-1), 협동조합 공지·문의함·탈퇴 요청·경영자 넘기기·자료 내려받기·운영자 할 일(04-2), 언어별 상품 안내·영상 링크·QR 통계·태블릿 직원 호출(04-3). MCP 도구 41개 |
| 2026-12-07 | 영역 A — 1차 | 모노레포·CI·인증·사업체/역할·협동조합·상품·취급·주문 초안 관통 |
| 2026-12-07 | 업무 01 마무리 | 단일 구독·토스 자동결제·갱신·웹훅·지원사업 기간·이용실적, 외부 AI 연결(OAuth 2.1 + MCP), 구독·AI 연결 화면 |
| 2026-12-07 | 업무 03 보완 | Windows 프로그램 창 조작(창 확인·앞으로·클릭/한 줄 입력/키 1회, 대화상자·로그인 창 멈춤), 여러 단계 작업 절차(한 번 확인 후 차례 실행·실패 시 멈춤, AI 도구 `run_pc_procedure`·`get_pc_run`), 사업체 간 자료 격리 통합 시험, 이용실적에 업무 AI·PC 업무 수 추가, AI 연결 화면 업무별 안내, 작업 규칙 `CLAUDE.md`, 거래장 사진 보관 정책(바뀐 사진 30일 뒤 정리·한 장당 교체 10번, 대표자 결정) |
| 2026-12-07 | 업무 02 마무리 · 업무 03 통합 | 대표 서비스 공개 화면·약관/개인정보 판·동의 기록·사업자 정보, 펀딩 입금 계좌, 파일 저장소(GCS), 매장 PC 연결·업무자동화(연결 프로그램), 내장 업무 AI(Google Gemini)·음성·관리자 AI 설정/사용량, 외부 AI 도구 보강(29개), 모두의 AI 자리, 통합 브라우저 확인, 스마트상점 신청 정리 |
| 2026-12-07 | 업무 02 — 4차 (협력) | 판매 매장 모집(신청·승인 시 취급상품 추가), 유통참여형 펀딩(참여 의사 등록, 운영자 입금·환불·결과 기록), 크리에이터 캠페인(프로필·지원·선정·납품·채택·콘텐츠 가져오기·운영자 숨김), 모집 MCP 도구 4개. 콘텐츠 후속: POP 는 취급상품만, 외부 링크 QR 은 https 만 + 운영자 QR 막기 |
| 2026-12-07 | 업무 02 — 3차 (콘텐츠·공개 채널) | 콘텐츠 자료함(공급자 원본·매장 사본·매장 제작 분리), 상품 연결, QR·TV/태블릿 화면·매장 홈페이지·POP 인쇄, 본문 정제 + 공개 페이지 격리, MCP 도구 4개(별도 content 범위) |
| 2026-12-07 | 업무 02 — 2차 (사진 거래장) | 거래명세서 사진 → 외부 AI 초안 → 사진 대조·확정, 불확실 값 보존·줄/합계 검산·판 검증·중복 판단·통계, MCP 도구 3개(별도 ledger 범위) |
| 2026-12-07 | 업무 02 — 1차 (상품 자료) | 매장 엑셀 상품 대조·일괄 취급·등록 요청, 상품 AI 자료 제출·운영자 검토, 공급자 엑셀 일괄 등록·공급 상품, 같은 기능의 MCP 도구 4개 |

## 1. 영역 A 진행 현황

| WO 영역 A 항목 | 상태 | 내용 |
| --- | --- | --- |
| 저장소 개발환경 | 완료 | pnpm 모노레포 (`apps/api`, `apps/web`, `packages/shared`), Node 22, `.env.example`(가짜 값), 로컬 DB `docker-compose.yml` |
| CI | 완료 | `ci.yml` 1개: 비밀값 검사·타입검사·마이그레이션 일치·빌드·통합테스트. PR #5에서 전체 통과 |
| 독립 인증 | 완료 | Better Auth 1.7.29 이메일·비밀번호, 세션 쿠키, 텔레메트리 끔. Retail 전용 테이블(`auth_*`) |
| 조직·역할 (단일 권한 원장) | 완료 | 사업체(매장·공급자·협동조합)와 구성원은 Better Auth 조직 기능과 분리된 `organizations`·`memberships`. 권한 표는 `apps/api/src/http/permissions.ts` 한 곳 |
| 사업 참여 승인 | 완료 | 신청 → 운영자 승인(active) / 정지 / 재개. 정지해도 구성원 관계는 유지 |
| 경영자·직원 (초대 → 수락 → 최종 승인) | 완료 | 초대 토큰은 해시만 저장. 수락 계정 이메일 일치 확인. 승인 전 접근 차단, 해제 즉시 반영 |
| 협동조합 운영자 권한 | 완료 | 한 매장 복수 협동조합 참여, 운영자는 자기 협동조합 신청만 결정, 매장 자료 접근 불가 |
| Drizzle schema/migration | 완료 | `apps/api/drizzle` 단일 폴더, `drizzle-kit check` 통과, 빈 DB 전체 적용 시험 |
| Fastify API·공통 계약 | 완료 | `packages/shared` zod 입력 계약, 오류 형식 `{code, message, nextAction}` |
| 업무 흐름 관통 | 완료 | 인증 → 사업체 → 상품 등록 요청 → 매장 취급 → 주문 초안 → 권한 검증 |
| 기본 화면 동선 | 완료 | 로그인·사업체 신청·초대 수락·취급상품·주문 초안·협동조합·구성원·운영 관리 + 대표 서비스(공개) 화면(업무 02 마무리) |
| 단일 SaaS 구독·청구 | 부분 | 카드 등록(빌링키 발급·암호화 저장) → 첫 달 청구 → 일 1회 갱신(`billing:renew`) → 실패 3회 시 종료, 해지 예약. 토스 API는 가짜 클라이언트로 시험. **실제 토스 테스트 키 연동 확인은 키 준비 후** |
| 지원사업 기간·이용실적 | 완료 | 지원기간에 시작하는 이용기간은 0원 `subsidized` 기록. 이용실적은 감사로그 집계 + 업무 AI 요청 수·완료한 PC 업무 수(실제 기록만, 가공·추정 없음) |
| 외부 AI용 OAuth/MCP | 완료 | Better Auth OAuth Provider(동적 등록·PKCE·동의·리소스 지정 토큰) + `/mcp`(무상태). 범위 7개(retail·ledger·content 읽기/쓰기, pc:use), 도구 51개(2026-12-11 기준, [MCP-TOOLS](../reference/MCP-TOOLS.md)가 원본. 2026-12-08 W2 `list_improvement_requests`·W4 `update_listing_price`, 2026-12-09 `get_site_kit`·`save_site_draft`·`get_store_sales` 추가) |
| 구독·AI 연결 화면 | 완료 | 매장 ‘구독·결제’ 탭(토스 카드 등록창), 운영자 가격·구독 현황·지원사업·이용실적, AI 동의 화면·‘AI 연결’ 메뉴(주소 안내·연결 해제) |

## 1-2. 업무 02 진행 현황 (WO 영역 B)

| 특화 업무 | 상태 | 내용 |
| --- | --- | --- |
| 매장 엑셀 상품 DB 확충 | 완료 | 브라우저에서 .xlsx·.csv(UTF-8·EUC-KR) 읽기, 머리줄 자동 탐지·열 지정, 200줄 묶음 대조. 바코드는 GS1 체크숫자 검사 후 GTIN으로 정규화해 정확 일치, 상품명은 대소문자·공백 무시 정확 일치 **후보만**. 잘못된 바코드는 상품명으로 우회하지 않음. 바코드 1건 일치만 미리 선택, 나머지는 사용자 선택 → 일괄 취급 등록. 없는 상품은 체크한 줄만 등록 요청(검수·이전 요청과 겹치면 새로 만들지 않음). 판매가·재고·POS 코드·원본 파일은 서버로 보내지 않음 |
| 상품 AI 자료 (외부 AI 근거자료 + 관리자 검수) | 완료 | 조사 요청문(.txt, 상품명·바코드만) 내려받기 → 외부 AI 답변 JSON(`retail-product-info-v1`) 붙여 넣기/파일 → 검토 대기. 항목마다 https 근거 주소 필수, 근거 목록에 선언한 주소만 허용. 운영자가 근거를 확인하고 반영할 **검수 완료** 상품을 정해 승인(바코드 다르면 거부). 승인된 자료만 상품에 표시(취급상품 ‘AI 자료’) |
| 공급자 엑셀 등록·열 매핑·중복검사 | 완료 | 열 지정 → 확인(새 상품·기존 상품 연결·공급가 수정·오류) → 오류 줄 빼고 등록. 파일 내 바코드·공급자 코드·상품명 중복, 공급자 코드와 바코드 상품 불일치 검사(바코드 없는 줄은 상품명으로 중복 검사). 검수 상품은 바코드로 연결(파일 상품명은 쓰지 않음). 같은 공급자 코드 재업로드는 공급가·재고 수정. 공급자 단위 잠금 + requestId 재전송 방지. 공급 상품 목록·개별 수정·공급 중지 |
| 외부 AI 도구 | 완료 | `match_products`·`submit_product_info`·`check_supplier_products`·`submit_supplier_products` (화면과 같은 함수·권한) |
| 카메라 거래명세서 (사진 거래장) | 완료 | 외부 AI(연결 시 `prepare_trade_document`, 미연결 시 요청문 + JSON 붙여 넣기)가 초안을 만들고, 매장 경영자·관리자가 사진과 대조해 고친 뒤 확정. 읽지 못한 값은 null + `unresolved` 경로로 보존(추정 금지), 줄 금액(수량×단가+조정)·품목 합계는 정수 고정소수로 정확히 검산, 모르는 금액으로 합계를 만들지 않음. 고칠 때마다 판(version·revision)과 전체 사본 기록, 확정은 본 판과 같을 때만. 사진(최대 8장·2MB, 형식은 파일 내용으로 확인)은 이 매장만 보고 외부 AI 에 돌려주지 않음. 확정된 기록과 사진·문서번호·내용이 겹치면 자동 병합 없이 사람이 사유와 함께 판단. 확정 시 품명·바코드만 미검수 상품으로 등록 요청(가격 미전달), 재고·발주·결제 불변. 매입·반품 통계는 코드로 계산 |
| 주문전표(사진 → 주문 목록) | 기존 도구로 대체 | 약국의 주문전표는 확정 전 주문 목록 초안. Retail 은 `create_order_draft`(취급상품만, requestId 멱등)로 같은 역할을 한다. 별도 기능을 두지 않음 |
| 콘텐츠 자료함 (외부 AI 제작 → 등록·관리) | 완료 | 외부 AI(연결 시 `save_content_draft`, 미연결 시 작성 규칙 복사 + HTML 붙여 넣기)는 **비공개 초안만** 저장하고, 사용 중(ready)인 자료는 고칠 수 없음. 공급자는 원본을 만들어 ready 로 두면 모든 매장에 공유, 매장은 가져와 사본(초안)을 만든다. 사본은 원본과 외래키로 묶지 않고 이미지도 매장 소유로 복사 — 원본을 고치거나 지워도 사본은 그대로, 사본을 고쳐도 원본 불변(원본이 바뀌면 목록에 표시만). 판(version) 검증, requestId 멱등. 이미지는 JPEG·PNG·WebP(파일 내용 확인) 2MB, 사업체당 200MB |
| 상품 연결 | 완료 | 콘텐츠 ↔ 공통 상품(검수 상품 또는 내가 등록 요청한 상품) 다대다. 상품 자체는 바꾸지 않음. 상품 QR 표시 순서는 약국과 같게 매장 연결 콘텐츠 → 승인된 상품 AI 자료 요약 → '안내 없음' |
| 공개 채널 (QR·TV/태블릿·홈페이지·POP) | 완료 | 채널마다 따로 켬(등록·ready 만으로 공개되지 않음). QR: 바뀌지 않는 주소, 대상(콘텐츠·취급상품·외부 링크)·켜고 끄기 변경 가능, 끄면 410, 익명 하루 합계 스캔 수, SVG 내려받기, 매장당 200개. 화면: 콘텐츠 순서·표시 시간, 스크립트 없이 자동 넘김. 홈페이지: 매장당 하나(주소 유일), 올린 콘텐츠 목록. POP: A4·A5·가격표 카드, 판매가·QR 포함 인쇄용 페이지. 정지된 매장·보관된 콘텐츠는 모든 채널에서 닫힘 |
| 임의 HTML/JS 격리 | 완료 | ① 저장 시 서버 정제(허용 태그·style 속성만, 스크립트·이벤트·iframe·form·외부/타 사업체 이미지·javascript: 제거, 지운 항목을 사람·AI 에 알림) ② 공개·미리보기·POP 응답 CSP `default-src 'none'`(스크립트·외부 연결·폼 차단) + `sandbox`(고유하지 않은 출처 → 로그인 쿠키·API 접근 불가) + `frame-ancestors`. TV 화면은 자동 넘김을 위해 sandbox 대신 ①·CSP 만 적용(스크립트 없음). 캐시하지 않아 끄면 즉시 반영 |
| 판매 매장 모집 | 완료 | 공급자가 **공급 상품**마다 모집 하나(공급가·권장 소비자가·조건). 승인된 모든 매장에 공개, 신청은 매장 **경영자만**(약국과 같음), 진행 중 신청은 매장마다 하나. 공급자가 승인·반려(사유)·거래 종료(사유), 매장은 대기 중일 때만 취소. 승인하면 그 상품이 검수 상품일 때 매장 취급상품에 넣고 비어 있는 판매가에 권장 소비자가를 둠(이미 있으면 그대로). 주문·결제는 만들지 않음. 모든 상태 변경은 현재 상태 조건부(동시 처리 한 번만) |
| 유통참여형 펀딩 | 완료 | 결제가 아니라 **참여 의사 등록**(안내문 동의 필수). 공급자 작성 → 검토 요청 → 운영자가 열기·돌려보내기. 기간(한국 날짜)·최소 참여금·정원 확인(펀딩 행 잠금으로 동시 참여에도 정원 초과 없음), 참여는 매장 경영자만. 입금·환불은 운영자가 계좌 확인 후 **덧붙여 기록**(requestId 멱등, 환불은 입금 합계까지), 입금 기록이 있으면 매장이 직접 취소 불가. 목표 달성·미달·중단은 운영자가 기록(자동 판정 없음). 공동구매는 약국에서 폐지되어 만들지 않음 |
| 크리에이터 캠페인 (인플루언서) | 완료 | 별도 가입 유형 없이 프로필을 만든 사용자가 크리에이터(활동명·https 채널·작업물·스스로 적은 지표, 연락처 없음). 공급자 캠페인(게시물·UGC, 인원·모집/제작 기간·제품 제공·**보상은 글로만**·이용 조건) → 모집 시작(이후 수정 불가, 기간 연장 1회) → 지원(자기 사업체 캠페인 불가) → 선정(인원 초과 409) → 대화(선정 후, 당사자만) → https 링크 납품 → 수정 요청·채택 → 권리 확인 후 공급자 콘텐츠 **초안**으로 가져오기(링크·표기만). 공급자는 프로필에 적은 것만 봄(계정 이메일 비공개). 광고 표시·건강 표현 안내 상시 표시. 운영자가 캠페인·프로필 숨김. 수수료·대금 중개 없음 |
| 외부 AI 도구 (협력) | 완료 | `list_recruitments`·`apply_recruitment`·`list_recruitment_applications`·`decide_recruitment_application` (retail 범위, 화면과 같은 함수·권한). 펀딩·캠페인은 약국과 같게 AI 도구 없음 |
| 대표 서비스(공개) 화면 | 완료 | 로그인 전 첫 화면(서비스 소개·매장/공급자/협동조합/크리에이터 역할별 시작 안내·AI 활용 안내), 이용약관·개인정보처리방침 공개 화면, 사업자 정보 표시. 모바일 폭 확인 |
| 약관·동의 기록 | 완료 | 약관은 (종류·적용 대상)별 **판(version)** 으로 관리. 2026-12-08 통합 보완으로 공지 기간·개별 통지·동의/거절·간주 동의·이전 판 공개·신구 비교·사업 참여 약관 추가, 개정 때 재동의 차단은 없앰([POLICY-LIFECYCLE-V1](../operations/POLICY-LIFECYCLE-V1.md)). 사업자 정보는 운영자 화면에서 입력(저장소에 실제 값 없음). **약관 본문은 기획 세션 작성·전문가 검토 후 운영자가 등록** |
| 펀딩 입금 계좌 | 완료 | 공급자가 펀딩별 입금 계좌 지정 → 운영자 검토(승인·반려) → 승인된 계좌가 있어야 운영자가 펀딩을 열 수 있음. 매장은 **참여한 펀딩**의 승인된 계좌만 봄. 변경은 새 검토 대상이 되고 이력이 남으며 참여 매장에 변경 알림. O4O 는 돈을 받거나 옮기지 않음 |
| 크리에이터 캠페인 보상 | 유지 | 수수료 0원, 대금 중개 없음(보상은 글로만 표기). 변경은 대표자 결정 |

## 1-3. 업무 03 진행 현황 (파일 저장소 · PC 자동화 · AI)

| 항목 | 상태 | 내용 |
| --- | --- | --- |
| 파일 저장소(GCS) | 완료(로컬) | 거래명세서 사진은 **비공개 버킷**(API 가 권한 확인 후 전달), 콘텐츠 이미지는 **공개 버킷**(추측하기 어려운 키, 오래 캐시). 키는 `orgs/{사업체}/…`. DB 에는 키·크기·형식·해시만. 저장 순서: 파일 먼저 → DB, DB 실패 시 파일 삭제. 삭제 순서: 파일 먼저 → 실패하면 503 과 함께 기록 유지(없음 404 는 이미 지운 것으로 처리). 매장 사본은 파일도 따로 복사(원본 삭제와 무관). 저장소 추상화는 `FileStore` 하나(GCS·시험용 메모리)만. 설정이 없으면 기존처럼 DB 저장 |
| 기존 DB 파일 이전 도구 | 완료(로컬) | `pnpm storage census·migrate·verify·orphans·purge-closed`. 이전은 해시 대조 후에만 DB 바이트 비움(선택), 고아 파일 점검·삭제, 사업체 해지 후 **7일 뒤** 파일 정리(운영자 해지 결정 → 유예). 같은 `purge-closed` 명령이 **바뀐 지 30일 지난 거래장 사진**도 지운다(DB 바이트·저장소 파일 모두, 버킷 미설정 시 DB 에만 있는 사진만). 하루 한 번 실행 권장 — 정기 실행 등록은 병합·배포 세션과 협의 |
| 매장 PC 연결 | 완료(로컬) | 화면에서 일회용 8자리 코드(2분, 해시 저장) → PC 연결 프로그램에서 입력 → PC 자격증명(해시 저장). 매 호출마다 PC·사업체·연결한 사용자의 구성원 자격과 역할 재확인(해제·정지 즉시 반영). 사용자별 지정 PC 하나, 다른 PC 로 넘기지 않음. 자기가 연결한 PC 에만 업무 요청 |
| 정해진 PC 업무 | 완료(로컬) | `system.info`·`files.list`·`excel.read`·`window.check`·`window.elements`(읽기) / `web.open`(https 만)·`window.focus`·`window.input`·`window.invoke` = **사람 확인 필요**(`program.run` 은 2026-12-14 없앰)(화면에서만 확인, AI 는 확인 불가). 등록 폴더 밖 파일·바로가기 링크 거부. 임대 120초, 읽기 업무는 3번까지 다시 맡김, 확인 업무는 다시 실행하지 않고 `needs_review` 로 사람에게 알림. 절차 저장·재사용. 엑셀 결과를 ‘취급상품 정리’로 넘김 |
| Windows 프로그램 창 조작 | 완료(가짜 창으로 시험) | 약국 local-agent 화면 조작 경계 계승. `window.check`(읽기: 창 있음·개수·앞에 있는지·대화상자 여부만, 창 제목·화면 내용은 보내지 않음) / `window.focus`·`window.input`(사람 확인). 창은 PC 에 등록한 실행 파일 이름으로 찾고 **정확히 하나**일 때만 다룸. 입력은 요청 1건 = 왼쪽 클릭 1회(창 안 0~1 위치) · 한 줄 글자(500자, 제어문자 없음) · ENTER/TAB/ESC 1회. 실행 직전 창이 앞에 없으면 입력 안 함, 같은 프로그램 대화상자나 로그인·비밀번호 성격 창이면 멈추고 사람에게 넘김. 입력한 글자는 결과에 싣지 않음. PowerShell 은 저장소의 `windows/*.ps1` 만 `-File` 로, 값은 환경변수로만(명령줄 조립·셸 없음). Windows 가 아닌 PC 는 이 업무를 알리지 않아 서버가 미리 막음 |
| 여러 단계 작업 절차 | 완료(로컬) | 절차 = 정해진 업무 단계 최대 10개(예: 프로그램 실행 → 창 앞으로 → 검색칸 클릭 → 상품명 입력 → ENTER). 실행할 때 단계 사본을 남기고, 위험 단계가 있으면 **단계 목록 전체를 사람이 한 번 확인**해야 시작. 앞 단계가 완료돼야 다음 단계를 대기열에 넣고, 실패·취소·확인 필요가 되면 멈춤(다음 단계 만들지 않음). requestId 멱등, 사업체·요청자 범위. 화면에서 단계 추가로 만들거나 완료한 업무에서 저장. 내장·외부 AI 는 `run_pc_procedure` 로 요청만(확인은 화면) |
| PC 연결 프로그램 | 완료(로컬) | `apps/pc-agent`(Node 22): pair·folder·program·status·run, 0.2.0 창 조작, **0.3.0 설치 스크립트·로그인 시 자동 시작·자동 업데이트(Ed25519 서명 확인)·창 요소 보기**. 설치 마법사(exe/msi)·코드 서명 인증서는 4-3, Windows 실기는 4-2 |
| POS·ERP 전용 연결 | 만들지 않음 | 지시대로 프로그램별 전용 연결은 만들지 않음. POS 가 내보낸 엑셀/CSV 를 `excel.read` 로 읽는 공통 경로만. 아래 4장 조사 결과 참고 |
| 내장 업무 AI | 완료(가짜 AI 로 시험) | Google Gemini(REST, 키는 헤더로만). **외부 AI 와 같은 업무 함수·권한 검사**(`runBizTool` 하나를 화면 AI·MCP 가 같이 씀). 조회: 운영 요약·상품 찾기·취급상품·주문·거래장·매입 분석·공급 상품·모집·업무 안내·PC 상태. 쓰기(취급 등록·주문 초안·PC 업무 요청)는 **제안 카드 → 사람이 실행** (requestId 멱등). 대화는 저장하지 않고 사용량(토큰·비용)만 기록, 사업체 월 한도(429). 오류마다 복구 안내 |
| 음성 | 완료(가짜로 시험) | 관리자가 ‘브라우저 음성’(기본, 비용 없음) 또는 ‘Google 음성’(STT v2·TTS v1, 서비스 계정 ADC) 선택. 오디오·문장은 저장하지 않음 |
| 관리자 AI 설정 | 완료 | 사용 여부·제공자·모델(기본 `gemini-3.8-flash`, 약국과 같은 값)·토큰 단가·사업체 월 한도·음성 방식, 월별 사업체 사용량·비용 |
| 모두의 AI | 자리만 | 제공자 목록에 자리만 두고 **켜면 400(`AI_PROVIDER_NOT_AVAILABLE`)**. 공식 API·연결 규격이 확인되면 Google 과 병용하도록 같은 설정 화면에서 켬. 임의 구현 없음 |
| 제작 AI(콘텐츠·이미지·영상·홈페이지) | 내부 개발 안 함 | 지시대로 외부 AI(ChatGPT·Claude 등)가 만들고 Retail 은 MCP 로 초안 저장·검증·공개만 |
| 외부 AI 보강 | 완료 | MCP 도구 22 → 31개: `get_work_summary`·`get_trade_stats`·`list_supplier_offers`·`get_work_guide`·`get_pc_connection`·`request_pc_task`·`get_pc_task`·`run_pc_procedure`·`get_pc_run`(새 범위 `pc:use`). AI 연결 화면에 업무별 활용 안내(무엇을 부탁하고 사람이 무엇을 마무리하는지)와 범위 이름 표시. 외부 AI 의 PC 요청도 위험 업무는 사람 확인 |

## 1-4. 업무 04 진행 현황 (전체 기능 점검 · 보완)

대표자 지시(2026-12-07): 통합 개발 요청서와 O4O-약국 최신 업무 기능을 기준으로 누락·미완성 영역을 조사하고 큰 단위로 묶어 개발. 약국에서 **개발 중인 기능은 완료로 보지 않았다**.

### 조사 결과 (약국 기능 → Retail)

| 약국 업무 기능 | Retail 판단 | 처리 |
| --- | --- | --- |
| B2B 주문(장바구니 → 주문 → 공급자 처리 → 출고·배송) | 누락(초안까지만 있었음) | 04-1 에서 개발. **결제는 O4O 밖**(아래 대표자 확인 사항) |
| 공급자 재고·공급가 관리, 주문 처리 화면 | 누락 | 04-1 |
| 알림(업무 알림 목록·안 읽은 수) | 누락 | 04-1 알림센터, 업무 처리와 같은 트랜잭션에서 기록 |
| 카카오 알림톡·문자 | 누락 | **외부 준비 필요**(발신 프로필·대행사 계약). 알림센터만 먼저 |
| 협동조합 공지·확인 | 누락 | 04-2 |
| 문의함·개선 요청(운영자 답변), 개선 요청 MCP 도구 | 누락 | 04-2 (`submit_improvement_request`) |
| 회원 탈퇴·사업체 종료(운영자 2단계), 경영자 이전 | 일부(운영자 해지만) | 04-2 탈퇴 요청·경영자 넘기기. 자료 삭제는 하지 않음(법정 보관·약관 확정 후) |
| 운영자 할 일 요약 | 누락 | 04-2 |
| 내 자료 내려받기(CSV) | 누락 | 04-1·04-2 발주·받은 발주·취급상품·확정 거래기록 |
| 다국어 상품 안내, 상품 영상 | 누락 | 04-3 (번역은 매장 또는 외부 AI, 내부 생성 없음) |
| QR 분석 | 일부(QR별 합계만) | 04-3 날짜별·많이 찍힌 QR |
| 태블릿 상담 요청 | 누락 | 04-3 직원 호출 버튼(손님 정보 받지 않음) |
| 공동구매·B2C 판매·사이니지 시간표·매장 블로그 | 약국에서 제거됨 | 만들지 않음 |
| 운영자용 MCP, 결과 위젯 | 약국 개발 중 | 완료로 보지 않음, 만들지 않음 |
| 이메일 인증·초대 메일 | 누락 | 2026-12-08 완료(Gmail SMTP) — 비밀번호 재설정·알림 메일 포함 |
| .xls(구형 엑셀) | 누락 | 만들지 않음: 지원 라이브러리(SheetJS) npm 판 취약점·배포 중단. .xlsx·.csv 로 저장 안내 유지 |

### 개발한 기능

| 항목 | 상태 | 내용 |
| --- | --- | --- |
| 공급 상품 찾기 | 완료 | 승인된 공급자의 판매 중 검수 상품, 공급가·**재고 상태**(재고 있음·적음(10 이하)·품절·표시 안 함, 숫자는 매장에 안 보임)·이미 취급 여부 |
| 발주 흐름 | 완료 | 공급자별 초안(직원도 가능) → **경영자·관리자만 보내기**(공급가 고정·재고 확인·알림) → 공급자 접수(재고 차감)·거절(사유) → 출고(택배사·송장) → 배송 완료 / 매장 ‘받음’. 매장 취소는 접수 전만, 공급자 접수 취소는 재고 되돌림. 모든 상태 변경은 조건부 갱신으로 한 번만 |
| 공급자 받은 발주 | 완료 | 처리할 건수 요약(접수·출고 대기, 배송 중, 재고 적음·품절), 상태별 목록, CSV |
| 공급가·재고 일괄 수정 | 완료 | 50줄까지 공급 상품 ID 또는 공급자 코드로, requestId 멱등 |
| 알림센터 | 완료 | 사업체 알림(전체 / 경영자·관리자 대상), 사람별 읽음 표시, 머리글의 알림 버튼. 발주·모집·협동조합·구성원 승인 대기·공지·문의 답변·직원 호출 |
| 협동조합 공지 | 완료 | 조합 운영진이 작성 → 참여 승인 매장에만 보임·알림, 확인 표시(경영자·관리자, 한 번만)와 조합의 확인 현황, 내리기 |
| 문의함 | 완료 | 이용 문의·개선 요청·오류 신고·회원 탈퇴 요청. 탈퇴 요청은 **마지막 경영자이면 막고** 경영자 넘기기를 안내. 운영자 답변·처리 완료, 사업체 문의면 알림 |
| 경영자 넘기기 | 완료 | 현재 경영자 → 최종 승인된 구성원(받는 사람 이메일 재확인), 넘긴 사람은 관리자. 구성원 행 잠금으로 동시 처리 방지 |
| 자료 내려받기 | 완료 | 발주·받은 발주·취급상품·확정 거래기록 CSV(엑셀 한글용 BOM, `= + - @` 로 시작하는 칸은 수식 실행 방지) |
| 운영자 할 일 | 완료 | 참여 승인·상품 검수·상품 AI 자료·펀딩·펀딩 계좌·문의·탈퇴 요청 건수, 운영 관리 첫 화면에 문의함 |
| 언어별 상품 안내·영상 | 완료 | 취급상품별 ko·en·zh·ja·vi 안내(일반 글 3000자), 영상은 유튜브·비메오·네이버TV·인스타그램·틱톡 https 링크만. QR 상품 페이지에서 `?lang=`·브라우저 언어로 고름 |
| QR 통계 | 완료 | 7·30·90일 날짜별 합계(빈 날 0), 많이 찍힌 QR 10개. 다른 매장 스캔 섞이지 않음 |
| 태블릿 직원 호출 | 완료 | 화면 설정에서 켜면 공개 화면 아래 버튼(상품 찾기·상품 문의·계산·기타). 스크립트 없는 폼이며 그 화면만 `form-action 'self'`. 같은 화면 60초 안 재호출·대기 30건 이상은 새로 만들지 않음. 매장 누구나 처리 |
| 외부 AI 도구 | 완료 | 31 → 41개: `search_supply_offers`·`list_supplier_orders`·`get_supplier_order`·`update_supplier_offers`·`list_cooperative_notices`·`submit_improvement_request`·`get_qr_stats`·`list_consult_requests`·`get_product_guide`·`save_product_guide`. 업무 안내에 채널·계정 항목 추가 |

### 대표자 결정
- **B2B 발주 대금 (2026-12-07 확정)**: 대금은 **O4O 밖에서 매장과 공급자가 직접** 주고받는 방식을 유지한다. O4O 는 발주 대금을 받거나 정산하지 않는다(약국의 토스 주문 결제는 계승하지 않음). 발주에는 보낼 때의 공급가만 기록한다.

## 1-5. 상용화 준비 통합 (WO-O4O-RETAIL-COMMERCIAL-READINESS-V1, 2026-12-08)

조사 → 구현 → 보완 → 재조사 → 검증을 한 작업으로 진행했다. 자동 시험은 실제 PostgreSQL 위에서, 외부 서비스(토스·Windows 창 도구)는 가짜로 대체했다.

### 조사에서 찾은 빈칸

| 영역 | 찾은 것 | 처리 |
| --- | --- | --- |
| 회원 탈퇴 | 문의로 요청만 받고 실제 처리 수단 없음. 회원 행을 지우면 약관 동의·발주·감사 기록 79곳이 끊기거나 사라짐 | 익명화 방식 탈퇴 구현(아래). 약관 동의·공지 FK 를 cascade → no action |
| 보존기간 | 방침에 기간을 쓰겠지만 정리 작업이 없음 | 정리 작업 구현, **기본은 건수만 보고**(지시: 확정 전 임의 삭제 금지) |
| 결제 | 환불 수단 없음(상점관리자에서만 가능, 앱 상태와 어긋남) | 운영자 환불 + 취소 웹훅 반영 |
| 결제 | **카드 재등록 재시도 때 응답을 못 받은 결제가 있으면 새 기간으로 한 번 더 청구될 수 있음**(시험으로 재현) | 기존 대기 결제의 기간을 재사용 + 주문번호로 먼저 조회 |
| PC 연결 | 설치·자동 시작·업데이트 없음, 위치(0~1) 클릭만 | 0.3.0 (아래) |
| 개인정보 | 방침 ‘접속 기록 1년’ 과 정리 기간 불일치(초안 30일) | 코드를 1년으로 맞춤. [PRIVACY-FACTS-V1](../operations/PRIVACY-FACTS-V1.md) |
| 외부·내장 AI 도구 | 운영자 기능(탈퇴·환불)이 AI 도구에 노출되는지 | 노출 없음 확인. 탈퇴 시 외부 AI 토큰 삭제, `window.invoke` 는 사람 확인 대상 |
| 운영자 화면 | 한 화면이 길어 찾기 어려움, 회원·결제 화면 없음 | 바로가기·회원 관리·결제 내역/환불 |

### 개발한 기능

| 항목 | 상태 | 내용 |
| --- | --- | --- |
| 회원 탈퇴 | 완료 | 본인(‘탈퇴’ 입력) 또는 운영자(사유 필수). 이름·이메일 익명화, 세션·로그인 수단·인증 코드·외부 AI 토큰·동의 삭제, 구성원 권한 해제(기록 유지), 크리에이터 공개 정보 비움, 메일 수신 설정 삭제·미발송 메일 건너뜀·발송 기록 주소 익명화, 탈퇴 문의 닫기, 감사 기록. 원래 이메일·이름은 `withdrawn_accounts` 에 5년(운영자 조회도 감사 기록). 운영자 계정·혼자 경영자인 사업체가 있으면 거절. 같은 이메일로 새 가입 가능(이전 기록과 분리) |
| 보존기간 정리 | 완료(매일 실제 삭제, 2026-12-12) | 기간은 [PRIVACY-FACTS-V1](../operations/PRIVACY-FACTS-V1.md) 3장. 매일 `purge-closed` 작업이 지우고 `retention.purged` 감사 기록. 스위치·수동 실행 화면 없음. 운영 첫 실행 결과 확인은 4-2 |
| 환불 | 완료 | 운영자 ‘결제 내역 · 환불’: 견적(이용일수·일할 금액·7일 이내 전액 대상), 전액·일할·직접 입력, 구독 오늘 종료 선택. 토스 결제 취소(부분 취소 금액·멱등키). 결과 불명은 ‘확인 필요’로 남고 같은 금액 재실행 시 같은 키로 한 번만 취소. 토스 거절은 실패 기록. 사업체에 `이용료 환불` 필수 알림 |
| 결제 안정 | 완료 | 응답 유실 결제(60초 이상 대기)는 다음 청구 전에 주문번호로 조회해 반영. 웹훅이 CANCELED·PARTIAL_CANCELED 를 받아 환불 금액·상태 반영 |
| PC 연결 프로그램 0.3.0 | 완료(가짜 창 도구 시험) | Windows 설치 스크립트(`install.ps1`: 설치 폴더 복사·Node 22 확인·연결·로그인 시 자동 시작 작업 등록·실패 시 재시작), 제거, 배포판 zip + sha256 만들기. 새 버전 알림(heartbeat), `auto-update on` 일 때 https·sha256 확인 후 교체·재시작. **창 요소 보기**(UI Automation: 버튼·메뉴·탭·입력칸 등 이름, 비밀번호 칸 이름은 비움) · **창 요소 누르기·입력**(이름·자동화 ID 로, 앞 창일 때만, 대화상자·로그인 창이면 멈춤, 비밀번호 칸 거부, 사람 확인). PC 화면에 설치 파일 링크·새 버전 표시 |
| 카카오 알림톡 준비 | 준비만(꺼짐) | 발송 인터페이스·꺼진 기본값·검수용 템플릿 초안 5개(발주·출고·자동결제 안내·환불·계약 해지), 운영자 메일 화면에 상태 표시. 휴대전화 수집·대행사·템플릿 승인 전에는 켤 수 없음(`ALIMTALK_PROVIDER=none` 만) |
| 운영자 화면 | 완료 | 위쪽 고정 바로가기 13개, 회원 관리(찾기·탈퇴 처리·보존 정보 조회), 결제 내역·환불 |
| 내 계정 | 완료 | 회원 탈퇴 절차(남는 기록 안내 → 확인 문구 → 탈퇴 → 로그아웃) |
| 공개 하단 | 완료 | 화면 전체 폭, 약관·서비스 링크 가운데, 사업자 정보 3열(좌: 회사명·대표자·사업자등록번호·통신판매업·사업자정보확인 / 가운데: 주소·개인정보 보호책임자·호스팅 / 우: 전화·팩스·이메일·운영시간), 저작권 맨 아래 가운데, 태블릿 2열·휴대폰 1열. 값은 운영자 사업자 정보 그대로. 링크 7개 각 화면 열림 확인 |
| 문서 | 완료 | [PRIVACY-FACTS-V1](../operations/PRIVACY-FACTS-V1.md), [SMARTSTORE-APPLICATION-V1](../operations/SMARTSTORE-APPLICATION-V1.md), DEPLOY 6-2 |

### 시험
- API 전체 162개(23개 파일) 통과: 탈퇴 3·보존기간 1·환불 4·업데이트 알림 2·알림톡 2 추가.
- PC 연결 프로그램 10개 통과: 창 요소 보기·누르기·입력, 버전 비교·sha256 불일치 거부 추가.
- 브라우저(Playwright): 공개 하단(데스크톱·태블릿·휴대폰), 하단 링크 7개, 운영자 바로가기·회원 탈퇴 처리·보존 정보 조회·결제 화면, 본인 탈퇴 후 로그아웃(401).

## 1-6. 소셜로그인 (WO-O4O-RETAIL-SOCIAL-AUTH-V1, 2026-12-08)

조사: Retail 인증(Better Auth 1.7.29 — 계정 연결·해제·콜백 오류 코드·외부 AI OAuth 플러그인과의 연동 확인)과 약국 구현(자체 Express 구현: 이메일 자동 병합 없음, 재인증 후 연결, 제공자 토큰 미저장, **연결 해제 기능은 없음**)을 비교해 원칙만 가져오고 코드는 Better Auth 로 새로 구성했다.

| 항목 | 상태 | 내용 |
| --- | --- | --- |
| 카카오·Google 로그인 | 완료(가짜 제공자 시험) | 환경변수 `KAKAO_CLIENT_ID/SECRET`·`GOOGLE_CLIENT_ID/SECRET` 이 둘 다 있을 때만 켜짐. 카카오 이메일·닉네임만 요청(사진 제외), Google 계정 선택 화면·사진 버림. 제공자 토큰 저장 안 함 |
| 새 회원 | 완료 | 첫 로그인에 회원 생성, 제공자가 인증한 이메일만(아니면 거절). 약관 동의 화면 후 이용, 외부 AI 동의 화면 앞에도 같은 동의. 사업 참여·운영자 권한은 기존 절차 |
| 연결·해제 | 완료 | 자동 병합 없음(`account_not_linked` 안내), 로그인한 회원이 내 계정 → 로그인 수단에서 연결(최근 10분 로그인, `REAUTH_REQUIRED`), 여러 제공자, 다른 회원에 연결된 계정 거절, 마지막 수단 해제 거절, 감사 기록 `auth.social_linked/unlinked`. 소셜 전용 회원은 비밀번호 재설정으로 이메일 로그인 추가 |
| 화면 | 완료 | 로그인·가입 탭에 카카오(노란 버튼)·Google 버튼, 휴대폰 크기 확인, 오류 코드별 한국어 안내, 외부 AI 연결 중 실패 시 요청 값 유지 |
| 운영 준비 | 대표자 조치 | [SOCIAL-LOGIN-V1](../operations/SOCIAL-LOGIN-V1.md) 1장 한 목록(카카오 앱·비즈 앱·동의항목·Redirect URI, Google 동의 화면·클라이언트, 변수·Secret Manager). `deploy.yml` 이 ID 변수가 있을 때 비밀값을 붙임 |
| 개인정보 | 기획 세션 전달 | SOCIAL-LOGIN-V1 2장(수집 항목·목적·외부 연계·보존), PRIVACY-FACTS 1·2장 반영 |

시험: `social-auth.test.ts` 20개(카카오·Google 요청 범위·콜백 주소, 새 회원·재로그인, 이메일 미동의·미인증 거절, 자동 병합 없음, 직접 연결·복수 제공자, 다른 회원 계정 거절, 오래된 세션 거절, 마지막 수단 해제 거절, 해제 감사 기록, 비밀번호 추가, 외부 AI 동의 화면 연결). API 전체 178개 통과. 브라우저: 로그인 화면(PC·휴대폰), 카카오 가입 → 내 계정 → Google 연결 → 해제, 오류 안내.

## 1-7. 상용화 최종 통합 개발 (WO-O4O-RETAIL-COMMERCIAL-FINAL-IMPLEMENTATION-V1, 2026-12-09~)

기준: 상용화 최종 통합 개발 범위 보고서와 대표자 결정(2026-12-09). 개발 기간은 적지 않는다. PR 은 단계별 최대 3개, 운영 배포는 모두 병합한 뒤 한 번.

### 진행 상태

| 단계 | 범위 | 기존 구현 활용 | 신규 구현 | 상태 | 자동 검증 | 실제 운영 검증 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 기반 | 주소 공간·로그인 연결 | 한 주소 앱·호스트 검사(`pub.`), better-auth | 공간 판정(`/api/site`), 공간별 화면·메뉴, 대표 주소 한 번 로그인(도메인 쿠키), 가입·OAuth·MCP·웹훅 대표 주소 전용, 출처 확인 | 완료 | API 9개(spaces.test) · 브라우저 3개(spaces.spec) | 미검증(DNS·인증서 후) |
| 1 기반 | 관리자 admin. | 운영 화면 12개 탭, `platform_admins` | Google 전용 별도 인증(`/api/admin-auth`), 가입·이메일·카카오·재설정 없음, 운영자 서버 확인·거부 감사, 12시간(마지막 사용 기준), admin. 에서만 운영 API | 완료 | 위 시험에 포함 | 미검증(Google 리디렉션 URI 등록 후) |
| 1 기반 | 하단 사업자 표기 | `legal_profile`, 공개 Footer | 업무 공간·운영 화면 공용 작은 표기(관리자 입력값 그대로, 약관은 대표 주소) | 완료 | 브라우저 시험 | 미검증 |
| 1 기반 | 구독 상태(결정 6) | 구독·결제·환불·지원기간 | 매장 업무 제한(조회·내보내기·재구독·해지·양도·구성원·사업체 정보만), 업무 AI 제한(`ai.use`), 공개 화면 중지(주소·자료 보관), 재구독 복원, 결제 실패 7일 매일 재시도·안내·만료 알림, 화면 안내 띠, 이용요금 안내 | 완료 | billing.test(만료·복원·공개 중지) | 미검증(토스 가맹 후) |
| 2 사업 | 협동조합 실운영 | 조합 가입 신청·승인·탈퇴, 공지·자료·모집 | 조합 공개 소개(`/pub/coop/{주소}`, Organization 구조화 정보)·업종·지역, 가입기준·운영 규칙 판(바뀌면 신청 매장 재동의, 이전 판 동의는 승인 불가), 가입 신청 답변, 조합 검색(이름·업종·지역·나눔), 기능 켜기·끄기 | 완료 | coop.test | 미검증 |
| 2 사업 | 여러 조합 공급 조건 제안 | 공급자 상품·공급가, 발주 | 조합 검색 후 여러 곳 선택(쪽을 넘겨도 유지·전체 선택·선택 목록에서 빼기), 여러 상품 조합 가격, 공통·조합별 배송비·무료배송 기준·최소 주문, 확인 후 일괄 등록(조합별 처리 단위·같은 요청 재시도 안전·부분 실패 분리), 조합별 독립 승인·반려·종료, 승인 조건은 그 조합 활성 회원 매장에만 보임, 발주 때 서버가 회원·조건·최소 주문·배송비 확인 | 완료 | coop.test · coop.spec(브라우저) | 미검증 |
| 2 사업 | 협업체 사업 안내 | 공개 문의 | `/partners` 안내(상인회·프랜차이즈 희망·연합회 등 8종, 소개·문의만), 문의 유형 ‘협업체 사업 문의’·‘홈페이지 비표준 작업’ | 완료 | coop.test | 미검증 |
| 2 사업 | 커뮤니티 | — | 포럼(공개·회원 전용·조합 전용: 조합 기능을 켜면 자동 생성, 조합 구성원·승인 회원 매장만), 글·댓글(한 단계 답글)·좋아요·신고(한 번)·숨김·고정, 포럼 개설 요청(운영자 승인), 회원 전용 포럼 구성원 관리, 운영 글(공지·소식·자료), 탈퇴 정리 | 완료 | community.test · coop.spec | 미검증 |
| 2 사업 | 매장 홈페이지 | 홈페이지 주소·제목·소식 목록 | 디자인 초안(여러 페이지·CSS) → 미리보기 → 매장 확인 후 게시 → 직전 게시본 되돌리기(서로 바꿈), HTML·CSS 정제(CSS 는 본문 영역 안으로 가둠, 머리 메뉴·사업자 정보는 O4O 가 붙임), 매장 정보·상품·소식·찾아오는 길 자리표시(매장 정보가 바뀌면 바로 반영), 의미 구조 HTML·Store/ItemList 구조화 정보·검색 설명·고정 주소(canonical), `/sitemap.xml`·`/robots.txt`, 기본 틀 3종, 외부 AI 도구(`get_site_kit`·`save_site_draft`, 게시 불가), 독자 도메인은 비표준 문의·포워딩 안내 | 완료 | site.test · mcp.test · coop.spec | 미검증 |
| 2 사업 | 공개 콘텐츠 | 공개 페이지 격리(CSP·sandbox), QR·TV 화면 | 이미지 공개 판단(공개된 콘텐츠·게시 홈페이지에서 쓰일 때만 공개, 미리보기·인쇄는 1시간 서명 주소, 자료함은 구성원만), 공개 이미지 하루 캐시, TV 화면 외부 영상(유튜브·비메오, 소리 끔 자동 재생)·칸별 요일·시간대(밤 넘김)·화면 기기 마지막 접속, 홈페이지·콘텐츠 익명 방문 수(하루 합계, 로봇 제외) | 완료 | site.test · content.test | 미검증 |
| 3 업무·마감 | 상품 사진 권리 확인(C20) | 콘텐츠 자료함·매장 사본 | 공급자 이미지 올리기 때 현재 문안 판 확인·동의 필수(`PHOTO_RIGHTS_REQUIRED`), 확인자·시각·문안 판을 자산과 감사 기록에 남김, 매장 사본이 권리 기록·원본 id 를 이어받음, 화면에 문안·체크·판 표시 | 완료 | content.test · storage.test | 미검증 |
| 3 업무·마감 | 매장 재고·판매 수집(결정 12 A) | 브라우저 엑셀 읽기, 매장 PC `excel.read`, 공통 상품 대조 | 경영자가 수집·금액 수집을 켬, POS 판매(일별)·재고(기준일) 파일에서 고른 열만 보냄(고객 열 제외), 같은 기간 다시 가져오면 그 기간 바꿈(POS 원본), 표준 바코드·취급상품 바코드/이름으로 공통 상품 연결, 판매 요약(7·30·90일, 많이 팔린 상품), 발주 추천(평균 × 갖출 일수 − 재고, 공급 상품 수), CSV, 가져오기 취소, 매장 PC 결과 ‘판매·재고 수집으로 보내기’(PC 업무 id 확인), 외부·내장 AI `get_store_sales`(읽기) | 완료 | store-data.test · core.spec · mcp.test | 미검증(실제 POS 파일) |
| 3 업무·마감 | 첫 사용 안내·주문전표 안내 | 처리할 일 신호, 업무 안내(`get_work_guide`) | 사업체 종류·역할별 처음 해 둘 일(`/api/org/onboarding`, 실제 자료로 완료 판단, 접기), 업무 안내 `order_slip`(종이 주문전표 사진 → 외부 AI → 발주 초안 → 사람이 보냄)·`store_data`, 발주 화면 안내 문구, 새 오류 코드 복구 안내 | 완료 | store-data.test | 미검증 |
| 3 업무·마감 | 저작권·직접생산·약국 인계 문서 | SMARTSTORE 신청 정리 | [SW-COPYRIGHT-V1](../operations/SW-COPYRIGHT-V1.md)·[DIRECT-PRODUCTION-V1](../operations/DIRECT-PRODUCTION-V1.md)(대표자 신청, GS 인증 보류), [PHARMACY-HANDOVER-P1-P13-V1](../operations/PHARMACY-HANDOVER-P1-P13-V1.md)(약국 세션 인계), SMARTSTORE 기능 표 갱신 | 완료 | — | 해당 없음(신청·인계는 대표자) |

### 1단계 구현 메모
- 쿠키: 일반 회원 세션은 대표 도메인 전체(`Domain=o4o-retail.co.kr`)로 붙어 store.·supplier. 등에서 같은 로그인을 쓴다. 공개 주소(pub.)는 스크립트 없는 정제 화면만 내고 업무 API 가 없어 쿠키를 쓰지 않는다. 관리자 세션은 admin. 에만 붙는 별도 쿠키(`o4o-admin.*`)라 일반 세션과 섞이지 않는다.
- `SPACES_ENABLED=false` 면 지금처럼 한 주소에서 모든 화면을 낸다(배포 후 문제가 생기면 이 값으로 되돌린다).
- `SUBSCRIPTION_ENFORCEMENT`: 비우면 토스 결제가 설정됐을 때만 매장 구독 제한을 켠다(결제를 받을 수 없을 때 매장 업무가 막히지 않게).

### 2단계 구현 메모
- 마이그레이션 0026(`0026_coop_community`) 하나: 조합 소개·판·공급 제안·조건, 커뮤니티 8개 표, 홈페이지 디자인 열(`store_sites.draft·published·previous` 등), 화면 마지막 접속(`screens.last_seen_at`), 익명 방문 수(`public_views_daily`), 문의 유형 2개. 새 환경변수 없음.
- 공개 이미지: 이전에는 이미지 주소만 알면 누구나 받았다(1년 캐시). 이제 공개된 곳에서 쓰일 때만 낸다. 배포 뒤 초안에만 쓰던 이미지를 외부에 붙여 둔 경우 보이지 않는다(의도). 이미지 ID 의 내용은 바뀌지 않아 주소에 판 번호(`?v=`)를 붙일 필요가 없고, 공개를 거둘 때 하루 안에 캐시에서 사라지도록 하루만 캐시한다.
- 홈페이지 CSS 는 구문을 읽어 모든 선택자를 `.o4o-site` 안으로 다시 쓴다. `url()`·`@import`·`@font-face`·역슬래시 값은 지운다. 본문 영역은 `contain: layout paint` 로 감싸 고정 위치 요소도 머리·바닥글을 덮지 못한다.
- 홈페이지 상품 목록은 매장 취급상품의 이름·판매가다(매장 판매가는 QR 상품 안내에도 이미 공개). 구조화 정보의 재고 표시는 ‘매장에서만 판매(InStoreOnly)’.
- TV 외부 영상은 화면(TV) 응답에만 `frame-src https://www.youtube-nocookie.com https://player.vimeo.com` 을 연다. 그 밖의 외부 로딩·스크립트는 계속 막는다.
- 약국 대조(P13 보강, 2026-12-09): 약국에도 협업체 여러 곳을 골라 협업체별 초안으로 제안하는 화면이 있다. 없는 것: 서버 검색(이름·업종·지역)·나눔(활성 전체를 한 번에 내려받음), 여러 상품 묶음 제안(제안 한 건이 상품 하나), 조합 소개 정보(업종·지역). 또 승인된 조합 가격이 조합원(개인)의 약국에 닿는 경로가 정의되지 않았다(조합 운영자의 약국 가입 처리가 막힘). Retail 구현을 참고 사례로 인계한다(약국 개선 P13).

### 3단계 구현 메모
- 마이그레이션 0027(`0027_photo_rights_store_data`) 하나: `content_assets` 권리 확인 열 4개, 판매·재고 표 4개(`store_data_settings`·`store_data_imports`·`store_sales_daily`·`store_stock_snapshots`). 새 환경변수 없음.
- 권리 문안은 `packages/shared` `PHOTO_RIGHTS_TERMS`(판 `2026-12-09`). 문안을 바꾸면 판을 올린다. 이전 판으로는 올릴 수 없고, 이미 올린 이미지의 기록은 그대로 둔다(다시 동의받지 않음 — 필요하면 대표자 결정).
- 기존 공급자 이미지(이번 배포 전 업로드)는 권리 기록이 없다. 화면에 판 표시가 없을 뿐 사용은 막지 않는다.
- 판매·재고는 POS 의 사본이다. 재고를 차감·수정하는 기능은 없다(이중 장부 금지). 수량은 소수 3자리까지(무게 판매), 금액은 원 단위. 한 번에 2,000줄·92일까지.
- 권한: `sales.read`·`sales.write` 경영자·관리자, 수집 켜기·금액 허용 `sales.settings` 경영자만. 직원은 보지 못한다(거래장과 같은 경영자료 기준). 외부 AI 범위는 `ledger:read`(경영자료 읽기).
- 쓸 수 있는 POS API 는 확인된 것이 없어(4-4 나들가게·이카운트) 파일·PC 경로만 만들었다. API 가 생기면 같은 가져오기(`store-data/import`)로 넣는다.

### 외부 준비(배포 때, 병합·배포 세션과 함께)
- DNS A 7개(admin·store·supplier·coop·community·funding·campaign → 부하분산기 IP), 인증서에 7개 호스트 추가, URL 맵 호스트 규칙.
- Google OAuth 클라이언트: 승인된 리디렉션 URI `https://admin.o4o-retail.co.kr/api/admin-auth/callback/google` 추가, 승인된 자바스크립트 원본에 공간 주소 추가. 운영자 계정은 대표 주소 ‘내 계정’에서 Google 연결.
- 환경변수: `SPACES_ENABLED=true`(DNS·인증서 준비 뒤), `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET` 필수.

## 1-8. 통합 개선·기능 정리 (WO-O4O-RETAIL-FINAL-IMPROVEMENT-V1, 2026-12-09)

범위·결과·DB 변경은 [WO Part 2·3](../work-orders/WO-O4O-RETAIL-FINAL-IMPROVEMENT-V1.md)에 있다. 관련 문서는 [DB-CLEANUP-PLAN-V1](../operations/DB-CLEANUP-PLAN-V1.md)과 [CHATGPT-APP-SUBMISSION-V1](../operations/CHATGPT-APP-SUBMISSION-V1.md)이다.

| 항목 | 상태 |
| --- | --- |
| 제거: 일부 수량 접수·QR 통계·협업체 공지 확인 추적 | **완료**(코드·화면·도구 제거, 잔여 코드 확인). 표·칸 삭제는 다음 배포 0029 |
| 그룹 메뉴, 하루 점검 신호, 목적별 첫 사용 안내 | **완료** |
| 운영자 알림(관리자 화면·이메일·카카오) | **완료**(로컬 시험). 카카오 발송은 Retail 전용 PlayMCP 클라이언트 등록 전까지 꺼짐 |
| 협업체 이벤트 공급·자체 발주 집계·자료 공유·유형 설정 | **완료** |
| 콘텐츠 이용 권리(상업 이용·출처 표시) | **완료** |
| 다중 협업체 공통 MCP(원칙 1~10) | **완료**(자동 시험). OpenAI 심사는 외부 준비 |
| 구독 정합(등급 없음·종료 시 업무·AI 중단) | **완료** |
| PC 업데이트 실패 되돌림·상태 보고 | **완료**(PowerShell 되돌림은 실제 Windows 에서 검증 전, 4-2) |
| 공급자 직접 상품 정보 근거 주소 비강제, 공개 중단/삭제·탈퇴 3경로 구분 | **완료** |
| 배포 전 DB 백업, DB 정리 계획·스크립트 | **완료**(코드·문서). 실행은 병합·배포 세션 |

## 1-9. 외부 AI 요청 제한·배포 준비 (WO-O4O-RETAIL-MCP-RATE-LIMIT-AND-DEPLOY-READINESS-V1, 2026-12-09)

설계·한도·운영 설정은 [DEPLOY 6-4](../operations/DEPLOY-O4O-RETAIL-V1.md), 심사 관련은 [CHATGPT-APP-SUBMISSION 2-3](../operations/CHATGPT-APP-SUBMISSION-V1.md). DB 구조 변경 없음.

| 항목 | 상태 |
| --- | --- |
| 인증된 요청: 사용자+연결(120/분)·사용자 합계(300/분), 토큰 갱신에도 이어서 셈, 여러 인스턴스 공통(DB) | **완료**(자동 시험) |
| 인증된 요청에 IP 한도 없음(공용 OpenAI IP 뒤 대규모 사용자 보호). 같은 IP 10명 동시 50회 통과 | **완료**(자동 시험) |
| 틀린 토큰 반복(같은 토큰 10/분)·인증 실패 IP(600/분) 차단, 정상 토큰은 영향 없음 | **완료**(자동 시험) |
| 서버 보호 상한: 인스턴스 메모리(6000/분, DB 병목 없음) | **완료**(자동 시험) |
| 연결 등록 300/시간(IP), 초과 429 + Retry-After + 다음 할 일 | **완료**(자동 시험) |
| 한도 운영 설정 `RATE_LIMIT_OVERRIDES`(배포 변수, 세미콜론 구분, 잘못된 값은 시작 오류) | **완료** |
| ChatGPT 연결 안내(연결·인증·구독·권한·업무·요금제·오류 해결). 요금제 조건은 확인 날짜·출처와 함께 한 파일 | **완료**. 요금제 조건은 2026-12-09 OpenAI 공개 안내 기준(Plus·Pro·Free 는 ‘확인 필요’ 표시) |
| 다중 협업체: 플러그인 하나·공통 MCP·협업체 추가 때 도구·OAuth·심사 불변, 사업체 간 차단 | **완료**(1-8 시험 유지) |
| 배포 백업 최소 권한 역할·명령, 건너뛰기 설정 제거 | **코드·문서 완료**. 역할 생성·부여는 대표자(DEPLOY 6-4) |

## 1-10. ChatGPT 플러그인 심사 제출 준비 (WO-O4O-RETAIL-CHATGPT-SUBMISSION-READINESS-V1, 2026-12-09)

전체 보고는 [CHATGPT-SUBMISSION-READINESS-V1](../operations/CHATGPT-SUBMISSION-READINESS-V1.md) 하나에 모았다. 새 업무 기능은 추가하지 않았다.

| 항목 | 상태 |
| --- | --- |
| 제거 기능(일부 수량 접수·QR 통계·공지 확인 추적·내부 다국어) MCP·API·화면·문서 확인, 남은 표·칸 삭제 | **완료**. 마이그레이션 0029 |
| MCP 도구 51개 목록·분류(영역·읽기/쓰기/위험·범위·권한), 코드에서 자동 생성·불일치 시 시험 실패 | **완료**(`docs/reference/MCP-TOOLS.md`). 삭제 도구 없음, 중복 없음 |
| 도구 표시 3종 명시, 덮어쓰기 9개 `destructiveHint: true` | **완료**(자동 시험) |
| 구독 만료 매장의 MCP 안내에서 구독·결제 권유 제거(OpenAI 지침 5.1) | **완료**(자동 시험) |
| 다중 협업체 6개 시나리오(서로 다른 협업체·복수 소속·새 협업체·협업체별 접근·차단·탈퇴 뒤 차단) | **완료**(자동 시험) |
| OAuth 등록·로그인·동의·토큰·갱신·해제·재연결, 권한·범위 오류 | **완료**(자동 시험). 운영 메타데이터·401 응답 직접 확인 |
| 도메인 확인 주소 `/.well-known/openai-apps-challenge`(배포 변수 `OPENAI_APPS_CHALLENGE`) | **코드 완료**. 값은 대표자가 OpenAI 에서 받음 |
| 심사 환경(협업체 A·B·매장·공급자, 가상 자료) 스크립트 | **코드·시험 완료**. 운영 생성은 병합·배포 세션 |
| 제출 패키지(`plugin.json`·`mcp.json`·로고, 양성 5·음성 3) | **완료**(형식 시험). 시연 영상 주소·정식 로고는 대표자 자료 대기 |
| 실제 ChatGPT 연결 시험·시연 영상·조직 인증·제출 | **대표자**(4-2) |

## 1-11. ChatGPT 플러그인 도입 V2 (IR-O4O-RETAIL-CHATGPT-PLUGIN-ADOPTION-V2, 2026-12-11)

조사 [IR-V2](../investigations/IR-O4O-RETAIL-CHATGPT-PLUGIN-ADOPTION-V2.md) · 개발 [WO-V2](../work-orders/WO-O4O-RETAIL-CHATGPT-PLUGIN-V2.md) · 연결 시험·심사 환경·대표자 조치·제출 목록 [운영 V2](../operations/CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2.md). 목표는 MCP 가 있는 상태가 아니라 **실제 ChatGPT 연결·업무 실행·심사 통과**. 약국 O4O 는 읽기만 했다.

**통합 TODO (산출물 10)**

| 순서 | 할 일 | 담당 | 상태 |
| --- | --- | --- | --- |
| 1 | 조사: 약국 성과·Retail 현재·OpenAI 최신 기준, 분류(그대로·수정·원칙·기존 유지·불필요), 도구 전체·누락 업무 | 개발 세션 | **완료**(이번 PR, 문서만) |
| 2 | 비교·범위 확정: WO-V2 W1~W6, 새 도구 7개(첫 제출 전), 위젯 없음 | 기획 세션·대표자 | **완료**(대표자 2026-12-12, 약국 재대조로 `request_products` 추가 — IR 6장) |
| 3 | 개발 W1 연결·인증(`offline_access`·baseScopes·401 헤더·해제 때 갱신 토큰 폐기·iss 시험·client 자동 삭제 금지·콜백 허용 목록·동의 화면) | 개발 세션 | **완료**(시험 `mcp-v2.test.ts`·e2e `consent.spec.ts`) |
| 4 | 개발 W2 도구 계약(구조화 결과·outputSchema·securitySchemes·requestId·표시 재점검·새로 고침 안내·목록 전체 수) — Core 계약 넓히기 | 개발 세션 | **완료**(아래 1-11-1) |
| 5 | 개발 W3 새 도구 7개(발주 초안 고치기·발주 분석 2·오늘 할 일·공급 제안 보기·QR/TV 목록·직원 호출 완료) + 추가 `request_products` | 개발 세션 | **완료**(도구마다 다른 사업체 차단 시험) |
| 6 | 개발 W4 제출 패키지(skill·plugin.json 정리·사례 5+3·release notes·상거래 설명·도구 근거표 자동 생성·ZIP 스크립트) | 개발 세션 | **완료**(분류 값 `Productivity` 는 대시보드에서 확인 필요) |
| 7 | 개발 W5 심사 스크립트(약관 동의 기록·가상 자료 보강·확인/정리 명령·차단 계정) + 시험·심사용 사업체 격리(1-11-2) | 개발 세션 | **완료**(시험 `review-seed*.test.ts`·`review-sandbox.test.ts`). 운영 실행은 10번(격리 배포 뒤) |
| 8 | 개발 W6 문서(Dec-9 문서 정정·변경 절차 A~D) / 처리방침 외부 AI 항목은 정부 표준약관·개인정보 작업으로 | 개발 세션·대표자 | 개발 문서 **완료**(Dec-9 문서 대체 표시, 운영 V2 5장 A~D, 생성 문서 문구) / 처리방침 항목 **대기**(9번) |
| 9 | **선행 조건**: 정부 표준약관·개인정보처리방침·사업 참여 약관 대상 정비, `/privacy`·`/terms`·`/support` 공개 | 대표자·개발 세션 | 대기 |
| 10 | 심사 환경 운영 생성(`review-seed` 미리보기→확인→적용) | 병합·배포 세션(대표자 승인) | **완료(2026-12-12)** cleanup-preview 48956005426 → cleanup 48956106323(백업 뒤 옛 [심사용] 4곳·계정 3개 탈퇴, 남은 자료 0) → preview 48956461947 → apply 48956555957(백업 뒤 생성). 생성 뒤 check: 사업체 5곳 모두 sandbox·notSandbox 0, isolation-check leaks 0 |
| 11 | 실제 연결 시험 T1~T13(개발자 모드·휴대폰) → 4-2 기록 | 대표자·개발 세션 | 대기 |
| 12 | OpenAI 신원 인증·사업자 인증(한국 지원 미확인)·도메인 확인 값 배포 | 대표자·병합·배포 세션 | 대기 |
| 13 | 시연 영상(리허설 뒤) · ZIP 업로드 · Review details · 제출 · 승인 뒤 Publish | 대표자 | 대기 |
| 14 | 게시 뒤: 매일 재검사 대비 심사 환경 유지, 변경은 A~D 절차 | 전체 | 대기 |

### 1-11-1. 개발 결과 (2026-12-12)

| 항목 | 결과 |
| --- | --- |
| 도구 | **59개**(기존 51 유지 + 새 8): `get_today_tasks`·`update_order_draft`·`get_order_analysis`·`get_supplier_order_analysis`·`list_my_supply_proposals`·`list_store_channels`·`complete_consult_request`·`request_products`. 읽기 41 · 작성·수정 15 · 사람 확인 후 실행 3. 기존 51개는 이름·입력·권한·표시를 바꾸지 않음(결과에 structuredContent 추가, 만드는 도구 3개에 선택 입력 `requestId` 추가) |
| 연결·인증 | 갱신 토큰 발급·갱신, 해제 뒤 갱신 토큰 거절, 허용·거절·잘못된 범위 모두 iss, 없는 사용자 401 안내, 콜백 허용 목록(설정 시 목록 밖 등록 400), OAuth 클라이언트 자동 삭제 없음(코드 검사 시험) |
| 사업체 격리 | 새 도구마다 다른 사업체 orgId → FORBIDDEN, 자기 사업체로 남의 자료 ID → 찾지 못함. 화면 키(직원 호출 주소)는 외부 AI 에 넘기지 않음 |
| 제출 자료 | `integrations/chatgpt-plugin`(skill 포함), `docs/reference/CHATGPT-SUBMISSION-TOOLS.md`(코드에서 생성), `node scripts/build-chatgpt-plugin-zip.mjs` |

**Core 계약 변경(넓히기만)** — `mcp.ts`·`mcp/define.ts`(연결 통로), `packages/shared/src/mcp.ts`(동의 범위 설명 단일 원본 신설)

| 바뀐 계약 | 내용 | 소비처 | 확인 |
| --- | --- | --- | --- |
| MCP 도구 응답 | `content` 글(JSON)은 그대로, `structuredContent` 추가(목록은 `{items,count,hasMore}`), 오류는 `{error:{code,message,nextAction}}` 그대로 + 빠진 nextAction 채움 | ChatGPT·Claude 커넥터(`/mcp`), 시험 `mcp*.test.ts`·`review-seed.test.ts` | 기존 시험이 글 응답을 그대로 읽어 통과(두 곳 이상) |
| 도구 정의 | `output`(필수)·`replay`·`pageLimit` 추가, tools/list 에 outputSchema·`_meta.securitySchemes` | 공통 등록(`mcp.ts`), 내장 AI(`ai/tools.ts` 같은 정의), 문서 생성기(`mcp-reference.ts` → MCP-TOOLS·CHATGPT-SUBMISSION-TOOLS) | 내장 AI 시험·참고 문서 시험 통과 |
| 동의 범위 설명 | `MCP_SCOPES`·설명을 shared 로 옮김(서버 `auth.ts` 는 다시 내보냄) | 동의 화면(`Consent.tsx`), AI 연결 화면, 서버 PRM | e2e `consent.spec.ts`, `mcp.test.ts` |
| PRM `scopes_supported` | `offline_access` 추가 | ChatGPT·Claude 커넥터 | `mcp.test.ts` |
| 웹 내보내기 함수 | `content.ts` `listQr`·`listScreens`, `site.ts` `publicStats` 를 함수로 꺼냄(웹 API 응답 그대로) | 웹 QR·화면·방문 통계 화면, `list_store_channels` | 기존 `content`·`site` 시험 통과 |

배포 주의: 새 마이그레이션 없음. 새 배포 변수 `OAUTH_REDIRECT_ALLOWLIST`(선택, 비우면 지금과 같음). 권장 값은 `apps/api/src/env.ts` 설명.

### 1-11-2. 시험·심사용 사업체 격리 (2026-12-12, 심사 환경 생성 전 선행)

병합 세션 검토에서 심사용 가상 상품(검수 완료)과 공급자 `[심사용] 라온 유통` 의 공급 상품이 실제 회원의 공통 상품 검색·공급 상품 목록에 보이고, 실제 매장이 발주까지 할 수 있음이 확인되어, 이름 접두어 예외가 아니라 **사업체 설정**으로 막았다.

- 설정: `organizations.sandbox`(기본 false, 마이그레이션 0034). 운영자 API `POST /api/admin/organizations/:id/sandbox` 로 **승인 전(pending)에만** 바꾼다(감사 `organization.sandbox`). 승인 뒤에는 바꿀 수 없어 실제 거래가 생긴 사업체가 숨거나 시험 자료가 드러나지 않는다. 화면은 아직 없음(관리자 정비 IR 에서 다룸).
- 판정: 보는 사업체(또는 사람: 시험·심사용 사업체 구성원이면 그 쪽)와 **같은 쪽 자료만** 보인다(양방향). 공통 상품은 등록한 사업체의 쪽을 따른다. 기준 함수 `apps/api/src/db/sandbox.ts`.
- 적용: 공통 상품 검색(`search_products`)·등록 중복 확인·정정 요청·취급 등록, 엑셀 대조(`match_products`)·일괄 등록·상품 요청·공급자 엑셀(기존 상품 칸 채우기 포함), 매장 판매 자료 대조·발주 추천, 공급 상품(`search_supply_offers`)·발주 초안·보내기, 공급자 콘텐츠 공유 목록·가져오기, 조합 찾기·조합 목록·소개·가입 신청·공급 제안 대상, 판매 매장 모집 목록·신청, 펀딩 목록·참여, 크리에이터 캠페인 목록·지원, 이용실적 증빙(`/api/admin/usage`, 시험 사업체 제외), 사이트맵(제외)·공개 화면 색인(noindex). 공개 포럼에는 시험·심사용 계정이 글·댓글을 쓰지 못하고, 회원 전용 포럼·사업체 초대는 두 쪽을 섞지 못한다(`SANDBOX_MIXED`).
- `review-seed`: 사업체마다 승인 전에 지정. `organizations.sandbox` 칸이 없는 DB 에서는 실행 거절. `--check` 결과에 `notSandbox`(0 이어야 함).
- 시험: `review-sandbox.test.ts` — 실제 회원 계정으로 위 목록에서 `[심사용]` 0건, 심사 사업체로 발주·가입·모집 신청 거절, 반대로 심사 계정에는 실제 공급자·상품·조합이 보이지 않음, 승인 뒤 지정 변경 거절.
- 남은 확인: 이미 서로 연결된 관계(발주·가입)를 통한 알림·집계는 같은 쪽끼리만 생기므로 따로 막지 않았다. 운영 화면(관리자 사업체 목록 등)은 운영자에게 모두 보인다.

Core 계약 변경(넓히기): `organizations` 표에 칸 추가, `OrgScope.org.sandbox`(선택 값). 소비처: 공통 상품(`catalog.ts`·`product-data.ts`), 발주(`ordering.ts`), 매장 자료(`store-data.ts`), 콘텐츠(`content.ts`), 협업체(`coop.ts`·`cooperatives.ts`), 협력(`cooperation.ts`), 커뮤니티(`community.ts`), 공개 화면(`public-pages.ts`), 이용실적(`billing.ts`), MCP·내장 AI(같은 함수). 기존 사업체는 모두 false 라 응답·동작이 바뀌지 않음(기존 시험 전부 통과).

운영 실행(2026-12-12 추가): 병합·배포 세션은 GitHub Actions `review-env` 로 실행한다(운영 V2 문서 3장). `--isolation-check` 는 섞인 연결 행·실제 사업체 소유 `[심사용]` 자료를 세는 읽기 전용 점검이다. 외부 준비(대표자): Secret Manager `retail-review-password`·`retail-review-isolation-password`, 실행 계정 secretAccessor, 배포 계정 `roles/logging.viewer`.

첫 운영 apply 실패(2026-12-12, run 48940472649) 원인·수정: 운영은 대표 주소와 공개 주소(pub.)가 달라 호스트별 요청 나누기가 켜지는데, 심사 환경 만들기의 서버 안 요청(app.inject)에 Host 헤더가 없어 첫 가입이 404 로 막혔다(자료는 남지 않음, check 로 확인). 서버 안 요청을 대표 주소 호스트로, 손님 화면 직원 호출은 공개 주소 호스트로 보내도록 고쳤고, 운영과 같은 주소 설정으로 만드는 시험 `review-seed-hosts.test.ts`(고치기 전 같은 404 재현)를 더했다. 수정 배포 뒤 병합·배포 세션이 apply 를 다시 실행한다.

두 번째 apply 실패(2026-12-12, run 48943468492, '계정 만들기 실패(429)') 원인·수정:
- 원인: Better Auth 자체의 가입·로그인 시도 제한(10초에 3번)은 앱의 RATE_LIMITS 와 따로, 프로세스가 production 이면 늘 켜진다. 작업이 서버 안에서 같은 IP 로 계정을 여러 개 만들다 네 번째에서 막혔다.
- 수정: RATE_LIMITS=off 로 띄운 앱(심사 환경 만들기)만 Better Auth 제한도 끈다. 운영 서비스는 RATE_LIMITS 를 비워 두므로 그대로 켜져 있다. 시험 `review-seed-hosts.test.ts` 에 설정 확인을 더했다.
- 남은 부분 자료(sandbox 사업체 4·계정 3 등) 처리: `review-env` 에 `cleanup-preview`(지울 것 보기)·`cleanup`(백업 뒤 정리) 모드를 더했다. 지우는 범위는 sandbox 사업체와 그 자료, 지정한 심사 계정, 내부 심사 계정뿐이고, 실제 사업체가 섞이면 멈춘다. 대표자 승인 뒤 cleanup → apply 순서로 다시 만든다.

배포 주의: **마이그레이션 0034**(칸 추가, 기본값 false — 기존 행 영향 없음). 새 배포 변수 없음. 운영 `review-seed` 실행은 이 PR 배포 뒤, 대표자 승인 후.

## 1-12. 관리자·운영자 전면 정비 (IR-O4O-RETAIL-ADMIN-OPERATOR-FULL-RESTRUCTURE-V1, 2026-12-12)

조사·설계 문서: [IR](../investigations/IR-O4O-RETAIL-ADMIN-OPERATOR-FULL-RESTRUCTURE-V1.md), 개발 순서: [WO](../work-orders/WO-O4O-RETAIL-ADMIN-OPERATOR-RESTRUCTURE-V1.md).

- 상태: **대표자 승인(2026-12-12), A1~A6 개발 완료(운영 검증은 4-2).** 결정 D1~D8 은 IR 11장, 더한 사항은 IR 12장(운영자 담당 업무 선택·기본 미선택, 관리자 재로그인 원인 해결, 업무 상태·처리 이력, 최종 삭제 3구분).
- 현재 Retail: 관리자 한 종류(`platform_admins`), 관리자 API 75개 모두 같은 가드, 긴 한 페이지 16개 메뉴(주소 없음), 운영자 지정·해제·감사 기록 조회·사업체 상세·최종 삭제 화면 없음.
- 제안: 전체 관리자(Admin)·업무 운영자(Operator) 2단계, `platform_admins` 넓혀 재사용, 관리자 업무 등록부 하나로 메뉴·서버 판정·오늘 할 일, `/admin`·`/operations` 두 업무환경.
- 단계: A1 권한 기반(마이그레이션) → A2 두 업무환경 → A3 업무 화면 표준화 → A4 관리 기능 보강 → A5 재점검 → A6 약국 인계.
- 단계별 결과·시험은 아래 표에 쌓는다.

| 단계 | 상태 | 결과·시험 |
| --- | --- | --- |
| A1 권한 기반 + 재로그인 | **완료(개발·자동 시험)** | 아래 1-12-1. 시험 `admin-staff.test.ts`(등록부·기존 관리자 호환·초대·즉시 반영·보호·첫 관리자), `spaces.test.ts`(13시간 사용 유지·유휴/절대 만료), `reference.test.ts`(모든 `/api/admin` 경로에 업무 키) |
| A2 두 업무환경 | **완료(개발·자동 시험)** | 아래 1-12-2. e2e: 운영 관리 모든 화면(등록부) PC 1280·휴대폰 390 넘침 없음·이름 없는 입력칸 없음, 옛 `#admin-구역` 주소 이동, 서랍 메뉴·뒤로 가기, 운영자 초대(기본 미선택·전체 선택·해제·취소). API: 운영자 건수·알림·메일은 담당 업무만 |
| A3 업무 화면 표준화 | **완료(개발·자동 시험)** | 아래 1-12-3. 시험 `admin-tasks.test.ts`(상태 흐름·권한·보완 요청·처리 이력·사유 필수·쪽 나누기·상세), 기존 시험의 반려·해지에 사유 추가 |
| A4 관리 기능 보강 | **완료(개발·자동 시험)** | 아래 1-12-4. 시험 `admin-system.test.ts`(시스템 상태·비밀값 없음·할 일 요약 5종·막아 둔 QR·최종 삭제 미리 보기·확인 글·건수 대조·OAuth 남김), `billing.test.ts`(지원사업 기간 고치기·지우기) |
| A5 재점검 | **완료(개발·자동 시험)** | 아래 1-12-5. e2e `operator.spec.ts`(묶음 6개 × 볼 수 있는 화면 전부, 머리글 업무환경 전환), `support.test.ts`(문의함 쪽 나누기) |
| A6 약국 인계 | **완료(문서)** | 아래 1-12-6, [PHARMACY-HANDOVER-ADMIN-OPERATOR-V1](../operations/PHARMACY-HANDOVER-ADMIN-OPERATOR-V1.md) |

### 1-12-1. A1 권한 기반 + 관리자 재로그인 원인 해결

- **역할:** 전체 관리자(`admin`, 모든 업무) · 업무 운영자(`operator`, 고른 담당 묶음만). 묶음 6개: 회원·사업체, 상품 운영, 사업 운영, 콘텐츠 운영, 고객 지원, 이용 현황. 운영 홈(오늘 할 일·알림·내 카카오톡 연결)은 모두에게 열린다.
- **등록부:** `packages/shared/src/admin-work.ts` 의 `adminWorks`(업무 키 → 수준·묶음), `canDoAdminWork()` 를 서버 가드 `requireAdminWork(ctx, request, key)`·세션 응답(`works`)·화면이 함께 쓴다. 전체 관리자 전용(D2): 관리자 지정, 시험·심사용 지정, 사업체 해지·즉시 해지, 회원 탈퇴 처리·보존 정보, 로그인·보안 기록, 공통 상품 원장 고치기, 환불, 가격·지원사업 등록, 결제 연동 점검, 약관·사업자 정보, 포럼 직접 개설·보관, AI 설정, 시스템 상태, 감사 기록, 최종 삭제.
- **지정 흐름(D4·D5):** 전체 관리자가 이메일·역할·담당 업무(기본 미선택, 운영자는 하나 이상)로 초대 → 메일 링크(`/my?staffInvite=…`, 7일) → 초대받은 이메일의 계정으로 로그인·Google 연결 확인 → 수락 즉시 그 권한. 바꾸기·해제는 다음 요청부터 반영. 자기 역할 변경·자기 해제 금지, 마지막 전체 관리자 강등·해제 금지(원장 잠금으로 동시 해제도 막음), 운영자의 재위임 없음. 전체 관리자 지정·변경·해제는 다른 전체 관리자에게 메일. 감사 기록 `staff.invited·invite_revoked·accepted·updated·revoked·bootstrap`.
- `pnpm admin:grant` 는 **첫 전체 관리자 지정 전용**이 되었다(전체 관리자가 있으면 거절). 그 뒤는 화면에서 초대.
- **재로그인 원인:** 관리자 세션 확인(`adminActor`)이 better-auth 의 세션 연장 응답(Set-Cookie)을 버렸다. 서버 세션은 5분마다 뒤로 밀렸지만 브라우저 쿠키(Max-Age 12시간)는 로그인 때 값 그대로라 로그인 12시간 뒤 쓰는 중에도 끊겼다. 또 첫 세션 확인이 401 이 아닌 일시 오류(배포 중 5xx·네트워크)여도 로그인 화면으로 보냈고, 쓰는 중 401 은 아무 안내 없이 실패했다.
- **고친 것:** 연장 쿠키를 응답에 싣는다(`returnHeaders`). 화면은 401 일 때만 로그인 화면(이유 안내), 일시 오류는 '다시 시도'로 로그인을 지우지 않음, 쓰는 중 401·탭 복귀 때 상태를 다시 확인한다.
- **정책(기록):** 유휴 만료 **12시간**(쓸 때마다 서버 세션·쿠키 함께 연장, 5분 간격), 절대 만료 **로그인 뒤 24시간**(넘으면 세션 행을 지우고 `ADMIN_SESSION_EXPIRED`). 일반 회원 로그인(7일, 하루 간격 연장)과는 쿠키·인스턴스가 따로다.
- **Core 계약 변경(권한 의미·API 응답):**

| 바뀐 것 | 소비처 | 확인 |
| --- | --- | --- |
| `requirePlatformAdmin` → `requireAdminWork(…, 업무 키)` | `modules/` ai·organizations·support·catalog·account·cooperation·product-data·billing·legal·community·contract·ops·content·mail·staff, `app.ts` | 전체 API 시험 412, `reference.test.ts` 가 모든 `/api/admin` 경로의 업무 키 확인 |
| `GET /api/admin/session` 에 `role`·`duties`·`works`·`absoluteHours` 추가 | `AdminApp.tsx`(메뉴·화면 판정), e2e | 추가만(기존 칸 유지) |
| `GET /api/me` 에 `adminRole` 추가 | My Home(`isPlatformAdmin` 그대로) | 추가만 |
| `GET /api/admin/overview`·`/api/admin/alerts` 는 담당 업무의 항목만, 알림에 `work`·새 화면 주소 `path` | 운영 홈·관리자 홈, 알림 메일·카카오톡 | `admin-staff.test.ts`, `ops-alerts.test.ts` |
| `platform_admins` 넓히기(role·duties·granted_by·updated_at·revoked_at·revoked_by), `platform_invitations` 새 표 | 관리자 로그인 훅, 탈퇴 보호, 운영 알림 수신자, 회원 목록 `isAdmin`, review-seed(관리자 표 안 건드림) | 기존 행은 `role='admin'` 으로 그대로 전체 관리자(시험 '기존 관리자') |

### 1-12-2. A2 두 업무환경

- 화면 등록부 `adminScreens`(같은 파일): 화면 id·주소·묶음·업무 키. 메뉴·주소 판정·운영 홈 건수 링크·알림 메일 링크가 이것 하나를 쓴다.
- `/admin…` 전체 관리자 업무(관리자 홈·관리자·운영자·회원 탈퇴·보안 기록·사업체 해지·시험용·이용료·환불·약관·공통 상품·AI 설정), `/operations…` 업무 운영(운영 홈 + 6묶음 16화면). 전체 관리자는 두 곳을 오가고, 운영자는 맡은 묶음 화면만 메뉴에 보인다. 맡지 않은 화면 주소로 오면 안내만(서버도 403).
- 주소가 화면이다: 새로 고침·뒤로 가기·알림 링크가 같은 화면을 연다. 옛 한 페이지 주소(`/admin#admin-approvals` 등)는 새 화면으로 바꿔 연다. 보고 있는 화면의 자료만 불러온다(첫 화면 약 31개 요청 → 화면 하나 몫).
- 같은 부품을 두 환경이 쓰고, 쓰기 단추는 업무 키로 숨긴다(예: 회원 찾기에서 탈퇴 처리·보존 정보 조회는 전체 관리자만, 이용 현황 담당은 가격 등록·환불·해지 지정 없이 보기만, AI 는 사용량만).
- 운영 홈의 건수는 담당 업무 것만(서버가 거름), 누르면 그 처리 화면. 알림 메일·카카오톡도 받는 사람의 담당 업무 항목만, 정기 작업 오류는 전체 관리자만.
- 관리자·운영자 지정 화면 `/admin/staff`, 초대 수락 안내(My Home 위쪽), 승인 대기 사업체의 시험·심사용 표시·지정(전체 관리자, 확인 창), 사업체 목록의 시험·심사용 표시.
- 남은 화면 정비(손 표 → DataTable·쪽 나누기·상세 서랍·처리 상태·처리 이력·반려 사유·보완 요청·즉시 해지 사유 필수 D6)는 A3·A4.

**배포 때 주의(A1·A2):** 마이그레이션 **0035**(넓히기만, 기존 관리자 그대로). 새 환경변수 없음. 관리자 주소의 맨 앞(`/`)은 역할에 따라 `/admin` 또는 `/operations` 로 바뀐다. 시험·심사 환경(review-seed)은 관리자 표를 쓰지 않아 영향 없음.

### 1-12-3. A3 업무 화면 표준화

- **업무 상태(D-12-3):** 처리할 업무 10종(사업 참여 신청·상품 검수·상품 AI 자료·정보 정정 요청·펀딩 검토·펀딩 입금 계좌·포럼 개설 요청·커뮤니티 신고·회원 문의·도입·제휴 문의)에 ‘대기 → 확인 중 → 보류 → (보완 요청 중) → 완료’. 대기는 표시 없음, 완료는 실제 처리(승인·반려·답변 등) 때 표시를 지운다. 등록부 `adminTaskKinds`(`packages/shared/src/admin-work.ts`), 표 `admin_task_marks`(업무 종류+대상 하나에 한 행, 맡은 사람·사유). 끝난 업무에는 표시를 달 수 없다(`TASK_CLOSED`).
- **보완 요청:** 사업 참여 신청·상품 검수만. 신청 사업체에 알림(`review.needs_changes`)과 My Home ‘운영자 보완 요청’ 칸, 경영자·관리자가 고친 내용을 적어 답하면 다시 대기로 돌아간다(`task.resubmitted`).
- **처리 이력:** 대상별 감사 기록을 오래된 것부터(누가·무엇을·사유). 서랍의 ‘처리 이력’ 탭, 운영 홈 ‘내가 처리한 일’.
- **사유:** 상품 반려·사업 참여 거절·즉시 해지는 사유 필수(D6), 사유는 감사 기록과 알림 글에 들어간다. 사업 참여 신청 **거절** 추가(신청 → 해지, 즉시 종료 처리).
- **화면:** 사업 참여 승인·상품 검수·참여 사업체를 DataTable(고르기·일괄 처리 결과 대화상자·업무 상태 거르기·주소에 조건 남김)로, 상세는 서랍(`parts/DetailDrawer.tsx`, 개요·처리 이력 탭, Esc·포커스 되돌림). 사업체 상세 서랍: 구성원·구독·최근 결제 5건·문의 상태별·계약·업무 상태.
- **Core 계약 변경(API 응답·입력):**

| 바뀐 것 | 소비처 | 확인 |
| --- | --- | --- |
| `GET /api/admin/organizations` 가 배열 → `{items,total,page,size}`(검색 `q`·`kind`·`page`·`size≤200`) | `AdminPage.tsx`(사업 참여 승인·참여 사업체), `AdminBilling.tsx`(지원사업 매장 고르기), `round3.test.ts` | 세 곳 모두 고침, `admin-tasks.test.ts` |
| 상품 검수 `rejected` 에 `reason` 필수 | `AdminPage.tsx` 상품 검수, `foundation.test.ts`·`round2.test.ts` | 고침 |
| 사업체 결정 `reject` 추가, `reject`·`close` 에 `reason` 필수 | `AdminPage.tsx`, `contract.test.ts`·`storage.test.ts` | 고침 |
| 새 표 `admin_task_marks`, `audit_logs` 색인 3개 | 처리 업무 모듈, 감사 기록 조회 | 마이그레이션 0036 |

### 1-12-4. A4 관리 기능 보강

- **감사 기록 조회**(`/admin/audit`, 전체 관리자): 동작 앞부분·대상·처리한 사람·기간(한국 날짜)으로 찾고 50건씩.
- **시스템 상태**(`/admin/system`, 전체 관리자): DB 응답·버전, 적용된 마이그레이션 수, 설정 켜짐(메일·파일 저장·결제·AI·카카오 로그인·관리자 Google 전용·카카오톡 알림), 사업체·회원·관리자·7일 메일 건수, 확인할 알림, 정기 작업. 비밀값은 내보내지 않는다.
- **최종 삭제**(`/admin/purge`, 전체 관리자 D7): 시험·심사용 자료 / 해지 사업체 자료(파기 예정일 지남·파일 정리 끝) / 보존기간 만료 자료 세 가지를 미리 보고(지울 행 수·막는 이유), 사유와 확인 글 ‘최종 삭제’를 받아 실행. 미리 보기 건수와 다르면 거절(`PURGE_CHANGED`). 결제 기록·동의 증빙·계정·**OAuth 연결 설정**은 어떤 삭제에서도 남긴다. 정리 로직은 기존 스크립트(`cleanup-test-data`·`review-seed`)와 같은 것(`apps/api/src/purge.ts` 로 옮김).
- **막아 둔 QR 목록:** 사업체·사유·막은 때, 목록에서 바로 풀기(확인 창).
- **지원사업 기간 고치기·지우기:** 이미 지원사업으로 처리한(0원) 이용기간이 있으면 그 기간 밖으로 줄이거나 지울 수 없다(`SUBSIDY_IN_USE`), 감사 기록 `billing.subsidy_update·subsidy_delete`.
- **할 일 요약 5종 추가:** 정보 정정 요청, 커뮤니티 신고(대상 단위), 포럼 개설 요청, 결제 실패(갱신 미납) 사업체, 7일 안에 계약 종료. 담당 업무 거르기·알림 메일도 같은 등록부를 쓴다.
- 남은 것(기록): 다른 관리자 목록(회원·문의·펀딩 등)은 아직 200건 상한 목록(쪽 나누기 없음). 지원사업 매장 고르기도 200곳까지. 최종 삭제의 시험용 자료 삭제는 심사용 계정 탈퇴까지 하지 않는다(review-seed 정리가 함).

**배포 때 주의(A3·A4):** 마이그레이션 **0036**(새 표 하나 + `audit_logs` 색인 3개, 큰 감사 기록 표에서는 색인 만드는 동안 쓰기가 잠깐 막힐 수 있음). 새 환경변수 없음. `GET /api/admin/organizations` 응답 모양이 바뀌어 웹과 API 를 함께 배포해야 한다. 최종 삭제 화면은 실제 운영 자료를 지울 수 있으므로 첫 실행은 병합·배포 세션과 협의.

### 1-12-5. A5 재점검 결과

| 점검 | 방법 | 결과 | 조치 |
| --- | --- | --- | --- |
| 관리자 API 권한 | 코드에서 만든 API 목록(`docs/reference/API-ROUTES.md`)의 `/api/admin` 92개 | 모두 업무 키 있음(처리 코드에서 고르는 것 4개: 사업체 결정 1·업무 상태 3, 각각 시험) | — (`reference.test.ts` 가 계속 막음) |
| 화면 ↔ API 권한 | 화면 부품 파일별로 부르는 관리자 API 의 업무 키를 모아 화면 등록부와 대조(아래 표) | 맡지 않은 업무의 API 를 부르는 부품은 모두 그 업무 키로 단추·자료를 숨김 | 자동 점검으로 고정: 묶음마다 운영자 한 명(e2e 서버), 볼 수 있는 화면을 모두 열어 403·오류 안내 0, 맡지 않은 화면은 안내만 |
| 화면 폭·입력칸 이름 | 등록부 28개 화면 × PC 1280·휴대폰 390, 이름 없는 입력칸 | 감사 기록 화면이 PC 에서 130px 넘침(긴 동작 이름·내용) → A4 PR 에서 고침 | e2e 유지 |
| 목록 상한 | 관리자 목록 API 의 `limit` | 문의함·도입 문의 '전체'·'답변' 은 최근 200건만 보여 옛 문의를 볼 수 없었음 | **쪽 나누기**(50건, `{items,total,page,size}`). 상품·정정 요청·QR·지원사업은 상태별 대기 목록이나 검색이 있어 그대로 |
| 중복·불편 | 화면 등록부·메뉴 | 같은 부품을 두 업무환경이 같이 씀(의도), 중복 화면 없음 | — |

화면 부품별 관리자 업무 키(웹 `apps/web/src/pages`):

| 부품 파일 | 부르는 API 의 업무 키 |
| --- | --- |
| AdminPage(사업 참여 승인·사업체·상품 검수·QR) | members.orgs.read·members.orgs.review·(admin.orgs.sandbox·admin.orgs.termination 은 단추만), products.read·products.review, content.qr |
| AdminSupport(할 일·문의함) | home.overview, support.inquiries |
| AdminAccounts(회원·탈퇴·보안 기록·결제) | members.users.read, admin.users.withdraw·withdrawn·security·billing.refund, usage.billing |
| AdminBilling(가격·지원사업·이용실적) | usage.billing·usage.report, admin.billing.price(가격·지원사업 등록·매장 고르기) |
| AdminCooperation·AdminCommunity·ProductCorrection·AdminProductInfo·MailPages | cooperation.*, content.community, products.corrections, products.info·read, support.mail |
| AdminLegal(계약·약관) | usage.contracts, admin.legal·admin.orgs.termination·admin.billing.pg |
| AdminOps·AdminJobs·AdminHistory·AdminSystem·AdminStaff·AdminAi·AdminProductEdit | home.alerts·kakao·jobs, home.overview·admin.audit, admin.system·purge, admin.staff, admin.ai·usage.ai, admin.products.edit |

- **API 응답 모양 변경(Core 아님):** `GET /api/admin/inquiries`·`/api/admin/public-inquiries` 가 배열 → `{items,total,page,size}`. 소비처: `AdminSupport.tsx`(두 목록), `support.test.ts`·`workflow-gaps.test.ts`, e2e `core.spec.ts` — 모두 고침. MCP·다른 모듈은 쓰지 않음.
- 남은 것(기록): 회원 찾기는 검색 100건(검색어로 좁힘), 상품 목록은 상태별 200건(검색 있음).

### 1-12-6. A6 약국 인계

- [PHARMACY-HANDOVER-ADMIN-OPERATOR-V1](../operations/PHARMACY-HANDOVER-ADMIN-OPERATOR-V1.md): 업무 등록부(HA1)·경로마다 업무 키 시험(HA2)·화면 등록부(HA3)·담당별 화면 권한 자동 점검(HA4)·지정·회수와 마지막 관리자 보호(HA5)·업무 상태·이력(HA6)·최종 삭제 한 구역(HA7)·감사 조회·시스템 상태(HA8)·관리자 홈 할 일(HA9)·세션 연장 확인(HA10). 약국 저장소는 읽기만 했고 고치지 않았다. 공개 저장소이므로 약국 내부 코드 위치·보안 사항은 적지 않았다.
- **임시 문서:** 약국에서 역도입 개발·검증이 끝나면 지우고 링크를 정리한다(9장 STAGE 6-후속과 같은 방식).

**배포 때 주의(A5·A6):** 마이그레이션·환경변수 없음. `GET /api/admin/inquiries`·`/api/admin/public-inquiries` 응답 모양이 바뀌어 웹·API 를 함께 배포.

향후 과제(범위 밖): **운영자용 AI·MCP**(운영자 업무를 외부 AI·내장 AI 로 처리, 담당 묶음 권한 적용).
- 약국 보안 관련 발견은 공개 저장소에 적지 않고 대표자에게 따로 보고.

## 1-13. ChatGPT 정식 심사 전 전수 조사 (IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1, 2026-12-12)

조사 [IR](../investigations/IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1.md) · 개발 설계 [WO](../work-orders/WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1.md)(기획·개발 팀장 검토 뒤 착수). **최종 판정: 지금은 정식 심사 신청 불가.** 구조 변경은 필요 없다.

| 단계 | 상태 |
| --- | --- |
| 1 심사 환경 정상화 | **완료(2026-12-12)** #65·#66 배포 뒤 cleanup-preview 48956005426 → cleanup 48956106323(백업 뒤 옛 [심사용] 4곳·계정 3개 탈퇴, 남은 자료 0) → preview 48956461947 → apply 48956555957(백업 뒤 생성). check·isolation-check 통과. 남은 것: ChatGPT 연결 새로 고침(R1·R2 도구 반영), 도메인 확인 값 |
| 2 전수 조사 | **완료**(이 절) |
| 3 보완 개발 | **R1·R2 구현 완료**(WO 'R1 결과'·'R2 결과', 로컬 시험 통과·운영 미검증). R2-9 웹 안내·첫 사용 화면은 개발 2 |
| 3' 개인정보처리방침 제2판 | **최종안 완료**([PRIVACY-POLICY-V2-FINAL-DRAFT](../legal-review/PRIVACY-POLICY-V2-FINAL-DRAFT.md): 게시본 대조·전문·값 목록) — 공통 값 5·V1~V23 확정, E1~E6 정리, 게시·시행은 대표자 |
| 3'' 보안: 로그인 뒤 복귀 주소 검증 | **해결·배포(2026-12-12)** #77(f391e0f, 배포 run 48964141195), 개발 1 교차 검토 호환성 문제 없음. 운영 읽기 확인(새 검사 배포됨·외부 이동 없음). 로그인 뒤 실제 복귀는 심사용 계정으로 확인(4-2) |
| 4 실제 ChatGPT 이용 시험 | **운영 미검증**(4-2) |
| 5~8 제출 자료·자동 검사·최종 판정·신청 | **최종 인계 완료**([CHATGPT-SUBMISSION-FINAL-HANDOVER-V1](../operations/CHATGPT-SUBMISSION-FINAL-HANDOVER-V1.md): 자료 위치·버전, 시험 문장 A~G, 영상 대본, 구분별 상태). 신청은 대표자 항목(인계 문서 5-6) 뒤 |

최종 도구 목록(R2 뒤): **ChatGPT 55개** = 전체 60개(R2-10 `add_listings` 추가) − PC 5개(`get_pc_connection`·`request_pc_task`·`get_pc_task`·`run_pc_procedure`·`get_pc_run`; 범용 PC 실행기라 첫 제출에서 제외, 후속 [IR-O4O-RETAIL-CHATGPT-PC-TOOLS-V1](../investigations/IR-O4O-RETAIL-CHATGPT-PC-TOOLS-V1.md)). **Claude 등 일반 연결 60개**. 표는 `docs/reference/MCP-TOOLS.md`('ChatGPT' 칸)·`CHATGPT-SUBMISSION-TOOLS.md`.
상품 취급 정책: [PRODUCT-HANDLING-POLICY-V1](../operations/PRODUCT-HANDLING-POLICY-V1.md).

TODO(완료 — R1, 2026-12-12)
- R1-1~3: workspace 이메일·userId, 문의·모집 사용자 ID, 거래장·콘텐츠 channel·해시 제거 + 모든 도구 결과 공통 시험
- R1-4: `apply_recruitment`·`complete_consult_request` destructive=true, 읽기 도구의 `recoverLeases` 쓰기 제거
- R1-5: 만료 매장 쓰기·알림의 구독·요금 문구 제거(지침 5.1)
- R1-6: ChatGPT 연결에서 PC 5개·`pc:use` 제외(Claude·사내 유지)
- R1-7~14: 목록 배송지, 쓰기 결과 사업체 이름, 선언·실제 일치, 갱신 토큰 재사용 허용·OAuth 토큰 한도, 심사자 로그인 이메일 칸, 금지 품목 설정(대표자 분류 결정 뒤 값), 제출 패키지 엄격 검사, 방침 문안
TODO(완료 — R2, 2026-12-12, R2-9 제외)
- R2-1~8·10~12: 합계 집계, 쪽 넘김·검색, 동시성 필수, 재고 유지, 모집 결정 카드, 업무 안내 주제, 반복 질문·onboardingSkill·사업체 0개 안내, 마무리 주소·직원 호출 링크, `add_listings`, 심사 자료 보강·되돌리기 모드, 연결 중 가입 e2e
TODO(개발 2)
- R2-9: 웹 연결 안내 문구·첫 사용 화면

대표자 결정·작업(5장에도 반영): 개발자 인증(사업자 권장), 방침 제2판 값·전문가 검토·게시, 금지 품목 분류 범위, PC 도구 ChatGPT 제외 확인, 심사 자료 정리 승인, 실제 연결 시험·시연 영상, 포털 업로드·도메인 확인·스캔, Publish.

### 1-13-1. 2차 전수 조사 (2026-12-12)

[IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-AUDIT-2-V1](../investigations/IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-AUDIT-2-V1.md). P0 코드 6건·P1 21건 해결 완료(P1-14 는 #72, 이후 #77 복귀 주소 보강 포함), 심사 환경 생성 완료, P0-10 은 도메인 확인 값만 남음. 미해결은 대표자·운영 항목(P0-7~9·11). 신청 순서·심사 세션 인계·대표자 할 일은 IR 6~8장.

## 1-14. 처음 사용자 환경·연결 안내 (WO-O4O-RETAIL-USER-ONBOARDING-AND-CONNECTION-V1, 2026-12-12, 개발 2)

조사·설계·개발 [IR](../investigations/IR-O4O-RETAIL-USER-ONBOARDING-AND-CONNECTION-V1.md).

| 항목 | 상태 |
| --- | --- |
| 처음 시작하기 목록(개인·매장 경영자·직원·공급자·협업체) | **구현·자동 시험**(API `getting-started.test.ts` 9, e2e `onboarding.spec.ts` 2) |
| ChatGPT 연결 안내·상태(공개 화면·My Home·사업체 홈) | **구현·자동 시험**. 실제 호출 상태(최근 정상 이용·최근 오류)도 **구현**(`modules/ai-connections.ts`, 최대 1분 늦음). 운영 확인은 4-2 |
| PC 연결 점검·재점검·멈춘 작업 안내 | **구현·자동 시험**, 실제 PC **운영 미검증** |
| 업무 프로그램 매뉴얼 | **구현·자동 시험** |
| 관리자 연결 현황(숫자만) | **구현·자동 시험**. 최근 7일 호출 오류 수도 **구현**(작은 수 숨김, 시험·심사용 회원 제외) |

**Core 계약 변경**(표 구조 넓히기): 새 표 `onboarding_marks`·`program_manuals`(마이그레이션 0037). 기존 표·API 응답 변경 없음.

| 소비처 | 가져오는 파일 | API | 화면 |
| --- | --- | --- | --- |
| onboarding_marks | `modules/getting-started.ts` | `/api/me/getting-started`(+`/marks`), `/api/org/getting-started` | `/my/start`, My Home 요약, 사업체 홈 카드 |
| program_manuals | `modules/program-manuals.ts`, `getting-started.ts`(개수), `exports/registry.ts` | `/api/org/program-manuals*`, 자료 묶음 | 사업체 PC 화면 |

새 환경변수 `CHATGPT_APP_URL`(선택, 비우면 '심사·공개 전'). 앱 공개 뒤 병합·배포 세션이 넣는다.

## 1-15. 처음 사용자 안내 후속 검증 (WO-O4O-RETAIL-ONBOARDING-FOLLOWUP-AND-VALIDATION-V1, 2026-12-12, 개발 2)

선행 PR #69(배포 완료). 시연 순서 [CHATGPT-REVIEW-DEMO-USER-FLOW-V1](../operations/CHATGPT-REVIEW-DEMO-USER-FLOW-V1.md).

**개발환경(새 세션)**: 설정 스크립트가 정상 작동 — 의존성 설치, PostgreSQL 16 시험 DB(`TEST_DATABASE_URL`), Docker 29.9(서버 응답), gitleaks 8.30, typecheck·구조 점검·마이그레이션 일치·build·API 시험 443·디자인 점검·web e2e 75 모두 통과(변경 전 main 기준).

| 점검 | 방법 | 결과 |
| --- | --- | --- |
| 처음 시작하기·My Home·사업체 홈(역할 5종) | 시험 서버에 가상 계정, PC 1280·휴대폰 390 전체 화면 캡처·가로 넘침·콘솔 오류 | 가로 넘침 0. 결함 아래 표 |
| 다른 기기 유지 | 새 브라우저(쿠키만 같음)에서 표시 확인 | **자동 시험** 통과 |
| ChatGPT 안내 vs 도구 | 첫 업무·업무별 안내 문장을 R1·R2 ChatGPT 도구 표(55개)와 역할까지 대조 | 협업체 안내 빠짐 → 추가. 나머지 일치(PC 는 ChatGPT 제외로 표기) |
| PC 상태 7가지 | 연결 프로그램을 API 로 흉내(연결 코드 → 등록 → 통신 → 업무 실패 → 해제) | 미등록·등록만·연결됨·통신 중단(꺼짐/재점검)·작업 대기·실패·해제 **자동 시험**. 실제 Windows 는 **미검증** |
| 매뉴얼 권한 | API 시험 | 경영자·관리자 남의 매뉴얼 수정, 직원 보기·자기 것만 수정, **퇴사(구성원 해제) 즉시 403**, 매뉴얼은 사업체에 남음, 없으면 '해당 없음'으로 건너뜀 |
| 관리자 연결 현황 | 화면 | 숫자만 보임. 호출 성공률은 개발 1 API 전까지 '준비 중' |

| 발견 | 고침 |
| --- | --- |
| 로그인한 사용자가 `/signup?next=/my/ai` 로 오면 `/my` 로 감(공개 `/ai`·동의 흐름에서 돌아올 곳을 잃음) | `next` 로 이동(`safeNext`) |
| 완료된 선택 항목(예: 구성원 초대)에도 '나중에·해당 없음' 단추 | 서버가 끝난 항목에 표시를 내지 않고, 화면도 시작 전·진행 중에만 |
| **매장 직원**: 필수 항목이 없어 처음부터 '필수 완료' → 사업체 홈·My Home 요약에 안내가 한 번도 안 보임 | 필수가 없는 역할은 남은 선택 항목이 있으면 보이고, 접거나 끝내면 숨김 |
| 직원에게 '첫 발주 보내기'(보내기 권한 없음) | 권한을 `orders.submit` 으로(직원은 첫 업무의 '발주 초안 만들기'만) |
| 사업체 없는 회원에게 ChatGPT 연결만 권함 | '참여 사업체가 없으면 ChatGPT 로 할 업무가 없다' 안내 |
| AI 연결 '업무별로 이렇게 쓰세요'가 동의 범위 이름(기본 업무·경영자료)으로 적힘 — 실제는 전체 허용/거부 | 사업체 종류·역할로 표기, 협업체 운영 추가, PC 업무는 ChatGPT 에서 요청할 수 없다고 명시 |
| 문제 해결에 'PC 업무 요청'·'취급할 수 없는 상품' 응답이 없음 | 2건 추가(R1-12 정책 병합 뒤 실제 응답과 맞음) |
| PC 점검이 실패·확인 필요 업무와 해제한 PC 를 알리지 않음 | 24시간 실패 수·확인 필요 수(연결 문제와 따로), 해제한 PC·교체 안내 |
| 협업체 '참여 매장 승인'은 신청이 와야 끝남 | 안내 문구 보강(조합 소개를 먼저 공개). 필수 판정은 그대로 — **심사 뒤 개선 후보** |

**AI 연결 상태 API 연동(개발 1 #71, 작업 중 main 병합)**: 최종 계약 [AI-CONNECTION-STATUS-V1](../operations/AI-CONNECTION-STATUS-V1.md) 과 공유 타입 `AiConnectionStatus` 로 화면을 연결하고 '확인 준비 중'을 없앴다. 호출 기록은 DB 연결 풀 보호로 일부 빠지거나 최대 1분 늦을 수 있으므로 `/my/ai` 표에서 **‘연결 상태(지금)’**(화면을 열 때 확인한 토큰·차단 상태: 연결됨·토큰 만료·연결 해제됨·사용 불가(차단됨))와 **‘마지막 이용 기록’**(이용 미확인·최근 정상 이용·최근 오류 · 권한·구독·동의/요청이 너무 많음/서버 오류 + 코드, `request` 는 입력 문제라 오류로 보지 않음)을 **두 칸으로 나눴다**. 기록이 없으면 '이용 미확인'이며 정상이라 하지 않는다. 처음 시작하기의 'AI 연결' 항목도 같은 API 로 판정(쓸 수 있는 연결이 있으면 완료, 만료·해제·차단만 남으면 재점검). 관리자 '사용자 연결 현황'에 `ai.callStatus`(종류별 연결·7일 이용·7일 실패·다시 연결 필요, 시험용 제외, 1~4 는 숫자 숨김). 찾은 결함: ① 연결을 해제해도 위쪽 ‘O4O 계정 연결함’ 배지가 그대로(목록과 배지가 따로 불러옴) → 같은 자료 사용, ② PC 표가 7칸이라 AI 이름이 한 글자씩 줄바꿈 → 5칸(연결일은 AI 칸, 계정·허용 범위는 한 칸). 시험: API(만료·해제·차단·정상·오류·request 구분), e2e 실제 OAuth 동의 연결 → 연결됨·이용 미확인 → 해제 → 미연결, e2e 응답 흉내로 6상태 × PC 1280·휴대폰 390(가로 넘침 없음). 실제 ChatGPT 호출 뒤 표시는 **운영 미검증**.

**심사 전 반드시**: R1(#68)·R2(#70)·#71 은 main 에 병합됨(화면 안내는 그 도구 목록·취급 정책과 맞춤) — 이 PR 배포 뒤 심사 환경에서 위 시연 순서 리허설, 실제 ChatGPT 연결 뒤 `/my/ai` 표시 확인. **심사 뒤 가능**: 협업체 '참여 매장 승인' 필수 판정, PC 화면 '지정 PC 없음' 문구 중복 정리.

## 1-16. 로그인 뒤 복귀 주소 검증 보강 (WO-O4O-RETAIL-SAFE-REDIRECT-SECURITY-FIX-V1, 2026-12-12, 개발 2) — 심사 신청 전 필수

- **결함**: 로그인·가입 뒤 돌아갈 주소(`next`)를 고르는 웹 함수 `safeNext` 가 일부 형식의 값을 같은 사이트 경로로 잘못 판단할 수 있었다(병합·배포 세션 검토에서 발견). 공격 재현 정보는 공개 문서에 적지 않는다.
- **고침**: 검사를 공통 순수 함수 `safeRedirectTarget`(`packages/shared/src/redirect.ts`)로 옮겼다. 역슬래시·제어문자·공백류가 있거나 길이가 지나치면 거절하고, 브라우저와 같은 규칙(WHATWG URL)으로 풀어 본 **최종 주소의 출처**가 지금 사이트이거나 허용한 공간 주소(공간 주소를 쓸 때만, http·https, 계정 정보 없음)일 때만 받는다. 정규화 뒤 결과가 슬래시 둘로 시작하면 거절한다. 받을 수 없으면 기본 경로(`/`, 로그인 상태의 `/signup` 은 `/my`).
- **호출부 조사**: `safeNext` 는 로그인·가입 화면(AuthPage: 이메일 로그인 뒤 이동, 소셜 로그인 callbackURL)과 로그인 상태의 `/signup?next=` 이동(App.tsx) 세 곳. 그 밖의 화면 이동(공간 이동·옛 주소·사업체 이동·로그인 화면으로 보내기)은 서버가 정한 공간 출처를 앞에 붙이거나 고정 경로라 해당 없음. 소셜 로그인 callbackURL 은 서버(Better Auth 신뢰 출처)도 따로 검사한다. **OAuth 서버·인증 계약, 로그인 화면 디자인·R1-11 기능은 바꾸지 않음.** 외부 AI 연결 중 로그인은 서버가 돌려주는 동의 화면 주소로 가므로 이 함수를 거치지 않는다(e2e 동의 화면 시험 통과).
- **시험**: `apps/api/test/safe-redirect.test.ts`(받는 값·거절 값·기본 경로·정규화 뒤 출처 불변), `apps/web/e2e/redirect.spec.ts`(로그인 상태 `/signup?next=`·이메일 로그인 뒤 이동, 다른 사이트 요청 차단 확인). 수정 전 코드에서는 e2e 2건 모두 실패하는 것을 확인했다.
- 다른 보안 결함은 이번 조사에서 찾지 못했다.
- **결과**: #77 병합(f391e0f)·운영 배포(run 48964141195, 스모크 통과). 개발 1 교차 검토: OAuth 연결(동의 화면 주소는 이 함수를 거치지 않음)·소셜 로그인(서버 신뢰 출처 검사 그대로)·`/signup` 기본 경로 모두 호환, 문제 없음(대표자 수용). 운영 읽기 확인(PC·휴대폰): 새 검사가 배포 코드에 있음, 받을 수 없는 `next` 로 열어도 다른 사이트 요청 0, 화면 오류·가로 넘침 0. 로그인 뒤 실제 복귀는 운영 계정이 필요해 4-2 로 넘김.
- **후속 TODO(대표자 지시 2026-12-12) — 완료(2026-12-15 마무리 정비)**: 1은 함수에서 https 화면이면 다른 출처로 https 만 보내도록 고침(시험 추가). 2는 함수 설명에 규칙으로 적음(서버에 next 받는 곳은 아직 없음)
  1. 운영에서 허용 공간 주소(`site.spaces`·apex)가 모두 https 인지 보장 — 지금 운영 값은 모두 https 이지만 함수는 http 출처도 허용 목록에 있으면 받는다. 설정 검사(서버 시작 시 운영이면 https 만) 또는 함수에서 운영 https 강제 중 하나를 다음 보안 정리 때 정한다.
  2. 이 공통 함수를 서버의 주소 이동 검증에 쓸 때는 기준 출처(`origin`)를 요청 헤더(Host·Origin)가 아니라 신뢰할 수 있는 설정값(환경변수·`site` 설정)에서 넘긴다. 지금 서버에는 `next` 를 받는 곳이 없다.

## 1-17. 처음 사용자 안내·연결 상태 관리 최종 완료 보고 (2026-12-12, 개발 2)

대상: 1-14(PR #69)·1-15(PR #72, #71 화면 연동 포함)·1-16(PR #77). 모두 main 병합·운영 배포 완료(#69 배포 run 48951150251, #72 run 48962165410, #77 run 48964141195).

**자동 시험(최신 main f391e0f 기준)**: API 529·웹 e2e 83 통과. 역할 6종(로그인 전·일반 회원·매장 경영자·직원·공급자·협업체)+관리자 38화면 × PC 1280·휴대폰 390: 가로 넘침 0·콘솔 오류 0. AI 연결 6상태(+차단)는 응답 흉내 e2e, 실제 OAuth 연결→이용 미확인→해제는 실제 흐름 e2e.

**운영에서 확인한 것(읽기 전용, 개발 2)**: `/ai`·`/signup?next=`·`/login?next=`·`/my/ai`(로그인 전 → `/login?next=/my/ai`) PC·휴대폰 정상, 화면 오류·가로 넘침 0, #77 새 검사 배포됨. 대표자 확인 기록은 4-1-2.

### 사용자 관점 분류

| 구분 | 항목 | 상태 |
| --- | --- | --- |
| **심사 신청 전 필수 결함** | 로그인 뒤 복귀 주소(1-16) | **해결·배포.** 남은 것은 심사용 계정으로 운영 복귀 확인(4-2) |
| 심사 신청 전 필수 결함 | 그 밖 | **없음**(1-15 결함 8건·연동 결함 2건 모두 해결·배포) |
| **심사 전 운영 확인(미검증)** | 실제 ChatGPT 호출 뒤 `/my/ai` ‘최근 정상 이용’·‘최근 오류’ 표시, 관리자 이용 집계 | 시연 영상 촬영(개발 1)이 첫 확인. 기록은 최대 1분 늦거나 빠질 수 있음 |
| 심사 전 운영 확인 | 심사 환경 [심사용] 사업체로 시연 순서 리허설([시연 문서](../operations/CHATGPT-REVIEW-DEMO-USER-FLOW-V1.md) 4장) | 개발 1·대표자 |
| 심사 전 운영 확인 | 로그인 뒤 복귀(1-16) 심사용 계정 확인 | 4-2 |
| 운영 확인(심사와 무관, 전체 개발 뒤 일괄) | 실제 Windows PC 연결 점검(등록만·연결됨·끄기·업무 실패·교체), 실제 휴대폰 기기 | 4-2, 대표자 결정 2026-12-07 |
| **심사 후 개선** | 협업체 ‘참여 매장 승인’은 신청이 와야 끝나는 필수 판정 — 조합 소개 공개를 먼저 안내하도록 문구만 보강함 | 판정 방식 개선 후보 |
| 심사 후 개선 | 허용 주소 https 보장, 서버 쪽 사용 시 설정값 기준 출처(1-16 후속 TODO 1·2) | **완료**(2026-12-15) |
| 심사 후 개선 | `CHATGPT_APP_URL`(앱 공개 뒤 앱 주소) 설정 — 공개 전 표시는 정상 | 앱 공개 뒤 병합·배포 세션 |

**결론**: 처음 사용자 안내와 연결 상태 관리는 개발 범위 완료. 심사 신청을 막는 개발 결함은 없고, 남은 것은 운영 확인(위 '미검증')뿐이다. 새 기능 개발은 시작하지 않는다.

## 1-18. 표준 목록 전체 적용 (WO-O4O-RETAIL-STANDARD-LIST-FULL-ADOPTION-V1, 2026-12-14, 개발 2)

O4O 약국 표준 목록 계약을 Retail 부품으로 옮겨(약국 코드·의존성 없음) 모든 업무 목록에 적용했다. 기준: [디자인 기준서 12장](../design/RETAIL-DESIGN-SYSTEM-V1.md).

- **부품**: `parts/ListWorkspace.tsx`(제목·상단 버튼 → 검색·거르기 → 고른 항목 작업 → 표 → 쪽 이동, 불러오는 중·오류·빈 목록·검색 결과 없음), `parts/DataTable.tsx`(열 정의 표, 휴대폰 카드, 마지막 열 ⋯ `RowMenu`, 고르기·고를 수 없는 행, 펼침 행). 쪽 이동 `Pagination`·`usePage`(20건).
- **우선 화면 회원 찾기**(`/operations/members/users`): 검색 + 회원 상태 거르기(주소 유지), 열 = 회원(이름·이메일) · 로그인 수단 · 소속 사업체 · 상태 · 가입일 · ⋯(탈퇴 처리, 권한·상태 조건 그대로). 서버에서 인증 회원만 돌려주는 변경은 개발 1 몫.
- **없앤 것**: 화면 안 손으로 쓴 `<table>` 전부(작업표 `match-table`·`ledger-rows`·인쇄 `print.ts` 예외), 손 표 이름표 보조 `tables.ts`, 옛 쪽 이동 `Pager`, 안 쓰는 CSS(`table-stack`·`row-btn`), DataTable 의 옛 `empty`·`bulk` 속성. 가짜 고르기 칸·상태·삭제 단추는 넣지 않았다.
- **자동 점검**: `check-design.mjs` 6번 = 표는 `DataTable` 로만(위 예외만 허용). CLAUDE.md '화면 개발 규칙'과 기준서 갱신, 점진 전환 규칙 종료.
- **바뀐 동작(기능·권한은 그대로)**: 행 단추 → ⋯ 메뉴(자주 쓰는 하나만 밖), 행 안 사유 입력칸 → 사유 입력창(필수 규칙 그대로), 항상 열린 등록 양식 일부 → 상단 버튼으로 열기, 포럼 회원 빼기 확인창 추가, 상업 이용 불가 자료의 가져오기 단추는 숨김, 메일 기록 30건 자르기 → 쪽 이동, ‘모두 고르기’는 지금 쪽만.

| 영역 | 표준 목록으로 바꾼 목록 | 그대로 둔 것(목록 아님) |
| --- | --- | --- |
| 전체 관리자 | 관리자·운영자, 수락 전 초대, 결제 내역·환불, 로그인 연결 기록, 감사 기록, 정기 작업, AI 사용량, 구독 가격·매장 구독·지원사업 기간·이용실적, 약관 판·회원별 약관·해지 현황 | 약관 비교(diff), 시스템 상태 요약 |
| 업무 운영 | 회원 찾기, 사업 참여 승인(일괄 승인), 참여 사업체, 상품 검수(일괄), 막아 둔 QR, 공통 상품 정정 요청, 문의함·도입 문의, 메일 기록, 커뮤니티 신고·개설 요청·운영 글·글·가린 댓글, 펀딩·캠페인·크리에이터, 내가 처리한 일(틀만, 본문 시간순) | 오늘 할 일 타일, 운영 알림 흐름, 펀딩 입금·환불 기록 작업표 |
| 매장 경영자·직원 | 취급상품(가격표 고르기)·상품 찾기, 발주·발주 상세 품목, 거래장, 판매·재고 가져온 기록·미리보기·발주 추천, 발주 분석, 구성원·수락 대기 초대, 활동 기록, 매장 PC 연결 PC·작업 절차·매뉴얼·파일 목록, QR·TV 화면·직원 호출, 콘텐츠 자료함·공급자 자료 | 거래장 입력 작업표(`ledger-rows`), PC 업무 실행 검토 카드, 홈페이지 켜기·끄기, 디자이너 미리보기 |
| 공급자 | 받은 발주(일괄 접수·출고·배송완료), 공급 상품·가져오기 결과, 판매 매장 모집·매장 신청·펀딩, 조합 찾기(고를 수 없는 조합 막음)·조합별 제안 현황·가격 입력 표, 판매 분석 | 엑셀 상품 찾기 작업표(`match-table`) |
| 협동조합 | 참여 매장, 공급 조건 제안, 조합 발주 집계 | 협업체 공지(읽기) |
| 일반 회원·크리에이터·커뮤니티 | 연결된 AI·확인 대기, 구독 결제 내역, 약관 동의 내역, 포럼·포럼 글·포럼 회원·내 개설 요청, 공개 약관 이력 | 캠페인 카드·둘러보기, 내 문의·알림, My Home 요약, 처음 시작하기, 글 읽기·댓글 |

**시험(로컬)**: 구조·디자인 점검, 전체 typecheck, 웹 빌드, 웹 e2e 83개 통과(행 메뉴·쪽 이동·회원 표 정렬/주소 유지/휴대폰 카드 포함). API 는 바꾸지 않았다. 대표 화면 캡처는 PC 1280·휴대폰 390(`captures/std-list`, 저장소에 넣지 않음).

**남은 것**: PC 업무·절차 실행 검토 카드는 행마다 입력·결과가 있어 그대로 둠(펼침 행으로 옮기려면 따로 설계). 서버 커서 방식 목록(발주·활동 기록)은 받아 온 범위 안에서 쪽 이동 + ‘더 불러오기’.

## 1-20. 관리자 업무 접근·프로그램 문제 정비 (WO-O4O-RETAIL-ADMIN-TASK-ACCESS-AND-WORKFLOW-FIX-V1, 2026-12-14, 개발 2)

관리자 알림 링크·로그인 복귀(#91, 개발 1)는 배포된 그대로 두고 다시 만들지 않았다. 관리자 화면은 바꾸지 않았다.

**1. 수정한 기존 프로그램 오류(1-19 A)**

| 문제 | 수정 |
| --- | --- |
| `list_store_channels` 의 screenUrl 이 직원 호출 화면 | QR 화면(`item=channels`)으로. 도구 설명 변경 없음 |
| 오늘 할 일 ‘처리하지 않은 매장 상담 요청’ | ‘처리하지 않은 직원 호출’(메뉴 이름과 같게) |
| 받음 표시를 못 하는 직원에게 ‘받음 확인할 발주’가 보임 | 받음 표시 권한(`orders.submit`, 경영자·관리자)이 있을 때만 셈 |
| get_order 가 ‘택배 정보’를 준다고 안내 | 아래 ‘대표자 결정(주문 조회)’대로 처리(별도 PR) |

**대표자 결정(주문 조회, 2026-12-14)**:
- ChatGPT·내장 AI 의 주문 조회 결과에서 택배사를 뺐다. 송장번호·배송지·공급자 연락처는 이전처럼 주지 않는다.
- 주문 상태와 접수·출고·배송 완료 시각은 그대로 준다.
- 배송 상세는 O4O 발주 상세 화면에서 본다.
- 적용 범위: `get_order`·`get_supplier_order`(외부 AI 보기와 내장 AI 결과)와 오늘 할 일의 출고 알림 글(괄호 안 택배사·송장번호 제거). 웹 화면과 알림 원문은 바꾸지 않았다.
- `get_order` 도구 설명에서 ‘택배 정보’를 빼고 "진행 상태 … 배송 상세는 O4O 발주 화면에서" 로 바꿨다. 심사 제출 도구 표(`docs/reference/CHATGPT-SUBMISSION-TOOLS.md`)도 다시 만들었다.
- ChatGPT 도구 설명과 결과가 바뀌므로, 반영 시점은 OpenAI 심사 담당과 협의한다. 병합은 그 결정 뒤에 한다.

**2. 재고 기준 조사·정비(1-19 B)**

- **공급자 재고**: 공급자가 매장에 공급할 수 있는 수량이다. 쓰는 곳은 매장의 공급 상품 검색(stockState), 오늘 할 일 ‘재고 적음·품절 공급 상품’, 공급자 요약, AI 업무 요약 네 곳이다.
  - 앞의 세 곳은 이미 공급자 설정값(없으면 10)을 쓰고 있었다.
  - AI 업무 요약(`get_work_summary`)만 5개 이하 고정이었다. 이것을 같은 설정값으로 바꾸고, 기준값(lowStockThreshold)과 품절도 함께 보이게 했다.
- **매장 재고**: POS 자료(판매·재고)로 본다. 하나의 숫자 대신 판매 속도로 계산한 남은 일수와 발주 추천(평균 판매량 × 갖출 일수 − 최근 재고)을 쓴다. 업무 목적이 달라 공급자 기준을 쓰지 않으며, 바꾸지 않았다.
- 시험: 공급자가 기준을 50으로 바꾸면 요약에도 50이 적용되고, 기본값으로 돌리면 10이 적용된다.

**3. Dots 연결 가능 여부와 최소 방안**

- Retail 이 이미 가진 것: 처리할 업무 종류·대기 건수·처리 화면 주소가 `/api/admin/overview`(종류별 건수)와 `/api/admin/alerts`(문장·건수·화면 경로)에 있다. 확인 시각은 조회한 시각이다. 개인정보·문의 본문은 들어 있지 않다.
- **지금 방식으로는 Dots 가 조회할 수 없다.** 두 API 모두 관리자 Google 로그인 세션(12시간)이 있어야 한다. 일반 회원용 MCP 에는 관리자 업무가 없으며, 넣지 않는다(WO 유지 사항).
- 기존 알림만 쓰는 방법(개발 없음): 운영 알림 메일이 처리 대기 요약을 매일 9시 이후 한 번, 정기 작업 실패를 즉시 보낸다. Dots 가 메일을 읽을 수 있다면 이 메일을 쓰면 된다. 다만 매시간 건수는 알 수 없다.
- **최소 읽기 전용 연결안(Dots 연결 방식 확인 뒤에 만든다)**:
  - `GET /api/admin/pending-summary` 하나만 둔다. 고정 읽기 토큰(Secret Manager 보관, `Authorization: Bearer`)으로만 연다.
  - 응답은 `{ checkedAt, items: [{ kind, label, count, url }] }` 이다. 회원 정보·본문은 넣지 않는다.
  - 기존 `operatorAlerts` 를 그대로 쓰므로 새 표나 새 MCP 서버는 없다. 링크는 #91 의 처리 화면으로 가고, 열면 관리자 로그인을 요구한다.
  - 조회 시간(8~22시)은 Dots 의 확인 주기가 정한다. O4O 서버에는 매시간 발송을 만들지 않는다. 밤사이 생긴 업무는 8시 조회에 그대로 잡힌다(건수는 실시간 계산).
- 정해야 할 것: Dots 가 HTTP 요청에 고정 토큰을 붙일 수 있는지, 아니면 메일·다른 통로만 읽는지.
- 기존 메일·카카오 알림은 바꾸지 않았다. 정기 작업 실패 급한 알림은 지금처럼 밤에도 나간다.

**4. 관리자 업무 처리 흐름 확인**

- 시험(`ops-alerts.test.ts`): 사업 참여 신청 → 승인, 회원 문의 → 답변, 공급 상품 → 검수 각각에서 다음을 확인했다.
  - 알림 링크가 그 처리 화면(`/operations/members/approvals`·문의함·상품 검수)을 가리킨다.
  - 처리 뒤 대기 건수가 바로 하나 준다.
- 나머지 대기 종류(상품 AI 자료·정정 요청·펀딩·신고·포럼·결제 실패·계약 종료·탈퇴)는 같은 등록부(`adminOverviewItems`)로 링크와 건수를 만든다.
- 메일·카카오 링크는 #91 시험(링크 규칙·로그인 복귀·e2e)이 확인한다.
- PC·휴대폰 화면은 바꾸지 않았다. 실제 메일·카카오 수신과 대표자 Google 로그인 뒤 처리는 운영에서 대표자 확인(4-2)이 필요하다.

**5. 신규 기능 필요성(만들지 않음)**

- **매장 재고 부족 알림**: 지금 있는 것으로 대신할 수 있다. 판매·재고 화면의 발주 추천(남은 일수 순), `get_store_sales`, 자료가 3일 넘게 안 들어오면 오늘 할 일에 뜨는 알림이 있다. 매장이 POS 자료를 정기적으로 올리는지 실제 이용을 본 뒤, 필요하면 오늘 할 일에 ‘발주 추천 n건’ 한 줄을 더하는 정도가 적당하다.
- **승인된 상품 AI 정보 조회**: 승인된 자료는 공통 상품 정보(`products.info`)에 들어가 이미 두 곳에서 보인다. 웹 취급상품의 상품 자료 보기와 손님 QR 상품 안내다. 외부 AI 로 읽는 도구만 없다. 새 도구를 만드는 대신 기존 `search_products`·`get_product_guide` 결과에 이 정보를 더하는 방법이 가장 작다. 다만 도구 결과도 심사 대상이므로, 콘텐츠 초안 작성에 실제로 필요한지 ChatGPT 대화 시험 결과를 보고 정한다.

**6. 실제 ChatGPT 대화 시험**: 1-19 와 같이 아직 하지 않았다(접속·계정 없음). 결과를 받으면 업무 지식을 고친다.

## 1-19. AI 대화 개선 (WO-O4O-RETAIL-AI-CONVERSATION-IMPROVEMENT-V1, 2026-12-14, 개발 2)

개발 1의 Markdown 업무 지식(1단계, PR #89) 위에서 내용만 고쳤다. 원본 `apps/api/src/ai/guides/*.md`, 생성 `knowledge.generated.ts`, 기준 `test/fixtures/knowledge.baseline.json`.

- **고친 것(업무 지식, 13개 주제 + `_errors.md`)**:
  - 메뉴 이름을 실제 화면에 맞춤: ‘AI 연결’, ‘문의·개선 요청’, ‘매장 운영·활용 → 직원 호출’, ‘TV·태블릿 화면’, ‘매장 콘텐츠 → 우리 자료함’, ‘받았어요’, ‘상품·주문 → 받은 발주’.
  - 지난 정책을 고침: 탈퇴는 ‘계정 설정’에서 바로 하고, 혼자 경영자일 때만 막힘. 사업체가 없으면 사업 참여 신청. 협업체 가입·탈퇴는 경영자. 저장은 경영자·관리자.
  - 역할 안내: 도구 목록(workspace)만 근거로 쓴다. 직원에게 경영자 업무를 권하지 않는다. 소속이 없으면 nextAction·applyUrl 을 따른다. 역할 권한을 MD 에 정의하지 않았다.
  - 질문·중복을 줄임: 아는 것을 다시 묻지 않는다. 요청이 분명하면 소개하지 않는다. 하루 시작은 get_today_tasks 한 번으로 하고, 숫자가 필요할 때만 get_work_summary 를 쓴다.
  - 결과 설명: 자료 없음과 0 을 구분한다. 초안은 발주가 아니다. created·replayed·changed·stockState·unresolved·removed·cssRemoved·notes 의 뜻을 적었다. 결정 요청은 ‘확인 대기’에서 실행해야 반영된다고 적었다.
  - 다음 업무 연결: 오늘 할 일 → 각 목록 도구. 판매·재고 추천 → offers → 발주 초안. 주문전표 → 줄 맞추기 → 초안. 공급 상품 검사 → 제출. 상품 → 콘텐츠 초안. 보내기·게시는 웹 화면.
  - 개인정보 표현을 사실대로 고침: 직원 호출은 버튼·화면·시각만 남고, 방문 수는 하루 합계. 주문전표 사진은 대화에서만 읽는다.
  - PC 주제: ChatGPT 연결에는 PC 도구가 없다고 첫 줄에 적었다.
- **바뀐 응답**: 업무 파일 `tools` 에 적은 도구의 성공 결과에 `workGuide`(확인·결과 설명·다음 업무)가 붙는다. `add_listing(s)` 의 ALREADY_LISTED 는 업무 지식 안내를 쓴다. 도구 이름·설명·입력과 서버 안내문(`_mcp-instructions.md`)은 바꾸지 않았다(심사 산출물).
- **자동 시험**: API 553개 통과. 도구 이름·오류 코드 실재 확인, 결과 안내 붙는 범위, ALREADY_LISTED 안내 포함.
- **실제 ChatGPT 대화 시험: 하지 못함.** 개발 세션에는 ChatGPT 접속과 운영 계정 비밀번호가 없다. 직역 시험 계정 4개로 대표자(또는 접속 권한이 있는 세션)가 아래 질문으로 시험해야 완료로 본다.
  - 공통: "O4O로 무엇을 할 수 있어?", "처음인데 어떻게 시작하면 돼?"
  - 경영자: "오늘 할 일", "재고 부족한 상품", "지난 발주 다시 준비", 주문전표 사진 → 초안, "이 상품 안내문 만들어 줘"
  - 직원: "내가 할 수 있는 업무", "발주 초안에 넣어 줘", "공급자에게 보내 줘"(보낼 수 없다고 안내해야 함)
  - 공급자: "오늘 받은 발주", 엑셀 공급 상품 등록
  - 일반 회원: "매장 운영하려면?"(사업 참여 신청 안내)
  - 예외: 자료 없음, 권한 없음, 이미 취급상품, 연결 끊김
- **협의할 것(전달 방식, 개발 1·심사 담당)**:
  - 서버 안내문의 하루 시작·초안 고치기 문장이 업무 지식과 겹친다. "nextAction 을 그대로 안내"를 "nextAction 대로 처리하고 쉬운 말로 알린다"로 바꾸는 안.
  - SKILL.md 에 SUBSCRIPTION_REQUIRED·SCOPE_REQUIRED 안내가 없다.
- **프로그램 기능 문제(팀장 보고, 고치지 않음)**:
  - get_work_summary 재고 부족은 `stock <= 5` 고정이고, 다른 도구는 공급자 기준(기본 10)이다.
  - 매장 쪽 재고 부족 신호가 없다.
  - list_store_channels 의 screenUrl 이 직원 호출 화면을 가리킨다.
  - 오늘 할 일 이름 ‘매장 상담 요청’이 메뉴 ‘직원 호출’과 다르다.
  - 받음 표시를 못 하는 직원에게 ‘받음 확인할 발주’가 보인다.
  - get_order 설명의 ‘택배 정보’가 실제와 다르다.
  - 검토 끝난 상품 AI 자료를 읽는 도구가 없다.

## 1-20. 최초 이용 환경 설정·매장 PC 자동화 (WO-O4O-RETAIL-ENVIRONMENT-SETUP-AND-PC-AUTOMATION-V1, 2026-12-14, 개발 1)

이전 WO-O4O-RETAIL-PC-ACTIVE-APPLICATION-AUTOMATION-V1 을 합쳤다. 기존 기능을 고쳐 썼고 새 표·새 관리 화면·새 MCP 도구는 없다.

- **약국 대조(읽기만, o4o-platform main 0c08ddf6)**: 약국은 My Home 연결 안내(`ConnectionSetupNotice`: PC·카카오톡만, 서버 `connection-setup.ts`)와 ChatGPT 연결 안내(`ExternalAiConnectionsCard`·`ChatgptGuidePage`), 회원 카카오톡 개인 알림(PlayMCP, 받을 주제 고르기)이 따로 있다. Retail 은 이미 ‘처음 시작하기’(1-14, 역할별·실제 상태 판정·나중에/해당 없음·재점검) 한 곳에 PC·ChatGPT 안내가 있어 **여기에 카카오톡만 더했다**(약국 코드 복제 없음). 주제 고르기는 만들지 않고 새 알림 건수만 보낸다.
- **환경 설정**: 처음 시작하기 항목 = 사업 참여·ChatGPT 연결·**카카오톡 알림 연결**(연동이 켜져 있을 때만, 끊기면 재점검) + 사업체별 매장 PC 연결(실제 통신으로 판정). ‘업무 프로그램 매뉴얼 등록’ 항목은 뺐다(매뉴얼 기능 자체는 매장 PC 화면에 그대로). PC 안내 문구: 실제 업무 PC 에서 연결(휴대폰·다른 PC 에서는 그 PC 에서 열기). 이미 연결한 항목은 요약 카드에 안 보이고, 끊기면 재점검으로 다시 보인다.
- **카카오톡 알림(회원)**: 운영자 카카오톡 연결(PlayMCP ‘나에게 보내기’, 암호화 저장)을 회원도 쓴다. `/api/me/kakao-alerts`(보기·연결·시험·해제), My Home 계정 설정에 연결 칸(공용 부품 `KakaoConnect`, 운영자 화면도 같은 부품). 메일 작업(10분)에서 연결 뒤 생긴 내 알림·사업체 알림의 **건수만** 보낸다(내용·개인정보 안 보냄). 카카오 로그인과 별개. 표는 그대로 쓰고 칸 하나 추가(`notice_checked_at`, 0043).
- **PC 업무 자동화**:
  - 연결 프로그램 0.4.0: 작업표시줄에 보이는 창만(숨김·도구 창·트레이·바탕화면·고정 아이콘만 있는 것 제외, 최소화 포함), 프로그램 이름은 파일 설명(예: Microsoft Excel)·프로세스 이름, 같은 프로그램 창이 여럿이면 창 번호와 창 이름(앞 40자, 로그인·인증 창은 가림). 이름 찾기는 정확히 → 포함 순.
  - `window.check` 를 프로그램 없이 → 실행 중인 프로그램 목록. 못 찾으면 목록을 함께 돌려줌(`PC_PROGRAM_NOT_RUNNING`), 여러 창이면 `PC_WINDOW_AMBIGUOUS` → 사용자가 고른 `window` 로 다시. 다른 창을 닫으라고 하지 않는다. 창이 닫히거나 앞 창이 바뀌면 멈춘다.
  - 서버: 예전 판(0.4.0 전) 연결 프로그램의 창 업무는 `PC_AGENT_UPDATE_REQUIRED`. PC 미연결 오류·안내에 ‘연결 뒤 같은 업무를 다시 요청’.
  - 화면(`Pc.tsx`): 프로그램 고르기 목록 → 이름 입력, 창 번호 칸, 확인 결과 표의 ‘이 창으로 작업’.
  - 업무 지식: `pc.md`·`getting-started.md`·`account.md`·`_errors.md`·서버 안내문 PC 칸(ChatGPT 연결 안내문은 그대로).
- **없앤 것**: `program.run`(AI 의 프로그램 실행), PC 프로그램 별칭 등록(`agent.mjs program add/remove`, 장치 `programs`), 서버의 프로그램 등록 검사·`PC_PROGRAM_UNKNOWN`, ‘다른 창을 닫으세요’ 안내, 처음 시작하기의 매뉴얼 항목. 저장된 절차의 ‘프로그램 실행’ 단계는 같은 이름의 ‘실행 중인 프로그램 확인’으로 바뀌고, 대기 중인 실행 요청은 취소된다(0042).
- **개인정보**: 끝난 PC 업무·절차 실행 결과(파일 목록·엑셀 표·창 이름) 30일 뒤 삭제(`pcResults: 30`, PRIVACY-FACTS 3장).
- **ChatGPT**: 도구 55개·OAuth 범위·ChatGPT 안내문 그대로(PC 도구·`pc:use` 제외 유지). 후속 계획: [PC-AUTOMATION-CHATGPT-PLAN-V1](../operations/PC-AUTOMATION-CHATGPT-PLAN-V1.md) — 심사 담당 세션과 조정.
- **자동 시험**: 연결 프로그램 15개(가짜 창 목록: 트레이·대화상자 제외, 최소화 → 앞으로 → 입력, 여러 창 고르기·남의 창 번호 거절, 창 닫힘·앞 창 바뀜, 로그인 창 멈춤, `program.run` 없음), API(구버전 안내·창 번호 입력·0042 변환·회원 카카오 연결·건수만 발송·처음 시작하기 카카오 항목).
- **자동 시험(CI, PR #93 최신 커밋)**: 8단계 모두 통과. PR #92 와의 충돌(ops-alerts 시험 추가 위치)은 양쪽 시험을 모두 살려 해결.
- **배포 필요 사항**: 마이그레이션 0042(절차 단계 변환·대기 `program.run` 취소·등록 프로그램 정보 삭제), 0043(카카오 알림 확인 시각 열). 새 환경변수 없음. 연결 프로그램 배포판 번호를 0.4.0 으로 맞춤(package.json 이 0.3.0 으로 남아 있던 것 수정, 시험으로 고정).
  - **연결 프로그램 업데이트 경로 주의**: 배포판 서명 공개키(`RELEASE_PUBLIC_KEYS`)가 아직 비어 있어 **자동 업데이트가 되지 않는다**. 지금 설치된 PC 는 0.4.0 설치 파일로 새로 설치해야 하고, 그 전에는 창 업무에 ‘업데이트 필요’ 안내가 나온다(파일·엑셀 업무는 그대로). 서명 체계는 DEPLOY 문서 절차(대표자 키 생성 → 공개키 PR)를 따른다.
- **실제 운영 시험: 하지 않음**(배포 후 확인, 4-2): ① 실제 Windows PC 에 0.4.0 설치·연결, 실행 중 프로그램 목록·선택 ② 실제 프로그램(엑셀·POS) 창 작업 ③ 실제 카카오톡 ‘나에게 보내기’ 알림 ④ 역할별 첫 로그인·처음 시작하기 ⑤ 예전 판 PC 의 업데이트 안내.
- **병합·배포(2026-12-14)**: #93 병합(68476a8)·배포(run 49270410759) 성공. 배포 전 DB 백업 → 마이그레이션 작업 성공(종료 0, 0042·0043 개별 줄은 Cloud Run 로그). `/health` 200, `/getting-started`·`/pc`·`/my/pc`·`/account` 200. 실제 운영 시험 ①~⑤ 는 **아직 미확인**.
- **후속**
  - 커뮤니티 비교: [IR-RETAIL-PHARMACY-COMMUNITY-COMPARISON-V1](../investigations/IR-RETAIL-PHARMACY-COMMUNITY-COMPARISON-V1.md). Retail TODO 는 R1(포럼 개설 결과 신청자 알림)·R2(포럼 보관 화면 연결)이고 다음 개발 묶음에 넣는다. **R1 완료(2026-12-14)**: 운영자가 개설 신청을 승인·반려하면 같은 처리 단위에서 신청자에게 ‘내 알림’(종류 `community.forum_request`)과 메일을 남긴다. 반려 사유는 운영자가 적은 그대로 들어가고, 승인 알림의 연결 주소는 커뮤니티다. 공용 알림 종류에 값 하나를 더했다(넓히기, 표 구조 변경 없음). 마이그레이션·환경변수 없음, 실제 메일 수신 미확인. 약국 의견 P1~P8 은 독립 문서 [PH-IMPROVEMENT-OPINIONS-FROM-RETAIL-V1](../investigations/PH-IMPROVEMENT-OPINIONS-FROM-RETAIL-V1.md)(현재 상태·Retail 개선·필요 이유·고려점·위치·우선순위)로 약국 개발팀장 세션에 넘긴다(약국 코드 수정 없음). **R2 완료(2026-12-14)**: 운영 화면 ‘커뮤니티’에 포럼 목록 표를 넣었다(보관한 포럼 포함, 글 수·마지막 글). ⋯ 메뉴로 보관(확인 후)·되살리기를 하고, 기존 보관 API 를 쓴다. 단추는 ‘포럼 직접 개설·보관’ 권한이 있을 때만 보인다. 새 API `GET /api/admin/community/forums`(콘텐츠 운영 권한). 조합 포럼은 조합 기능 설정이 정하므로 목록과 보관에서 뺐다. 새 화면 주소·마이그레이션·환경변수 없음. **신청 → 운영 전체 흐름 점검(2026-12-14)**: 신청(커뮤니티 ‘포럼 개설 요청’, 검토 중 3건까지) → 운영자 개설·반려(사유) → 신청자 내 알림·메일·‘내 개설 요청’ 목록(상태·사유) → 개설된 포럼(회원 전용은 신청자가 회원 관리) → 운영자 보관·되살리기까지 이어진다. ‘보완 요청’ 단계는 따로 두지 않는다: 반려 사유를 받고 같은 주소로 고쳐 다시 신청하면 되므로(반려 알림에 다시 신청 안내 추가, 시험으로 확인). 남은 작은 빈칸(만들지 않음): 신청자가 검토 중 요청을 스스로 취소하기, 보관 시 개설자 알림. 실제 운영 확인(4-2): 운영에서 신청 → 개설·반려 → 알림·메일 수신 → 보관·되살리기. 약국 의견 P1~P8 은 독립 문서 [PH-IMPROVEMENT-OPINIONS-FROM-RETAIL-V1](../investigations/PH-IMPROVEMENT-OPINIONS-FROM-RETAIL-V1.md)(현재 상태·Retail 개선·필요 이유·고려점·위치·우선순위)로 약국 개발팀장 세션에 넘긴다(약국 코드 수정 없음).

## 1-21. PC 연결 프로그램 자동 업데이트 (대표자 결정 B안, 2026-12-14, 개발 1)

기준: [PC-AGENT-AUTO-UPDATE-PLAN-V1](../operations/PC-AGENT-AUTO-UPDATE-PLAN-V1.md). 서명 비밀키는 GitHub 보호 환경 `pc-agent-release` 비밀값, 정식 배포는 대표자 승인.

- **연결 프로그램 0.5.0**: 판별 폴더(`versions\<판>`) 설치 + 실행기(`launcher.ps1`). 새 판은 따로 풀어 두고 종료(코드 3) → 실행기가 바로 새 판 실행 → 서버와 첫 통신 성공 시 확정, 3번 안에 확정 못 하면 이전 판으로 되돌림·실패 보고·6시간 대기. 자동 업데이트 기본 켬(`auto-update off` 로만 끔). 업무 중 보호: 받은 업무·서버 `hold`(확인 대기·실행 중 업무·진행 중 절차)·마지막 업무 뒤 3분.
- **설치**: Node.js 22.24.0 을 배포판에 함께 넣음(sha256 고정 `node-runtime.json`). `install.cmd` 두 번 누르기 → 연결 코드 입력. 옛 0.4 설치 정리, 명령 도우미 `o4o-agent.cmd`. PowerShell 스크립트를 UTF-8 BOM 으로 바꿈(한국어 Windows PowerShell 5.1 에서 한글 문자열 깨짐 방지 — 0.4 까지 BOM 없음, 실제 PC 미확인).
- **배포 자동화**: `.github/workflows/pc-agent-release.yml`(수동·main·환경 승인) 시험 → 배포판 → 서명(공개키로 재확인) → 공개 버킷 `agent/`(같은 판 덮어쓰기 금지)·`latest.json` → 서비스 `PC_AGENT_*` 갱신. `deploy.yml` 은 저장소 변수가 비면 `latest.json` 을 읽어 유지.
- **서버**: heartbeat 응답에 `hold` 추가(새 판이 있을 때만 계산). **Core 계약 변경 아님**(응답에 칸 추가, 0.4 연결 프로그램은 무시). 마이그레이션·새 환경변수 없음.
- **화면**: 매장 PC 연결 안내를 설치 파일 → install.cmd → 코드 입력으로 단순화(Node.js 설치 안내 삭제), 연결 점검 해결 방법 문구 갱신.
- **자동 시험**: 연결 프로그램 22개(판 선택·되돌림·확정·폴더 정리·받아 두기 검사·업무 중 미룸·실패 대기·heartbeat 확정·BOM·cmd 영문), API `pc-update`(hold 켜짐·취소 후 풀림), e2e onboarding·design·core 42개. 배포판 실제 생성(35MB)·잘못된 키 서명 거부 확인.
- **대표자 할 일**(PLAN 6장): ① 서명 키 만들기 → 공개키 한 줄 전달 ② GitHub 환경 `pc-agent-release`(승인자·main·비밀값) ③ 새 판마다 승인.
- **대표자 일 줄이기(#95 후속, 2026-12-14)**
  - 서명 키 도우미 `apps/pc-agent/keykit/make-signing-key.cmd`: 두 번 누르기.
    - Node.js 가 없으면 고정판을 잠시 받아 sha256 확인 후 쓰고 지운다.
    - 키를 사용자 폴더 `O4O-signing-key` 에 만든다. 이미 있으면 덮어쓰지 않고 공개키만 다시 보여 준다(`keygen --show`).
    - 공개키를 클립보드·`public-key.txt` 로 준다.
    - 백업 폴더를 열어 준다(USB 두 개).
    - Enter 때 비밀키를 클립보드에 올리고 GitHub 환경 화면을 연다. 붙여 넣은 뒤 Enter 로 클립보드를 지운다. 외부 자동 전송 없음.
  - `pc-agent-release` 에 mode=check(점검)를 추가했다. 게시 없이 다음을 확인해 요약 표로 보여 준다.
    - 환경 승인·main
    - 저장소 변수
    - 서명 키가 공개키와 맞는지
    - GCP 인증
    - 공개 버킷 쓰기·앱 주소로 받기(점검 파일을 올렸다가 지움). 배포 파일은 버킷을 익명 공개하지 않고 앱 `GET /api/public/pc-agent/<파일>`(정해진 이름만)로 내려준다(병합·배포 세션 확인: 버킷 익명 읽기 403)
    - 운영 서비스 조회
  - PLAN 6장을 화면별 안내로 다시 썼다(키 → GitHub 환경 → 공개키 PR → 점검 → 정식 배포).
- **남은 개발**: 대표자 공개키를 `RELEASE_PUBLIC_KEYS` 에 넣는 PR(키 받은 뒤). 병합·배포 세션 확인: 배포 서비스 계정의 버킷 쓰기·WIF 조건에 새 환경 허용·공개 버킷 읽기.
- **병합·배포(2026-12-14)**: #96 병합(46095ae)·배포(run 49304158741) 성공. 운영에서 앱 배포 경로가 살아 있고(없는 판 404 JSON), 정해진 이름 밖(`latest.json`·경로 조작)은 404. 아직 배포판·공개키가 없어 자동 업데이트는 동작하지 않는다.
- **대표자 진행(2026-12-14~)**: ① 서명 키 만들기 완료(2026-12-15, 대표자 PC) → 공개키를 `RELEASE_PUBLIC_KEYS` 에 넣음(이 PR, 판 0.5.0 그대로). 이미 0.4 를 설치한 PC 는 공개키가 없어 0.5.0 설치 파일로 한 번 새로 설치해야 하고, 그 뒤부터 자동 업데이트된다. 이후 ② GitHub 환경 → 공개키 PR → ④ check → ⑤ release 를 한 단계씩 안내한다. check 의 GCP 인증이 실패하면 WIF 조건 변경 내용·영향을 대표자에게 먼저 보고한다.
- **서명 키 도우미 고침(2026-12-15, 대표자 PC 실행 결과)**: ① PowerShell 5.1 이 `node -p` 인자 속 따옴표를 지워 버전 확인이 깨짐 → `node --version` 으로 읽음 ② 저장소 전체가 아닌 곳(keykit 폴더만 복사)에서 실행하면 `node-runtime.json` 을 못 찾음 → 처음에 위치를 확인해 “저장소 전체 zip 을 푼 폴더에서 실행” 안내. 시험에 회귀 확인 추가.
- **배포 설정 점검(2026-12-15, 대표자 실행)**
  - 대표자가 GitHub 환경 `pc-agent-release` 를 설정했다(승인자, main, 비밀값). check 결과 '서명 키 = 공개키'가 통과했다.
  - GCP 인증 실패 → 대표자 승인 뒤 WIF 조건에 `pc-agent-release` 를 추가해 통과했다.
  - 공개 버킷 쓰기 실패 → 배포 계정에 `agent/` 전용 조건부 권한을 주었다.
  - 그래도 목록 권한이 없어 `gcloud storage cp` 가 막혔다 → workflow·deploy.yml 을 GCS JSON API(파일 단위)로 바꿈(이 PR).
  - 자세한 내용은 PLAN 9-1. 
  - #102 병합·배포 뒤 check(run 49444782818) 6항목 모두 통과.
  - 첫 release(run 49446999783, 0.5.0) 성공: 공개 버킷 `agent/` 에 zip·sha256·sig·latest.json 게시, 서비스 `PC_AGENT_*` 갱신.
  - 그런데 앱 주소로 zip 받기가 500 이었다. 원인: Cloud Run 은 content-length 로 32MiB 넘는 응답을 막는다(zip 약 35MB, 점검용 작은 파일은 통과).
    → 공개 배포판 응답에서 content-length 를 빼고 나눠 보내기(chunked)로 고침(PR #103).
  - #103 병합(8cbf4e5)·배포(run 49449678794) 뒤 확인: 앱 주소로 zip 200·34,944,486 바이트·파일 657개, SHA-256 이 release 값과 같고, 서명이 연결 프로그램 공개키로 검증됨. 서버 배포가 latest.json 을 읽어 `PC_AGENT_*`(0.5.0)를 유지함(deploy 로그).
  - 배포 로그 정비: deploy 의 ENV_VARS 줄이 공개 저장소 로그에 발신 메일 주소(`SMTP_USER`)를 찍고 있었다 → `secrets.SMTP_USER`(없으면 변수) 로 바꿈. 대표자가 GitHub 비밀값 `SMTP_USER` 를 만들고 변수를 지우면 가려진다.
  - **배포 쪽은 완료. 남은 것: 실제 Windows PC 시험**(아래 안내서). 그 전에는 자동 업데이트를 운영 검증 완료로 보지 않는다. 0.4 를 설치한 PC 는 0.5.0 을 한 번 다시 설치해야 한다(0.4 에는 대표자 공개키가 없음).
- **실제 운영 시험: 하지 않음** — [PC-AGENT-REAL-PC-TEST-GUIDE-V1](../operations/PC-AGENT-REAL-PC-TEST-GUIDE-V1.md)(대표자 PC 단계별): ① 첫 설치·연결 ② 실행 중 프로그램 검색·선택 ③ 엑셀·POS 창 업무 ④ 옛 판 → 새 판 업데이트(업무 중 미룸 포함) ⑤ 실패 뒤 복구 ⑥ 실제 카카오톡 알림 ⑦ 역할별 첫 로그인. Windows 스크립트(`launcher`·`install`·`update`·`o4o-agent.cmd`)는 이 개발 환경에 Windows 가 없어 실행해 보지 못함.

## 1-22. 카카오 PlayMCP 연동 조사 (IR-O4O-RETAIL-KAKAO-PLAYMCP-INTEGRATION-V1, 2026-12-15, 개발 1)

- **범위**: 조사·등록 가능 여부·코드 대조·개발 TODO. 코드는 바꾸지 않았다. OpenAI 심사와는 따로 진행한다.
- **결론**
  - 지금의 `/mcp` 를 그대로 등록할 수는 없다. PlayMCP 기준과 맞지 않는 점은 네 가지다.
    - 도구 수: 서버당 20개 초과 금지
    - annotations: title·idempotentHint 를 포함한 다섯 가지 필수
    - 응답 크기: 2만4천 자 한도
    - 인증: 공개된 PlayMCP OAuth 흐름에 `resource` 가 없다
  - 전용 주소 두 개를 PlayMCP 에 따로 등록한다.
    - `/mcp/kakao`: 매장 업무, OAuth
    - `/mcp/shop`: 소비자용, 인증 없음, 매장이 노출에 동의한 공개 정보만
  - 회원별 권한(사업체·역할)과 연결 해제는 지금 구현을 그대로 쓴다.
  - 카카오톡(카카오툴즈) 일반 소비자 공개는 스스로 신청하는 절차가 없다. 카카오와 협의해야 한다.
- **개발 TODO(미구현)**
  - K1 연결 종류 kakao·shop
  - K2 `/mcp/kakao` 묶음 17개
  - K3 `resource` 없는 토큰
  - K4 PlayMCP 클라이언트 등록 명령 + 콜백 허용 목록(환경변수, 배포 세션)
  - K5 동의 화면 제3자 제공(카카오) 안내
  - K6 `/mcp/shop`(매장 찾기·매장 정보·상품 검색·취급 여부·구비 요청) + 매장 노출 설정
  - K7 매장 쪽 구비 요청 받기
  - K8 문서·응답 속도 측정
  - 미룬 것: 좌표 검색·재고 표시·단골·협동조합 도구·위젯
- **외부(대표자)**
  - PlayMCP 가입(대표 이메일·본인 인증)
  - 이용약관 확인
  - 임시 등록, 리디렉트 주소 메일 24시간 안 전달
  - 본인 계정 시험
  - 심사 요청·전체 공개는 승인 뒤
  - 카카오 문의 9건(법인 명의, 구독형 도구 공개 심사, 카카오툴즈 노출, `resource`, 갱신, 제3자 제공 동의, MCP 두 개 등록, 응답 속도 측정, 이용료)
  - 카카오 문의 추가(12-17): PlayMCP 는 제공자 갱신 토큰을 발급받고도 접근 토큰 만료(401) 뒤 갱신하지 않고 재인증도 띄우지 않음 — 갱신을 언제 쓰는지, 401 때 사용자에게 재인증을 안내하는지
- **조사용 네트워크**: 이 개발 환경 허용 목록에 아래 다섯 곳을 더했다(공식 문서 열람용).
  - playmcp.kakao.com
  - playauth.kakao.com
  - tech.kakao.com
  - kko.kakao.com
  - www.notion.so

## 2. 수용시험 결과 (WO 4장 · ARCH 6장)

**현재(2026-12-08 W4~W6 후): API 209개 · PC 연결 프로그램 10개 · 웹 화면 자동 시험(Playwright) 11개 통과.** 아래는 첫 수용시험 당시 기록.

실제 PostgreSQL 16, HTTP 경로 전체, **API 15개 파일 113개 통과** (foundation·billing·mcp·product-data·ledger·content·cooperation·legal·storage·pc·ai·isolation·ordering·support·store-channels) + **PC 연결 프로그램 7개 통과**(실제 .xlsx·EUC-KR CSV·폴더 밖 파일 거부, 가짜 창 도구로 창 조작 규칙). **자료 격리 시험**(isolation): 매장 B 가 매장 A 의 주문·거래장·사진·콘텐츠·이미지·QR·PC 업무를 A 의 사업체 ID 로(403)·자기 범위에 A 의 자료 ID 로(404) 요청해도 보거나 바꾸지 못함, 같은 매장 직원은 거래장·다른 사람 PC 업무 접근 불가. MCP 시험은 MCP SDK 클라이언트로 실제 연결해 확인. 외부 서비스(Gemini·Google 음성·GCS·토스)는 가짜/메모리로 시험.

**브라우저 확인 (업무 02 마무리 · 업무 03 통합)**: 공개 첫 화면 → 가입(동의 전 버튼 막힘) → 매장 신청 → 운영자 승인 → 업무 AI 운영 요약 → 주문 초안 제안 카드 → 실행 → 주문 초안 생성 / 매장 PC: 연결 코드 → **실제 연결 프로그램**으로 연결·폴더 등록·실행 → 파일 목록 → 엑셀 읽기 결과 표 → ‘취급상품 정리로 보내기’ → 엑셀 대조 화면에 넘어옴 / 웹 열기 요청 → 확인 대기 → 취소 / 콘텐츠 이미지 공개 주소 200 / 운영자 AI 설정·사용량·사업체 해지 관리 / 모바일 폭(390px) 공개 화면·업무 AI·매장 PC. 콘솔 오류 0건. 결함 1건 수정(‘확인한 자료’에 쓰기 도구가 섞여 보임).

**브라우저 확인 (업무 04)**: 공급자 공급 상품 등록 → 매장 공급 상품 찾기·공급자별 초안 → 수량 수정 → 보내기 → 공급자 알림·접수·출고 → 매장 받음, 모바일 발주 표 / 협동조합 공지 보내기 → 매장 알림·확인 → 조합 확인 현황, 취급상품·거래장 CSV, 탈퇴 요청 차단 안내 → 개선 요청 → 운영자 오늘 할 일·답변 → 매장 답변·알림, 모바일 구성원(경영자 넘기기)·계정 화면 / 상품 안내(한국어·영어)·영상 링크 저장 → 휴대폰 영어 브라우저로 QR → 영어 안내·영상 링크 → 한국어 전환 → QR 통계 → 태블릿 화면 직원 호출 → 매장 처리. 콘솔 오류 없음(의도한 409 차단 1건 제외).

**브라우저 확인 (업무 03 보완)**: 실제 연결 프로그램 연결 → 업무 요청 칸에서 ‘절차에 단계 추가’로 파일 목록·엑셀 읽기 두 단계 → 절차 저장 → 실행 → 2/2 단계 완료·결과 표 / 위험 단계(웹 열기)가 있는 절차 → 단계 확인 대기 → 취소 / 창 입력 칸(Linux PC 에 Windows 전용 안내) / AI 연결 업무별 안내 / 운영자 이용실적의 업무 AI·PC 업무 열 / 모바일 매장 PC 화면. 콘솔 오류 0건. 결함 1건 수정(절차 결과가 원문 JSON 으로 보임 → 파일 목록·표로).

| 수용 기준 | 시험 | 결과 |
| --- | --- | --- |
| 두 매장 교차 접근 차단 | 다른 매장 ID 헤더로 목록·주문·구성원 조회, 자기 범위로 남의 주문 ID 조회, 남의 미검수 상품 검색·취급 등록 | 통과 |
| 두 협동조합 교차 차단 | 조합2 운영자가 조합1 범위로 결정 시도, 조합 운영자의 매장 자료 조회 | 통과 |
| 한 매장 복수 협동조합 = 하나의 업무공간 | 두 조합 참여 후 소속 사업체 1개 유지 | 통과 |
| 직원 승인 전 차단·해제 즉시 반영 | 수락 후 차단 → 승인 후 허용 → 해제 후 즉시 차단 | 통과 |
| 경영자 전용 결정 보호 | 관리자의 관리자 초대·경영자 해제 시도 차단 | 통과 |
| 사업 참여 승인·정지 | 승인 전 차단, 일반 사용자 승인 시도 차단, 정지 시 차단·관계 유지 | 통과 |
| 멱등성 | 같은 requestId 재전송 → 같은 초안, 내용 다르면 409, 동시 5회 요청 → 1건 | 통과 |
| 입력 검증 | 취급하지 않는 상품, 중복 상품 줄, 수량 0, 사업체 헤더 누락·형식 오류 | 통과 |
| 공통 상품 DB | 검수 바코드 중복 시 기존 상품 안내, 검수 전 비공개, 검색어 `%`·`_` 글자 처리 | 통과 |
| 발주 (04-1) | 직원 보내기 403, 재고 초과 409, 판매 중지 상품 차단, 동시 접수 1건만, 접수 전 취소·접수 후 매장 취소 409, 공급자 취소 재고 복원, 다른 공급자·매장 404, 알림 대상(직원은 전체 알림만), CSV 수식 방지 | 통과 |
| 협동조합 공지·문의·경영자 넘기기 (04-2) | 미승인 매장 공지 안 보임·확인 404, 직원 확인 403, 다른 조합 404, 마지막 경영자 탈퇴 요청 409, 남의 사업체 문의 403, 처리 완료 후 답변 409, 이메일 불일치 400, 다른 사업체 구성원 404, 넘긴 뒤 이전 경영자 경영자 작업 403 | 통과 |
| 매장 채널 (04-3) | 다른 매장 상품 안내 404, 직원 저장 403, 허용 외 영상 주소 400, 안내는 일반 글(태그 이스케이프), 꺼진 화면 호출 410, 연타 1건, 대기 상한, 다른 매장 처리 404 | 통과 |
| 감사로그 | 사업체 범위·행위자 기록 | 통과 |
| PR #6 검토 반영 | 위 ‘AI 연결 해제’·‘리디렉션 주소 보호’·‘폼 본문 범위’ | 통과 |
| PR #5 검토 반영 | 반려 상품 주문 거부(`PRODUCT_REJECTED`), 같은 바코드 동시 검수 → 409 `PRODUCT_EXISTS`(DB 유일 제약 위반을 409로 변환), 재초대 시 이전 링크 무효·승인 대기자 재초대 거부, 구성원 해제 시 남은 초대 무효 | 통과 |
| 실제 PostgreSQL 트랜잭션·마이그레이션 | 빈 DB에 전체 마이그레이션 적용 후 시험 | 통과 |
| 구독/계약 종료 분리 | 결제 3회 실패로 이용기간 종료돼도 사업체·구성원 관계 유지 | 통과 |
| 결제 권한 | 경영자만 카드 등록·해지, customerKey 는 경영자에게만, 남의 customerKey 로 등록 거부 | 통과 |
| 결제 중복 방지 | (구독, 기간 시작) 유일 → 갱신 재실행해도 1회 청구. 실패 재시도는 새 주문번호, 응답 없음은 같은 멱등키 | 통과 |
| 웹훅 | 본문을 믿지 않고 토스 결제 조회 결과로만 상태 변경 | 통과 |
| 지원사업 기간 | 카드 없이 이용기간 개시, 청구 0원 기록, 날짜 역전 거부 | 통과 |
| 환불 | 전체·부분·일할 취소(토스 취소 API), 멱등키, 상점관리자 취소 웹훅 반영 | 완료(가짜 토스로 시험). 실제 테스트 키 확인은 4-2 |
| AI 연결 인증 | 토큰 없음 401 + 리소스 메타데이터 안내, 위조 토큰·다른 대상 토큰 거부, 동적 등록 → 로그인·동의(PKCE) → 토큰 | 통과 |
| AI 호출 권한 | 다른 매장 orgId 차단, 읽기 전용 연결의 쓰기 도구 거부(`SCOPE_REQUIRED` + 다음 조치), 사업체 정지가 발급된 토큰에도 즉시 반영 | 통과 |
| AI 연결 해제 | 해제한 AI의 이미 발급된 토큰도 즉시 401, 같은 사용자의 다른 AI 연결·다른 사용자 연결은 계속 사용 | 통과 |
| 리디렉션 주소 보호 | 등록되지 않은 주소로 코드 미전송, 동의 요청 값 변조 거부, 비암호화(http) 외부 주소 등록 거부. 동의 화면에 전달 도메인 표시·미확인 도메인 경고 | 통과 |
| 폼 본문 범위 | 폼 형식은 `/api/auth/*`에서만 받고 업무 API는 415 | 통과 |
| 바코드 규칙 | UPC-12·GTIN-14·GS1 `(01)` 접두어 정규화, 체크숫자 오류 거부, 잘못된 바코드의 상품명 우회 없음 | 통과 |
| 엑셀 대조 | 바코드 1건만 미리 선택, 상품명 후보는 선택 안 함, 다른 매장 미검수 상품 비노출, 이미 취급 표시, 일괄 등록 created/already/failed | 통과 |
| 등록 요청 중복 방지 | 검수 상품과 같은 바코드 → 기존 상품, 같은 요청 재전송 → 새로 만들지 않음 | 통과 |
| AI 자료 검증·검수 | 근거 목록 밖 주소·http 주소·형식 오류 거부, 같은 자료 중복 제출 방지, 직원 제출 불가, 운영자만 검토, 바코드 다른 상품 반영 거부, 미검수 상품 반영 거부, 두 번 검토 불가, 반려 사유 표시 | 통과 |
| 공급자 일괄 등록 | 파일 내 중복·잘못된 값 건너뜀, 바코드로 검수 상품 연결, 공급자 코드로 수정, 다른 코드로 같은 상품 거부, requestId 재전송 → 저장된 결과 / 다른 내용 409, 동시 3회 등록 → 상품 1개, 매장·직원 등록 불가, 남의 공급 상품 수정 불가, 빈 재고 허용·빈 공급가 안내 | 통과 |
| 거래장 검사 | 소수 포함 줄 금액 정확 검산, 줄·합계 불일치, 금액 모르는 줄이 있으면 합계 비교 안 함, 필수 값·불확실 표시·조정 사유·수량 0 차단, 없는 경로·겹치는 줄 id·정의 밖 필드 거부 | 통과 |
| 거래장 판·확정 | 고칠 때 expectedVersion 필수, 옛 판·다른 revision 으로 확정 거부, 사진 추가도 판 변경, 사진 없으면 확인 필요, 확정 후 수정·사진·삭제 불가, 확정 시 품명·바코드만 미검수 상품으로 연결 | 통과 |
| 거래장 중복 | 같은 사진 → 판단 전 확정 거부(후보·근거 제시), 사유 5자 미만 거부, 같은 거래 → duplicate 로 남고 상품 요청 없음, 같은 문서번호 → 새 거래로 확정 가능, 다른 매장 기록과는 비교 안 함 | 통과 |
| 거래장 멱등성·동시성·권한 | requestId 재전송 → 같은 기록 / 다른 내용 409, 같은 판 동시 수정 3건 → 1건만 성공, 직원·공급자 접근 불가, 다른 매장 기록·사진 404, 사진 아닌 파일(SVG)·2MB 초과 거부 | 통과 |
| 거래장 통계 | 확정 기록만, 반품 차감, 거래처·월별 합계 | 통과 |
| 거래장 AI 범위 | 일반 연결(retail:*)로는 거래장 도구 거부, ledger 범위 연결은 초안 작성·조회만(확정 도구 없음), 다른 매장 거부 | 통과 |
| 콘텐츠 정제 | 스크립트·이벤트 속성·iframe·외부 이미지·다른 사업체 이미지·`position` style 제거, 내 이미지·https 링크(rel=noopener noreferrer nofollow)는 유지, 지운 항목 보고. 이미지 아닌 파일(SVG)·2MB 초과 거부, 본문에서 쓰는 이미지 삭제 거부 | 통과 |
| 원본·사본 분리 | 공급자 초안은 매장에 안 보임, ready 원본만 공유. 가져오기 requestId 멱등. 원본 수정·이미지 삭제 후에도 사본 본문·이미지 그대로, 사본 수정이 원본에 영향 없음, '원본이 바뀜' 표시. 공급자는 공개 채널 메뉴 접근 불가 | 통과 |
| 채널별 공개 | 초안 → 410, 홈페이지에 올려도 ready 전·홈페이지 꺼짐이면 비공개, 홈페이지 끄면 그 경로로만 공개된 콘텐츠도 410. QR 스캔 수 집계·끄면 410·대상 변경 후 같은 주소·꺼진 동안 미집계, 외부 링크 302. 화면 꺼짐 410·보관 콘텐츠 제외·자동 넘김 주소. 다른 매장 콘텐츠·공급자 원본은 QR·화면에 못 넣음. 홈페이지 주소 중복 409. 정지된 매장 QR·콘텐츠 410 | 통과 |
| 상품 QR·POP | 취급상품 아니면 QR 거부, 판매가 표시, 연결 콘텐츠는 ready 일 때만, 없으면 안내 문구. POP 에 판매가·QR(SVG) 포함, 같은 격리 헤더 | 통과 |
| 콘텐츠 판·권한 | 같은 requestId → 같은 자료 / 다른 내용 409, 낡은 판 409(현재 판 제시), 사용 중 삭제 거부. 직원은 보기만, 다른 매장 404(헤더 위조 403), 다른 매장 미리보기 403, 로그인 없이 401 | 통과 |
| 콘텐츠 AI 범위 | 일반 연결로는 콘텐츠 도구 거부, content 범위로 비공개 초안 저장·정제 결과 보고, 사람이 사용(ready)으로 바꾼 뒤 AI 수정 거부, 다른 매장 거부, `mcp:{클라이언트}` 경로 기록 | 통과 |
| 판매 매장 모집 | 공급 상품 아니면 거부, 같은 상품 모집 중복 409. 직원은 보기만(신청 403), 같은 신청 중복 409, 다른 공급자 처리 404. 승인 → 취급상품·권장가, 처리된 신청 재처리 409, 승인 후 매장 취소 불가·공급자 종료(사유), 종료 뒤 재신청·대기 취소, 마감 후 신청 거부 | 통과 |
| 유통참여형 펀딩 | 초안·검토 중 매장에 안 보임·참여 404, 검토 요청 후 수정 거부, 공급자는 운영자 검토 불가(403), 돌려보내기 → 수정(판 검증) → 열기. 관리자 보기만(참여 403), 동의 없으면 400, 최소 참여금, 중복 참여 409, **동시 참여 2건에 정원 1자리 → 하나만 성공**. 입금 기록 멱등·같은 requestId 다른 내용 409·환불이 입금 초과 거부·다른 펀딩 참여자 404, 입금 후 매장 취소 거부, 다른 공급자 상세 404, 미달 기록 → 종료·운영자 안내 노출 | 통과 |
| 크리에이터 캠페인 | 초안 비공개, 모집 시작 후 수정 거부, 프로필 없으면 지원 거부, http 채널 거부, 자기 사업체 캠페인 지원 거부, 중복 지원 409. 공급자 목록에 계정 이메일 없음, 다른 공급자 404. 선정 전 대화 거부, 인원 초과 409, 선정 후 철회 거부·남의 참여 404, `javascript:` 납품 거부, 수정 요청 → 재납품 → 채택, 채택 전·권리 확인 없는 가져오기 거부, 가져오기 멱등·재가져오기 409, 콘텐츠는 공급자 원본 **초안**·상품 연결. 기간 연장 1회, 운영자 숨김 → 목록 제외·지원 404, 숨긴 프로필 지원 거부, 운영자 아닌 사용자 숨김 403 | 통과 |
| AI 멱등성·감사 | 같은 requestId 재전송 → 같은 초안, 내용 다르면 거부. 감사로그에 `mcp:{클라이언트}` 경로 기록 | 통과 |

**브라우저 확인** (Playwright, 로컬 API·화면): 가입 → 매장 신청 → 운영자 승인 → 상품 등록 요청 → 취급 추가(판매가) → 주문 초안 → 직원 초대 링크 → 직원 가입·수락 → 승인 대기 화면 → 경영자 최종 승인 → 직원 화면(취급상품·주문 초안·협동조합만 표시). 콘솔 오류 0건, 모바일 폭(390px) 확인. 이 과정에서 찾은 화면 결함 2건(사업체 상태 변화가 목록에 늦게 반영, 초대 수락 직후 승인 대기 화면 미표시)은 수정했다.

**브라우저 확인 (업무 01 마무리)**: 로그인 상태 AI 연결 → 동의 → 허용 → 토큰 → `workspace` 호출 / 로그아웃 상태 연결 → 로그인 화면 → 동의 → 토큰 / 거부 → `access_denied` / ‘AI 연결’ 메뉴에서 연결 해제 / 운영자 가격 등록 → 매장 구독 화면 반영 / 결제 미설정 안내. 콘솔 오류 0건, 동의 화면 모바일 폭 확인. 운영자 입력 폼 배치 결함 1건 수정.

**브라우저 확인 (업무 02 — 1차)**: 머리줄이 3번째 줄인 .xlsx 대조(바코드 일치·상품명 후보·잘못된 바코드·없는 상품) → 상품명 후보 직접 선택 → 일괄 취급 → 등록 요청 → 조사 요청문 내려받기(판매가 미포함 확인) → 설명·코드 울타리가 섞인 AI 답변 붙여 넣기(근거 누락 1건 화면에서 걸러냄) → 운영자 검토·승인 → 취급상품 ‘AI 자료’ 표시 / 공급자 EUC-KR CSV 열 자동 지정 → 확인 → 등록 → 공급 상품 목록. 콘솔 오류 0건, 모바일 폭(390px) 확인. 결함 3건 수정: 좁은 화면에서 본문이 넓어지는 배치, 빈 재고 칸 오류, 오류 메시지에 내부 필드명 노출.

**브라우저 확인 (업무 02 — 2차)**: 빈 거래장 → 설명·코드 울타리가 섞인 AI 답변 붙여 넣기 → 초안(불확실한 수량 강조, 확정 버튼 막힘) → 수량 입력·저장(판 2) → 사진 붙이기·미리보기 → 확정(상품 연결 표시) → 같은 사진의 새 초안 → 중복 판단 상자(같은 사진·문서번호·내용) → 같은 거래로 판단 → 목록·이번 달 합계(중복 제외 34,000원). 콘솔 오류 0건, 모바일 폭(390px) 확인. 배치 결함 2건 수정.

**브라우저 확인 (업무 02 — 4차)**: 공급자 판매 매장 모집 작성 → 매장 경영자 신청(남길 말) → 공급자 승인 → 매장 취급상품에 권장가로 들어감 / 공급자 펀딩 작성 → 검토 요청 → 운영자 열기 → 매장 참여 의사(동의 전 등록 버튼 막힘) → 운영자 입금 기록 / 공급자 캠페인 작성 → 모집 시작 → 다른 사용자가 크리에이터 프로필(모바일 폭 390px) → 지원 → 공급자 선정·대화 → 크리에이터 링크 제출 → 채택 → 권리 확인 → 콘텐츠 초안으로 가져오기. 콘솔 오류 0건.

**브라우저 확인 (업무 02 — 3차)**: 공급자 원본에 스크립트·이벤트·외부 이미지가 섞인 HTML 저장 → 지운 항목 안내 → 매장에 공유 → 매장에서 미리보기·가져오기(사본, 원본 판 표시) → 제목 수정·이미지 올려 본문에 넣기·상품 연결 → 사용하기 → 미리보기 / QR 2개(콘텐츠·취급상품) → 공개 페이지·스캔 수 / TV 화면(5초 자동 넘김) / 홈페이지 주소·공개 → 모바일 공개 페이지 → 홈페이지 끄기(410) / POP(A5, 판매가·QR). **격리 실측**: 미리보기·공개 페이지 출처 `null`, `document.cookie` 읽기 SecurityError, `/api/me` 호출 CSP 차단, 이미지는 정상 표시. 모바일 폭(390px) 확인. 결함 2건 수정: 격리 문서에서 이미지가 막힘(이미지 응답 CORP), 체크박스 배치.

**PG 신청 준비 (2026-12-08)**: `test/pg-readiness.test.ts` 4개 — 로그인 없이 현재·예정 이용료, 해지·환불 정책 공개되지만 가입 동의·다시 동의 목록에서 빠짐·동의 기록 거부(409), 정기결제 동의 없는 카드 등록 400·동의 시 첫 결제, 운영자 점검표 403·빠진 항목 표시·모두 채우면 준비됨. 브라우저: 이용요금·고객센터·해지·환불 정책·하단 사업자 정보·사업자정보확인 링크, 구독 화면 동의 전 카드 등록 버튼 잠김·동의 후 풀림, 운영자 점검표 ‘준비됨’, 페이지 오류 없음. 전체 API 시험 135개 통과.

**약관·계약 해지·자동결제 안내 (2026-12-08)**: `test/legal.test.ts` 10개 — 운영자만 관리(403), 초안 수정·삭제·비공개, 과거 시행일 최초 제정 거부, 게시 원문 수정·삭제 409 + DB 직접 수정·삭제도 트리거가 거부, 처음 가입 동의·IP 기록, 개정 사유 없음·최초 제정으로 개정·일반 6일·중대 29일 공지 거부(메시지에 가능한 날짜), 일반 개정 게시 → 회원 통지·앞 판 적용 종료일·시행 예정 판 중복 게시 거부·회원 차단 없음·안내 띠·공개 화면 지금 판+예정 판+이력·신구 비교·원문 내려받기, 거절 → 해지 안내 → 동의(쌓기, 수정은 트리거 거부)·운영자 집계, 시계 8일 뒤 새 판 시행·앞 판 적용 종료·통지받고 응답 없는 회원 ‘동의 간주’(회원별 조회), 시행 전 게시 취소 → 앞 판 다시 열림·재취소 거부·원문 보존, 매장 참여 약관 동의 없는 신청 409·동의 시 기록(사업 참여)·약관 없는 유형은 그대로 신청. `test/contract.test.ts` 6개 — 결제 화면 다음 자동결제 표시·7일 전 한 번만 안내·금액 표시, 이용 중 매장 있을 때 인상 10일 전 거부·31일 전 허용·매장 알림, 해지 신청(경영자만·안내 확인 필수·종료일=결제 기간 끝과 30일 중 늦은 날·파기일 +7·자동결제 멈춤·중복 409·철회), 매일 작업(10일 전 알림 없음·5일 전 알림 1번·종료일 당일 이용·다음 날 종료·구독 종료)·파기 예정일 전날 파기 안 함·당일 파일 삭제, 운영자 지정 해지(과거 날짜 거부·경영자 철회 불가·운영자 철회), 운영자 즉시 종료도 파기 예정일. `test/mail.test.ts` +1 — 알림 메일을 끈 회원에게도 약관 개정 통지 메일. 브라우저: 운영자 초안 작성·게시 → 회원 첫 동의 → 매장 신청 참여 약관 동의 → 운영자 개정(5일 뒤 시행 거부 메시지 → 7일로 고쳐 게시·비교) → 회원 화면 막히지 않고 안내 띠 → 바뀐 내용 비교(공개) → 거절·해지 안내 → 계약·해지 화면·해지 신청 → 약관 동의 내역 → 공개 이용약관·사업 참여 약관 → 운영자 회원 조회·해지 현황. 페이지 오류 없음. 전체 API 시험 150개 통과.

**메일 (2026-12-08)**: `test/mail.test.ts` 8개 — 가입 인증 메일 링크로 인증 완료, 없는 이메일 비밀번호 찾기도 같은 200·메일 없음, 재설정 후 기존 세션 401·새 비밀번호 로그인, 초대 메일 + 인증된 경영자에게 가입 대기 알림 메일, 알림 메일 끄면 대기열에 안 들어감, 발송 실패 재시도 → 5번째 `failed`, 운영자 발송 기록 주소 가림·다른 사용자 403, 메일 설정 없으면 기능 꺼짐. 브라우저(가짜 발송기): 가입 → 인증 링크 → 인증됨, 비밀번호 찾기 → 재설정 화면 → 새 비밀번호 로그인, 페이지 오류 없음. 전체 API 시험 131개 통과.

## 3. 구현 중 결정한 사항

| 사항 | 결정 | 이유 |
| --- | --- | --- |
| TypeScript | 7.0.2 (현재 latest 안정판) | ADR-0001 "안정 버전 고정". 전체 타입검사 통과 |
| 공유 패키지 | 빌드 없이 TypeScript 원본을 내보내고, API 배포 빌드만 esbuild로 번들 | 도구별 조건 설정이 필요 없어 구성이 단순함 (ADR-0002 2.2) |
| 린트 | 당분간 `tsc` 타입검사로 대체 (ADR-0002 2.3도 같게 고침) | 도구 수 최소화. 필요가 측정되면 추가 |
| 초대 전달 | 메일이 켜져 있으면 초대 메일 발송 + 링크 화면 표시 병행 (토큰은 한 번만 표시) | 메일이 늦거나 스팸함에 가도 경영자가 직접 전달할 수 있게 |
| 이메일 인증 | 가입 때 인증 메일 발송. 로그인 차단(`REQUIRE_EMAIL_VERIFICATION`)은 기본 끔 | 실제 발송 확인 뒤 켬. 알림 메일은 인증된 주소에만 보냄 |
| 메일 발송 | Gmail SMTP(Retail 전용 발신 계정), 업무 알림은 발송 대기열 | 발송 업체 없이 비용 0원. 약국과 계정·비밀값을 나누지 않음(대표자 결정). 하루 발송 한도(일반 계정 약 500통) — 늘어나면 발송 업체로 교체(`Mailer` 만 바꿈) |
| 운영자 권한 | `platform_admins` 테이블, `admin:grant` 스크립트로 부여 | 저장소에 운영자 계정·설정을 두지 않기 위함 |
| 매장 판매가 | `store_listings`에만 저장, 공통 상품 DB에 넣지 않음 | IR 3장: 매장 경영자료 자동 공용화 금지 |
| 구독 대상 | 매장만 구독. 공급자·협동조합은 구독 없음 | ARCH 4장 매장 단위 구독. 변경은 대표자 결정 |
| 구독 상태와 업무 접근 | 결제 실패·종료돼도 업무 접근은 막지 않음 | 대표자 결정 전까지 차단 정책을 두지 않음 (ADR-0001 2장) |
| 갱신 실행 | 자체 일 1회 작업(`billing:renew`) | 토스 자동결제는 예약 기능이 없고 승인 웹훅도 보내지 않음 |
| 빌링키 | AES-256-GCM 암호화 저장(`BILLING_ENCRYPTION_KEY`) | DB 유출 시에도 결제 불가하도록 |
| 외부 AI 토큰 | 리소스(`/mcp`) 지정 JWT, 1시간. 매 호출마다 해당 AI의 동의 유효 여부와 사업체 범위를 DB에서 재검증 | 토큰이 남아도 AI 연결 해제·구성원 해제·정지가 즉시 반영됨 |
| 외부 AI 클라이언트 등록 | 동적 등록 허용(인증 없음). 실제 권한은 사용자 동의로만 부여. 이름은 신뢰하지 않고 전달 도메인을 보여 줌 | Claude·ChatGPT 커넥터가 동적 등록을 요구함 |
| AI 쓰기 범위 | 취급상품 등록·주문 초안까지. 발주 확정·결제·구성원 관리는 AI 도구 없음 | 실제 거래 확정은 사람이 화면에서 |
| 엑셀 읽기 | 브라우저에서 `read-excel-file`(.xlsx)·`papaparse`(.csv). .xls 는 .xlsx 로 저장 안내 | `xlsx`(SheetJS) npm 판은 알려진 취약점이 있고 최신판은 npm 밖 배포. 원본은 서버로 보내지 않음 |
| 상품명 대조 | 대소문자·공백만 무시한 정확 일치, 유사도 판단 없음, 자동 연결 없음 | 약국 정책 계승. 잘못된 연결이 공통 DB를 오염시키지 않도록 |
| 상품 AI 자료 제출자 | 매장·공급자 경영자·관리자(화면·외부 AI), 반영은 운영자 승인 후 | 근거 없는 효능 표현의 공개 방지 |
| 공급가 | 공급자별 `supplier_offers`에 저장, 공통 상품 DB에 넣지 않음 | 거래 조건은 공급자 자료 |
| 거래장 사진 보관 | GCS 비공개 버킷(설정 시), 설정 전·기존 자료는 DB(첫 실제 배포 준비 때 병합·배포 세션과 함께 전환). **현재 사진**(확정 거래장의 증빙 포함)은 자동으로 지우지 않음. **바뀐 사진**(교체·삭제된 사진)은 30일 보관 후 `purge-closed` 가 DB·저장소에서 지움(감사 기록 남김). 한 장(page)당 교체는 **10번까지**, 넘으면 409 `PHOTO_REPLACE_LIMIT` 와 다음 할 일 안내. 사업체 해지 7일 뒤 전체 정리 | 대표자 결정(병합·배포 세션 경유, 2026-12-07). 원본 대조·분쟁 확인 기간과 저장량 무한 증가 방지의 균형 |
| 거래장 확정 경로 | 화면 전용(외부 AI 도구 없음), 경영자·관리자만, 직원은 볼 수 없음 | 매장 경영자료이며 사람이 사진과 대조해야 하는 기록 |
| 거래장 AI 범위 | `ledger:read`·`ledger:write` 를 일반 업무 범위와 분리 | 약국과 같게, 경영자료 접근은 따로 동의받음 |
| 세금 검산 | 하지 않음(품목 합계만 검산) | 품목 합계와 세금 포함 청구액 혼동 방지(약국과 같음) |
| 콘텐츠 본문 형식 | 정제된 HTML 조각 하나(블록 편집기 없음) | 외부 AI 가 HTML 을 잘 만들고, 정제·격리로 안전을 지킴. 편집기는 필요가 확인되면 추가 |
| 공개 페이지 위치 | API 서버가 `/pub/*` 로 직접 냄(서버 렌더링, 스크립트 없음). CSP sandbox 로 격리하고, 운영에서는 공개 출처 `pub.` 를 앱 출처와 분리(ADR-0003, `PUBLIC_ORIGIN`) | 공개 페이지가 앱 세션 쿠키·화면과 같은 출처를 쓰지 않게 |
| 콘텐츠 이미지 보관 | GCS 공개 버킷(설정 시), 사업체당 200MB, 키는 추측하기 어려운 UUID(내용이 바뀌지 않아 오래 캐시) | 공개 페이지 응답 부하를 API 에서 덜어냄. 버킷 생성은 승인 사항 |
| 공급자 원본 공유 범위 | ready 원본은 승인된 모든 매장에 보임(공급 관계 무관) | 약국과 같게 매장이 골라 가져감. 범위 제한은 공급 관계 기능과 함께 검토 |
| 콘텐츠 AI 범위 | `content:read`·`content:write` 를 일반 업무 범위와 분리, 초안만 | 약국과 같게 공개·QR 은 사람이 화면에서 |
| 건강·광고 표현 검사 | 자동 검사 없음. AI 작성 규칙에 금지 문구, 공개 전 사람이 확인 | 약국에도 자동 검사 없음. 필요 시 업무 03 에서 검토 |
| QR 스캔 수 | 하루 합계만, 방문자 정보(IP·기기) 미저장 | 개인정보 최소화 |
| 모집 승인 시 취급상품 | 검수 상품만 자동 추가, 판매가는 권장 소비자가 | 미검수 상품을 다른 매장에 퍼뜨리지 않음. 승인은 취급 허락일 뿐 주문이 아님 |
| 펀딩 입금 기록 | 운영자 화면에서만, 고치지 않고 덧붙임(정정은 환불 기록) | 약국과 같게 돈은 O4O 밖에서 오가고 운영자가 확인만 기록 |
| 크리에이터 연락 | 연락처 필드 없이 선정 후 대화로만 | 개인정보 최소화. 운영자 대화 열람 기능은 두지 않음(필요 시 분쟁 절차와 함께 검토) |
| 파일 저장 추상화 | `FileStore` 인터페이스 하나 + GCS 구현·시험용 메모리 구현만 | 지시: 저장소 추상화 계층을 여럿 만들지 않음 |
| PC 연결 방식 | 화면의 일회용 코드를 PC 에 입력(약국의 localhost 넘김 방식 대신) | 브라우저가 PC 의 로컬 포트에 접근하지 않아도 되고, 매장 PC 가 여러 대여도 사람이 고른 PC 만 연결됨 |
| PC 업무 범위 | 정해진 9종만(`system.info`·`files.list`·`excel.read`·`web.open`·`window.check/focus/input/elements/invoke`, 외부 AI 는 `system.info` 뺀 8종). 임의 명령·임의 클릭/키 조합·드래그·창 닫기·프로세스 종료 없음 | 위험 최소화(약국 화면 조작 경계와 같게). 필요 업무가 확인되면 종류를 추가 |
| 절차 확인 단위 | 위험 단계가 있는 절차는 실행 전체를 한 번 확인 | 단계마다 확인하면 실사용이 어렵고, 단계 목록 전체를 보여 주므로 사람이 무엇이 실행될지 안다. 실패하면 멈추고 자동으로 다시 하지 않음 |
| 내장 AI 형태 | 도구 호출 + 쓰기는 제안/사람 실행 | 약국은 내장 실행형 AI 를 걷어냈으나, 지시(업무 실행 요청)를 따르면서 실행은 사람이 누르게 해 같은 위험을 피함 |
| PC 읽기 업무 | `system.info`·`files.list`·`excel.read` 는 사람 확인 없이 바로 실행. 외부 AI 도 `pc:use` 동의를 받으면 **PC 에 등록한 폴더**의 파일 목록·엑셀 내용을 읽을 수 있음(의도한 동작) | 엑셀 정리를 AI 에 맡기는 것이 목적. 범위는 사용자가 PC 에서 직접 등록한 폴더로 한정, `pc:use` 는 별도 동의 범위, AI 연결 해제·구성원 해제 즉시 차단 |
| 내장 AI 대화 기록 | 저장하지 않음(사용량만) | 개인정보·경영자료 최소 보관 |
| 내장 AI 기본 모델 | `gemini-3.8-flash`(약국 설정값), 관리자 변경 가능 | 실제 가격·성능 확인 전 약국과 같게 |
| B2B 발주 대금 | O4O 밖(매장·공급자 직접). 발주에는 공급가만 고정 기록 | 대표자 확정(2026-12-07): O4O 는 돈을 받거나 정산하지 않음. 약국과 다름 |
| 발주 보내기 권한 | 직원은 초안까지, 보내기·취소·받음은 경영자·관리자 | 약국과 같게 직원은 담기, 결정은 경영자 |
| 공급자 재고 노출 | 매장에는 상태(재고 있음·적음·품절)만, 숫자는 공급자만 | 공급자 경영자료 보호 |
| 알림 전달 | 화면 알림센터 + 메일(카카오 없음). 매장 상담 요청은 메일 제외 | 업무 트랜잭션 안에서 기록해 처리와 어긋나지 않음. 상담 요청은 즉시성이 필요해 화면 알림만 |
| 회원 탈퇴 | 본인 탈퇴(‘탈퇴’ 입력) 또는 운영자 처리. 행을 지우지 않고 익명화, 연락처는 5년 분리 보관(1-5장) | 약관 동의·발주·감사 기록을 끊지 않기 위해. 마지막 경영자는 먼저 넘겨야 함 |
| 약관 개정 때 이용 | 막지 않음. 개별 통지 + 안내 띠, 시행일까지 거절 없으면 동의 간주, 거절하면 계약 해지 안내 | 대표자 지시(2026-12-08): 일괄 차단 금지. 표준약관의 공지·간주 동의 방식 |
| 사전 공지 기간 | 일반 7일·중대(불리한 변경) 30일, 서버가 게시 거부 | 약관규제법·전자상거래 표준약관 관행 |
| 계약 종료일 | 신청일 + 30일과 결제한 이용기간 끝 중 늦은 날, 파기 예정일 = 종료일 + 7일 | 자료 반환 기간 보장, 이미 낸 이용료 기간 보장. 약국 7일 파기 유예 계승 |
| 자동결제 사전 안내 | 결제 7일 전 1번, 인상은 30일 전 공지 강제. 법적 고지 메일은 수신 설정 무관 | 정기결제 고지 의무(전자상거래법·카드사 자동결제 기준) |
| 상품 안내 번역 | 매장 직접 또는 외부 AI(MCP), 내부 생성 없음 | 지시: 내부 제작 AI 를 만들지 않음 |
| 상품 영상 | 링크만(삽입 없음), 허용 사이트 https | 공개 페이지 CSP 가 외부 삽입을 막음(격리 유지) |
| 직원 호출 | 공개 화면 폼, 로그인·손님 정보 없음, 화면 키로만 | 매장 태블릿용. 장난 호출은 재호출 시간·대기 상한으로 막음 |
| RLS | 미적용. 매 요청 서버 검증(`requireOrg`)만 | ARCH 2.5 "보조 방어 검토". 2026-12-08 재검토: 모든 업무 함수가 `requireOrg`/`resolveOrgScope` 를 거치고, 자료 격리 시험(isolation·ai·mcp)이 다른 사업체 ID·자료 ID 접근을 막는지 확인함. 현재 규모에서는 유지. 전표·경영자료 등 위험 자료 추가 또는 직접 SQL 도구 도입 시 다시 검토 |
| 공급가·재고 일괄 수정 | 별도 화면 없음 | 공급자 엑셀 재업로드(같은 상품은 갱신) 또는 외부 AI `update_supplier_offers` 로 한꺼번에 고침 |

## 4. 구분: 구현·검증 상태

### 4-1. 구현하고 로컬에서 시험 통과
1~3장의 **완료** 항목 전체. 실제 PostgreSQL·HTTP·화면(Playwright)으로 확인. 외부 서비스는 가짜/메모리로 대체.

### 4-1-2. 실제 운영에서 확인됨 (대표자 화면 확인)
| 날짜 | 범위 | 확인 내용 |
| --- | --- | --- |
| 2026-12-10 | PR #41 로그인 인증 오류 수정 | 대표 주소와 store. 가 같은 계정을 읽음, My Home 에서 TEST 매장 정상 진입, 경영자 권한 정상 표시 |
| 2026-12-10 | PR #40 내 매장 업무환경(PR-B) 화면 구조 | 내 매장 업무 영역 6개(매장 홈·상품·거래·매장 콘텐츠·매장 운영·활용·사업 협력·AI·업무 자동화) 정상 표시, 각 영역을 누르면 해당 화면 정상 표시. PR-A 상단 바·대표 홈·My Home 진입 포함 |
| 2026-12-10 | PR #42 공식 로고·파비콘 | 운영 화면 로고·브라우저 탭 아이콘 확인(개발 세션의 8개 운영 도메인 외부 확인 포함), Google·카카오 콘솔 브랜드 이미지 확인 완료 |
| 2026-12-10 | 약관 4종 게시(대표자) | 이용약관·개인정보처리방침·해지·환불 정책·사업 참여 약관 제1판을 운영자 화면에서 최초 제정·시행일 2026-12-10 으로 게시, 공개 화면 `/terms`·`/privacy`·`/refund` 본문 표시 확인. 사업 참여 약관은 대상 '전체'로 등록되어 `/participation` 에 표시되지 않음(문제는 4-2) |

**업무환경 재정비(WO-O4O-RETAIL-WORKSPACE-ARCHITECTURE-V2) 화면 구조 개편은 완료 처리한다(대표자 결정 2026-12-10).** 추가 화면 개편은 중단하고 상용화 준비 작업으로 전환한다. 구독 만료 상태와 아직 검증하지 않은 개별 업무 기능은 4-2 에 운영 검증 항목으로 남긴다.

### 4-2. 구현했으나 실제 운영에서 검증하지 않음
| 항목 | 남은 확인 | 필요한 외부 준비 |
| --- | --- | --- |
| ChatGPT 공통 17개 전환 (2026-12-19 준비) | **대체됨: 아래 '외부 AI 공통 20개 전환' 줄이 이 전환을 대신한다(17개 전환은 하지 않음).** 준비분 배포 완료(#184, 8f8fd42): 두 서비스 `chatgptTools` 55, `/mcp` 토큰 없이 401, PlayMCP 경로·retailtok 17개, `.well-known` 그대로, `MCP_TOOLSET` 미설정. 사람 확인: 공급자 계정 처음 시작하기 첫 업무에 'ChatGPT 에게' 안내가 그대로 보이는지(PC·휴대폰). **실제 전환은 미전환(대표자 승인 대기)**. 승인·심사 담당 확인 뒤 전환 PR 배포 → `/api/public/ai-connect` 의 `chatgptTools` 17개, 공급자 계정 첫 업무가 웹 업무로, My Home 'AI 연결' 예시에 고객 문의·매장 찾기, `o4o-retail.co.kr/mcp` tools/list 17개·심사 계정 사례 5개, 일반 연결(Claude 등)은 62개 그대로 | OpenAI 심사 취소·변경·재신청 절차 확인(심사 담당), 17개 시연 영상 필요 여부 |
| 외부 AI 공통 20개 전환 (2026-12-19 준비, 17개 안 대체) | **미전환(대표자 승인 대기)**. 승인 뒤 o4o-retail·retailtok 두 서비스에 `MCP_TOOLSET=unified` → `/api/public/ai-connect` 의 `chatgptTools` 20개, `o4o-retail.co.kr/mcp`·`/mcp/play`·`retailtok.co.kr/mcp` tools/list 20개로 같음, ChatGPT·Claude 에서 PC 상태 보기·엑셀 읽기 요청(위험 업무는 화면 확인 대기, 결과는 최대 100행·가림), 동의 화면 ‘매장 PC 사용’ 체크 안 하면 PC 도구 막힘, 매장 첫 업무 'PC 연결'이 ChatGPT 예시로 보임. 실제 Windows PC 시험은 통합 운영 시험 때 | ChatGPT 재신청 방식(심사 담당, 설명은 SWITCH 3-1 표), 방침 제2판 최종안 게시(대표자), ChatGPT `mcp.json`·카카오 콘솔 `pc:use`, PlayMCP 변경 심사(현 심사 결과 뒤) |
| 잘린 판매 자료 저장 방지 (2026-12-20, #37) | 자동 시험만. 실제 POS 내보내기 파일(줄 수·크기)로 PC 읽기 → 잘림 안내 → 전체 다시 읽기 → 저장 | 실제 매장 PC·POS 파일 |
| PC 업무 하루 만료·큰 결과 실패 기록·재연결 지정·연결 프로그램 0.6.1 결과 재전송 (2026-12-20) | 자동 시험만. 실제 PC 에서 재설치 뒤 새 PC 지정, 큰 파일 읽기 시 `PC_RESULT_TOO_LARGE` 안내, 0.6.0→0.6.1 자동 업데이트 | pc-agent-release 0.6.1(대표자 승인) |
| AI 연결 동의 ‘매장 PC 사용(선택)’·일반 채널 PC 결과 줄이기 (#188, 2026-12-19 배포 9a3cb30) | **배포됨, 로그인 화면 미확인**. 배포 확인(병합·배포 세션): PlayMCP 심사본(`/mcp/play`·retailtok `/mcp`) tools/list·initialize 배포 전과 바이트 동일, `chatgptTools` 55(양쪽), `/mcp` 무토큰 401, `.well-known` 그대로. 남은 확인: 로그인 뒤 Claude 등 일반 연결 요청 → 동의 화면에 ‘매장 PC 사용(선택)’ 칸(기본 꺼짐) → 체크 안 하고 허용하면 PC 도구 `SCOPE_REQUIRED`, 다른 업무 정상 → 다시 연결해 체크하면 PC 도구 사용. 실제 PC 결과(파일 20개·엑셀 100행·가림)는 통합 운영 시험 때 | 없음 |
| 공동 매장 찾기 (2026-12-19) | **배포 뒤 API 확인 완료**(두 서비스 `/stores`·`/find` 200, `peerFailed:false`, `/find` 200). 남은 것: 상대 매장 ‘문의하기’가 그 서비스 로그인(o4o-retail 은 Google·이메일, retailtok 은 카카오·Google)·첫 동의 뒤 원래 매장 문의 화면으로 복귀하는지 실제 사람 시험, 휴대폰 화면. **My Home 메뉴(#178, 배포 6058335)**: 로그인 뒤 PC 옆 메뉴와 휴대폰 '전체 메뉴'에 '매장 찾기'가 보이고 `/find` 로 가는지(두 서비스) | o4o-retail 회원 카카오 로그인(별도 작업) |
| 두 서비스 메인 복귀 (2026-12-17) | 약국 공통 헤더처럼 메인과 My Home을 구분. 대표 소개 화면에서는 중복 버튼 숨김. SaaS는 대표 주소 /, retailtok은 /about. 공개 안내·업무·로그인·약관·관리 화면에서 PC/휴대폰 복귀 및 로그인 유지 확인. 인증·권한·도구 변경 없음 | 양쪽 배포 후 확인 |
| AI 검색 최적화 (2026-12-16) | 네이버 서치어드바이저·Google Search Console·Bing Webmaster 에 공개 주소(pub.o4o-retail.co.kr·retailtok.co.kr)·사이트맵 등록과 색인 상태, IndexNow 수신(Bing Webmaster 보고), 공개 호스트에서 /robots.txt·/llms.txt·/<키>.txt·/brand 아이콘 응답, retailtok 공개 홈페이지 탭 아이콘, 휴대폰에서 '이 매장에 문의하기' → 로그인 → 문의 작성 → 매장 알림 → 답변 메일, ChatGPT·네이버 검색에서 매장 노출(수 주 관찰). 코드 시험 통과를 검색 노출 성공으로 보지 않는다. 2026-12-16 확인: retailtok 시범 매장 홈페이지(/pub/h/o4o-demo)의 상품별 문의 링크(`/my/messages?store=&product=`)·사이트맵 등재 | 검색엔진 소유 확인(DNS TXT 또는 파일, 가비아·병합·배포) |
| 상품 런칭 명칭 개정 약관 (2026-12-16) | 두 서비스에서 `policy-rename-launch` 미리보기·게시 결과, 회원 '내 계정'의 개정 안내·시행일, 개정 안내 메일(SMTP 있는 서비스), 시행일 뒤 게시본에 '펀딩' 없음, 화면 전체에서 '펀딩' 없음, launch.o4o-retail.co.kr 접속·옛 funding. 주소가 같은 경로로 launch. 에 이동(funding DNS·인증서 필요)(실제 운영 자료에 들어 있는 사업체 글은 사용자 글이라 그대로) | 운영자 이메일로 명령 실행(병합·배포)<br>**게시·확인(2026-12-17, 개발 2)**: `--apply` 로 o4o-retail 이용약관 v2·개인정보처리방침 v3·사업 참여 약관 v2, retailtok 이용약관 v2·개인정보처리방침 v2 게시. 시행 2026-12-24(현행 v1 은 12-23 까지), 다시 동의 없음, 개정 알림 o4o-retail 11명·retailtok 5명, 저장 알림·대기 메일 변경 0건. 공개 API 로 새 판 본문 '펀딩' 0건 확인(변경 사유 문장에만 옛 이름). 남은 확인: 시행일 뒤 현행 본문, 회원 '내 계정' 개정 안내 화면, o4o-retail 개인정보처리방침 v2(게시 전 초안)에 옛 이름이 있으면 게시 전 고칠 것<br>**서비스 전 정리(2026-12-17, 대표자 지시, #140 `policy-reset-v1 --apply`)**: 위 개정판을 포함해 모든 판을 지우고 최신 글로 새 제1판(오늘 시행, 최초 제정)만 남겼다. o4o-retail 이용약관·개인정보처리방침(제2판 초안 본문)·사업 참여 약관, retailtok 이용약관·개인정보처리방침. 운영 공개 API 확인: 판 하나씩·v1·2026-12-17·'펀딩' 0·채우지 않은 자리 0. 옛 동의 기록도 지워져 기존 회원(시험·심사 계정)은 다음 화면 로그인 때 동의 화면을 한 번 거친다(MCP 도구 호출은 막지 않음). 남은 확인: 관리자 약관 화면에서 판 하나씩 보이는지<br>**retailtok 개인정보처리방침 빈칸(2026-12-18, #152)**: 개발이 채워 `policy-reset-v1 --retailtok-privacy --apply` 로 새 제1판 게시(시행 2026-12-18), 운영 게시본이 저장소 원문과 같음·'[게시 전' 0 확인 |
| retailtok 전체 서비스 공간·로고 (R11·브랜드 v4, 2026-12-16) | retailtok.co.kr 실제 브라우저에서 서비스 전환·My Home·커뮤니티·펀딩·캠페인 이동, 알림 메일 링크 → 로그인 → 그 업무, 업무 공간별 탭 아이콘·제목, admin. 탭 아이콘, 홈 화면 추가 아이콘·카카오톡 공유 미리보기 | 없음(확정 디자인 받음). 선명한 512 아이콘에는 1024px 원본 |
| PC 연결 프로그램 자동 업데이트 (1-21, 2026-12-14) | [실제 PC 시험 안내서](../operations/PC-AGENT-REAL-PC-TEST-GUIDE-V1.md) ①~⑦: Node 없는 PC 에 install.cmd 설치·한글 안내·숨김 실행·재부팅 뒤 자동 시작, 새 판 자동 전환(업무·확인 대기 중 미룸), 시작 못 하는 판 → 이전 판 복귀·실패 표시, `o4o-agent.cmd` 폴더 등록, 첫 `pc-agent-release` 실행(승인·서명·버킷·서비스 갱신), deploy 의 latest.json 유지 | 대표자 서명 키·GitHub 환경 `pc-agent-release`, 공개키 PR, 시험 Windows PC, 배포 서비스 계정 버킷 쓰기·WIF 조건 |
| 최초 이용 환경 설정·PC 자동화 (1-20, 2026-12-14) | **실제 Windows PC**: 등록하지 않은 프로그램 찾기, 최소화된 프로그램 찾기·앞으로, POS 아닌 프로그램(메모장 등)·엑셀에서 요소 보기·입력, 없는 프로그램 → 실행 중 목록, 같은 프로그램 여러 창 고르기, 작업 중 창 닫기·다른 창 앞으로, 저장 절차(0042 로 바뀐 절차 포함), 폴더 파일·엑셀 읽기, 관리자 권한으로 실행한 프로그램(이름이 프로세스 이름으로 나옴)·UWP 앱. 0.3 판 PC 의 창 업무가 업데이트 안내로 막히고 자동 업데이트 뒤 풀리는지. **처음 이용**: 경영자·공급자·직원·일반 회원 첫 로그인에서 필요한 항목만 보이는지, 연결한 항목이 사라지는지, 각 연결 화면 이동, PC·휴대폰. **카카오톡**: 회원 연결 → 새 알림 건수 수신 → 해제, 카카오 로그인 회원과 구분 | 시험 Windows PC, 연결 프로그램 0.4.0 배포(병합·배포 세션), Retail PlayMCP 설정(`PLAYMCP_KAKAO_CLIENT_ID`·`BILLING_ENCRYPTION_KEY`) |
| 이메일 인증 필수·직역 시험 계정 (2026-12-14) | 운영 메일로 가입 → 인증 메일 도착 → 링크 → 첫 동의 → 회원 화면, 인증 전 로그인 시 메일 재발송, ChatGPT 연결 중 이메일 가입 뒤 동의 화면 복귀, 7일 지난 인증 전 신청 정리(`retention.counts.unverifiedSignups`), `review-env roles` 실행 뒤 네 계정 로그인·경영자/직원 권한 차이(직원은 발주 보내기·구독 화면 불가)·공급자 받은 발주·일반 회원 사업체 없음, 시험 계정 메일 기록 `skipped` | 병합·배포 세션(`ROLE_TEST_EMAILS` 변수·`retail-role-test-password` 비밀), 대표자(비밀번호 값) |
| ChatGPT 심사 전 보완 R1 (2026-12-12) | 실제 ChatGPT 연결에서 PC 도구가 목록에 없고 Claude 연결에는 있음, 실제 ChatGPT 갱신 토큰 재사용·동시 갱신, 심사자 OAuth 로그인 화면(이메일 칸·영어), 주류 등 제한 상품이 ChatGPT 결과에서 빠짐, 정기 작업 `pc-leases` 기록, **운영 `products:policy-scan` 결과**(기존 제외 품목 수·대표자 보고) | 병합·배포 세션(배포·스캔), 대표자(실제 연결 시험) |
| ChatGPT 심사 전 보완 R2 (2026-12-12) | 운영 심사 환경에서 `review-env` `reset-preview`·`reset`(백업 뒤) 실행, 되돌린 뒤 `--check`·격리 점검 0건, 실제 ChatGPT 에서 `add_listings`·쪽 넘김(201번째 취급상품)·발주 초안 동시성 안내, ChatGPT 가 `onboardingSkill` 을 설치 직후 실행하는지, 휴대폰에서 연결 중 가입 → 동의 화면 복귀 | 병합·배포 세션(reset 실행), 대표자(실제 연결 시험) |
| 관리자·운영자 A3·A4 (2026-12-12) | 실제 운영자가 확인 중·보류·보완 요청을 쓰는 흐름이 편한지, 보완 요청 알림이 신청 매장에 분명한지, 휴대폰에서 상세 서랍·일괄 처리, 운영 DB 의 감사 기록 조회 속도(색인 0036), 시스템 상태의 설정 표시가 실제 배포 설정과 맞는지, 최종 삭제 미리 보기 숫자가 운영 자료에서 맞는지(실행은 협의 후) | 병합·배포 세션·운영자 |
| 관리자·운영자 2단계(A1·A2, 2026-12-12) | 운영에서 기존 전체 관리자 로그인 유지, 실제 운영자 초대 메일 도착·Google 연결 후 수락, 운영자 화면에서 담당 업무만 보임, 쓰는 중 2시간 이상 재로그인 없음(유휴 12시간·절대 24시간), 담당 업무별 알림 메일·카카오톡 | 운영 배포(마이그레이션 0035), 메일 발송 |
| 약관 재작성에 따른 시스템 보완 | 가입 동의 분리·만 14세 확인, 사업 참여 약관 동의, 결제 실패·계약 해지 시 자동결제 중단, 개정 통지 메일 분기, 운영자 정지·해지 사유·통지·자료 반환 30일, 자동 삭제 켜기와 정리 공백 | 대표자 승인 → 개발(KOREAN-STANDARD-TERMS-COMPLIANCE 6장 가) |
| 가입 동의 분리·만 14세 확인·이용료 인상 동의 (2026-12-10 구현) | 운영 가입 화면에서 세 항목 표시·만 14세 확인 없이 가입 막힘, 소셜 가입·기존 회원의 첫 동의 화면(나이 확인 1회), 운영 가격 인상 때 결제일 전 30일 안 동의 요청 메일·화면·무응답 종료, 지원사업 종료 후 유료 전환 동의 | 운영 배포(마이그레이션 0031), 토스 키·월 이용료(인상 동의는 가격 변경 때만 동작) |
| 구독·결제 상용 운영 | 운영 월 이용료 등록, 토스 실제 결제창·첫 결제·웹훅·환불, 구독 만료 제한(토스 키를 넣으면 자동으로 켜짐), 갱신 결제 작업 Scheduler 등록 | 대표자(가격·가맹), 병합·배포 세션([COMMERCIAL-READINESS-REPORT-V1](../operations/COMMERCIAL-READINESS-REPORT-V1.md) D) |
| 환불 정책과 구현 일치 | 제4조 1항(결제 실패 상태 해지 예약 거부), 제5조 2항(운영자 화면 7일 뒤 일할 환불 기본값), 제6조 1항(장애 보상 기간 연장 없음) | 대표자 결정 → 개발(REPORT T2 D2~D4) |
| ChatGPT 앱 제출 | 실제 ChatGPT 연결 시 요청 범위, 동의 화면 범위 선택 없음(문서와 다름), 시연 영상, `OPENAI_APPS_CHALLENGE`. **시험 문장·판정 기준·기록표는 [최종 인계](../operations/CHATGPT-SUBMISSION-FINAL-HANDOVER-V1.md) 2·7장**(연결 A·정상 B·권한 C·격리 D·취급 제외 E·잘못된 요청 F·휴대폰 G) | 대표자·개발(REPORT C) |
| 약관 4종·개인정보처리방침 (2026-12-10 게시) | 사업 참여 약관 대상 문제 해결 후 공개 화면·신청 동의 확인, 방침 개정판(위탁·국외 이전·보호책임자·보유기간·누락 항목) 게시 후 공개 화면, Google 브랜드 확인·ChatGPT 심사 통과 | 대표자 결정·전문가 검토([PRIVACY-POLICY-AUDIT-V1](../operations/PRIVACY-POLICY-AUDIT-V1.md) 9장) |
| 운영 DB 약관·참여·결제 건수(읽기 전용) | `docs/operations/sql/policy-scope-counts-readonly.sql` 실행 결과(건수만): 외부 후보 회원, 약관별 동의·거절, 사업 참여 신청·승인, 사업 참여 동의 없는 신청, 구독·결제·계약. 병합·배포 세션은 운영 DB 접근 권한이 없음 | 대표자 PC 세션(Cloud SQL 접속) |
| 보존기간 자동 삭제 첫 실행 | 0039 배포 다음 날 `o4o-retail-storage-purge` 출력의 `retention.counts`·`retention.purged` 감사 기록 확인 | 병합·배포 세션 |
| 업무환경 재정비 PR-A (2026-12-10) — **화면 구조 운영 확인 완료(2026-12-10, 4-1-2)** | 남은 개별 확인: 다른 기기에서 즐겨찾기 같게 보임, 메일의 옛 링크(초대·알림) 이동, 휴대폰 실제 기기 화면 | 없음(일반 운영 중 확인) |
| 업무환경 재정비 PR-B (2026-12-10) — **화면 구조 운영 확인 완료(2026-12-10, 4-1-2)** | 남은 개별 확인: 공급자·협업체 계정의 영역 화면, 복수 매장 선택, 직원 계정 메뉴, 휴대폰 실제 기기, 알림 메일의 옛 링크(?org=) 이동, **구독 만료 매장의 제한 안내**(만료 상태 운영 미검증), 각 영역 안 개별 업무 기능(해당 기능 행 참고) | 구독 만료 상태 시험 매장 |
| 승인 후 매장 진입 수정 (2026-12-10) — **대표자 계정 운영 확인 완료(2026-12-10, 4-1-2)** | 남은 개별 확인: 일반 회원 계정으로 신청 → 승인 → 진입(자동 시험은 통과) | 시범 회원 |
| 관리자 화면 admin. 한 곳으로 (2026-12-09) | 운영에서 대표 주소 `/admin` → admin. 이동, admin. Google 로그인 후 ‘커뮤니티 글 관리’ 동작, 일반 세션으로 숨은 글이 보이지 않는지 | 없음(배포 후 개발 세션이 외부 확인) |
| 3차 보완 W8 (2026-12-08) | 실제 토스 결제 후 ‘카드 영수증’ 링크가 열리는지(응답의 `receipt.url` 이 tosspayments.com 주소인지), 실제 매장·공급자로 배송지(주소·전화)가 발주·CSV 로 넘어가는 동선, 새 알림 5종 메일이 너무 잦지 않은지 | 토스 테스트 키, 시범 매장·공급자 |
| 토스 자동결제(카드 등록·청구·웹훅) | 실제 테스트 키로 카드 등록창·청구·웹훅, 상점관리자 결제 취소 → 상태 반영 | 토스 가맹·자동결제 계약, 테스트 키 |
| PG 신청용 공개 화면 | 운영 주소에서 하단 사업자 정보·이용요금·해지·환불 정책·고객센터 표시, 사업자정보확인 링크, 운영자 점검표 ‘준비됨’ | 사업자 정보·약관·환불 정책 본문(전문가 검토), 월 이용료 설정 |
| 내장 업무 AI | 실제 Gemini 응답 품질·도구 선택·비용 단가 | `GEMINI_API_KEY`, 단가 확인 |
| Google 음성 | 실제 STT/TTS 호출 | GCP 프로젝트·서비스 계정(ADC), API 사용 설정 |
| 파일 저장소 | 실제 버킷 저장·삭제·이전(`pnpm storage migrate`) | 버킷 2개 생성·권한 — **병합·배포 세션과 협의 후** |
| 외부 AI 연결 | 공개 주소에서 실제 ChatGPT·Claude 커넥터로 연결 | 배포된 HTTPS 주소 |
| PC 연결 프로그램 | 실제 Windows PC, 실제 POS 프로그램이 내보낸 엑셀, `web.open`·**창 조작(PowerShell 스크립트 포함)**, **설치 스크립트·로그인 시 자동 시작·자동 업데이트(판마다 따로 둔 폴더 + 실행기, 확정 못 하면 이전 판으로), 창 요소 보기·누르기(UI Automation, 실제 POS 화면에서 요소 이름이 잡히는지)** | 시험용 Windows PC, 배포판 올릴 https 위치 |
| 환불·결제 안정 (2026-12-08) | 토스 테스트 키로 부분·전액 취소, 멱등키 재사용, 상점관리자 취소 → 웹훅 반영, 응답 유실 재조회 | 토스 테스트 키 |
| 회원 탈퇴 (2026-12-08) | 운영에서 본인 탈퇴·운영자 처리, 탈퇴 후 외부 AI 연결 끊김, 같은 이메일 재가입 | — |
| 보존기간 정리 (2026-12-08, 2026-12-12 상시 삭제로 변경) | 매일 작업 출력의 삭제 건수 확인 | 없음 |
| 공개 화면·약관 | 실제 약관 본문, 사업자 정보 입력 | 대표자·전문가 검토 |
| 약관 개정 통지·계약 해지·자동결제 안내 (2026-12-08) | 운영에서 개정 게시 → 회원 통지 메일 도착·대량 발송(회원 수가 많을 때 10분 작업이 나눠 보냄), 정기 작업이 자동결제 7일 전 안내·해지 7일 전 알림·종료를 실제로 하는지, 파기 예정일 파일 파기 | 약관 본문(기획 세션)·전문가 검토 |
| 발주·알림 (04-1) | 실제 매장·공급자 몇 곳으로 발주 처리 동선, 알림 확인 주기 | 시범 매장·공급자 |
| 공개 QR 상품 안내·영상 (04-3) | 실제 휴대폰(아이폰·안드로이드)에서 언어 선택·영상 링크 열기 | 배포된 HTTPS 주소 |
| 운영 배포 구성 (DEPLOY 문서) — **배포됨, 업무 검증 전** | 운영자 계정 지정, 실제 부하분산기 경유 접속자 IP 판정(`TRUST_PROXY_HOPS=2`), run.app 직접 접속 차단, 인증서·www 이동, `pub.` 분리 동작, 콜드 스타트 지연, 마이그레이션 Job·정기 작업 실행, 백업 복원 연습, 앱 화면 CSP 강화(토스 결제창 확인 후) | 대표자 승인·GCP 프로젝트·DNS |
| 메일 발송 (Gmail SMTP) — **운영 켜짐(2026-12-08)** | 확인됨: 비밀번호 재설정 메일 도착. 남음: 가입 인증·초대 메일, 업무 알림 메일(10분 작업 경유) 도착·스팸함 여부, 발송 한도, 확인 후 `REQUIRE_EMAIL_VERIFICATION=true` 전환 판단(현재 false) | 완료(비밀값·변수·스케줄러) |
| 카카오·Google 소셜로그인 (2026-12-08) | 실제 계정으로 가입·재로그인·연결·해제, 카카오 이메일 동의 해제 안내, 휴대폰(카카오톡 앱) 이동·복귀, 외부 AI 연결 중 소셜 로그인, Google 프로덕션 게시 후 일반 계정(아직 '테스트' 상태), 카카오 연결 해제 웹훅 실제 수신(운영 켜짐·외부 인증 차단 확인 2026-12-09, 실제 수신은 시험용 계정으로), 탈퇴·해제 때 카카오 연결 끊기 API 실제 응답 ([SOCIAL-LOGIN-V1](../operations/SOCIAL-LOGIN-V1.md) 4장). 운영 설정 완료: Google(2026-12-09), 카카오 앱·비밀값·변수(2026-12-09, 대표자) | 대표자: 카카오 앱(비즈 앱)·Google 클라이언트, 변수·Secret Manager |
| 태블릿 직원 호출 (04-3) | 실제 매장 태블릿 브라우저에서 버튼·자동 넘김, 직원이 알림을 보는 방식 | 배포된 HTTPS 주소·태블릿 |
| 외부 AI 요청 제한 (1-9) | 실제 ChatGPT 에서 요청이 어느 IP·몇 개 연결로 오는지, 사용자 모집 날 연결 등록(`oauth-register` 300/시간)이 모자라지 않은지, 한도 경고 로그(`rate limited`)로 기본값 조정, 요금제별 연결 가능 여부를 실제 Plus·Business 계정으로 확인해 `chatgpt-guide.ts` 갱신 | 운영 배포, ChatGPT 계정 |
| 요청 제한 (W1, 2026-12-08) | 부하분산기 뒤에서 접속자 IP 가 실제 사용자별로 잡히는지(모두 같은 IP 로 묶이면 정상 사용자가 막힘), 매장 여러 명이 한 공유기를 쓸 때 한도 적정성, `request_limits` 표 크기 | `TRUST_PROXY_HOPS` 정확한 값 |
| 외부 AI 확인 대기 (W1) | 실제 ChatGPT·Claude 가 ‘확인 대기’ 안내를 사용자에게 제대로 전하는지 | 배포된 HTTPS 주소 |
| 정기 작업 기록·마감 알림 (W1·W2) | 운영자 화면 ‘정기 작업’에 매일 작업이 실제로 쌓이는지, 펀딩·캠페인 마감 알림이 한 번만 가는지 | — |
| 공개 문의 (W2) | 운영 주소에서 접수·운영자 처리, 스팸 유입 정도(숨은 칸·시간당 5건으로 충분한지) | — |
| 2차 보완 W4 (2026-12-08) | 크리에이터 개인 알림·제출 마감 하루 전 알림이 실제 크리에이터에게 보이는지(메일 없음), 공급자 발주 조건 안내가 매장 발주에 도움이 되는지, 운영자 이용 실적 CSV 를 스마트상점 증빙에 그대로 쓸 수 있는지 | 시범 공급자·크리에이터 |
| 4차 보완 W10·W11 (2026-12-08) | 내 알림·크리에이터 소식 메일이 실제로 도착하는지(수신 거부·미인증이면 안 감), 발주서 인쇄가 실제 브라우저·프린터(A4)에서 읽기 좋은지, 실제 택배사 송장 파일(엑셀·CSV, CP949)로 채우기가 맞는지, 일부 수량 접수 알림이 매장에 충분히 분명한지, 접수 발주 재고 되돌리기 백필(0025)이 운영 자료에 맞는지 | 시범 매장·공급자 |
| 협동조합·조합 공급 조건 (2단계, 2026-12-09) | 실제 조합·공급자·매장으로 소개 작성 → 가입(판 동의) → 여러 조합 제안 → 조합별 승인 → 회원 매장 발주(조합 가격·배송비) 동선, 조합 소개 페이지가 검색에 잡히는지, 가입기준 판이 바뀔 때 재동의 알림이 충분히 분명한지 | 시범 조합·공급자·매장 |
| 포럼 개설 신청 → 결과 → 운영 (R1·R2, #97·#98 배포 2026-12-14) | 실제 회원으로 개설 요청 → 운영자 반려(사유) → 신청자 내 알림·메일 문구(다시 신청 안내)·누르면 커뮤니티 → 같은 주소로 다시 신청 → 운영자 개설 → 신청자 알림 → 운영 ‘커뮤니티’ 포럼 목록에서 보관(회원 화면에서 사라짐)·되살리기, 휴대폰 폭에서 ⋯ 메뉴. 남은 작은 빈틈(대기 중 신청 취소, 보관 시 개설자 알림)은 만들지 않음 | 시범 회원·운영자 |
| 커뮤니티 (2단계) | 실제 회원으로 글·댓글·신고·숨김 동선, 조합 전용 포럼 자동 생성·접근, 스팸·도배 정도(요청 제한으로 충분한지) | 시범 회원 |
| 매장 홈페이지 (2단계) | 실제 외부 AI(ChatGPT·Claude 커넥터)가 `get_site_kit`→`save_site_draft` 로 쓸 만한 디자인을 만드는지, 실제 휴대폰·PC 브라우저에서 기본 틀 3종 모양, Google 서치콘솔에서 sitemap 제출·구조화 정보(Store·ItemList) 검사 통과, 도메인 포워딩 안내대로 실제 도메인이 넘어가는지 | 배포된 HTTPS 주소(pub.), 서치콘솔 |
| 공개 콘텐츠 보강 (2단계) | 실제 TV·태블릿 브라우저에서 유튜브·비메오 자동 재생(소리 끔)과 넘김, 유튜브 재생기 제한(퍼가기 금지 영상·참조 정책) 여부, 마지막 접속 표시가 기기 상태와 맞는지, CDN(부하분산기) 뒤에서 이미지 하루 캐시·비공개 이미지 404, 방문 수가 실제와 비슷한지(로봇 거르기) | 배포된 HTTPS 주소·TV·태블릿 |
| 공급자 이미지 권리 확인 (3단계) | 실제 공급자가 문안을 이해하고 체크하는지, 동의 기록(판·시각)이 분쟁 때 쓸 만한지 법률 검토 | 시범 공급자, 대표자 |
| 판매·재고 수집 (3단계) | 실제 POS(나들가게 등) 판매·재고 내보내기 파일의 열 이름·날짜 형식이 자동 지정되는지, 영수증 단위 파일 합치기, 매장 PC 에서 읽은 파일로 가져오기, 발주 추천 수량이 점주 감각과 맞는지 | 시범 매장 POS 파일·Windows PC |
| 첫 사용 안내 (3단계) | 처음 가입한 매장·공급자·조합이 안내만 보고 첫 업무까지 가는지, 접기 뒤 다시 보는 방법이 필요한지 | 시범 사용자 |
| 공개 화면 오류 안내 (W5) | 운영에서 잠깐 장애·요청 제한 때 TV/태블릿 화면이 30초~5분 뒤 스스로 돌아오는지, 꺼진 화면을 다시 켜면 5분 안에 돌아오는지, 휴대폰 실제 기기에서 표 넘김·버튼 크기 | 배포된 HTTPS 주소·태블릿·휴대폰 |
| 운영자 알림 (통합 개선) | 실제 Gmail 로 급한 알림·하루 요약 메일이 오는지, 카카오 PlayMCP 로 연결·시험 발송·하루 한도·재연결 안내가 되는지, 알림이 너무 잦지 않은지 | Retail 전용 PlayMCP 클라이언트, `PLAYMCP_KAKAO_CLIENT_ID`·`PLAYMCP_KAKAO_MEMO_TOOL` |
| 협업체 이벤트 공급·발주 집계 (통합 개선) | 실제 협업체·공급자가 기간·한도를 이해하는지, 품절·한도 안내가 매장 발주 화면에서 분명한지, 집계 CSV 가 협업체 정산 참고로 쓸 만한지 | 시범 협업체·공급자·매장 |
| PC 업데이트 실패 되돌림 (통합 개선) | 실제 Windows 에서 새 판을 따로 둔 폴더에 푼 뒤 3번 안에 확정하지 못하면 실행기(launcher·launch-plan)가 이전 판으로 되돌리는지(파일 잠김·디스크 부족), PC 화면에 실패 표시가 뜨는지 | 배포판 서명 키·배포 위치, 시험 Windows PC |
| 배포 전 DB 백업 (통합 개선) | 첫 배포 때 `gcloud sql backups create` 가 성공하고 배포가 이어지는지, 백업 목록에 남는지 | 배포 서비스 계정 백업 권한 |
| 시험 자료 정리 (통합 개선) | 운영 DB 에서 미리 보기 결과가 대표자 예상과 맞는지, 실제 삭제 뒤 남길 자료(운영자·약관 동의·결제)가 그대로인지 | 대표자의 시험 사업체 목록 확정 |
| ChatGPT 앱 다중 협업체 (통합 개선) | 실제 ChatGPT 에서 한 연결로 여러 사업체 사용, 다른 협업체 차단, 심사 중 새 협업체 추가 뒤 기존 도구 동작([제출 자료](../operations/CHATGPT-APP-SUBMISSION-V1.md) 3장) | OpenAI 개발자 계정·앱 등록, 시험 계정 |
| ChatGPT 플러그인 심사 준비 | 운영 심사 환경 생성(review-seed), 실제 ChatGPT 연결 시험 T1~T13(요청 범위·사업체 고르기·영역별 업무·차단·사람 확인·1시간 뒤 토큰 갱신·해제·재연결·다른 계정·휴대폰·사례 8개 리허설, [운영 V2](../operations/CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2.md) 1장), 도메인 확인, 시연 영상 | OpenAI 조직 인증, 심사 계정, `OPENAI_APPS_CHALLENGE` 값 |
| ChatGPT 플러그인 V2 (1-11-1) | **배포 확인됨(2026-12-12, 병합·배포 세션):** 보호 자원 메타데이터 `offline_access`·인가 서버 `refresh_token`, 잘못된 토큰 401+`WWW-Authenticate`, 대표 주소·약관·공개 기능 200. `OAUTH_REDIRECT_ALLOWLIST` 는 대표자 확인 전이라 아직 설정하지 않음. **남은 운영 확인:** 실제 ChatGPT 연결로 도구 59개 동작, 연결·갱신·해제, 사업체 권한 격리, 실제 ChatGPT 가 `offline_access` 를 포함한 범위를 요청하는지(T2), 1시간 뒤 갱신 토큰으로 계속 쓰는지(T7), 해제 뒤 갱신까지 막히는지, 콜백 허용 목록을 켠 뒤 ChatGPT·Claude 콜백이 거절되지 않는지, outputSchema·structuredContent 로 자동 점검이 통과하는지, 새 도구 8개 실제 대화(운영 V2 1-1), `review-seed --check`·`--cleanup` 운영 미리보기, 대시보드 분류 값 | 배포된 HTTPS 주소, OpenAI 제출 화면, 심사 환경 |
| ChatGPT 정식 심사 전 조사 (1-13) | 실제 ChatGPT 가 요청하는 범위(T2)·1시간 뒤 갱신(T7)·심사자 이메일 로그인·휴대폰 연결·스캔 통과·양성 5·음성 3 사례 실제 결과, R1 뒤 ChatGPT 연결 도구 목록에 PC 없음, 운영 토큰 엔드포인트 429 0건(Cloud Run 로그), 공개 방침 본문 임시 문구 0 | R1·R2 배포, 심사 환경, OpenAI 제출 화면 |
| 디자인 기반 DS-1 | 실제 아이폰(노치·홈 막대)에서 상단·하단·좌우가 가리지 않는지, 안드로이드·아이폰·Windows PC 에서 Pretendard 글꼴이 내려받아져 보이는지와 첫 화면 속도, 실제 키보드·화면 읽기 프로그램으로 탭 줄·메뉴·대화상자 이동, 매장 태블릿에서 누름 영역 크기 |
| 디자인 목록·업무 화면 DS-2 | 실제 휴대폰에서 카드 보기 표(취급상품·발주 상세·구성원 등)가 읽기·누르기 편한지, 운영 관리 서랍을 실제 태블릿·휴대폰에서 열고 닫기, 주소에 남은 목록 조건 링크를 다른 기기로 공유해 같은 목록이 열리는지 |
| 5차 보완(8-6) | 실제 프린터로 가격표 A4 인쇄(작게 3열·크게 2열이 잘리지 않는지, 점선 따라 자르기), 실제 Windows·맥·휴대폰에서 자료 묶음 ZIP 열기(한글 파일 이름), 사진이 많은 매장(GCS 저장소)에서 ZIP 받는 시간·중간 끊김, 실제 메일 앱에서 약관 개정 취소 안내 메일, 운영자가 정정 요청을 반영했을 때 매장·공급자 화면에 바로 보이는지 |
| 디자인 공개·디스플레이 DS-3·DS-4 | 실제 매장 TV 에서 화면을 끈 뒤 다시 켰을 때 5분 안에 저절로 돌아오는지, 네트워크를 잠시 끊었을 때 상태 화면 → 복구, 태블릿 호출 실패 시 처음 화면으로 돌아오는지, TV 에서 마우스 포인터가 숨는지. 실제 휴대폰에서 QR 끝남·없음 화면과 '다시 시도', 머리글 없는 표 카드(운영 관리·구독 결제 등)가 읽기 편한지, 실제 메일 앱(Gmail·네이버·아웃룩)에서 메일 색·바닥글 |
| 협업체 제공 기능 끄기 (STAGE 5 S5-B, 2026-12-11) | 실제 협업체가 공지·자료·공급을 끄고 켤 때 회원 매장 화면·협업체 메뉴가 바뀌는지, 공급 끈 뒤 승인된 조건이 계속 쓰이는지, 운영 DB 에 남은 옛 기능 키(activities·recruitments)가 화면에 문제없는지 | 운영 배포 |
| 외부 AI 연결 상태 (2026-12-12) | 실제 ChatGPT·Claude 연결에서 도구 호출 뒤 `lastCallOk`·시각이 바뀌는지, 토큰 갱신 뒤 `lastTokenAt`, 30일 미사용 뒤 `expired`, Cloud Run 여러 인스턴스에서 덮어쓰기 순서와 운영 DB 쓰기 부하(1분 간격), 운영자 집계 숫자가 실제와 맞는지 | 운영 배포, 실제 AI 연결 |
| 처음 사용자 환경·연결 안내 (1-14) | `CHATGPT_APP_URL` 을 넣은 뒤 '공개됨'·앱 링크로 바뀌는지, 실제 Windows PC 연결·끄기·켜기에 따른 점검 화면 상태와 멈춘 작업 정리 시각, 실제 휴대폰에서 처음 시작하기·매뉴얼 등록 사용감 | 앱 공개, 운영 배포 |
| 로그인 뒤 복귀 주소 (1-16) | 심사용 계정으로 `/login?next=/my/ai` 로그인 → `/my/ai`, 받을 수 없는 `next` → 기본 경로, 공간 주소(store. 등)에서 로그인 화면으로 갔다가 돌아옴. 운영 허용 주소 https 확인(후속 TODO 1) | 운영 배포(완료), 심사용 계정 |
| 처음 사용자 안내 후속 (1-15) | 실제 Windows PC 로 등록만·연결됨·끄기·업무 실패·교체(해제)에 따른 점검 화면, 실제 ChatGPT 호출 뒤 `/my/ai` 의 '최근 정상 이용'·'최근 오류' 표시와 관리자 이용 집계, 심사 환경 [심사용] 사업체로 시연 순서 리허설·캡처, 실제 휴대폰에서 직원 홈 안내 카드 | 운영 배포, 심사 환경, 시험 Windows PC |

### 4-3. 미구현
- PC 화면 글자 읽기(OCR)·표 내용 읽기 — 요소 이름·종류까지만 읽음. Windows 코드 서명 인증서·설치 마법사(exe/msi) — 지금은 zip + install.cmd. 배포판 자체는 대표자 키(Ed25519)로 서명하고 연결 프로그램이 검증함(1-21)
- POS·ERP 프로그램별 전용 연결(지시대로 미리 만들지 않음), .xls(구형 엑셀) 읽기
- 모두의 AI 실제 연결(규격 확인 전 잠금)
- 카카오 알림톡·문자 실제 발송(인터페이스·템플릿 초안까지만, 꺼짐) — 대행사·휴대전화 수집 동의 후
- 회원이 직접 적은 글(문의 본문·거래장·발주 메모) 안의 개인정보 지우기 — 탈퇴는 계정 정보만 익명화([PRIVACY-FACTS-V1](../operations/PRIVACY-FACTS-V1.md) 5장)
- 거래·결제·발주·약관 동의 기록의 법정 기간 자동 파기(기산점·범위 확정 후). 접속·메일·AI 이용량·감사 기록 정리는 구현(보고 모드)
- 자료 묶음 ZIP 은 4GB·6만5천 파일 미만까지(넘으면 CSV 따로 + 고객센터). ZIP64 없음
- 운영자용 MCP 도구(약국 개발 중)
- 크리에이터 수수료·대금 중개(정책상 0원·없음)
- 매장 홈페이지 독자 도메인 직접 연결(인증서 발급 포함)·맞춤 제작 — 비표준 작업(유료 문의). 지금은 도메인 업체 포워딩 안내
- 협동조합 회비 수납·공급 대금 정산(정책상 O4O 밖), 공동구매(대표자 결정으로 하지 않음)
- TV 화면 동영상 파일 직접 올리기(지금은 유튜브·비메오 링크만)
- POS 직접 API 연결(쓸 수 있는 공개 API 확인 전), 판매·재고 자동 주기 가져오기(지금은 사람이 파일·PC 결과로 가져옴)
- 내부 OCR(대표자 결정 1 A: 사진 읽기는 회원의 외부 AI 가 함)
- GS 인증(대표자 결정으로 보류)

### 4-4. 나들가게·이카운트 확인 결과
- **나들가게**: 나들가게 POS 를 외부 시스템과 API 로 연결하는 공식 문서·개발자 절차를 찾지 못함. 공개 자료는 점포 현황 데이터뿐이고, 공급사 연결은 과거 보도상 ‘사이트 링크’ 방식. 현재 이용 가능한 범위는 POS 의 엑셀 내보내기 → PC 연결 프로그램 `excel.read` 경로. 공식 연결 조건은 소상공인시장진흥공단(콜센터 1357) 문의 필요.
- **이카운트**: 공식 OpenAPI(인증키 발급, 테스트·운영 주소 구분)가 있으나 전체 문서는 가입·로그인 후 확인 가능하고 인증키는 회사 계정에서 발급. 연결하려면 대표자가 계정·인증키 발급 조건을 확인한 뒤 별도 WO 로 진행. 그전까지는 이카운트 엑셀 내보내기 경로만.

## 5. 외부 준비 사항 (다른 개발을 멈추지 않음)

| 준비 | 담당 | 막히는 것 |
| --- | --- | --- |
| ChatGPT 제출: 시연 영상 주소(ZIP `--submit` 의 마지막 실패 항목), 방침 제2판 값 확인(P1~P4)·전문가 검토(E1~E4)·게시, 운영 상품 조사 결과 검토(지우지 않음, 정리 여부 결정) | 대표자 | ChatGPT 정식 심사 신청 |
| 토스페이먼츠 가맹·자동결제 계약(서류·통신판매업 신고, PG 문서 3장) → 테스트 키 → 운영 키 | 대표자 | 실제 결제 확인 |
| 해지·환불 정책 본문(PG 문서 5장 초안) 전문가 검토, 장애 보상 기준 | 대표자·전문가 | PG 심사 |
| ~~메일 발송 설정~~ | **완료**(2026-12-08, 비밀번호 재설정 메일 도착 확인) | — |
| `GEMINI_API_KEY`·단가 | 대표자 | 내장 AI 실사용 |
| Retail 전용 GCP 프로젝트·서비스 계정·버킷 2개(`GCS_PRIVATE_BUCKET`·`GCS_PUBLIC_BUCKET`)·`GOOGLE_CLOUD_PROJECT` | 병합·배포 세션 협의 | 파일 저장소·Google 음성 |
| 구독 만료 시 업무 제한·환불 정책·공급자/협동조합 구독 | 대표자 결정 | 상용화 정책 |
| 약관·개인정보처리방침·사업 참여 약관 본문(기획 세션 작성) → 전문가 검토 → 운영자 등록([POLICY-LIFECYCLE-V1](../operations/POLICY-LIFECYCLE-V1.md) 4장), 사업자 정보 | 기획 세션·대표자·전문가 | 공개 운영 |
| 이카운트 계정·인증키 조건, 나들가게 연결 문의(1357) | 대표자 | POS·ERP 연결 여부 판단 |
| 모두의 AI 공식 API·연결 규격 | 대표자 | 모두의 AI 병용 |
| ~~운영환경 자원 생성·첫 배포~~ | **완료**(2026-12-07, A안) | — |
| ~~운영자 계정 지정~~ | **완료**(2026-12-08) | — |
| ~~배포 준비 코드 작업(ADR-0003 4장)~~ | 개발 세션 — **완료**(2026-12-07) | — |
| 카카오 알림톡 대행사·발신 프로필·템플릿 검수(초안 5개 준비됨), 휴대전화 수집 동의·방침 개정 | 대표자 | 휴대폰 알림 |
| 보존기간 확정([PRIVACY-FACTS-V1](../operations/PRIVACY-FACTS-V1.md) 3장) | 해결(2026-12-12 개인정보 단순화, 코드 기간 그대로 매일 삭제) | — |
| 카카오 개발자 앱(Retail 전용, 비즈 앱 전환·이메일 필수 동의)·Google OAuth 클라이언트, `KAKAO_CLIENT_ID`·`GOOGLE_CLIENT_ID` 변수, Secret Manager `retail-kakao-client-secret`·`retail-google-client-secret` ([SOCIAL-LOGIN-V1](../operations/SOCIAL-LOGIN-V1.md) 1장) | 대표자·병합·배포 세션 | 소셜로그인 켜기 |
| PC 연결 프로그램 배포판 서명 키 만들기(비밀키는 대표자 쪽 보관, DEPLOY 6-2) → 공개키를 프로그램에 넣는 PR, 배포판 올릴 https 위치, Windows 코드 서명 인증서 여부 | 대표자·병합·배포 세션 | 매장 자동 업데이트 |
| Retail 전용 카카오 PlayMCP 클라이언트 등록 → 저장소 변수 `PLAYMCP_KAKAO_CLIENT_ID`·`PLAYMCP_KAKAO_MEMO_TOOL`(선택 `OPS_KAKAO_DAILY_LIMIT`). 연결 정보 암호화에 `BILLING_ENCRYPTION_KEY` 비밀이 필요(토스 전이면 32바이트 hex 를 새로 만들어 Secret Manager·`RUN_OPTIONAL_SECRETS` 에 추가). 약국 클라이언트는 쓰지 않는다 | 대표자 → 병합·배포 세션 | 운영자 카카오 알림 |
| 배포 서비스 계정에 Cloud SQL 백업 권한(`cloudsql.backupRuns.create`) | 병합·배포 세션 | 다음 배포(권한이 없으면 백업 단계에서 배포가 멈춤) |
| OpenAI 개발자 계정·ChatGPT 앱 등록·시험 사업체 준비 | 대표자 | ChatGPT 앱 심사 |
| 시험 사업체 목록 확정(정리 대상) | 대표자 | 운영 DB 정리 |
| **약관·방침·동의서 정부 기준 재작성 확정**(KOREAN-STANDARD-TERMS-COMPLIANCE 8장 결정 15개, 9장 전문가 검토, 정부 지침·표준약관 원문 대조) | 대표자·전문가 | 약관 교체 게시, 외부 심사 전부 |
| 월 이용료 결정·운영자 화면 등록, 환불 운영 기준·장애 보상·세금계산서 방식 | 대표자 | 유료 운영, 환불 정책 일치 |
| 정식 사업 개시일, 시험 운영 기간 약관 교체 방식(외부 회원 0명 확인) | 대표자(대표자 PC 세션 조회) | 약관 확정([PRELAUNCH-POLICY-MANAGEMENT-V1](../operations/PRELAUNCH-POLICY-MANAGEMENT-V1.md)) |
| Search Console 소유 확인 → Google 앱 프로덕션 게시 → 브랜드 확인 | 대표자 → Google | Google 일반 계정 로그인 |
| SW 저작권 등록 커밋·공표일, 직접생산확인 신청, 시범 매장 모집 | 대표자 | 스마트상점 신청 |

## 6. 스마트상점 기술보급사업 공급기업 신청용 정리

| 구분 | 내용 |
| --- | --- |
| 서비스 | O4O-Retail: 동네 매장·공급자·협동조합을 잇는 B2B SaaS(매장 단위 단일 구독) |
| 구현된 기능 | 상품 DB 대조·취급상품, 주문 초안, 사진 거래장(매입·반품 분석), 콘텐츠 자료함·QR·TV/태블릿 화면(외부 영상·일정)·매장 홈페이지(디자인 초안·게시·검색 정보)·POP, 협동조합 공개 소개·가입·조합 공급 조건, 커뮤니티, 판매 매장 모집·상품 런칭·크리에이터 캠페인, 매장 PC 연결(엑셀/CSV 읽기·Windows 프로그램 창 조작·여러 단계 작업 절차), 내장 업무 AI(음성), 외부 AI 연결(ChatGPT·Claude 등 59개 업무 도구), B2B 발주(공급자 접수·출고·배송)·알림센터, 협동조합 공지, 문의함, 언어별 상품 안내·QR 통계·태블릿 직원 호출, 구독·자동결제, 운영자 승인·약관 동의 |
| 실제 운영 검증 전 | 토스 결제, Gemini·Google 음성, GCS, Windows PC 실기, 외부 AI 커넥터 공개 연결, 메일 실제 도착 (4-2) |
| 미구현 | 화면 글자 읽기, POS·ERP 전용 연결, 모두의 AI 연결, 카카오 알림 실제 발송 (4-3). 발주 대금 결제는 만들지 않음(대표자 결정) |
| 신청 전 준비 | 운영 배포(HTTPS 주소, 완료), 약관·사업자 정보(게시 완료), **월 이용료 등록·토스 가맹·운영 키·갱신 Scheduler·실결제 1건 이상**, 실제 매장 사용 기록(시험·시연 매장 제외). 상세 [IR-O4O-RETAIL-SAAS-READINESS-V1](../investigations/IR-O4O-RETAIL-SAAS-READINESS-V1.md) 3장 |

신청서에는 4-2·4-3 항목을 **완료로 쓰지 않는다**. 기능·기술·보안 설명은 [SMARTSTORE-APPLICATION-V1](../operations/SMARTSTORE-APPLICATION-V1.md) 에 정리했다.

## 7. 남은 일

1. 5장 외부 준비 사항. 대표자 조치는 [DEPLOY 문서 10장](../operations/DEPLOY-O4O-RETAIL-V1.md) 한 목록으로 정리
2. 메일(0018·SMTP)·GCS 버킷은 운영 적용 완료. 남은 것: `GEMINI_API_KEY`·단가(5장), 옛 DB 파일 이전(`pnpm storage census → migrate → verify`)은 병합·배포 세션과 협의
3. 실제 운영 검증(4-2) 후 이 문서 갱신
4. PC 연결 프로그램: 배포판은 공개 버킷 `agent/`·앱 주소로 배포 완료(0.5.0, 1-21). 남은 것은 실제 Windows PC 시험과 필요한 PC 업무 종류 수집
5. 대표자 판단: 크리에이터 캠페인 수수료(현재 0원), 사진·이미지 보관 기간
6. 실제 운영 검증은 전체 기능 개발 뒤 한꺼번에(대표자 결정 2026-12-07, `CLAUDE.md`). 검증 항목은 4-2 에 쌓는다

## 8. 보완 todo (2026-12-08 조사, 단계마다 갱신)

조사 범위: 기획안(WO·ARCH·IR·ADR) 대비 코드 대조, Retail 코드·문서 자체 점검, 약국 최신 main(a56f8b4a, 2026-11-15 이후 커밋 포함) 대비 차이. 기획안 요구 약 65개는 구현 확인, 아래는 부분·미구현과 약국에서 가져올 것.

### 8-1. 개발 todo (외부 준비 없이 진행)

| 묶음 | 항목 | 근거 | 상태 |
| --- | --- | --- | --- |
| W1 보안·운영 | 로그인 시도 제한을 서버 공유(DB) 방식으로, 앱 요청 제한(외부 AI·공개 화면·음성·초대 수락·PC 연결·내장 AI) | 약국 요청 제한 운영 중. Retail 은 로그인 제한만(서버별 메모리) | **완료**: `http/rate-limit.ts`, 표 `request_limits`(IP 해시만), 운영 기본 켜짐(`RATE_LIMITS`), 429 `RATE_LIMITED`·retry-after, 시험 `ops.test` |
| W1 | 외부 AI 파괴적 도구(모집 신청 결정 등)는 Retail 화면 확인 후 실행, 쓰기 도구 감사에 외부 AI 경로 표시 | ARCH 3·6-6 ‘민감 행위 사용자 승인·감사’ | **완료**: `ai/pending.ts`, 표 `ai_pending_actions`(24시간 만료), 화면 ‘AI 연결 → 확인 대기’, 모든 MCP 쓰기 호출 감사 `mcp.write`, 시험 `mcp.test` |
| W1 | 정기 작업 실행 기록(성공·실패·처리 건수)과 운영자 화면 표시 | 약국 batch_job_runs. 작업이 멈춰도 알 수 없음 | **완료**: `jobs.ts`, 표 `job_runs`(90일 보존), 운영자 화면 ‘정기 작업’(늦음·실패), 시험 `ops.test` |
| W1 | 빠진 시험: 내장 AI 다른 사업체 차단, 협동조합 2곳 가입 매장의 구독 1개, PC 하루 한도 | WO 4·ARCH 6-1·6-2·6-8 | **완료**: `ai.test`(다른 사업체 403·조회 결과 격리), `ops.test`(구독 1개), `pc.test`(하루 300건) |
| W2 업무 | 매장 발주 목록 상태·기간 필터·쪽 나눔(지금 100건 한계) | 약국 #1752 | **완료**: `GET /api/org/orders?status&from&to&before&limit`, 화면 거르기·더 보기, MCP `list_orders` 같은 조건 |
| W2 | 발주 확정 때 경영자가 본 줄·수량 대조(다르면 거절) | 약국 #1795, ‘경영자만 보내기’ | **완료**: 보내기에 화면의 품목·수량(`expected`)을 함께 보내 다르면 409 `CART_CHANGED`, 수량 저장 전 보내기 막음 |
| W2 | 엑셀 대조 등록 실패 행 표시·재시도 | IR 3 | **완료**: 묶음별로 대조·등록하고 실패한 줄·상품만 ‘다시 시도’(화면) |
| W2 | 공급자 받은 발주 출고·송장 일괄 처리 | WO 3-B | **완료**: `POST /api/org/supplier-orders/bulk`(접수·출고·배송 완료, 50건, 건별 송장·건별 결과), 화면 고르기·일괄 처리 |
| W2 | 협동조합 탈퇴(매장)·제명(조합) | IR 15-3 | **완료**: 매장 탈퇴·신청 철회 `POST /api/org/cooperatives/:id/leave`, 조합 제명(사유 필수, 상태 `removed`), 알림 |
| W2 | 경영자용 사업체 활동 기록 화면 | 약국 매장 활동 기록 | **완료**: `GET /api/org/activity`(경영자만, 세부 내용 제외, 2년 보관), 탭 ‘활동 기록’ |
| W2 | 사업체 첫 화면 처리 대기 신호(승인 대기 구성원·받은 발주·모집 신청 등) | 약국 #1757·#1762 | **완료**: `GET /api/org/home` 신호(역할별: 승인 대기 구성원·초안·받음 확인·상담 요청·접수/출고 대기·재고·모집 신청·조합 신청), 작업공간 위 버튼 |
| W2 | 모집·펀딩·캠페인 마감 하루 전 알림(정기 작업, 한 번만) | 약국 campaign-reminders | **완료**: `reminders.ts`(펀딩 마감 전날·캠페인 모집 24시간 전, `reminder_sends` 로 한 번만), 하루 작업 `billing-renew` 안에서 `reminders` 로 따로 기록. 판매 매장 모집은 마감일이 없어 대상 아님 |
| W2 | 로그인 전 공개 문의(제휴·도입 문의) | 약국 공개 문의 | **완료**: 고객센터 화면 ‘도입·제휴 문의’, `POST /api/public/inquiries`(동의 필수·숨은 칸·시간당 5건), 운영자 목록·처리, 접수 1년 뒤 보존기간 정리 |
| W2 | 공급자별 ‘재고 적음’ 기준값(지금 10개 고정) | 약국 #1809 | **완료**: 공급자 설정 `lowStockThreshold`(없으면 10), 매장 공급 상품 상태·공급자 요약에 반영 |
| W2 | 외부 AI 개선 제안 조회 도구 | IR 15-1 | **완료**: MCP `list_improvement_requests`(이 사업체로 남긴 요청·답변) |
| W2 | 화면 다듬기: 알림 목록 오류 표시, 초대 수락 중복 전송 막기, 상품 고르기 쪽 넘김 | 약국 #1750·#1786·#1751 | **완료**: 알림 1분 새로 고침·오류 표시, 모든 버튼 동작 중복 실행 막기(useAction), 상품 고르기 50개씩 더 보기(`offset`) |
| W3 품질·문서 | 웹 핵심 화면 자동 시험을 저장소에 둠(지금 0개) | WO 4 | **완료**: `apps/web/e2e`(Playwright, 실제 API·DB): 공개 문의→운영자 목록, 가입·로그인 실패 안내, 매장 처리 대기 신호·발주 거르기·보내기·활동 기록, 공급자 일괄 접수·재고 기준, 운영자 화면, 휴대폰 폭 가로 넘침 없음 — 8개. CI ‘Web e2e (browser)’ 단계 |
| W3 | 웹 의존성 정확한 버전 고정 | WO 4 | **완료**: `papaparse`·`read-excel-file`·`@types/papaparse`·`@playwright/test` 정확한 버전 |
| W3 | CHECK 오래된 표기 정리(2장 환불 ‘미구현’, 1-3 PC 설치 ‘미구현’, 시험 수), RLS 재검토 기록, 공급가·재고 일괄 수정은 엑셀 재업로드·외부 AI 로 쓴다는 점 명시 | 자체 점검 | **완료**: 1-3·2장 표기 수정, 3장 RLS·일괄 수정 행 |

### 8-2. 대표자 결정이 필요한 것 (개발하지 않고 기록만)

| 항목 | 기획안 | 지금 |
| --- | --- | --- |
| 카메라 주문전표(사진 → 주문 초안) | WO 3-B | 외부 AI 주문 초안 도구로 대체 중. 별도 개발 여부 |
| 공동구매·거점판매 | WO 3-B | 공동구매는 약국 폐지로 제외, 거점판매는 미정 |
| 공급자↔협동조합 거래, 조합 가입기준·회비·공동사업 | WO 2·ARCH 1 | 참여·공지·문의만 |
| 외부에서 만든 홈페이지 결과물 등록·판 관리 | ARCH 6-7 | 콘텐츠 목록형 홈페이지만 |
| 스테이징 자동 배포 | ADR-0002 2.5 | 운영 수동 배포만 |
| 구독 만료 시 업무 제한, 공급자·조합 구독 | ARCH 4 | 막지 않음, 매장만 구독 |
| 지원사업 자부담 비율·정산 | ARCH 4 | 기간·메모만 |
| AI 비용(원) 기준 상한·대체 제공자 | ARCH 3·6-8 | 요청 수 한도만, Gemini 하나 |
| 크리에이터 캠페인 등록비, ChatGPT 결과 화면(위젯) | IR 6·8 | 0원·없음 |
| 직접생산확인·SW 저작권 등록 준비 | WO 3-C | 신청 정리 문서에 없음 |
| 공통 상품 중복 병합(취급·발주·콘텐츠 연결 옮기기) | IR 3·8 | 2차 조사에서 확인. 운영자 수정·재검토까지만 W4 에서 하고, 병합은 실제 중복 사례가 쌓인 뒤 정함 |
| 매장 재고·판매 기록 | ARCH 2.4·3·6-1, IR 3 | 3차 조사. 지금은 공급자 재고만 있음. 입고 확정·거래장 확정 때 매장 재고를 늘릴지, 판매 자료(POS 엑셀·PC 연결)를 어디까지 모을지 정해야 함. 정하면 내부 AI 경영 분석 범위도 넓어짐 |
| 구독 이용료 세금계산서·현금영수증 | WO 3-A | 3차 조사. 토스 카드 영수증 링크는 W8 에서 표시. 세금계산서 발행 방식(토스 부가 서비스·회계 프로그램·직접 발행) 결정 필요 |
| 공통 상품 사진 | IR 2·4 | 3차 조사. 사진 출처·저작권·검수 기준을 정한 뒤 개발 |


**약관·사업 참여 약관 (2026-12-11)**

| 항목 | 지금 | 결정할 것 |
| --- | --- | --- |
| 사업 참여 약관 공통 적용(B안) 구현 | 설계만([PARTICIPATION-POLICY-SCOPE-DESIGN-V1](../design/PARTICIPATION-POLICY-SCOPE-DESIGN-V1.md)). 공통 판이 신청 때 제시·요구되지 않음 | 별도 WO 진행 여부, 동의 기록 적용 대상 칸 추가(마이그레이션 1개), 약관 없는 유형의 신청 허용 여부 |
| 과거 사업 참여 신청자 동의 누락 | 운영 DB 건수 조회 대기 | 다음 접속 때 동의 받기(권장) / 안내 후 간주 / 시험 사업체는 정리 대상으로만 |

### 8-3. 2차 보완 todo (2026-12-08 재조사: 기획안·Retail 자체 점검·약국 main ce880a37)

| 묶음 | 항목 | 근거 | 상태 |
| --- | --- | --- | --- |
| W4 업무 | 취급상품 판매가 수정·비우기, 취급 중지(삭제), 외부 AI 도구 | WO 3-A·IR 3. 엑셀 일괄 취급 후 “판매가는 취급상품 화면에서” 안내와 달리 고칠 곳이 없음 | 완료 |
| W4 | 공급자 발주 조건(최소 주문 금액·안내 문구) → 매장 공급 상품·발주 초안에 표시(대금은 다루지 않음) | 약국 #1795 O2 | 완료 |
| W4 | 초대 취소, 구성원 버튼 상태별 이름·확인, 링크 복사 결과 표시 | 약국 #1786 G4·G5·K6 | 완료 |
| W4 | 크리에이터 캠페인 진행 알림(신청·선정·반려·메시지·제출·수정 요청·승인)과 제출 마감 하루 전 알림 | 약국 #1771·#1789·#1796. 지금 캠페인은 알림 없음 | 완료 |
| W4 | 매장 판매 매장 모집 목록: 모집 중이 오래된 모집 500건에 밀려 빠지는 문제, 거르기 | 약국 #1754 S8, 자체 점검 | 완료 |
| W4 | 운영자 공통 상품 수정(이름·브랜드·바코드, 감사 기록)·확인 상품 재검토 | IR 8·WO 3-B | 완료 |
| W4 | 계약 종료 자료 반환 확대: 공급자 공급 상품, 협동조합 참여 매장·공지, 매장 콘텐츠 | WO 2·ARCH 4 | 완료 |
| W4 | 운영자 이용 실적: 기능별 건수·기간 지정·CSV(스마트상점 증빙) | WO 3-C | 완료 |
| W5 화면 품질 | 공개 화면(/pub) 오류도 HTML 로: 일시 오류·요청 제한은 503 + 자동 다시 시도, 꺼진 화면도 주기적 재확인, QR 조회수 기록 실패가 화면을 막지 않게, 잘못된 호출 400 | 약국 #1814 K4, 자체 점검 | 완료 |
| W5 | 요청 제한에서 공개 이미지(/pub/m) 제외, `qr_codes.content_id` 색인, 콘텐츠 자료 목록 상한 | 자체 점검 | 완료 |
| W5 | 공개 사이트 불러오기 실패를 ‘없음’·‘불러오는 중’으로 보이지 않게 | 자체 점검 | 완료 |
| W5 | 업무 화면 불러오는 중·오류·다시 시도 공통 처리 | 자체 점검(34개 중 2개만 표시) | 완료 |
| W5 | 휴대폰: 표 가로 넘침, 작은 버튼 44px, 입력칸 이름(aria-label) | 약국 #1815 O15·K8b, 자체 점검 | 완료 |
| W6 문서·시험 | 협력·발주 시험 보강, 공개 화면 오류 시험, 화면 자동 시험 추가 | 자체 점검 | 완료 |
| W6 | 기능 목록·API 목록·표 구조(ERD) 문서(코드에서 생성) | WO 3-B·WO 4 | 완료 |
| W6 | CHECK 숫자 정리(MCP 도구 수, 시험 수), 약국↔Retail 로그인 쿠키 분리 시험 | 자체 점검·ARCH 6-4 | 완료 |

8-3 결과 메모
- 크리에이터는 사업체가 아니라 개인이라 알림을 따로(`creator_notices`) 두었다. 크리에이터 메일 알림은 4차(W11)에서 붙였다(메일 수신 설정을 따름).
- 공급자 발주 조건은 안내만 한다. 최소 금액보다 적어도 발주 보내기는 막지 않는다(대금은 O4O 밖, 대표자 결정 2026-12-07).
- 공통 상품 ‘재검토’는 반려된 상품만 검수 대기로 돌린다. 중복 상품 병합은 8-2(대표자 결정)에 남긴다.
- 업무 화면 ‘다시 시도’는 불러오기 실패에만 붙고, 저장 실패에는 붙지 않는다(중복 저장 방지).
- [API 목록](../reference/API-ROUTES.md)·[ERD](../reference/ERD.md)는 `pnpm --filter @o4o-retail/api docs:reference` 로 다시 만들고, 시험이 코드와 다르면 실패한다. 같은 시험이 `/api/org/*`·`/api/admin/*` 주소가 모두 권한 확인을 거치는지 본다.

### 8-4. 3차 보완 todo (2026-12-08 재조사: 기획안 대조·Retail 코드 자체 점검·약국 main a1426353)

| 묶음 | 항목 | 근거 | 상태 |
| --- | --- | --- | --- |
| W7 정확성 | 펀딩 합계가 21억 원을 넘으면 목록 오류(정수 넘침) | 자체 점검 cooperation.ts 합계 `::int` | 완료 |
| W7 | 날짜를 한국 시간으로: QR 일별 조회수, 콘텐츠 통계 시작일, 거래장 월 통계(쿼리마다 한국 시간으로 계산. 인증 표가 시간대 없는 시각 열이라 DB 세션 시간대는 바꾸지 않음) | 자체 점검(오전 0~9시 기록이 전날로) | 완료 |
| W7 | 알림을 업무와 같은 처리 단위로(캠페인 지원·제출·메시지), 경영자 넘기기 알림 종류 바로잡기 | 자체 점검 notify.ts 원칙 | 완료 |
| W7 | 빠진 알림: 운영자 사업체 승인·정지·해지, 펀딩 검토·계좌 검토 결과, 펀딩 참여, 상품 검수·상품 정보 검토 결과 | 자체 점검 | 완료 |
| W7 | 활동 기록 한국어 이름 빠진 동작 13종, PC 절차 보관은 만든 사람·관리자만 + 감사 기록 | 자체 점검 | 완료 |
| W7 | 색인(모집 신청·펀딩·발주·상품 참조), 상한 없는 목록(취급상품·공급자 모집·캠페인·펀딩), 발주 보내기·접수 품목 일괄 처리, 초대 수락 잠금, 정지된 공급자 펀딩 참여 막기 | 자체 점검 | 완료 |
| W8 업무 | 사업체 정보(주소·전화·사업자등록번호·대표자·영업시간) 입력·수정, 이름 수정, 운영자 승인 화면에 표시 | 기획안 WO 3-A·3-B, IR 15-3 | 완료 |
| W8 | 발주 배송지: 보낼 때 매장 주소·연락처를 발주에 남기고 공급자 화면·CSV 에 표시 | WO 3-B 배송 일괄 처리 | 완료 |
| W8 | 매장 홈페이지에 주소·전화·영업시간 | IR 15-3 | 완료 |
| W8 | 구성원 역할 바꾸기(직원↔관리자) | 자체 점검 | 완료 |
| W8 | 구독 결제 영수증 링크(토스 영수증 주소 보관·표시) | WO 3-A 구독·청구 | 완료 |
| W8 | 공통 상품 분류·규격·과세 구분 + 공급자 엑셀 열, 매장 공급 상품 분류로 거르기 | IR 2·4·8, ARCH 5 | 완료 |
| W8 | 확인 창을 화면 대화상자로(브라우저 기본 창 대신), 목록이 상한에 걸리면 ‘일부만 표시’ 안내 | 약국 #1818 T1·T2 | 완료 |
| W9 문서·시험 | 문서·코드 불일치: ADR-0002(문서 폴더·초안 CI), CHECK 3장(PC 업무 10종·본인 탈퇴·pub. 출처), 6장 MCP 도구 수, 공개 소개 문구(협동조합·발주) | 기획안 대조 | 완료 |
| W9 | 시험 없는 주소 7개, 경계 시험(펀딩 큰 금액·한국 날짜 경계·절차 보관 권한·초대 동시 수락), 화면 자동 시험(공급자 발주·사업체 정보) | 자체 점검 | 완료 |
| 후속 | 사업체 정보 입력 화면에 ‘매장 홈페이지(공개)에 보임’ 안내(병합·배포 세션 PR #27 검토 의견). 공급자·협동조합 정보는 공개 화면에 나가지 않음 확인 | 병합·배포 세션 | 완료(다음 묶음) |

8-2 로 올림(대표자 결정): 매장 재고·판매 기록(입고 확정 시 재고 반영·판매 자료 수집 범위), 세금계산서·현금영수증 발행 방식(구독 이용료), 상품 사진(공통 상품 DB 이미지 저작권·검수). 
공개 이미지(/pub/m)는 추측할 수 없는 주소로만 열리는 현재 방식을 유지(콘텐츠를 지우면 자료도 지워짐).

### 8-5. 4차 보완 todo (2026-12-08 재조사: 기획안 대조·Retail 코드 자체 점검·약국 main e2a1737c)

| 묶음 | 항목 | 근거 | 상태 |
| --- | --- | --- | --- |
| W10 정확성 | 발주 초안 만들기: 중간 실패 후 다시 누르면 성공한 공급자 초안이 또 생김, 검색을 바꾸면 앞서 넣은 수량이 빠짐 → 담은 품목 따로 보관 | 자체 점검 Orders.tsx | 완료 |
| W10 | 크리에이터 모집 중 캠페인이 초안·마감 500건에 밀려 안 보임, 매장 펀딩 목록에서 모집 중 펀딩이 밀림 → SQL 로 거르기 | 자체 점검 cooperation.ts | 완료 |
| W10 | 동시 처리: 협동조합 승인·제명 ↔ 매장 탈퇴, 운영자 사업체 상태 바꾸기, 탈퇴 ↔ 경영자 넘기기, 캠페인 결과물 가져오기 중복 | 자체 점검 | 완료 |
| W10 | 접수 뒤 취소 시 재고 되돌리기는 실제로 뺀 수량만, 상태 변경·감사·알림을 한 처리 단위로(펀딩 제출·검토, 모집 상태, 캠페인 상태, 결과물 검토), 빠진 감사(직원 호출 처리·펀딩 안내 확인) | 자체 점검 | 완료 |
| W10 | 알림 ‘읽음’은 화면에 본 것까지만, 공급자 받은 발주 ‘더 보기’, 발주 CSV 가 화면 거르기 조건을 따름(기준 날짜 통일), 보낸 발주 취소에 확인·사유, 이미지 지우기 확인 | 자체 점검 | 완료 |
| W11 업무 | 공급자 부분 접수: 줄별 수량 줄이기·품절 줄 빼고 접수(매장에 알림) | IR 4·15-3 | 완료 |
| W11 | 내 알림(사업체 범위 밖): 구성원 승인·해제·역할 변경을 당사자에게 알림·메일, 승인 대기·해제된 사람도 봄. 크리에이터 알림도 메일로 | 약국 G12b, IR 6, CHECK 8-3 메모 | 완료 |
| W11 | 상대 사업체 연락처(매장↔공급자 발주 상세)와 발주서 인쇄(대금은 밖에서 정산) | 1-4 대표자 결정, W8 | 완료 |
| W11 | 송장 CSV 올려 여러 발주 한 번에 출고 | WO 3-B | 완료 |
| W11 | 내 계정: 이름 바꾸기·비밀번호 바꾸기(로그인 상태) | WO 3-A | 완료 |
| W11 | 저장한 PC 절차 고치기 | IR 7 | 완료 |
| W11 | 외부·내장 AI 도구: 사업체 정보 조회(배송지 확인), 상품 검색 분류 거르기, 내장 발주 목록 거르기 | 자체 점검 mcp.ts | 완료 |
| W12 문서·시험 | 경계 시험(동시 처리·부분 접수·재고 되돌리기·내 알림), 화면 시험(담은 품목·부분 접수), CHECK·참고 문서 | — | 완료 |

다음 후보는 8-6 에서 모두 개발함.
8-2 로 올림(대표자 결정): 공급자↔개별 매장 거래 관계(거래처 승인·매장별 공급가·공개 범위), 공급자 행사·체험(트라이얼). 사업체 정보 칸마다 공개 여부 선택.

### 8-6. 5차 보완 (2026-12-11, 8-5 ‘다음 후보’와 4-3 관련 항목)

**완료 처리(대표자 수용 2026-12-11)**: PR #50 개발·병합·배포(운영 배포 성공, 마이그레이션 0032)·기본 운영 확인(새 API 로그인 요구 401, 공개 화면 200)을 수용. 실제 프린터·PC·휴대폰·메일 앱 확인은 4-2 에 남겨 전체 개발 완료 후 통합 운영 검증에서 한다.

| 묶음 | 항목 | 상태 |
| --- | --- | --- |
| E1 | 취급상품 가격표 여러 장 인쇄: 목록에서 골라(최대 120개) A4 작게(3열×8)·크게(2열×4), 판매가 없으면 ‘판매가 미입력’. 우리 매장 취급상품만(다른 매장 id 는 404) | 완료 |
| E1 | 발주 추천 → 발주 초안: 추천마다 공급자·공급가(싼 순 5곳) 고르고 수량 넣어 공급자별 초안(보내기 전). 같은 요청 다시 눌러도 중복 없음 | 완료 |
| E2 | 공통 상품 정보 정정 요청: 매장·공급자가 틀린 칸만 고쳐 이유와 함께 보냄 → 운영자 ‘정정 요청’에서 값 다듬어 반영(상품 고치기와 같은 바코드 검사·감사) 또는 반려(이유 필수), 요청 사업체에 알림. 사업체·상품마다 대기 1건 | 완료 |
| E3 | 자료 묶음 ZIP(계약·해지 화면): 종류별 CSV 전부 + 거래장 사진·콘텐츠 이미지 원본, 읽어주세요.txt(못 담은 파일 목록). 경영자·관리자만, 감사 기록 | 완료 |
| E3 | 약관 게시 취소 안내 메일: 개정 안내 메일을 받은 사람에게 ‘시행되지 않음, 지금 판 그대로’ | 완료 |
| E4 | 발주·판매 분석: 기간(7·30·90일·1년·직접), 합계·상대 사업체별·상품별(상위 50)·날짜별, 거절·취소·초안 제외. 기간은 주소에 남음 | 완료 |
| E4 | 콘텐츠 틀 6종(상품 소개·행사·신상품·계절 정보·매장 공지·회원 매장 안내), 사업체 종류별로 보임, 정제 통과를 시험 | 완료 |
| E5 | 시험: API(정정 요청·ZIP·취소 메일·분석·틀), 화면(가격표·정정·ZIP·분석·틀), 전체 API 324개·화면 61개 통과 | 완료 |

## 9. 통합 TODO — Core + Extension 교차 발전 (PLAN-O4O-CORE-EXTENSION-CROSS-PLATFORM-EVOLUTION-V1, 2026-12-11)

기준: [Retail Core 등록부](../architecture/RETAIL-CORE-REGISTRY-V1.md)(늘 갱신), 구조 규칙은 `CLAUDE.md`·`AGENTS.md`. 약국 저장소·DB·운영은 읽기만 한다. 핵심 계약·표 구조 변경은 별도 승인.

| 단계 | 내용 | 조사 | 구현 | PR | 병합 | 배포 | 운영 확인 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| STAGE 1 | 약국 Core·Extension 전체 조사 [IR-PHARMACY-FULL-AUDIT](../investigations/IR-O4O-PHARMACY-CORE-EXTENSION-FULL-AUDIT-V1.md) | 완료(약국 `6660979b`) | — | #52 | 완료 | — | — |
| STAGE 2 | Retail 적용 적합성(6분류·단계별 WO) [IR-RETAIL-ADOPTION](../investigations/IR-O4O-RETAIL-CORE-EXTENSION-ADOPTION-V1.md) | 완료 | — | #52 | 완료 | — | — |
| STAGE 3 WO-A | Core 등록부·계층 자동 점검(CI 'Structure check')·역의존 3곳 정리·엑셀 양식 기억(표 `sheet_layouts`, 마이그레이션 0033)·디자인 잔여(한글 입력 Enter·본문 폭 1280)·AGENTS.md | — | 완료, 자동 시험 통과 | #52 | 완료(main 505fba6) | 완료(0033 적용) | 기본 확인 완료(새 API 로그인 요구·기존 화면 200). 실제 POS 파일은 4-2 |
| STAGE 3 WO-B | 외부 AI(MCP) 도구 공통층: 도구 정의 계약(`mcp/define.ts`: 이름·동의 범위·사업체 권한·표시·입력·처리), 영역별 도구 파일 8개(`mcp/tools/*`), 공통 등록 한 곳(동의 범위→권한·구독→업무→응답 크기 100만 자 한도→쓰기 감사), 도구 파일은 권한을 직접 확인하지 않음(시험). 도구 51개의 이름·입력·동의 범위·권한·표시는 그대로(참고 문서 머리말만 바뀜) | 완료 | 완료, API 시험 통과. 양식 기억 API 도 로그인 확인을 입력 검사보다 먼저(운영 확인에서 400 발견) | 이번 PR | — | — | — |
| STAGE 3 WO-C | AI 업무 확장 계약 | 완료 | 첫 단발 AI 업무 기능과 함께(조건부) | — | — | — | — |
| STAGE 4 | Retail 자체 재조사(15개 관점) [IR-SECOND-AUDIT](../investigations/IR-O4O-RETAIL-CORE-EXTENSION-SECOND-AUDIT-V1.md): STAGE 5 권장 묶음 5개(S5-A 권한·이름 단일 원본, S5-B 협업체 자격·기능 판정, S5-C 기록 계약 보강, S5-D 기반 정리, S5-E 자료 내보내기 등록부). 조사 중 발견한 결함 5건은 바로 고침(자료 묶음 누락 2종, 활동 기록 영어 이름 21개, 내장 AI 영어 도구 이름 11개, PC 넘김 칸 기억, 정지 협업체 공지) | 완료 | 결함 수정만(#53) | #53 | 완료 | 완료 | 기본 확인 완료. 대표자 결정(2026-12-11): 8-1 권장대로, 8-2 4번째 종류 없음(인플루언서 = 가입 회원 누구나 쓰는 개인 크리에이터, 강의 기능 만들지 않음), 8-3 다섯 묶음 모두 |
| STAGE 5 | WO-O4O-RETAIL-CORE-EXTENSION-SECOND-REFACTOR: **S5-D** 기반 정리(사진 판별·이미지 저장소 오류·자료 읽기 → `storage.ts`, `orgFromQuery` → `http/context.ts`, 한국 시간 함수 `time.ts` 한 곳, `webOrigin` → `env.ts` 로 순환 끊기, 외부 AI 도구 목록을 실제 등록과 같은 원본에서·위험 표시는 `confirm` 칸, 매장 전용 공유 콘텐츠 권한 `content.import`). **S5-C** 기록 계약(같은 요청 ID 재사용 판정 `http/idempotency.ts` 하나로, 시험으로 고정). **S5-E** 자료 내보내기 등록부(`exports/`: CSV 만드는 함수·사업체 종류별 파일 목록 한 곳, 결제·협업체 공급 제안·판매 매장 모집·펀딩·캠페인 파일 추가, 사업체 자료 표가 등록부에 없으면 시험 실패). **S5-A** 권한 표 원본을 `packages/shared/src/permissions.ts` 로(웹 메뉴·단추가 같은 표로 판단), 사업체 종류·역할 이름 한 곳, 업무 항목 id 타입, 앱 안 표기 '협동조합'→'협업체'. **S5-B** 협업체 회원 자격·제공 기능 판정 `http/coop-access.ts` 하나(공지·자료·공급 조건·조합가·커뮤니티), 기능 끄기 적용(8-1) | 완료 | 완료, API 340·웹 e2e 62+ 통과 | #54 | 완료(a60959f) | 완료 | 기본 확인 완료(주소·공개 기능 200, 협업체 공지 로그인 요구 401). 운영 확인 필요: 협업체가 기능을 끄고 쓰는 실제 흐름 → 4-2) |
| STAGE 6 | Retail→약국 도입 조사 [IR-RETAIL-TO-PHARMACY](../investigations/IR-O4O-RETAIL-TO-PHARMACY-CORE-EXTENSION-ADOPTION-V1.md)·인계서 [PHARMACY-HANDOVER-CORE-EXTENSION-V1](../operations/PHARMACY-HANDOVER-CORE-EXTENSION-V1.md)(약국 `6660979b`, 읽기만 함): Retail 구조 12개 대조 → 도입 권장 6(협업체 참여 자격 판정 통일·요청 ID 판정 공용 함수·해지 자료 반환 누락 시험·권한 표 단일 원본·외부 AI 공통 경로·라벨 누락 시험), 원칙만 5(모듈 관계·디자인 기준선 방식, 유료 기능 제한 규칙, 한국 시간 함수 강제, 사본 이용 권리), 필요 없음 1(엑셀 칸 기억, 약국이 먼저 있음). 역방향: 폐업 때 조직 표 실행 중 확인을 Retail 해지 파기에 검토. **두 문서는 약국 역도입 개발용 임시 문서**(아래 STAGE 6-후속) | 완료 | — (약국 진행은 약국 세션·대표자 결정) | #55 | 완료(47ab132) | 문서만 | — |
| STAGE 6-후속 | **임시 인계 문서 정리(대표자 지시 2026-12-11).** 약국 O4O 에서 역도입 개발·검증이 끝나면: ① `docs/investigations/IR-O4O-RETAIL-TO-PHARMACY-CORE-EXTENSION-ADOPTION-V1.md`·`docs/operations/PHARMACY-HANDOVER-CORE-EXTENSION-V1.md` 삭제 ② 두 문서를 가리키는 링크 정리(이 표 STAGE 6 행 등) ③ CHECK 에는 '약국 역도입 개발 완료(날짜)'만 간략히 남기고 약국 상세 코드 구조·조사 내용은 남기지 않음(STAGE 6 행·갱신 이력 문구도 줄임). 약국 완료 전까지는 인계에 필요하므로 두 문서를 유지 | — | 대기(약국 개발·검증 완료 확인 뒤) | — | — | — | — |
| STAGE AI-MD | 대화·MCP 중심 Markdown 업무 지식 공통 구조 [IR-AI-MARKDOWN](../investigations/IR-O4O-AI-MARKDOWN-WORKFLOW-ARCHITECTURE-V1.md): 공통 형식(L0)·로더 계약(L1)·평가 방법을 약국과 설계만 공유. 후속 WO 후보 6건(PoC·골든 평가·지식 통합·채널 노출 결함·변경 등급표·CIMD) | 완료 | 지시 대기(PoC 는 심사 승인 뒤 권고) | — | — | — | — |

STAGE 4 에 미리 적어 둘 후보: 웹 메뉴의 사업체 종류·역할 목록이 서버 권한 표(`http/permissions.ts`)와 중복, 업무 모듈 관계 16개 중 공통 함수로 내릴 것, 공개 화면 자료 원천(Source Adapter), 업종 확장 지점(상품 1:1 확장표).

## PlayMCP 최초 등록 준비 (2026-12-15)

- 전용 POST /mcp/play. 공개 홈페이지 제목 검색, 주소 확인, 선택한 홈페이지 공개 상품 검색만 제공한다. 기존 /mcp 및 OAuth는 유지한다.
- Core 계약 변경 없음. 공개 홈페이지 조회 함수를 화면과 공유한다. 시험은 apps/api/test/site.test.ts에 추가했다.
- 아직 하지 않음 — 운영 배포, 실제 공개 상품이 있는 매장으로 결과 대조, 카카오 콘솔 정보 불러오기·비공개 시험·응답시간 측정·심사 신청.
- 심사 접수 후 모두의 AI 매장 서비스를 개발한다. 심사 중 제출본은 유지한다. 구독과 상품 결제는 별개로 취급한다.
- **등록 전 보완(개발 1, PR #108 뒤 별도 PR)**: 카카오 서버 개발가이드(2026.10.06)에 맞췄다.
  - 도구 설명을 영문으로 쓰고 서비스 이름 'O4O Retail(오포오 리테일)'을 넣었다.
  - 응답 글을 마크다운 목록으로 바꿨다. 같은 값은 `structuredContent.rows` 로도 준다.
  - 등록한 뒤 도구를 바꾸면 재심사를 받아야 하므로, 이 보완을 배포한 다음 콘솔에서 '정보 불러오기'를 한다.
- **K1~K8 대조(대표자 지시 2026-12-15)**
  - 회원 역할별로 MCP 를 나누지 않는다.
  - PlayMCP 등록은 **`/mcp/play` 하나**로 한다. 공개 도구는 지금처럼 인증 없이 쓰고, 회원 도구는 나중에 같은 주소에 OAuth와 지연 인증으로 붙인다.
  - 1-22 의 `/mcp/kakao`·`/mcp/shop` 두 주소 안은 이 결정으로 대체한다.
- **PlayMCP 전체 도구(개발 1, 2026-12-15)**: 한 주소에 **17개**(공개 3 + 소비자 문의 2 + workspace + 매장 11, 한도 20). #112 로 13개, 문의 도구 PR 로 17개. 회원 역할로 MCP 를 나누지 않는다.
  - 회원 도구는 `/mcp` 와 같은 도구 정의·등록(buildServer)을 쓴다. 동의 범위·사업체 권한(resolveOrgScope)·쓰기 감사도 같다. PlayMCP 판은 설명·표시 이름만 다르다(`mcp/play-tools.ts`).
  - 기존 ChatGPT `/mcp` 55개 도구와 OAuth 계약은 바꾸지 않았다(기존 시험 그대로 통과).
  - 도구 목록이 바뀌었으므로 카카오 콘솔 '정보 불러오기'는 이 PR 배포 뒤에 한다.
  - Core 계약 변경(넓히기): 외부 AI 연결 종류 `AiChannel` 에 `play` 추가. 소비처 — `AiConnectionStatus.channel`·AI 이용 요약 `connections.play`(API `GET /api/me/ai-connections`·관리자 시스템 상태 화면), 상품 제한 규칙(`AI_CHANNEL_RULES.play` = ChatGPT 와 같음), `mcp.ts` 도구 묶음.
  - 등록 절차(K4, 등록할 때 병합·배포 세션과):
    1. 콘솔에서 임시 등록 → 카카오가 콜백 주소(mcpId 포함)를 메일로 보냄.
    2. 그 콜백으로 `POST /api/auth/oauth2/register` (token_endpoint_auth_method `client_secret_post`, grant_types authorization_code·refresh_token) → client_id·client_secret.
    3. 대표자가 콘솔에 직접 넣는다(채팅 전달 금지). Authorize `https://retailtok.co.kr/api/auth/oauth2/authorize`, Token `…/api/auth/oauth2/token`, Scope `openid profile email offline_access retail:read retail:write ledger:write content:write`.
    4. 운영에 `OAUTH_REDIRECT_ALLOWLIST` 가 있으면 그 콜백을 더한다(대표자 승인).
  - 아직 하지 않음(운영 검증): 실제 PlayMCP 로그인·도구 호출, 응답 시간 측정(평균 100ms·p99 3초), 리프레시 토큰 갱신. → **2026-12-19 현행화**: 로그인·17개 호출·서울 응답 시간 운영 확인. 갱신 토큰은 PlayMCP 가 쓰지 않아 retailtok 접근 토큰 1년(#141)으로 대응.
- **등록 주소 변경(대표자 결정 2026-12-15)**: 신규 서비스 대표 도메인 `retailtok.co.kr` 로 심사를 신청한다. 등록 주소는 **`https://retailtok.co.kr/mcp`**(같은 도구, 호스트로 나눔). 대표 주소 `/mcp/play` 는 시험·되돌리기용으로 남긴다.
  - 아직 하지 않음(운영 검증): 도메인 등록·DNS·인증서·URL 맵(병합·배포, DEPLOY 6-6), retailtok 주소로 콘솔 '정보 불러오기'·비공개 시험. → **2026-12-19 현행화**: 모두 완료(운영 주소로 정보 불러오기·비공개 시험).
- **retailtok 서비스 OAuth 안내 주소(개발 1, 2026-12-16)**: 별도 서비스(APP_SERVICE=retailtok, DEPLOY 6-7)로 전환한 뒤 운영 확인에서 401 이 가리키는 `https://retailtok.co.kr/.well-known/oauth-protected-resource/mcp` 와 인증 서버 안내가 404 였다(ChatGPT `/mcp` 등록 함수에만 묶여 있었음). 안내 주소 등록을 `oauthMetadataRoutes` 로 떼어 retailtok 서비스에서도 낸다. ChatGPT 전용 도메인 확인(`openai-apps-challenge`)은 o4o-retail 서비스에만. PlayMCP 의 입력 오류 안내에서 ChatGPT 문구를 뺐다(ChatGPT 문구는 그대로).
  - 아직 하지 않음(운영 검증): retailtok 카카오 로그인(대표자 설정 `RETAILTOK_KAKAO_CLIENT_ID`·`retailtok-kakao-client-secret`), 시범 매장 자료, 실제 PlayMCP 로그인·호출. → **2026-12-19 현행화**: 카카오 가입·로그인(12-18), 시범 자료(이름 정리 포함), PlayMCP 로그인·호출 모두 운영 확인.
- **공통 MCP 17개(개발 1, 2026-12-16, WO-O4O-RETAIL-COMMON-MCP-FINALIZATION-V1)**: PlayMCP 와 ChatGPT 가 같은 17개 도구 정의·업무 함수·권한·오류·업무 지식을 쓴다. 공개 3·소비자 문의 2 를 `mcp/tools/account.ts` 로 옮겨 `buildServer` 한 곳에서 등록(`play.ts` 는 인증·지연 인증만). 공통 묶음 결과 글은 마크다운(구조화 결과는 JSON), 공개 상품 찾기에도 채널 상품 제한 적용, 고객 문의 알림을 외부 AI 최근 알림에 포함, 묶음 밖 도구를 가리키는 안내 줄은 공통 묶음에서 뺌. ChatGPT `/mcp` 는 `MCP_TOOLSET`(비움=legacy 55개, common=17개)로 고르며 **기본값 legacy — 운영 전환은 대표자 승인 뒤**. 분류·심사 영향·결과 보고는 WO 문서 2·5·7장.
  - 개발 2 기능 연결(2026-12-16, #117 뒤, 도구 수 17 그대로): send_store_message 에 kind(stock_request 구비 요청)·productName·threadId(이어 쓰기), list_my_store_messages 는 대화(entries·storeReplied), list_customer_messages 에 kind 거르기, reply_customer_message 는 여러 번 답하기. save_content_draft 는 공통 묶음에서 orgId 대신 forumSlug 로 일반 회원(포럼 운영자·강사 포함) 포럼 글 초안도 저장(workspace 가 쓸 수 있는 포럼 목록을 알림, legacy 묶음은 orgId 필수 그대로). 포럼 목록 조회를 `community.listForums` 로 떼어 웹 목록과 같이 씀.
  - ChatGPT 도구 계약 고정(2026-12-16): 심사 중 ChatGPT(legacy) 55개 tools/list·instructions 가 고정본(`apps/api/test/fixtures/chatgpt-tools.snapshot.json`)과 같아야 시험이 통과(`test/chatgpt-contract.test.ts`). workspace 의 forums 결과 정의는 공통 묶음에만 붙음. 고정본은 대표자 승인 뒤 재제출 때만 다시 만든다.
  - **ChatGPT 최종 구성 결정(대표자 2026-12-16)**: PlayMCP 와 같은 공통 17개. 55개 심사 결과를 기다리지 않고, 심사본은 전환 시점까지 유지, 전환 전 심사 담당과 취소·변경·재신청 절차 확인. 위 55개 고정 시험은 임시 조치(전환 때 17개 기준으로). ChatGPT 전용 업무 기능은 만들지 않는다.
  - 전환 준비(개발 1, 2026-12-16): 전환 후 ChatGPT tools/list·안내문이 PlayMCP 와 바이트 동일한지 시험, 공통 묶음 결과 한도를 PlayMCP 와 같게(20,000자), 17개 제출 묶음(`integrations/chatgpt-plugin-17`, ZIP `--next`), 심사 환경에서 17개 사례 실제 호출 시험(`test/review-common17.test.ts`). 절차: [CHATGPT-COMMON-17-SWITCH-V1](../operations/CHATGPT-COMMON-17-SWITCH-V1.md). **미실행**: 심사 담당 확인·운영 전환·재신청.
  - PlayMCP 등록·심사 준비(개발 1, 2026-12-16): [PLAYMCP-SUBMISSION-V1](../operations/PLAYMCP-SUBMISSION-V1.md)(콘솔 입력값·대화 예시·시험 문장 7·순서·반려 위험), 영문 도구 설명서 `docs/reference/COMMON-MCP-TOOLS.md`(코드 생성), 점검 스크립트 `scripts/mcp-check.mjs`. 운영 `retailtok.co.kr/mcp` 점검: 형식 기준 전부 통과, 응답 시간은 해외 측정(평균 206~305ms, p99 756ms)이라 국내 재측정 필요. **미실행**: 시범 매장 자료(운영 find_stores 0곳), 콘솔 등록·클라이언트 발급·비공개 시험·심사 요청(대표자), 국내 응답 시간(가비아 뒤).
  - #121 병합·배포 완료(main e5b823e, 운영 `MCP_TOOLSET` 미설정 유지).
  - PlayMCP 응답 속도 검증 보완(개발 1, 2026-12-16, [PLAYMCP-SUBMISSION-V1 8장](../operations/PLAYMCP-SUBMISSION-V1.md#8-응답-속도-검증-2026-12-16-보완)):
    - 카카오 기준 원문 재확인: 서버 개발가이드 "평균 100ms 이내, p99 3,000ms **필수**", 미충족 시 심사 반려될 수 있음. 측정 방식은 비공개(카카오 질문).
    - 서버 처리 시간을 응답 머리글 `Server-Timing`(app·up)으로 싣는다(`/mcp*` 만). 점검 스크립트가 전체·서버·네트워크, 평균·p95·p99, 첫 호출(처음 시작한 인스턴스)을 나눠 낸다. `--call` 로 조회·작성 도구도 잰다.
    - 17개 도구 서버 처리 실측(요청 제한 켬, 900회): 평균 10.5ms·p99 22ms(`test/mcp-timing.test.ts`). 이어진 호출은 기준의 1/5 아래.
    - 위험은 콜드 스타트: 서버 시작 1.1~1.5초(개발 환경). 비용 없는 개선 후보(의존성 묶음 빌드 0.63~0.76초, 컴파일 캐시 0.8~0.9초)는 측정만 했고 적용은 별도 작업.
    - 이미지에 `tools/mcp-check.mjs` 를 넣어 서울 지역 일회용 작업(`retailtok-ops`)으로 국내 측정. 상시 가동(최소 인스턴스 1)은 하지 않았다.
    - **미실행**: 서울 측정·콜드 스타트 표본·Cloud Run 지연 기록(배포 뒤 병합·배포 세션), 회원 도구 운영 측정(가비아 뒤 토큰 필요), 시작 시간 줄이기 적용. → **2026-12-19 현행화**: 서울 측정 통과, 처음 시작 판단 완료(새 인스턴스 첫 처리 51ms, 시작 확인 모두 첫 시도 성공) → 최소 인스턴스·시작 시간 줄이기 없이 진행(반려 때만). 회원 도구 운영 측정은 비공개 시험 실동작으로 갈음.
  - 콘솔 등록 준비(개발 1, 2026-12-16, [PLAYMCP-SUBMISSION-V1 5장](../operations/PLAYMCP-SUBMISSION-V1.md#5-순서-담당)):
    - 진행: 운영자 지정·약관 게시 완료(대표자), 해지·환불 링크 숨김(#126), 시범 매장 생성(o4o-demo, 병합·배포). 운영 공개 도구 3종을 시범 매장으로 확인했다(서버 처리 평균 13~17ms). 콘솔 '정보 불러오기' 17개 성공(대표자).
    - 막힌 점: OAuth 임시 등록에 Client ID·Secret 이 필수인데, 콜백의 mcpId 는 등록 뒤에 나온다.
    - 해결 순서: 임시 콜백(`…/applied-mcps/pending/…`)으로 클라이언트 A 를 만들어 등록 → 메일로 받은 실제 콜백으로 클라이언트 B 를 만들어 콘솔 값을 교체한다. 기존 등록 주소를 그대로 쓰고 코드·환경변수·ChatGPT OAuth 는 바꾸지 않는다. Secret 은 대표자 터미널에서만 본다.
    - 비공개 시험 재검토: 지연 인증은 PlayMCP AI 채팅에서 아직 지원되지 않는다(카카오 가이드). 그래서 외부 AI(도구함 + Claude·ChatGPT)로 시험하고, 안 되면 지연 인증을 잠시 끄고 AI 채팅으로 시험한다. 토큰과 함께 부르는 목록·공개 도구 시험을 `play.test` 에 추가했다.
  - 비공개 시험 진행(2026-12-17): 임시 등록 완료(mcpId 126885898037104743, Online·도구 17), 클라이언트 B 교체, 도구함 추가 → retailtok 로그인 화면까지 정상. 시범 경영자 로그인이 비밀번호 불일치로 막힘: 처음 짐작(비밀값 끝 줄바꿈)은 병합 세션 확인으로 아님(비밀값 24자·seed 로그인 200), `--fix-passwords` 는 실행하지 않음. 그래도 seed 가 비밀번호를 다듬어 쓰게 하고, `--fix-passwords`(미리보기 → `--apply`)로 그 비밀값으로 만든 시범 계정 두 개만 다듬은 값으로 맞춘다(다른 비밀번호 계정은 손대지 않음).
  - 두 번째 시도의 '처리하지 못했습니다'는 AI 연결 로그인 화면 만료로 확인: 인가 서버가 로그인 화면 주소에 서명·만료 시각(연 뒤 10분)을 붙이고, 만료 뒤 로그인하면 `{error:'invalid_signature'}`(message 없음)로 거절해 화면이 기본 문구를 보였다. 로그인 화면이 이 경우 '10분이 지나 만료' 안내와 '연결 다시 시작'(같은 연결 요청으로 새 로그인 화면) 단추를 보이고, 요청 제한(429)·이메일/비밀번호 불일치도 한글로 안내하게 고침(e2e `consent.spec` 만료 시험). 사용자 안내: PlayMCP 도구함에서 다시 추가해 새 로그인 화면을 연 뒤 바로 로그인.
  - 로그인 실패의 실제 원인: 시범 계정 비밀번호는 Secret `retailtok-seed-password`(24자) 값인데 다른 비밀번호로 여러 번 시도 → 로그인 시도 제한에 걸려 메시지 없는 응답. 24자 값으로 로그인·동의 정상(2026-12-17). 이어 '허용' 뒤 PlayMCP 의 토큰 교환이 401(Cloud Run 기록 `POST /oauth2/token 401`): 클라이언트 B 는 본문 방식(client_secret_post)으로 등록했는데 PlayMCP 는 다른 방식으로 보낸 것으로 판단. retailtok 서비스에서만 토큰·폐기·조회 요청의 비밀값을 헤더·본문 어느 쪽으로 보내도 등록 방식 자리로 옮겨 받게 함(o4o-retail·ChatGPT OAuth 계약은 그대로)(`http/oauth-client-auth.ts`, 시험 `oauth-client-auth.test.ts`). 비밀값 확인은 인증 서버가 그대로 한다. 배포 뒤 다시 '인증하기'로 확인 필요(그래도 401 이면 콘솔 Secret 불일치 → 클라이언트 재발급).
  - #137 배포 뒤 운영에서 PlayMCP 연결 성공(2026-12-17): 경영자 계정 로그인·동의·토큰 교환 정상, "O4O 시범매장 상품 목록 보여줘" → workspace·list_listings 성공(상품 8개·판매가). 시험 문장 10개·소비자 계정 시험은 진행 중.
  - 비공개 시험 1차 결과(2026-12-17, 경영자): 1 성공. 2 는 AI 가 검색어 '상품'을 넘겨 빈 결과 → '상품'·'전체' 같은 말이면 공개 상품 전체를 보이게 고침. 5~8·10 은 workspace 401: 연결 1시간 뒤 접근 토큰 만료, PlayMCP 가 갱신 토큰으로 새로 받지 않음(운영 기록에 /oauth2/token 갱신 요청 없음). PlayMCP 공개 안내에도 제공자 토큰 갱신·재인증 동작은 없음. retailtok 만 접근 토큰 1년으로 늘림(며칠·몇 주 쓰지 않아도 끊기지 않게, resource 없는 불투명 토큰 `accessTokenExpiresIn` 과 resource 토큰 모두). 연결 해제·탈퇴는 /mcp 가 호출마다 동의를 확인해 바로 401(시험 oauth-client-auth). o4o-retail(ChatGPT)은 1시간 그대로. 9 는 AI 가 할인 내용을 먼저 물음(정상). 3·4(소비자)는 남음. 카카오 문의: PlayMCP 가 갱신 토큰을 언제 쓰는지. **원인 확정(운영 DB, Client B 미리보기 12-17)**: 갱신 토큰 1건 발급됨(scope 에 offline_access 포함) → 우리는 갱신 토큰을 줬고 PlayMCP 가 만료 뒤에도 쓰지 않음. 같은 미리보기의 접근 토큰 0건·호출 상태 0건은 저장 방식 때문이 아님(불투명 접근 토큰도 해시로 한 줄씩 저장되고 /mcp 가 그 줄을 본다). 조회 시점에 그 줄이 남아 있지 않았던 것이고 정확한 경위는 미확인(배포 뒤 재연결 시험 때 다시 본다). #141(1년 토큰) 배포 완료.
  - retailtok 카카오 로그인(2026-12-17): retailtok 전용 카카오 앱(ID 1699394, 비즈 앱) 대표자 설정 완료 — 리다이렉트 `https://retailtok.co.kr/api/auth/callback/kakao`, 닉네임·이메일 필수, 연결 해제 웹훅 POST `https://retailtok.co.kr/api/kakao/unlink`. deploy-retailtok.yml 에 `RETAILTOK_KAKAO_APP_ID`(숫자 검사)+`retailtok-kakao-admin-key` 연결 추가(o4o-retail 과 같은 방식, 코드 변경 없음). **운영 확인 전**: 카카오로 가입·로그인, 웹훅 테스트 200.
  - 노출된 클라이언트 A(gQlzip…, pending 콜백) 운영에서 삭제 완료(oauth-client-remove --apply, 2026-12-17, 딸린 동의·토큰·이용 기록 0건).
  - 시험용 클라이언트 `probe-dev1`(2026-12-17 재현용 등록)은 시험 뒤 oauth-client-remove 로 지운다. → **2026-12-19 삭제 완료**(옛 B·노출 클라이언트와 함께).
  - 노출 클라이언트 폐기(2026-12-17): 대표자가 만든 PlayMCP 클라이언트 A 의 Secret 이 채팅에 보여 쓰지 않고 새로 만든다. 운영 명령 `oauth-client-remove`(두 서비스 공통, `--client <id>` 미리보기 → `--apply`, 딸린 토큰·동의는 외래 키로 함께 삭제, 비밀값은 읽지·내지 않음)를 추가했다. **미실행**: 병합·배포 뒤 retailtok-ops 로 미리보기 → 적용(병합·배포 세션·대표자).
  - 17개 실제 사용 검증 준비(개발 1, 2026-12-17, 대표자 지시 '공개 3·회원 14 실제 사용 검증 완료'):
    - 4장 시험 문장을 10개로 늘려 17개 도구를 모두 한 번씩 쓰게 했다(판매 상품 추가·발주 목록·글 초안·거래명세서 정리 추가). 시범 매장 판매가를 크게 바꾸지 않게 7,000원 → 1,600원.
    - 리허설 시험 `playmcp-demo17.test`: retailtok 서비스 /mcp, 시범 매장 자료, 카카오와 같은 연결(비밀값 클라이언트·resource 없음·콘솔 Scope)로 문장 순서대로 17개 실제 호출, 통과.
    - **미실행**: 운영에서 PlayMCP 연결로 같은 문장 시험(대표자, 클라이언트 A·B 뒤). 결과를 받으면 도구별 통과를 여기 적는다. → **2026-12-19 완료**: 10문장·17개 도구·거절 3문장 모두 정상(PLAYMCP-SUBMISSION-V1 5-5).
  - 실제 운영 미검증: 회원 도구 운영 전수·국내 응답 시간·카카오 콘솔 OAuth 임시 등록·비공개 대화, ChatGPT 17개 전환(승인 후). → **2026-12-19 현행화**: ChatGPT 17개 전환(승인 후)만 남음. 나머지는 운영 확인.
  - 운영 확인(2026-12-16, 병합·배포 세션): #116 배포 뒤 retailtok.co.kr 의 보호 리소스·인가 서버·openid 안내 200(주소가 retailtok.co.kr), openai-apps-challenge 404, tools/list 17. o4o-retail.co.kr 안내 주소는 배포 전과 같음.
  - 운영 확인(2026-12-16, #118 배포 뒤): 병합 전·후 코드의 ChatGPT 55·일반 62 도구 목록·설명·스키마·안내문 동일(MCP_TOOLSET 미설정). retailtok.co.kr/mcp 와 o4o-retail.co.kr/mcp/play 17개 정의 동일, 결과 글 마크다운(입력 오류도 마크다운).
  - 사진 흐름(대표자 결정 1A, 외부 AI 가 사진을 읽음): search_products·search_public_products·create_order_draft 설명에 '사진이면 먼저 바코드·상품명을 읽어 넘긴다'를 넣음.

| K | 내용 | 상태 |
| --- | --- | --- |
| K6 일부 | 매장 찾기(이름)·홈페이지·공개 상품 검색 | **#108 완료** |
| K2 일부 | annotations 다섯 가지, 응답 크기 제한, 공개 정보만 | **#108 완료** |
| K2 설명 | 서비스 이름 영·국문 병기, 마크다운 응답 | 등록 전 보완 PR |
| K1 | 연결 종류 `play`(콜백이 모두 `playmcp.kakao.com/api/v1/applied-mcps/…` 인 클라이언트). PC 도구 제외, ChatGPT 와 같은 상품 제한 | **PlayMCP 전체 도구 PR** |
| K3 | `resource` 없는 불투명 토큰을 저장된 토큰 표에서 확인(만료·폐기·동의·클라이언트 차단), PlayMCP 클라이언트 것만. `/mcp` JWT 도 받음. 대표 주소 `/mcp` 는 그 토큰을 받지 않음 | **PlayMCP 전체 도구 PR** |
| 지연 인증 | 토큰 없이 도구 목록·공개 도구, 회원 도구 호출은 401(WWW-Authenticate). 만료·틀린 토큰은 401 | **PlayMCP 전체 도구 PR** |
| K4 | 비밀값 있는 클라이언트(client_secret_post) 동적 등록 → 코드 흐름 시험 통과. 운영 등록은 아래 '등록 절차' | 절차 정리, 실행은 등록 때 |
| K2 회원 도구 | workspace, get_today_tasks, search_products, list_listings, add_listings, update_listing_price, list_orders, create_order_draft, prepare_trade_document(AI OCR: AI 가 사진을 읽어 값 전달), save_content_draft. 설명은 영문 요약+서비스 영·국문 이름+원래 입력 규칙(1024자 이하), 표시 정보 5가지, 응답 20,000자 한도 | **PlayMCP 전체 도구 PR** |
| K6·K7 문의 | 소비자 send_store_message·list_my_store_messages(로그인 회원, 사업체 없음), 매장 list_customer_messages·reply_customer_message(messages.read/write). 표·업무 함수·화면은 개발 2(#113), MCP 도구는 개발 1. 매장 문의 도구는 Claude 등 일반 연결에도 들어가고 ChatGPT 제출본에서는 뺀다 | **문의 도구 PR**(전체 17개) |
| K5 | 제3자(카카오) 제공 안내 문구 | 동의 화면과 함께(개발 2) |
| K8 | 문서·응답 속도 측정 | 등록 시험 때 측정 |
