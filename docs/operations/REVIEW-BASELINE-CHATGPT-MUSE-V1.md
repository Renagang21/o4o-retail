# ChatGPT Retail 신규 심사 기준본·Muse 공통 권한·카카오툴즈 점주 시연 검수표 (2026-12-22)

작성: 개발 1, o4o-management #45 지시(2026-12-22 04:37Z) 5항. 기준 main `0c9bcbd`. 대조 PR #210 `6f9b731`·#212 `3e1d97f`(둘 다 미병합, 기준 `25450ae`), 참고 #211 `e73d599`·#213 `9bbe8d7`.
2026-12-22 보완(#45 7938058147, main `a6be036` 기준): 2.0.0 패키지를 공통 20개 검증 후보로 서버와 맞추고 PC 권한·시나리오 시험을 더했다(7장). 시연 문안을 제안형으로 고치고 캡처 표기를 확인했다.
이 문서는 결정 자료다. 운영 설정·기존 PR·PlayMCP 심사본·약관은 바꾸지 않았고, 실발송·병합·배포·제출은 하지 않았다.

**검증 구분**
- **실제 플랫폼**: 운영 주소에 공개 GET·토큰 없는 POST만 보낸 읽기 확인(2026-12-22T04:43:02Z). 아무것도 바꾸지 않았다.
- **로컬 모의**: 격리 작업 폴더(main + #211 + #213 + #212 + #210 로컬 병합)와 빈 시험 DB. 실제 ChatGPT·Muse·카카오 화면이 아니다.

## 1. ChatGPT O4O Retail 신규 심사 후보

| 항목 | 후보 A: 공통 20 (권장, 12-19 결정) | 후보 B: 기존 55 |
|---|---|---|
| 커밋 | main `0c9bcbd` | main `0c9bcbd` |
| 패키지 | `integrations/chatgpt-plugin-17` 2.0.0 | `integrations/chatgpt-plugin` 1.1.0 |
| 서버 도구 선택 | o4o-retail 서비스에 `MCP_TOOLSET=unified` | 미설정(지금 운영) |
| 도구 | 20개: workspace, search_products, list_listings, list_orders, add_listings, update_listing_price, create_order_draft, prepare_trade_document, save_content_draft, get_today_tasks, list_customer_messages, reply_customer_message, get_pc_connection, request_pc_task, get_pc_task, find_stores, get_store_homepage, search_public_products, send_store_message, list_my_store_messages | 55개 |
| 목록 해시(sha256, 앞 8자리) | 도구 정의 `3d8af211`, 안내문 `b3b2c80e` | 도구 정의 `d7645083`, 안내문 `3575594b` |
| 패키지 시험 문장의 도구가 서버에 있음 | 예(빠진 것 없음) | 예(빠진 것 없음) |
| 패키지·문서와 실제 차이 | 패키지 기본 범위에 `pc:use` 없음, PC 시험 문장 없음, 설명이 17개 기준 | 없음 |
| 방침과 차이 | 공개 방침(제1판, 2026-12-17 시행) "ChatGPT 연결에는 매장 PC 도구를 제공하지 않습니다"와 충돌 | 없음 |
| 다른 연결 영향 | 같은 값이 o4o-retail 일반 연결(62→20)과 o4o-retail `/mcp/play`(17→20)도 바꾼다. retailtok·PlayMCP 심사본은 다른 서비스라 영향 없음 | 없음 |
| 측정 | 로컬 모의, `apps/api/test/review-baseline.test.ts`(이 PR), 2026-12-22 | 실제 플랫폼 `/api/public/ai-connect` chatgptTools 55 + 로컬 모의 |

실제 플랫폼 읽기 확인(o4o-retail.co.kr): `/mcp` 토큰 없음 401 + `resource_metadata`, 보호 자원·인가 서버 메타데이터 200(`scopes_supported` 에 `pc:use` 있음), `/privacy`·`/terms`·`/support` 200, `/.well-known/openai-apps-challenge` **404**(도메인 확인 값 미게시), `chatgptAppUrl` 없음(제출 전). retailtok `/mcp` 토큰 없는 목록 17개(PlayMCP 그대로).

## 2. Muse 공통 업무·인증·도구·안내와 플랫폼 차이 (로컬 모의, 후보 A 설정)

같은 것: 도구 목록(해시 `a848f7ab`)과 AI 안내문이 ChatGPT·Muse 후보(일반 OAuth, 임의 콜백)·PlayMCP 세 경로에서 같다. 업무 함수·권한 판정도 같다.

| 역할 | 허용 | 거절 |
|---|---|---|
| 경영자 | workspace, list_listings, save_content_draft, list_customer_messages, get_pc_connection(`pc:use` 동의 때) | 다른 매장 자료 |
| 직원 | workspace, list_listings, list_customer_messages | save_content_draft (FORBIDDEN, 콘텐츠 쓰기는 경영자·관리자) |
| 소비자 | workspace, find_stores, list_my_store_messages | list_listings, save_content_draft, list_customer_messages, get_pc_connection (FORBIDDEN) |
| 다른 매장 경영자 | 자기 매장 | 이 매장 list_listings, list_customer_messages (FORBIDDEN) |
| 비로그인 | PlayMCP 경로의 공개 도구(find_stores 등) | ChatGPT·Muse 경로는 모두 401(로그인 필요) |
| `pc:use` 미동의 | 다른 도구 | get_pc_connection → SCOPE_REQUIRED |

플랫폼 차이와 이유
- 비로그인 공개 도구: PlayMCP만 허용(카카오 심사 조건). ChatGPT·Muse 는 `/mcp` 전체가 로그인 필요.
- ChatGPT만 취급 제한 상품을 거른다(OpenAI 정책). retailtok 은 이름만 바꾼다.
- 알 수 없는 도구 호출: #211 이 INVALID_TOOL_INPUT 으로 바꾼다(main 은 INTERNAL). #213 은 OAuth → MCP → PC 요청 흐름 시험.
- Muse 이름·주소·첫 범위는 정하지 않았다(대표 결정 대기). 공개 방침의 국외 이전 대상에 Muse 가 없다.

## 3. Muse 전용 데모 격리 (로컬 모의, #212 시드)

| 점검 | 결과 |
|---|---|
| 합성 계정 로그인·자기 자료 | 통과(경영자 상품 4, 문의 3) |
| 다른 매장 차단 | 통과(공개 데모 소비자 → Muse 매장 STORE_NOT_FOUND, 공개 목록에서 Muse 제외) |
| 실발송 방지 | 통과(시험 계정 메일 전부 skipped, 알림톡 기본 꺼짐) |
| 실과금 방지 | 통과(구독·결제 수단 없음, 결제 0건) |
| 초기화 | 통과(정리 후 다시 넣으면 같은 건수, 공개 데모 매장 보존) |
| 공개 체험과 분리 | **틈**: Muse 소비자가 공개 카카오 데모 매장에 문의를 보낼 수 있다(시험 계정의 실제 매장 문의를 막지 않는 기존 규칙) |

## 4. 카카오툴즈 점주 시연 (로컬 모의, 실제 웹 화면)

빈 격리 DB + 실제 API + 빌드한 웹, #212 시드 자료의 이름만 '[시연]' 으로 바꿨다. PC 1280·휴대폰 390 두 번 실행해 모두 통과했다.

시연 순서
1. 점주 로그인 → My Home(처리할 일: 답하지 않은 고객 문의 1건).
2. 상품·거래 → 취급상품 → 상품 찾기 '보리차' → '[시연] 보리차 1L' 확인.
3. 매장 콘텐츠 → 우리 자료함 → 새 콘텐츠 → 제목·본문 → '초안으로 저장'. DB 상태 `draft`, 홈페이지 올리기 꺼짐.
4. 매장 운영·활용 → 고객 문의 → 합성 문의 '[시연] 주말에도 문을 여나요?' → 답하기 → 보내기 → '답할 문의가 없습니다'.
5. 외부 발송 확인: 메일 대기열 10건 모두 `skipped`(시험 계정), 알림톡 0건.

캡처는 비식별(합성 이름, 이메일 가림)로 개발 세션에서 부장에게 보냈다. 저장소에는 넣지 않았다. 찍은 캡처 12장(보낸 것은 그중 7장)은 모두 이름을 바꾼 뒤 다시 찍은 것이라 'Muse 심사' 표기가 없다(전달할 때 한 장에 남아 있다고 적은 것은 첫 실행분 기준의 잘못된 설명).

미검증: 카카오툴즈 제휴 수락, 실제 카카오 연동, 카카오툴즈 화면 안의 동작.

제안 문안(초안, 카카오툴즈 연동은 확인 전이라 제안형)
> O4O Retail 은 동네 매장 점주의 하루 업무를 한곳에서 처리하는 업무 도구입니다. O4O Retail 웹 화면에서는 지금 ① 자기 매장 취급상품 찾기, ② 매장 안내문을 비공개 초안으로 저장, ③ 손님 문의 확인·답변을 점주·직원 역할에 맞게 처리하며, 다른 매장 자료는 보이지 않습니다. 카카오툴즈와 연동된다면 점주가 말로 요청한 이 세 가지를 O4O Retail 의 기존 권한 그대로 처리하는 방식을 제안드립니다. 공개는 점주가 화면에서 직접 하고, O4O Retail 은 대금을 받지 않습니다. 연동 방식과 범위는 협의 후 정하고자 합니다.

확인된 것과 아닌 것: 웹 화면의 세 업무·역할 구분·격리는 로컬 모의로 확인했다. 카카오툴즈에서의 호출·인증·화면 표시는 확인하지 않았다(제휴 미수락).

## 5. #210·#212 재사용·보완과 GOV 검수표

| PR | 그대로 쓸 것 | 보완할 것 |
|---|---|---|
| #210 Muse MCP 20 영문 안내 | 20개 도구 영문 설명·연결 안내 | Muse 이름·주소 미정 자리, 방침 국외 이전 목록(Muse) |
| #212 Muse 시드 | 합성 계정·가상 매장·시드 전용 문의·초기화·격리 시험 | `APP_SERVICE=retailtok` 에서만 실행(O4O Retail 시연은 로컬에서 이름을 바꿔 썼다), 시험 계정 → 공개 데모 매장 문의 틈 |

| # | 항목 | 구분 | 결과 | 막힌 이유 | 복구·통과 기준 |
|---|---|---|---|---|---|
| G1 | 후보 A 도구 20·세 경로 같은 목록 | 로컬 모의 | 통과 | - | `review-baseline.test.ts` 통과 |
| G2 | 역할별 허용·거절 21건 | 로컬 모의 | 통과 | - | 같은 시험 |
| G3 | 후보 A 패키지 `pc:use`·PC 시험 문장 | 로컬 모의 | 통과(보완 후, 7장) | - | `chatgpt-plugin`·`review-common17`·`chatgpt-candidate-pc`·`review-baseline` 시험 |
| G4 | 방침과 후보 A 일치 | 실제 플랫폼 | 실패 | ChatGPT PC 미제공 문구, Muse 미기재 | 결정 후 방침 덮어쓰기(서비스 전 규칙) |
| G5 | 도메인 확인 값 | 실제 플랫폼 | 미검증 | 404, OpenAI 값 미발급 | 대표자 발급 → 게시 후 200 |
| G6 | 운영 `MCP_TOOLSET` | 실제 플랫폼 | 미검증 | 운영 변경 금지 | 결정 → 병합·배포 세션 적용 후 tools/list 20 |
| G7 | Muse 데모 격리(로그인·차단·발송·과금·초기화) | 로컬 모의 | 통과 | - | `muse-seed` 시험 |
| G8 | 시험 계정 → 공개 데모 매장 문의 | 로컬 모의 | 실패 | 기존 규칙 | 시험 계정의 공개 매장 문의 막기 또는 허용 결정 |
| G9 | 점주 시연 4단계 | 로컬 모의 | 통과 | - | 이 문서 4장 |
| G10 | 카카오툴즈 제휴·실연동 | 실제 플랫폼 | 미검증 | 제휴 미수락, 문의 금지 | GOV 창구 결정 후 |
| G11 | Muse 실제 연결 | 실제 플랫폼 | 미검증 | 이름·주소·범위 미정 | 대표 결정 후 |
| G12 | 첫 답변 'O4O 이용 가이드 보기' 1회(사업 요청만, 소비자는 바로 조회) | 로컬 모의 | 통과(보완 후, 8장) | - | 2.0.0 SKILL 0장, `chatgpt-plugin` 시험 |
| G13 | 공개 Hero·역할별 시작 실제 주소·비로그인 본문(PC·휴대폰) | 로컬 모의 | 통과 | - | 브라우저 확인(8장) |
| G14 | 첫 업무 '내 매장 상품 찾아보기' 바로 시작 | 로컬 모의 | 통과 | - | `review-common17` 양성 2 |
| G15 | PC 는 필요한 업무에서만 소개 | 로컬 모의 | 부분 통과 | 공개 메인 Hero 아래 첫 구역이 PC 연결 카드 | 대표 결정 시 웹 순서·문구만 조정(보완 3, 미반영) |
| G16 | A/B 계정 분리(웹 계정 전환·토큰 갱신·권한 상실·연결 해제·다매장·가이드 열람) | 로컬 모의 | 통과 | - | `chatgpt-account-ab` 시험, SKILL 같은 계정 다시 연결 안내 |
| G17 | G16 을 실제 ChatGPT 에서(같은 대화에서 앱 고르기 포함) | 실제 플랫폼 | 미검증 | 승인된 실연동 환경 없음 | 승인 환경에서 같은 순서 확인 |

## 6. 필요한 결정
1. ChatGPT 신규 후보: 공통 20(A) 또는 기존 55(B).
2. A 이면: 방침 ChatGPT PC 문구·Muse 국외 이전 기재(부장 검토), `MCP_TOOLSET=unified` 를 o4o-retail 에 켤 때 일반 연결·`/mcp/play` 도 함께 20이 되는 것 수용.
3. 시험 계정의 공개 데모 매장 문의를 막을지.

## 7. 2.0.0 패키지 20개 후보 정비와 PC 권한·시나리오 (2026-12-22 보완, 로컬 모의)

지시: #45 7938058147. 기준 main `a6be036`(= `0c9bcbd` + #216, 시험·문서만). 공통 20개는 검증 후보이며 개수·제출 범위 확정은 별도다. 55개 심사본(1.1.0)·카카오 PlayMCP 심사본·운영 `MCP_TOOLSET`·개인정보 처리방침은 바꾸지 않았다.

패키지(`integrations/chatgpt-plugin-17`, 2.0.0)를 서버 20개와 맞춘 것
- 설명: '17 tools' 문구를 20개(공통 17 + PC 3)로 고쳤다. "누구나 매장 찾기"를 "로그인한 사람은 누구나(손님 포함)"로 고쳤다. ChatGPT `/mcp` 는 모든 호출에 로그인이 필요하다.
- PC 안내: 선택 동의(기본 꺼짐)다. 정해진 업무만 하고, 웹 열기·창 입력은 O4O Retail 화면에서 사람이 확인해야 실행된다. 명령·스크립트·로그인 정보·결제는 하지 않는다. 허용하지 않아도 다른 업무는 그대로다.
- 심사 사례: 양성 6·음성 4. PC 양성 사례(get_pc_connection → request_pc_task → get_pc_task)와 PC 음성 사례(명령 실행·파일 삭제)를 하나씩 더했다. 첫 사용 안내(SKILL.md)에 「매장 PC」 칸을 넣었다.
- `mcp.json` baseScopes 에 `pc:use` 를 넣었다. 20개 도구가 실제로 쓰는 범위와 같다.
  - 동의 화면은 `pc:use` 를 따로 고르는 선택 항목(기본 꺼짐)으로 보여 준다. 그래서 모든 사용자에게 PC 를 요구하는 '일괄 필수화'가 아니다.
  - 고르지 않으면 PC 도구만 `SCOPE_REQUIRED` 다. 결과에 다시 연결 신호(`mcp/www_authenticate`, `pc:use`)가 붙고, 나머지 17개는 그대로다.
  - 일괄 필수화는 필요 없다. PC 를 쓰지 않는 매장·손님의 연결을 막게 되므로 권하지 않는다.
- ZIP 엄격 검사의 'ChatGPT 에서 쓰지 않는 범위(pc:use)' 규칙은 지금 55개 심사본에만 적용하도록 좁혔다. 20개 후보판에서는 PC 3개가 `pc:use` 를 쓴다.

PC 3종 시험(`apps/api/test/chatgpt-candidate-pc.test.ts`, 패키지 baseScopes 로 실제 OAuth 동의)

| 항목 | 결과 |
|---|---|
| 요청: `pc:use` 미선택 | PC 3개만 SCOPE_REQUIRED + 다시 연결 신호, workspace·list_listings 정상, 목록 20개(PC 3개 securitySchemes 는 `pc:use`) |
| 거절: 연결 자체 거절 | 코드 없이 `access_denied` |
| 철회: AI 연결 해제 | 그 연결 토큰은 바로 401(connection revoked), 같은 사용자의 다른 연결은 그대로 |
| 조직 권한 `pc.use` | 경영자·직원 허용. 소비자·협업체 경영자·다른 매장 경영자 FORBIDDEN(`pc:use` 를 동의했어도) |
| 지정 PC 확인 | 본인 지정 PC(이름·운영체제·연결·폴더 별칭). 지정은 사람마다라 직원은 경영자 PC 로 요청 못 함(PC_NOT_DESIGNATED) |
| 작업 요청·결과 | files.list → 대기열 → PC 처리 → get_pc_task 완료. 다른 사람의 요청 결과는 못 봄 |
| 사용자 확인 대기 | web.open 은 waiting_for_user. 확인 전 PC 로 내려가지 않음, AI 쪽 확인 도구 없음. 웹 확인 뒤 PC 처리 → 완료 |

심사 환경 시험(`review-common17.test.ts`)에 두 사례를 더했다.
- 양성 6: 심사 매장은 PC 가 없어 연결 안내와 웹 링크만 나온다. 작업을 요청하면 PC_NOT_DESIGNATED, PC 동의 없는 연결은 SCOPE_REQUIRED 다.
- 음성 4: 고정 목록 밖 업무는 INVALID_TOOL_INPUT 이다.

#216 시험 결과 구분(`review-baseline.test.ts`)
- #216 단독(main `a6be036`): 2.0.0 범위에 `pc:use` 가 빠짐(scopeGap `['pc:use']`), PC 사례 없음. 그 기대값으로 통과.
- 이 보완과 결합: scopeGap `[]`, PC 사례에 PC 3개가 모두 있음. 기대값을 그에 맞게 바꿔 통과. 시험 앱에만 `MCP_TOOLSET=unified` 를 쓰고 운영 설정은 바꾸지 않았다.

미확인: 실제 ChatGPT 화면의 선택 동의·다시 연결 동작, 실제 Windows PC 실행, 개인정보 처리방침의 ChatGPT PC 문구(부장 검토).

## 8. 첫 사용자 안내와 계정 유지 (2026-12-22, 로컬 모의)

지시: #45 7939054052(전무 7938827133). 기준 #217. 결과 회신 #45 7939165577. 그 뒤 보완 1·2 를 2.0.0 후보판에 반영했다. 인증·서버·운영·55개 심사본·PlayMCP 심사본은 바꾸지 않았다.

첫 사용자 안내(브라우저, PC 1280·휴대폰 390)
- 공개 메인 `/` Hero 버튼은 무료로 회원가입 `/signup`, 로그인 `/login`, 매장 찾기 `/find`, 영상 가이드 `/guide/videos` 네 개다. 역할별 시작 `/start/store`·`/start/supplier`·`/start/cooperative`·`/start/creator` 와 `/ai` 는 로그인 없이 본문이 보인다. 로그인 후 처음 시작하기는 `/my/start` 다.
- 매장 첫 업무 순서: 오늘 할 일 → 상품 검색 → 발주 초안 → 콘텐츠 → QR·TV → 매장 PC(맨 끝).
- 보완 1(반영): 2.0.0 SKILL 「0. First reply」.
  - 경영자·직원 등 사업 업무 요청이면 대화 첫 답변에 한 번만 역할별 가이드 [O4O 이용 가이드 보기](https://o4o-retail.co.kr/start/store) 를 보인다. 공급자·협업체는 `/start/supplier`·`/start/cooperative` 로 바꾼다.
  - 소비자 요청(매장 찾기·상품 조회·매장 문의)이면 가이드 링크와 매장 가입 권유 없이 바로 조회한다. `workspace` 도 부르지 않는다. 기존 소비자용 공개 안내 화면이 없어 링크는 생략했다(#45 7942837525). 대표 합성 시나리오는 `chatgpt-account-ab` 시험 '첫 요청 역할 분기'(소비자·경영자)다.
  - 가이드로 먼저 보내지 않고 요청한 업무를 바로 한다. 매장의 첫 업무 예시는 내 매장 상품 찾기다.
  - 가이드를 여는 데는 다시 로그인하거나 다시 연결할 필요가 없다.
  - 서버 연결 안내문은 바꾸지 않았다. 바꾸면 PlayMCP 심사본에도 영향이 있기 때문이다.
- 보완 3(미반영, 선택): 공개 메인 Hero 바로 아래 'PC·외부 AI 연결' 구역의 순서·문구 조정.
- Skydive: Retail 에는 해당 기능이 없다.

계정 유지(`apps/api/test/chatgpt-account-ab.test.ts`)
- 연결은 OAuth 토큰에 묶인 사용자 기준이고 웹 로그인 쿠키와 무관하다.
  - 같은 브라우저에서 웹을 A → B → 로그아웃으로 바꾸고 토큰을 갱신해도 A 의 매장만 보인다. B 매장은 거절된다.
  - 다매장이면 기본 매장이 없어 사용자가 고른다.
- A 의 권한이 빠지면 그 매장만 빠진다(FORBIDDEN). 연결을 해제하면 401 `connection revoked` 이고 갱신 토큰도 실패한다. 어느 경우에도 B 로 넘어가지 않는다.
- B 가 로그인된 브라우저에서 다시 연결하면 동의 화면이 '연결할 계정 B'를 보여 준다. 보완 2(반영)로 SKILL 2장에 다음을 적었다: 같은 계정으로 다시 연결하고 동의 화면의 계정을 확인한다(아니면 '다른 계정으로 로그인'). 다른 계정의 사업체로 이어 가지 않는다.
- 인증 변경은 필요 없다.
- 미검증: 실제 ChatGPT 화면에서 같은 순서(G17).

