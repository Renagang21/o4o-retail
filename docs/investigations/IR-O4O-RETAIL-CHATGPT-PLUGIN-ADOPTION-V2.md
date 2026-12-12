# IR-O4O-RETAIL-CHATGPT-PLUGIN-ADOPTION-V2 — 약국 ChatGPT 플러그인 성과 조사와 Retail 도입 범위

- 작성: 2026-12-11, 개발 세션
- 조사 대상
  - Retail: main `91fd1d1`
  - 약국 O4O: `o4o-platform` `6660979b`, **읽기만 함**
  - OpenAI 공개 문서: developers.openai.com/plugins, 2026-12-11 확인
- 이 문서가 다루는 산출물: 1 약국 조사, 2 Retail 현재 상태, 3 도입 필요사항, 4 MCP 도구 전체 목록과 누락 업무
- 다른 산출물이 있는 곳
  - 5 추가 개발 WO: [WO-O4O-RETAIL-CHATGPT-PLUGIN-V2](../work-orders/WO-O4O-RETAIL-CHATGPT-PLUGIN-V2.md)
  - 6~9 연결 시험·심사 환경·대표자 조치·제출 목록: [CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2](../operations/CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2.md)
  - 10 통합 TODO: CHECK 1-11장
- 공개 저장소 원칙
  - 약국 저장소는 비공개이므로 약국 코드의 파일 위치나 약점 위치는 적지 않습니다.
  - 약국이 겪은 일은 OpenAI·ChatGPT의 동작과 그에서 얻은 원칙으로만 적습니다.

## 0. 결론

1. **Retail은 처음부터 계획한 구조를 이미 갖추고 있습니다.** 플러그인 1개, 공통 MCP 1개, 사용자 자기 계정 연결, 호출할 때마다 사업체 권한 판정 구조입니다. 협업체가 늘어나도 도구·OAuth·심사는 바뀌지 않습니다(CHECK 1-8·1-10 시험). 약국처럼 앱을 2개로 나눌 이유가 없습니다.
2. **"MCP와 도구가 있다"와 "ChatGPT에서 실제로 쓰고 심사를 통과한다" 사이에는 아직 빈 곳이 있습니다.** 약국이 실제 연결과 심사에서 겪은 문제를 기준으로 보면, Retail에 남은 빈 곳은 다음과 같습니다.
   - **갱신 토큰:** `offline_access`를 알리지 않아, 1시간 뒤 다시 로그인해야 할 가능성이 있습니다.
   - **응답 형식:** 구조화 결과(structuredContent·outputSchema)가 없습니다.
   - **도구별 인증 표시:** `securitySchemes`, `mcp/www_authenticate`가 없습니다.
   - **연결 해제:** 해제해도 갱신 토큰이 남습니다.
   - **동의 화면 문구:** 실제 범위와 다르게 적혀 있습니다.
   - **제출 패키지:** skill, 분류 이름, baseScopes를 OpenAI 최신 형식에 맞춰야 합니다.
   - **심사 환경:** 약관 동의 기록과 판매 자료가 없습니다.
   - **Dec-9 제출 문서:** 코드와 다른 문장이 16곳 있습니다.
3. **업무 도구는 51개로 대부분의 업무 영역을 다룹니다.** 그래도 ChatGPT로 하기 좋은데 빠진 업무가 있습니다. 발주 초안 고치기, 발주 분석, 오늘 처리할 일, 공급 제안 보기, QR 목록, 직원 호출 처리, 공급자 모집 초안입니다. 이 가운데 **7개만 첫 제출 전에 넣기**를 권합니다.
   - 첫 제출 전에 넣는 이유: 게시 뒤 추가한 도구는 승인 전까지 보이지 않고 재심사를 받아야 합니다.
   - 위험한 일(발주 보내기, 게시, 승인, 결제)은 지금처럼 웹에서만 합니다.
4. **위젯은 첫 제출에서 만들지 않습니다.** OpenAI 위젯 origin 변경(12/15 마감)은 위젯을 쓰는 앱에만 해당하므로 Retail은 대상이 아닙니다.
5. **막힌 일은 대표자 쪽 준비입니다.** 개발로 해결할 수 없습니다(조직·사업자 인증, 도메인 토큰, 심사 계정 비밀번호, 시연 영상, 정부 표준약관·개인정보 정비). 자세한 내용은 운영 문서 3장에 있습니다.

---

## 1. 약국 플러그인 개발 성과 조사 (산출물 1)

### 1-1. 무엇을 만들었고 어디까지 갔나
| 항목 | 약국 결과 |
| --- | --- |
| 공개 앱 | 첫 앱 「O4O Service Connect」는 2026-11-28 ChatGPT 플러그인 목록에서 노출을 확인했습니다. 두 번째 앱 「O4O Pharmacy」는 심사 결과를 기다리고 있습니다(결과는 미확인). |
| 앱이 2개가 된 이유 | 포털이 "MCP 주소 하나 = 앱 하나"를 강제하기 때문입니다. 같은 주소를 두 앱에 쓰면 연결이 거부됩니다. 그래서 MCP 경로, OAuth 발급자, 토큰 대상(resource)을 앱마다 나눴습니다. |
| 도구 | 공개 도구 62개를 등록 한 곳에서 관리합니다. 쓰기 도구도 항상 목록에 올리고, 권한은 호출할 때 판정합니다. 진입 도구(작업공간 목록) 하나와 `workspaceId` 인자를 씁니다. |
| 표시 분포 | 읽기 37, 덮어쓰기 14(그중 외부 접근 2), 일반 쓰기 9, 외부 접근만 2. 모든 도구가 같은 요청 반복에 안전합니다(요청 ID 24시간 재사용). |
| 응답 | 사람용 글과 구조화 결과(structuredContent)를 함께 보냅니다. outputSchema는 열린 객체(passthrough)로 둡니다. 닫힌 객체로 두면 결과가 거부된 적이 있습니다. |
| 오류 안내 | 오류 코드 약 150개마다 다음 할 일과 이동할 화면 주소를 정했습니다. 인증 오류에는 `_meta["mcp/www_authenticate"]`를 붙입니다. |
| 업무 지식 | 응답 안에 업무 안내(업무 20종과 오늘 날짜)를 넣습니다. 규칙이 바뀌면 도구 설명 대신 응답 내용을 고칩니다. 설명이 바뀌면 재심사를 받아야 하기 때문입니다. |
| 위젯 | 목록 위젯 1종이고 읽기 전용입니다. 외부 접근은 허용하지 않습니다. |
| 쓰기 안전장치 | 요청 ID 재사용 판정, 기대 버전 확인, 미리보기 뒤 확인하는 두 단계를 씁니다. 최종 확정은 웹에서 합니다. 쓰기 한도는 연결당 하루 100건, 사용자당 하루 300건입니다. |
| 요청 한도 | 연결 ID 기준 분당 60건이고, 카운터는 DB로 여러 서버가 공유합니다. IP 기준으로는 인증 실패만 셉니다. ChatGPT는 공용 IP에서 요청하기 때문입니다. |
| PC 업무 | 정해진 비동기 업무 4종을 작업 ID로 처리합니다. 결과가 애매하면 '검토 필요'로 남기고 자동으로 다시 시도하지 않습니다. |
| 심사 계정 | 운영 환경의 공개 Demo 계정(매장·공급자)을 썼습니다. 심사 자료에는 `[ChatGPT 심사]` 접두어를 붙였습니다. 삭제 절차는 **자료를 만들기 전에** 확정했습니다. |
| 시연 영상 | 2026-12-02에 녹화했습니다. 검색 사례 하나가 실패했는데, 다시 찍지 않고 영상 설명에 결함과 수정 사실을 밝혔습니다. |
| 제출 자료 | 서버 도구 목록의 스냅숏으로 제출 자료를 만들고, 시험 2개가 두 자료가 같은지 확인합니다. |
| 게시 뒤 변경 | 변경을 A~D로 나눕니다. 도구나 입력 모양이 바뀌는 변경(C)과 설명이 바뀌는 변경(D)은 묶어서 재심사를 받습니다. |

### 1-2. 실제 연결·심사에서 겪은 문제 (Retail이 반복하지 않을 것)
| # | 겪은 일 | 원인 | 약국 해결 | Retail 원칙 |
| --- | --- | --- | --- | --- |
| P1 | 다시 연결해도 기능 권한이 늘지 않았습니다. | ChatGPT는 처음 등록할 때 정한 scope만 계속 요청하고, step-up(추가 권한 재요청)을 하지 않습니다. | 기능 허용을 scope로 나누던 설계를 버렸습니다. 로그인 한 번으로 위임하고, 호출할 때 권한을 판정합니다. | 업무 권한은 사업체 역할 표로 판정합니다(이미 그렇게 함). scope는 큰 묶음으로만 쓰고, 처음 연결할 때 모두 요청하게 합니다(WO W1-2). |
| P2 | 게시한 앱의 전체 사용자가 `invalid_client`로 연결하지 못했습니다. | 게시한 앱은 DCR로 받은 client_id 하나를 모든 사용자가 함께 씁니다. 그런데 오래된 client 등록을 자동으로 지웠습니다. | 자동 삭제를 없앴습니다. 모르는 client_id가 허용된 콜백과 함께 오면 다시 등록합니다. | Retail에는 client를 지우는 정리 작업이 없습니다(확인함). 앞으로도 두지 않는다는 규칙을 문서와 시험으로 고정합니다(W1-5). |
| P3 | 포털이 "이 MCP 주소는 다른 앱이 쓰고 있다"며 연결을 막았습니다. | 주소 하나가 앱 하나에만 연결되기 때문입니다. | 앱마다 경로, 발급자, 토큰 대상을 나눴습니다. | Retail은 앱 1개·주소 1개입니다. `/mcp`를 개발용이나 다른 앱 등록에 재사용하지 않습니다. 등록 항목은 정식 1개만 둡니다. |
| P4 | 고정 콜백 주소를 쓰지 못했습니다. | ChatGPT는 RFC 9207 `iss`를 지원한다고 알린 서버에만 고정 콜백을 씁니다. | 성공, 거부, 오류를 포함한 모든 되돌림 주소에 `iss`를 붙였습니다. | Better Auth가 `authorization_response_iss_parameter_supported: true`를 알립니다(확인함). 오류 경우에도 붙는지 시험으로 확인합니다(W1-4). |
| P5 | PKCE·토큰 값이 막혔습니다. | 전역 SQL 주입 필터가 토큰 문자열을 오탐했습니다. | 토큰 칸을 필터 예외로 뺐습니다. | Retail에는 전역 문자열 필터가 없습니다. 앞으로 WAF(Cloud Armor 등)를 붙일 때 `/api/auth/oauth2/*`를 오탐하는지 확인합니다(배포 체크리스트에 추가). |
| P6 | 정상 사용자가 요청 한도에 걸렸습니다. | 라이브러리 기본 IP 한도에 ChatGPT의 공용 IP가 먼저 걸렸습니다. | 연결 기준 한도로 바꿨습니다. | Retail은 이미 사용자+연결 기준이고 IP 한도는 인증 실패에만 씁니다(CHECK 1-9). 그대로 유지합니다. |
| P7 | 도구 표시를 지적받았습니다. | 사용자가 준 이미지 URL을 서버가 가져오는 도구를 외부 접근 아님으로 표시했습니다. 이전 값이 남지 않는 덮어쓰기를 "확인 절차가 있다"는 이유로 위험 아님으로 표시했습니다. 특정 외부 서비스를 먼저 쓰라고 유도하는 문구도 있었습니다. | 실제 동작대로 다시 표시했고, 문구를 중립으로 바꿨습니다. | 표시는 실제 동작으로 정합니다. Retail에서 바로잡을 곳은 2-1의 #2~#5입니다(W2-4). |
| P8 | 사유 없이 "더 검토가 필요하다"는 판정이 9건 나왔습니다. | 대시보드 자동 판정입니다. | 도구마다 목적, 권한, 외부 접근, 변경 범위, 확인 절차를 코드 근거와 함께 정리한 설명 자료를 만들었습니다. | 제출 전에 도구별 근거표를 코드에서 자동으로 만듭니다(W4-4). |
| P9 | 설명이 서로 다른 도구가 9개 있었습니다. | OpenAI가 승인한 버전의 메타데이터를 계속 쓰기 때문입니다. | 도구 입력 오류 안내에 "앱 설정에서 새로 고침"을 넣었습니다. | 그대로 도입합니다(W2-5). |
| P10 | 녹화할 때 검색 하나가 실패했습니다. | 따옴표와 어순까지 한 덩어리로 검색했습니다. | 검색 처리를 고쳤고, 영상 설명에 밝혔습니다. | 녹화 전에 시험 사례 8개를 심사 계정으로 실제 ChatGPT에서 먼저 돌려 봅니다(운영 문서 1장). |
| P11 | 개발용 등록 항목이 3개 생겼습니다. | 시험할 때마다 앱을 새로 등록했습니다. | 정식 항목 1개만 남겼습니다. | 개발자 모드 시험은 "Add custom MCP server"로 하고, 제출 등록은 1번만 합니다. |
| P12 | 연결을 해제해도 저장된 자료가 남았습니다. | 설계상 그렇게 했습니다. | 처리방침에 적었습니다. | Retail도 처리방침과 연결 안내에 밝힙니다(W6). |

### 1-3. 약국 성과 분류 (산출물 3의 기준)
| 분류 | 항목 |
| --- | --- |
| **그대로 도입** | 인증 오류의 `_meta["mcp/www_authenticate"]` · 도구별 `_meta.securitySchemes` · 도구 입력 오류 안내에 "앱 설정에서 새로 고침" · 모든 되돌림 주소에 `iss`(시험으로 확인) · 서버 도구 목록에서 제출 자료를 기계적으로 만들고 시험으로 일치 확인 · 녹화 전 실제 질의 리허설 · 정식 등록 항목 1개 · 심사 자료 삭제 절차를 먼저 확정 |
| **수정 도입** | 동의 화면: 로그인 계정 표시, 다른 계정으로 로그인, 범위 설명을 실제 도구에 맞춤(Retail 브랜드·역할) · 구조화 결과: Retail 응답에 맞춘 열린 outputSchema · 긍정 5·부정 3 시험 사례와 영상 대본: Retail 업무로 다시 씀 · 심사 자료 스크립트: Retail은 공개 Demo 계정 대신 `review-seed`로 만든 전용 사업체를 씀 · 콜백 주소 제한: Retail은 Claude 등 다른 AI 커넥터도 받으므로 허용 목록을 배포 변수로 둠 · 만드는 도구의 요청 ID 재사용 판정: Retail 공용 `http/idempotency.ts` 사용 |
| **원칙만** | 변경 A~D 분류와 재심사 절차 · 표시 판정 기준(외부 URL을 가져오면 외부 접근, 이전 값이 사라지면 위험) · 규칙은 설명이 아니라 응답에서 안내 · 개인정보 고지 문안 · 하루 쓰기 한도(Retail은 분당 한도를 이미 씀. 실제 사용량을 본 뒤 결정) · 목록 결과에 전체 수와 더 있음 여부 |
| **Retail 기존 유지** | 앱 1개·주소 1개·발급자 1개 · 연결 기준 요청 한도와 DB 공유 카운터 · 도메인 확인 주소 · 사업체 ID 필수와 공통 등록부의 권한 판정 · 사람 확인이 필요한 도구(`confirm:'screen'`)는 24시간 확인 대기 · PC 업무는 작업 ID로 비동기 처리 · 구독 만료 안내에 결제 권유 없음 · 응답 크기 한도 · 쓰기 감사 기록 · 위젯 없음 |
| **불필요** | 앱 2개를 함께 운영하는 구조(공개용·업종용 리소스 공존 코드) · 운영자 전용 MCP · 병원·환자 관련 처리 · 개인 메일 위임 · 옛 동의 범위 호환 · 격리 데모 Compose(약국도 공개 배포까지 가지 못함) · 특정 업종용 작업공간 접두어 |

---

## 2. Retail 현재 플러그인 준비 상태 (산출물 2)

### 2-1. Dec-9 제출 문서·플러그인 파일과 코드가 다른 곳
| # | 위치 | 문서 내용 | 실제 코드 |
| --- | --- | --- | --- |
| 1 | READINESS 영역별 개수 | 공통 13 / 매장 21 | 공통 12 / 매장 22. PR #54에서 `list_supplier_contents`가 매장 전용 권한 `content.import`로 바뀜 |
| 2 | READINESS 표시 | 모든 도구가 외부 접근 아님 | `request_pc_task`, `run_pc_procedure`는 외부 접근(openWorld) true |
| 3 | READINESS 표시 | 덮어쓰기 9개 | 10개(`decide_recruitment_application` 포함) |
| 4 | APP-SUBMISSION | 쓰기 도구는 모두 반복 요청에 안전 | `add_listing`, `apply_recruitment`, `submit_improvement_request`, `decide_recruitment_application`은 idempotent false |
| 5 | READINESS | 삭제 도구 없음 | `save_product_guide`에 빈 본문을 보내면 그 언어 안내가 지워짐(덮어쓰기 표시는 맞음) |
| 6 | APP-SUBMISSION, MCP-TOOLS 머리말 | 동의 화면에서 범위를 고름 | 요청된 범위를 보여 주고 허용·거부만 받음(CHECK 4장에도 "문서와 다름"으로 기록됨) |
| 7 | READINESS 시험 질문 9 | 거래장 범위에 동의하지 않으면 다시 연결하라고 안내 | 사용자가 범위를 뺄 수 없음. ChatGPT가 처음부터 일부만 요청할 때만 재현됨 |
| 8~11 | 동의 화면 범위 설명 | `retail:read`는 상품·주문 초안 보기, `retail:write`는 취급상품·주문 초안, `ledger:read`는 거래장만, `content:write`는 콘텐츠 초안만 | 실제로는 공급자 발주·협업체·모집·운영 요약 보기, 가격·재고 수정·공급 상품 일괄 등록·모집 신청·결정 요청·상품 안내 저장, POS 판매·재고, 홈페이지 초안까지 포함 |
| 12 | APP-SUBMISSION | 위험 작업은 발주 제출·PC 확인·결제 | 사람 확인 도구는 모집 결정, PC 업무, PC 절차 3개 |
| 13 | review-seed 머리말 | 심사 환경은 APP-SUBMISSION 5장 | 실제 위치는 READINESS 6장 |
| 14 | CHECK 1-장 | 도구 47개 | 51개 |
| 15 | plugin.json 추천 질문 3 | 가장 많이 팔린 상품 | 판매 자료가 필요한데 심사 환경에는 POS 자료가 없음 |
| 16 | APP-SUBMISSION | 메뉴 이름 "외부 AI 연결" | 화면 이름은 "AI 연결" |

→ 고칠 방법: Dec-9 두 문서는 이 V2 문서들로 대체한다는 표시를 붙입니다(이번 PR). 개발이 끝나면 제출 문서를 코드에서 다시 만듭니다(W4).

### 2-2. 연결·인증 (Better Auth 1.7.29 oauth-provider)
| 항목 | 상태 | 판정 |
| --- | --- | --- |
| 인증 서버 메타데이터(루트형·경로 삽입형·OIDC), S256 PKCE, `iss` 지원 표시 | 있음 | 맞음 |
| 보호 리소스 메타데이터(RFC 9728) `/mcp` | 있음. `scopes_supported`는 MCP 범위 7개뿐이고 `offline_access`가 없음 | **빈 곳**: 갱신 토큰은 `offline_access`를 요청받을 때만 줌. ChatGPT가 이 범위를 요청하지 않으면 1시간 뒤 다시 로그인해야 함(실제 동작 미확인) → W1-1 |
| DCR(인증 없는 등록), 기본 리소스 `/mcp`, 시간당 300회 | 있음 | 맞음. 콜백 주소는 제한 없이 받고 동의 화면이 경고함 → W1-6에서 허용 목록 검토 |
| 접근 토큰: JWT, 대상(aud) 확인, 1시간 | 있음 | 맞음 |
| 호출마다 동의·client 차단 확인, 토큰 범위와 현재 동의 범위의 교집합만 사용 | 있음 | 맞음(약국 P1 교훈과 같은 방향) |
| 401 + `WWW-Authenticate`(resource_metadata) | 토큰이 없거나 틀리거나 해제됐을 때 있음. **토큰 사용자를 찾지 못한 경우는 헤더가 없음** | 작은 빈 곳 → W1-3 |
| 연결 해제 | 웹 "AI 연결"에서 동의를 지움. **갱신 토큰은 남음**(`/mcp` 사용은 막힘) | 빈 곳 → W1-3 |
| 회원 탈퇴 | 접근·갱신 토큰과 동의를 모두 지움 | 맞음 |
| 도메인 확인 `/.well-known/openai-apps-challenge` | 있음(값이 없으면 404) | 대표자가 토큰을 받아 배포 변수에 넣어야 함 |
| `mcp.json` | 주소 4개와 `client.mode: dcr` | **`baseScopes` 없음** → W1-2 |
| 동의 화면 | 요청 도메인 표시, 처음 보는 주소면 경고, 허용·거부 | 로그인 계정 표시·계정 전환이 없고, 범위 설명이 실제와 다름 → W1-7 |

### 2-3. MCP 전송·공통층
- 전송: 상태 없는 Streamable HTTP. POST `/mcp`, JSON 응답. GET·DELETE는 405. SDK 1.32.2.
- 공통 등록: 동의 범위 → 사업체 권한·구독 → 업무 → 응답 크기 100만 자 한도 → 쓰기 감사(STAGE 3 WO-B).
- 요청 한도: 사용자+연결 120/분, 사용자 합계 300/분, 틀린 토큰 10/분, 인증 실패 IP 600/분, 인스턴스 6000/분.
- 응답: `content:[{type:'text', text: JSON}]`만 있습니다. **structuredContent·outputSchema·`_meta`는 없습니다.** OpenAI가 outputSchema를 권장하므로 W2-1에서 넣습니다.
- 사업체 고르기: `workspace` 도구가 소속별 orgId·종류·역할과 쓸 수 있는 도구를 알려 줍니다. 나머지 도구는 모두 orgId를 꼭 받습니다. 사용자가 사업체 이름으로 말할 때 ChatGPT가 orgId로 잘 바꾸는지는 실제 시험에서 확인합니다.

### 2-4. 심사 환경 스크립트 `review-seed.ts`
- 만드는 것: 협업체 A·B, 매장, 공급자, 가상 상품 4종, 매장 구독 180일. 미리보기가 기본이고, 운영자 권한은 만든 뒤 회수합니다.
- **위험 1:** 사업체를 만들 때 사업 참여 약관 동의가 필요합니다. 지금은 그 약관이 '전체 회원' 대상으로 잘못 등록되어 있어 통과합니다. 정부 표준약관 정비로 약관 대상을 바로잡으면 스크립트가 실패합니다 → W5-1
- **위험 2:** 심사 계정의 약관 동의 기록을 만들지 않습니다. 그래서 OAuth 연결 도중 약관 동의 화면이 먼저 나올 수 있습니다 → W5-1
- 판매(POS)·거래장·콘텐츠·공급자 공유 자료·협업체 공지·고객 호출 자료가 없어서 긍정 사례를 만들 수 있는 범위가 좁습니다 → W5-2

---

## 3. 약국 대비 Retail 도입 필요사항 (산출물 3)

| # | 도입 항목 | 분류 | Retail 상태 | WO |
| --- | --- | --- | --- | --- |
| A1 | 갱신 토큰이 실제로 나오게 하기(`offline_access` 알림·요청) | 수정 도입(약국은 SDK 방식, Retail은 Better Auth 방식) | 빈 곳 | W1-1·W1-2 |
| A2 | scope를 기능 권한으로 쓰지 않기, 처음 연결할 때 모든 범위 요청 | 원칙 + 수정 | 권한 판정은 이미 역할 표로 함. 요청 범위만 고정 | W1-2 |
| A3 | 모든 인증 실패에 `WWW-Authenticate`와 `_meta["mcp/www_authenticate"]` | 그대로 | 일부 빈 곳 | W1-3·W2-2 |
| A4 | 연결 해제 때 갱신 토큰도 폐기 | 수정(약국은 연결 표에 기록, Retail은 동의와 함께 토큰 삭제) | 빈 곳 | W1-3 |
| A5 | 모든 되돌림 주소에 `iss` | 그대로(시험) | 라이브러리가 지원한다고 알림. 오류 경우는 미확인 | W1-4 |
| A6 | client 등록을 자동으로 지우지 않기 | 원칙 | 지우는 코드 없음 | W1-5(시험·문서) |
| A7 | 콜백 주소 허용 목록 | 수정 | 제한 없음(경고만) | W1-6 |
| A8 | 동의 화면 계정 표시·계정 전환·범위 설명 바로잡기 | 수정 | 빈 곳 | W1-7 |
| A9 | 구조화 결과·열린 outputSchema | 수정 | 없음 | W2-1 |
| A10 | 도구별 securitySchemes | 그대로 | 없음 | W2-2 |
| A11 | 도구 입력 오류에 새로 고침 안내 | 그대로 | 없음 | W2-5 |
| A12 | 표시를 실제 동작대로, 근거표 | 원칙 + 그대로 | 문서와 다른 곳 5개 | W2-4·W4-4 |
| A13 | 만드는 도구의 요청 ID 재사용 | 수정 | 만드는 도구 3개는 반복 요청에 안전하지 않음 | W2-3 |
| A14 | 목록 결과의 전체 수·더 있음 여부 | 원칙 | 확인 필요 | W2-6 |
| A15 | 제출 자료를 서버에서 생성하고 일치 시험 | 그대로 | 도구 이름 일치 시험만 있음 | W4-4 |
| A16 | 심사 자료 삭제 절차를 먼저 정하기 | 그대로 | DB-CLEANUP-PLAN 3장에 있음. 시험 스크립트는 없음 | W5-3 |
| A17 | 게시 뒤 변경 A~D 절차 | 원칙 | 없음 | W6 |
| A18 | 녹화 전 리허설, 정식 등록 1개 | 원칙 | — | 운영 문서 |

---

## 4. MCP 업무 도구 전체 목록과 누락 업무 (산출물 4)

표기
- R: 읽기
- W: 쓰기
- W*: 덮어쓰기 표시(destructive)
- S: 사람이 웹에서 확인해야 실행
- O: 외부 접근 표시(openWorld)
- 괄호 안: 사업체 권한

### 4-1. 현재 51개
| 영역 | 도구 |
| --- | --- |
| 개인 계정·사업체 선택 | workspace R · get_org_profile R(org.read) · get_work_guide R(org.read) · submit_improvement_request W(org.read) · list_improvement_requests R(org.read) |
| 매장 상품 | search_products R · list_listings R · match_products R · add_listing W · update_listing_price W* · submit_product_info W |
| 공급 상품 | search_supply_offers R(매장) · list_supplier_offers R · check_supplier_products R · submit_supplier_products W* · update_supplier_offers W* |
| 발주 | create_order_draft W · list_orders R · get_order R · list_my_cooperatives R |
| 판매·재고 | get_store_sales R(ledger:read) |
| 거래장 | prepare_trade_document W* · list_trade_documents R · get_trade_document R · get_trade_stats R |
| 콘텐츠·자료 | list_contents R · get_content R · list_supplier_contents R(content.import) · save_content_draft W* |
| 홈페이지 | get_site_kit R · save_site_draft W* |
| QR·고객 안내 | get_product_guide R · save_product_guide W* · list_consult_requests R |
| 협업체 | list_cooperative_notices R(매장) · list_coop_members R · list_coop_notices R · list_coop_supply_proposals R · get_coop_order_summary R · list_recruitments R · apply_recruitment W |
| 공급자 | list_supplier_orders R · get_supplier_order R · list_recruitment_applications R · decide_recruitment_application W* S |
| 업무 분석 | get_work_summary R (get_trade_stats, get_store_sales도 분석용) |
| 매장 PC | get_pc_connection R · get_pc_task R · get_pc_run R · request_pc_task W* S O · run_pc_procedure W* S O |

### 4-2. 웹에는 있고 MCP에는 없는 업무 — 판정
판정 기준
- ChatGPT 대화로 하기 좋은가.
- 되돌릴 수 있는가.
- 다른 사업체에 영향을 주는가.
- 돈이 오가거나 공개되는 일인가.

새 도구는 공통 등록부와 `defineTool`로만 만들고 기존 권한 표를 씁니다. 새 권한은 만들지 않습니다.

| 업무 | 웹 API | 판정 | 새 도구(안) |
| --- | --- | --- | --- |
| 발주 초안 품목 고치기(추가·수량·빼기) | `POST /api/org/orders/:id/items` (초안 품목 바꾸기, `updateOrderDraft`) | **첫 제출 전 추가.** 지금은 만들기만 되고 고칠 수 없음. 초안만 대상이고 보내기는 웹에서 함. 이전 품목이 남지 않으므로 덮어쓰기 표시 | `update_order_draft` W* (orders.write) |
| 매장 발주 분석 | `GET /api/org/orders/analysis` | **추가.** "지난달 어느 공급자에게 얼마나 발주했나" 같은 질문에 답할 수 있음 | `get_order_analysis` R (orders.read) |
| 공급자가 받은 발주 분석 | `GET /api/org/supplier-orders/analysis` | **추가** | `get_supplier_order_analysis` R (supplier_orders.read) |
| 오늘 처리할 일·알림 | `GET /api/org/home`, `GET /api/org/notifications` | **추가.** "오늘 뭐 해야 해?"에 답하는 첫 도구 | `get_today_tasks` R (org.read) |
| 공급자가 협업체에 보낸 공급 제안 보기 | `GET /api/org/supply-proposals` | **추가.** 공급자 쪽 읽기 도구가 없음 | `list_my_supply_proposals` R (supply_proposals.read) |
| QR 코드·TV 화면 목록 | `GET /api/org/qr-codes`, `GET /api/org/screens` | **추가.** 고객 안내 영역 읽기 | `list_store_channels` R (channels.read) |
| 직원 호출 처리 완료 | `POST /api/org/consult-requests/:id/done` | **추가.** 되돌릴 수 있고 그 매장 안에서만 영향 | `complete_consult_request` W (consult.handle) |
| 공급자 모집 만들기 | `/recruitments` | **보류.** 공개 모집이라 다른 매장에 보임. 다음 묶음에서 "비공개 초안" 계약을 만든 뒤 검토 | — |
| 취급 중지 | `DELETE /listings/:id` | **웹 전용 유지.** 첫 제출의 위험 도구 수를 늘리지 않음 | — |
| 취급상품 일괄 등록, 상품 등록·정정 요청 | `/listings/bulk`, `/products/requests`, `/products/:id/corrections` | **보류.** 기존 `add_listing`·`submit_product_info`로 거의 됨. 실제 사용 기록을 본 뒤 결정 | — |
| 자료함 이미지 올리기 | `/content-assets` | **보류.** 외부 URL을 가져오면 외부 접근 표시와 개인정보 검토가 필요함(약국 P7) | — |
| POS 판매 자료 가져오기 | `/store-data/import` | 웹 전용(파일·PC 연결) | — |
| 발주 보내기·취소·받음 확인, 공급자 접수·출고, 콘텐츠 공개·홈페이지 게시, 거래장 확정, 협업체 승인·제안 결정·공지 작성, 구성원·초대·이전, 구독·결제·해지, 펀딩·캠페인, PC 기기 등록 | — | **웹 전용**(설계 원칙: 사람이 화면에서 확정) | — |

→ 첫 제출 도구는 **51 + 7 = 58개**입니다. 새 도구는 읽기 5, 쓰기 2(그중 `update_order_draft`는 덮어쓰기 표시)이고 외부 접근 도구는 없습니다. 새 도구는 기존 웹 API와 같은 업무 함수를 부릅니다(새 업무 규칙 없음).

### 4-3. 업무 영역별 완성도 (새 도구를 넣은 뒤)
| 영역 | 매장 | 공급자 | 협업체 |
| --- | --- | --- | --- |
| 개인 계정·사업체 선택 | 됨 | 됨 | 됨 |
| 상품·공급 상품 | 됨 | 됨 | — |
| 발주 | 초안 만들기·고치기·분석 | 받은 발주·분석 | 주문 요약 |
| 판매·재고·거래장 | 됨 | — | — |
| 콘텐츠·홈페이지·QR | 초안·목록 | 공유 자료(웹) | 공지 보기 |
| 협업체 업무 | 공지·모집 신청 | 모집 결정(웹 확인) | 회원·공지·제안·주문 요약 |
| 업무 분석 | 요약·판매·거래·발주 | 발주 분석 | 주문 요약 |
| 매장 PC | 됨(웹 확인) | — | — |

---

## 5. OpenAI 최신 기준 대비 Dec-9 문서의 차이 (2026-12-11 확인)

| 항목 | Dec-9 문서 | 최신 기준 | 할 일 |
| --- | --- | --- | --- |
| 이름 | Apps SDK 앱 | **Plugins**(platform.openai.com/plugins에서 ZIP 업로드) | 문서 용어 정리 |
| ZIP 구성 | plugin.json·mcp.json·assets | **+ `skills/`**. 공개 제출에는 유효한 skill이 1개 이상 필요한 것으로 보임(문서끼리 충돌, 미확인) | 온보딩 skill 1개 넣기(W4-1) |
| 분류 | `Business` | 목록 값 "Business & Operations"로 보임(미확인) | 제출 화면에서 고름. 파일 값은 확인 뒤 맞춤(W4-2) |
| 아이콘 | logo | logo 필수, composerIcon 권장, brandColor는 배경과 대비 2:1 | composerIcon·brandColor 추가 |
| 인증 확장 | `client.mode: dcr` | `extensions["com.openai"].auth`는 필수(없으면 `mcp_auth_incomplete`). `baseScopes` 사용 가능. CIMD(client_id `https://chatgpt.com/oauth/client.json`)를 권장하고 DCR도 허용 | DCR 유지 + baseScopes(W1-2). CIMD는 Better Auth 지원 확인 뒤 다음 단계 |
| 콜백 | — | 앱별 `https://chatgpt.com/connector/oauth/{id}`, `iss`를 지원하면 고정 `https://chatgpt.com/connector_platform_oauth_redirect` | 허용 목록에 두 형식(W1-6) |
| 도구 표시 | 3종 명시 | readOnly·destructive·openWorld를 꼭 명시. 범용 실행 도구 금지. outputSchema 권장 | W2 |
| Review details | 긍정 5·부정 3 | 같음 + **시연 영상 URL 필수, release notes 필수**, 상거래 설명(선택) | B2B 발주 대금은 O4O 밖에서 주고받는다는 문장을 넣음(W4-3) |
| 심사 계정 | 비밀번호 | MFA·메일 코드·매직링크 없이 로그인돼야 함. ZIP에 자격증명을 넣으면 거절 | 심사 계정은 비밀번호 로그인, 이메일 인증 완료 상태(이미 그렇게 함) |
| 회사 이름 | — | 회사 이름으로 공개하려면 사업자 인증(business verification)이 필요. 한국 지원 여부 미확인. EU 데이터 보관 프로젝트는 제출 불가 | 대표자 조치 |
| 개인정보 | 처리방침 링크 | 처리방침에 없는 개인정보를 돌려주면 거절 | 고객 호출의 연락처 등 응답 항목을 처리방침과 맞춰 봄(W6) |
| 상거래 | 결제 권유 없음 | 구독·업그레이드 유도·결제 링크 금지. 담배·처방약은 금지 품목 | 이미 지킴. 매장 상품 검색 결과에 금지 품목이 섞이지 않게 심사 자료를 고름 |
| 게시 뒤 | — | 매일 다시 검사함. 새 도구는 승인 전까지 숨겨짐. 메타·skill 변경은 새 ZIP으로 재심사. origin이 바뀌면 새 플러그인 | 변경 A~D 절차(W6). `o4o-retail.co.kr/mcp`를 바꾸지 않음 |
| 위젯 origin(11-30 공지, 12/15 마감) | — | 위젯을 쓰는 앱만 해당 | **해당 없음**(위젯 없음) |
| 개발자 모드 | — | ChatGPT 웹 → Plugins → + → Add custom MCP server | 실제 연결 시험에 사용(운영 문서 1장) |

## 6. 약국 업무 도구 재대조 (2026-12-12, 개발 범위 확정 지시)

대표자 지시("이름만이 아니라 업무·서버 기능·범위·권한·입출력·오류 안내·연결 사용·웹 중복까지 비교")에 따라 개발 전에 약국 공개 도구 62개와 Retail 도구 51개 + 계획 7개를 다시 대조했습니다. 약국 저장소는 읽기만 했고, 이 문서에는 약국 내부 코드 위치를 적지 않습니다.

### 6-1. 분류 결과
| 분류 | 개수 | 뜻 |
| --- | --- | --- |
| Retail 에 같은 일 있음 | 39 | 일부는 범위가 좁음(아래 6-3) |
| 기존 도구 + 계획 7개로 해결 | 3 | 장바구니 보기·발주 상태, 주문전표, 업무 개요 |
| 계획 7개로 해결 | 3 | 장바구니 수량 바꾸기, 알림 목록, 상담 요청 처리 |
| 추가 후보 | 2 | 매장 자체 상품 등록, QR·채널 조회 수 |
| 제외(지시 4번) | 4 | 병원약국 구비약 3개, 공급자 정산 |
| 다른 이유로 불필요 | 11 | 펀딩 설명(외부 AI 도구로 하지 않음), 업종 뉴스, 공급자의 공통 상품 정보 직접 수정(Retail 은 근거 제출 → 운영자 검토), 진열 숨김(Retail 은 채널에서 고름), PC 작업 관리(확인 성격이라 웹), ChatGPT 표준 search/fetch, 공급자 발주 일괄 처리(아래) |

Retail 이 앞선 곳: 공급자 받은 발주 분석, 공급자 공급 제안 상태, 협업체 운영진 도구(회원·조합 발주 집계·공지)는 약국에 같은 도구가 없습니다.

### 6-2. 채택 결정
| 결정 | 내용 | 근거·기대 효과 |
| --- | --- | --- |
| **추가 도구 1개: `request_products`** (8번째 새 도구) | 공통 상품 DB 에 없는 상품을 등록 요청. 기존 `bulkRequestProducts`(웹 `POST /api/org/products/requests` 와 같은 함수), 기존 권한 `products.submit`, 범위 `retail:write`. 같은 바코드·이미 요청한 상품이면 새로 만들지 않고 `exists` | 지금은 `match_products` 가 "없음"을 알아도 다음 단계가 없어 "화면에서 하세요"로 끊김. `match_products → request_products → add_listing` 으로 매장 상품 등록이 대화 안에서 끝남(지시 4번 '매장 상품 등록·진열') |
| 새 도구로 만들지 않고 합침 | QR·콘텐츠 조회 수를 `list_store_channels` 결과(`views30d`)에 넣음 | 도구 수를 늘리지 않고 "어느 콘텐츠가 많이 보였나 → 안내 고치기"가 이어짐 |
| 들이지 않음(보류) | 공급자 발주 일괄 처리(접수·출고·배송 완료) | 효과는 크지만 확정 정책(접수·출고는 웹 화면)과 충돌. 정책을 바꿀 때만 '화면 확인 후 실행' 방식으로 검토 |
| 들이지 않음 | 병원약국·정산·펀딩·업종 뉴스·표준 search/fetch | 지시 4번 제외 범위이거나 Retail 업무 흐름에 불필요 |

### 6-3. 들인 입출력 방식(도구를 늘리지 않고 계약으로)
- **화면 주소**: `workspace` 사업체마다, `get_today_tasks` 할 일마다, 고치는 도구의 `nextAction` 에 웹 업무 화면 주소(`screenUrl`). 사용자가 메뉴를 찾지 않고 "여기서 마무리"로 감.
- **버전 확인 수정**: `update_order_draft` 는 `get_order` 의 `updatedAt` 을 `expectedUpdatedAt` 으로 받아 그사이 바뀌었으면 막음(`ORDER_CHANGED`).
- **이미 그 상태면 현재 상태**: `complete_consult_request` 는 이미 처리된 호출이면 오류 대신 `changed:false`.
- **모든 오류에 다음 행동**: 서버 오류에 안내가 없으면 상태 코드별 기본 안내를 붙임(시험으로 확인).
- **구조화 결과·목록 정보**: 모든 도구에 outputSchema·structuredContent, 목록은 `{items,count,hasMore}`.
- **재시도 안전**: 만드는 도구(`add_listing`·`apply_recruitment`·`submit_improvement_request`)도 `requestId` 로 다시 보내면 같은 결과.

### 6-4. 알고 있지만 이번에 바꾸지 않은 차이
| 차이 | 이유 |
| --- | --- |
| `save_product_guide` 는 초안·판 없이 저장 즉시 QR 상품 페이지에 반영 | 기존 동작. 설명과 표시(덮어쓰기)로 알림. 초안·판 도입은 별도 작업 |
| `get_trade_stats` 에 품목별 합계·품목 필터 없음 | 함수 확장 후보(새 도구 아님) |
| 발주 출고·도착 지연 신호 | `get_today_tasks` 신호 추가 후보 |

### 6-5. 업무별 ChatGPT 연결 사용(도구를 이어 일을 끝낼 수 있는가)
| 업무(지시 4번) | 이어지는 도구 | 마무리 |
| --- | --- | --- |
| 발주 초안 생성→조회→수정 | search_supply_offers → create_order_draft → get_order → update_order_draft | 보내기는 웹(screenUrl) |
| 오늘의 업무·화면 안내 | workspace → get_today_tasks | 항목마다 웹 주소 |
| 매장·공급자 발주 분석 | get_order_analysis / get_supplier_order_analysis | 대화 안에서 끝 |
| 공급자 상품·공급 제안 | list_supplier_offers → update_supplier_offers, list_my_supply_proposals | 제안 보내기·철회는 웹 |
| 매장 상품 등록·진열 | match_products → request_products → add_listing → update_listing_price | 대화 안에서 끝(검수는 운영자) |
| 콘텐츠 초안 조회·수정·버전 | list_contents → get_content → save_content_draft(expectedVersion) | 공개는 웹 |
| QR·TV·고객 안내 | list_store_channels, get_product_guide → save_product_guide | QR·화면 만들기는 웹 |
| 판매·재고·PC 연결 | get_store_sales, get_pc_connection → request_pc_task | PC 위험 업무는 웹 확인 후 실행 |
| 직원 호출 처리 | list_consult_requests → complete_consult_request | 대화 안에서 끝 |
| 협업체 회원 자료·권한 | list_my_cooperatives, list_coop_members·get_coop_order_summary(운영진만) | 다른 협업체는 서버가 막음 |
