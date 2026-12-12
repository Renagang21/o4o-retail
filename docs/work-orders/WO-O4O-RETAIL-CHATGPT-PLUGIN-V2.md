# WO-O4O-RETAIL-CHATGPT-PLUGIN-V2 — ChatGPT 플러그인 실제 연결·심사 통과를 위한 추가 개발

- 작성: 2026-12-11, 개발 세션
- 근거: [IR-O4O-RETAIL-CHATGPT-PLUGIN-ADOPTION-V2](../investigations/IR-O4O-RETAIL-CHATGPT-PLUGIN-ADOPTION-V2.md)
- 범위 확정: 기획 세션 → 개발 → 심사 환경(병합·배포 세션) → 실제 연결 시험·영상(대표자와 함께) → 신청(대표자)
- 작업 단위: **PR 1개**로 묶습니다. W1~W6을 한 번에 넣고, 전체 CI를 통과한 뒤 병합을 요청합니다.
- 범위 확정(대표자, 2026-12-12): W1~W6 전체, 새 도구 7개를 첫 제출에 포함. 약국 업무 재대조 결과 **추가 도구 1개(`request_products`)** 채택(IR 6장). 개발 결과는 CHECK 1-11.

## 원칙
- 플러그인 1개, MCP 주소 1개(`https://o4o-retail.co.kr/mcp`), 발급자 1개입니다. 이 주소는 바꾸지 않습니다. 바꾸면 새 플러그인으로 다시 심사받아야 합니다.
- 업무 권한은 사업체 역할 표(`packages/shared/src/permissions.ts`)로 판정합니다. OAuth 범위는 큰 묶음으로만 씁니다.
- 새 도구는 `defineTool`과 공통 등록부로만 만듭니다. 기존 웹 API와 같은 업무 함수를 부르고, 새 업무 규칙이나 새 권한은 만들지 않습니다.
- 발주 보내기, 게시, 승인, 결제, 해지는 웹에서만 합니다.
- 위젯은 만들지 않습니다(첫 제출 범위 밖).
- **Core 계약 변경**
  - MCP 응답 모양에 structuredContent를 더하고, 도구 정의에 outputSchema와 `_meta`를 더합니다.
  - 기존 `content` 글 응답은 그대로 둡니다(넓히기만 함).
  - 소비처 표는 PR에 적습니다: ChatGPT, Claude 커넥터, 내장 AI(같은 도구 정의 사용), `docs/reference/MCP-TOOLS.md` 생성기.

## W1. 연결·인증
| # | 내용 | 완료 기준 |
| --- | --- | --- |
| W1-1 | 보호 리소스 메타데이터의 `scopes_supported`에 `offline_access`를 더합니다. 갱신 토큰이 실제로 나오는지 시험합니다. | `offline_access` 없이 연결한 경우와 있는 경우를 모두 시험합니다. 갱신 토큰을 받고, 1시간이 지난 뒤에도 갱신으로 계속 쓸 수 있어야 합니다. |
| W1-2 | `mcp.json`의 `extensions["com.openai"].auth.baseScopes`에 MCP 범위 7개와 `offline_access`를 넣습니다. 처음 연결할 때 모든 범위를 요청하게 하기 위함입니다(약국 P1: ChatGPT는 처음 범위로 고정됨). 동의 화면은 요청된 범위를 그대로 보여 줍니다. | 형식 시험에서 baseScopes ⊆ 서버가 지원하는 범위인지 확인합니다. |
| W1-3 | 인증 실패 응답을 모두 맞춥니다. 토큰 사용자를 찾지 못한 401에도 `WWW-Authenticate`(resource_metadata)를 붙입니다. 연결을 해제(동의 삭제)하면 그 client와 사용자의 **갱신 토큰도 폐기**합니다. 웹 "AI 연결" 해제 경로에서 처리합니다. | 시험: 해제 뒤 갱신 토큰으로 `/token`을 부르면 실패합니다. 모든 401에 헤더가 붙습니다. |
| W1-4 | RFC 9207 `iss`를 확인합니다. 허용, 거부, 오류 되돌림 모두에 `iss`가 붙는지 시험합니다. 붙지 않는 경우가 있으면 되돌림 주소에 붙이는 처리를 넣습니다. | 시험 3종(허용·거부·잘못된 범위) |
| W1-5 | OAuth client 등록을 자동으로 지우지 않는다는 규칙을 둡니다(약국 P2). 정리 작업이 `oauth_client`를 지우지 않는지 확인하는 시험을 넣고, DB-CLEANUP-PLAN에도 적습니다. | 시험과 문서 |
| W1-6 | 콜백 주소 허용 목록을 배포 변수 `OAUTH_REDIRECT_ALLOWLIST`로 둡니다. 기본값은 `https://chatgpt.com/connector/oauth/*`, `https://chatgpt.com/connector_platform_oauth_redirect`, Claude 커넥터 콜백입니다. 목록 밖의 주소는 등록할 때 거부합니다. 값이 비어 있으면 지금처럼 경고만 합니다(점진 적용). | 시험: 허용, 거부, 빈 설정. `.env.example`에는 빈 값만 둡니다. |
| W1-7 | 동의 화면을 고칩니다. **로그인한 계정**(이름·이메일 일부)을 보여 주고 "다른 계정으로 로그인" 단추를 둡니다. 범위 설명은 실제 도구에 맞춰 다시 씁니다(IR 2-1 #8~11). 범위 설명은 `MCP-TOOLS` 생성기와 같은 원본에서 만들어 어긋나지 않게 합니다. | e2e와 화면 폭 점검, PC·휴대폰 캡처 |

## W2. 도구 계약 (공통층 `mcp/define.ts`·`mcp.ts`)
| # | 내용 | 완료 기준 |
| --- | --- | --- |
| W2-1 | **구조화 결과.** 모든 도구가 `structuredContent`(지금 JSON 결과 그대로)와 `content` 글을 함께 돌려줍니다. 도구마다 열린 `outputSchema`를 둡니다. 결과 최상위 열쇠만 적고 나머지는 열어 둡니다(약국: 닫힌 객체는 거부됨). | 시험: 도구 58개의 실제 결과가 각자의 outputSchema를 통과합니다. |
| W2-2 | 도구마다 `_meta.securitySchemes`(oauth2와 그 도구의 동의 범위)를 둡니다. 인증·동의 오류 결과에는 `_meta["mcp/www_authenticate"]`를 붙입니다. | 시험 |
| W2-3 | 만드는 도구(`add_listing`, `apply_recruitment`, `submit_improvement_request`, `create_order_draft`)는 선택 입력 `requestId`를 받습니다. `http/idempotency.ts`로 24시간 동안 같은 결과를 돌려줍니다. 표시는 실제 동작대로 둡니다. | 시험: 같은 requestId로 두 번 부르면 한 건만 만들어집니다. |
| W2-4 | 표시를 실제 동작으로 다시 점검합니다(약국 P7 기준). 외부 URL을 가져오면 외부 접근, 이전 값이 남지 않으면 덮어쓰기입니다. 설명에 특정 외부 서비스를 먼저 쓰라는 문구가 없는지 봅니다. | 시험: 표시 표와 코드가 같고, 금지 문구 목록에 걸리는 것이 없습니다. |
| W2-5 | 도구 입력이 틀렸을 때 안내 문구에 "앱 설정에서 O4O Retail을 새로 고침"을 넣습니다(코드 `INVALID_TOOL_INPUT`). | 시험 |
| W2-6 | 목록 도구 결과에 전체 수와 더 있음 여부를 넣어, ChatGPT가 "전부"라고 잘못 말하지 않게 합니다. 기존 웹 API의 쪽 나누기를 씁니다. | 시험: 목록 도구 전부 |

## W3. 새 업무 도구 7개 (IR 4-2)
| 도구 | 표시 | 권한(기존) | 부르는 업무 함수 |
| --- | --- | --- | --- |
| `update_order_draft` | W* | orders.write | `updateOrderDraft`. 초안만 고치고 보내기는 웹에서 함 |
| `get_order_analysis` | R | orders.read | 매장 발주 분석 |
| `get_supplier_order_analysis` | R | supplier_orders.read | 공급자 받은 발주 분석 |
| `get_today_tasks` | R | org.read | 홈 처리할 일과 읽지 않은 알림 |
| `list_my_supply_proposals` | R | supply_proposals.read | 공급자 공급 제안 목록 |
| `list_store_channels` | R | channels.read | QR 코드와 TV 화면 목록 |
| `complete_consult_request` | W | consult.handle | 직원 호출 처리 완료 |

- 사업체 간 차단 시험: 도구마다 다른 사업체의 orgId로 부르면 막혀야 합니다.
- 추가(IR 6-2): `request_products` — 작성(CREATE), `products.submit`, `bulkRequestProducts`. 매장 상품 등록이 대화 안에서 끝나게 함.
- 내장 AI 노출 여부는 `ai/tools.ts` 규칙을 따릅니다. 쓰기 도구는 외부 AI 전용입니다.
- 서버 안내문(instructions)과 `get_work_guide`에 새 업무를 넣습니다. 규칙은 설명보다 응답 내용으로 안내합니다.

## W4. 제출 패키지 (`integrations/chatgpt-plugin`)
| # | 내용 | 완료 기준 |
| --- | --- | --- |
| W4-1 | `skills/o4o-retail-start/SKILL.md` 하나를 만듭니다. 내용: 사업체 고르기, 웹에서만 하는 일, 확인 대기 안내. | 형식 시험 |
| W4-2 | `plugin.json` 정리 | 분류 값(확인 뒤), composerIcon, brandColor(대비 2:1 시험), 추천 질문 3개를 심사 자료로 답할 수 있게 바꿈, 글자 수 한도 시험 |
| W4-3 | 심사 정보 | 긍정 5·부정 3 사례를 새 도구까지 반영해 다시 씀. release notes. 상거래 설명("B2B 발주 대금은 O4O 밖에서 매장과 공급자가 직접 주고받음, 앱 안 결제 없음") |
| W4-4 | **제출 자료를 코드에서 생성합니다.** `docs/reference/CHATGPT-SUBMISSION-TOOLS.md`에 도구별 목적, 표시 3종과 그 근거, 동의 범위, 사업체 권한, 사람 확인 여부, 외부 접근 여부를 적습니다. 도구 정의가 바뀌었는데 문서가 그대로면 시험이 실패합니다. 약국 P8의 "더 검토 필요" 판정에 대응하는 자료입니다. | 시험 |
| W4-5 | `scripts/build-chatgpt-plugin-zip.mjs`: 제출용 ZIP을 만듭니다. 파일 목록을 고정하고, 자격증명 같은 문자열이 있으면 실패합니다. 만든 ZIP은 커밋하지 않습니다. | 스크립트 시험 |

## W5. 심사 환경 스크립트 (`review-seed.ts`)
| # | 내용 |
| --- | --- |
| W5-1 | 사업체를 만들 때 사업 참여 약관 ID를 보냅니다. 심사 계정의 필수 약관 동의 기록도 만듭니다. 약관 대상을 바로잡아도 실패하지 않게 하고, OAuth 도중 약관 화면이 나오지 않게 하기 위함입니다. |
| W5-2 | 시험 사례에 필요한 가상 자료를 더합니다. 판매·재고 30일(가상 POS), 거래장 2건, 콘텐츠 초안, 공급자 공유 자료, 협업체 A 공지, 모집과 신청, 직원 호출 1건, QR 1개, 발주 초안·보낸 발주. 금지 품목(담배·처방약)은 넣지 않습니다. |
| W5-3 | `--check`(남은 자료 확인)와 `--cleanup`(지우기 미리보기, `--apply`로 실행)을 둡니다. 지울 대상은 `[심사용]` 접두어와 심사 사업체 ID로 한정합니다. **자료를 만들기 전에** 삭제 절차부터 시험으로 확정합니다. |
| W5-4 | 사업체 간 차단 시험 계정: 협업체 B에만 속한 계정을 둡니다(부정 사례와 차단 확인용). |

## W6. 문서·절차
- Dec-9 두 문서(READINESS, APP-SUBMISSION)를 V2 기준으로 고치거나, 맨 위에 "V2로 대체" 표시를 붙입니다. IR 2-1의 16곳을 바로잡습니다.
- `MCP-TOOLS.md` 생성기의 "범위를 따로 고른다" 문장을 고칩니다.
- **게시 뒤 변경 절차 A~D**를 `docs/operations/CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2.md` 5장에 적습니다.
  - A: 서버 내부 변경(재심사 없음)
  - B: 응답 안의 안내 변경(재심사 없음)
  - C: 도구 추가, 입력 바꾸기, 표시 바꾸기(새 ZIP으로 재심사, 승인 전에는 옛 정의)
  - D: 도구 설명, plugin.json, skill 변경(새 ZIP으로 재심사)
- 개인정보처리방침에 적을 것: 외부 AI 연결로 넘어가는 자료 범위, 연결을 해제해도 이미 저장된 초안은 남는다는 점, ChatGPT 대화는 O4O가 받지 않는다는 점.
  - 이 작업은 **정부 표준약관·개인정보 정비 작업에 넘깁니다.** 심사 전에 끝나야 하는 선행 조건입니다.

## 시험·CI
- API 통합 시험: OAuth 갱신·해제·iss·콜백 허용 목록, 구조화 결과, 새 도구 7개와 차단, requestId, 심사 스크립트 확인·정리.
- 웹 e2e: 동의 화면.
- 형식 시험: 제출 패키지 형식과 도구 근거표 일치.
- 전체 CI 8단계를 통과해야 합니다. 새 마이그레이션은 없을 것으로 봅니다. W2-3 요청 ID는 기존 표를 쓰고, 필요하면 PR에 적습니다.
- 새 배포 변수: `OAUTH_REDIRECT_ALLOWLIST`(선택). 병합을 요청할 때 함께 알립니다.

## 끝난 뒤 (이 WO 밖)
- 심사 환경 생성(병합·배포 세션), 실제 연결 시험, 시연 영상, 제출은 운영 문서 1~4장을 따릅니다.
