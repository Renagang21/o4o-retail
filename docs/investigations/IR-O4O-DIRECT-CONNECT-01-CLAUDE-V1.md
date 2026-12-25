# IR-O4O-DIRECT-CONNECT-01-CLAUDE-V1: Claude 사용자 정의 커넥터로 O4O 직접 연결 검증

- 작성: 외부 AI 연동 개발 세션, 2026-12-20 (팀장 지시서 IR-O4O-DIRECT-CONNECT-01-CLAUDE-V1, Direct Connect 1단계)
- 성격: **조사와 실증 시험.** 서비스 코드, MCP 도구(개수·이름·설명·권한), OAuth 설정, ChatGPT·PlayMCP 심사본, 운영 데이터는 바꾸지 않았습니다.
- 운영 서버에 보낸 요청은 다음 세 가지뿐이고, 모두 쓰기가 아닙니다.
  - OAuth 안내 주소 조회
  - 토큰 없는 MCP 초기화
  - retailtok 공개 도구 호출(`tools/list`, `find_stores`)
- 운영 서버에서 하지 않은 것: 클라이언트 등록(DCR), 로그인, 초안 저장. 이 단계는 운영 DB에 기록이 생기므로 로컬 DB에서 실증했습니다.
- 관련 선행 조사: [IR-O4O-EXTERNAL-AI-INTEGRATION-BASELINE-V1](IR-O4O-EXTERNAL-AI-INTEGRATION-BASELINE-V1.md)
- 판정 표기
  - **성공(운영)**: 실제 운영 서버에서 확인함
  - **성공(로컬)**: 같은 코드를 로컬 DB에서 실제 HTTP 경로로 확인함
  - **성공(Claude Code)**: 실제 Claude Code CLI로 확인함
  - **미검증**: 시험하지 않음. 성공으로 보지 않습니다.

---

## 0. 결론

| 대상 | 주소 | 판정 | 근거 요약 |
|---|---|---|---|
| **O4O Retail** | `https://o4o-retail.co.kr/mcp` | **기존 구조 그대로 이용 가능(서버 측 확인 완료), 일반 Claude 화면 실제 연결은 미검증** | 운영 서버가 Claude에 필요한 응답을 모두 냄. 같은 코드로 Claude 콜백을 써서 7단계를 로컬에서 전부 통과 |
| **retailtok** | `https://retailtok.co.kr/mcp` | **기존 구조 그대로 이용 가능(공개 도구는 운영에서 확인), 로그인 도구는 미검증** | Claude Code로 운영 연결 성공, 공개 도구 호출 성공. 회원 도구는 Claude의 "필요할 때 로그인"으로 이어지는지 실제 시험 필요 |
| **O4O 약국** (Service Connect·Pharmacy) | `https://api.neture.co.kr/api/external-ai/mcp`, `…/pharmacy/mcp` | **설정 보완이 필요할 가능성이 높음, 실제 시험 필요** | 운영 OAuth 안내는 정상. 하지만 등록 콜백을 허용 목록과 **정확히 일치**로만 받고, 운영 목록(저장소 변수)에 Claude 콜백이 있다는 기록이 없음 |

- **비용:** O4O에 별도 AI 이용료가 생기지 않습니다. 두 서비스의 MCP 도구는 O4O 쪽 유료 AI(Gemini 등)를 부르지 않습니다(코드 확인). 대화와 추론은 이용자의 Claude 계정에서 처리됩니다.
- **최소 보완 사항**
  1. 약국: 운영 변수 `EXTERNAL_AI_REDIRECT_URIS`에 Claude 콜백 추가. 코드 변경 없음, 약국 통합 담당 몫.
  2. Retail: 운영 `OAUTH_REDIRECT_ALLOWLIST`가 설정되어 있다면 Claude 콜백이 들어 있는지 확인.
  3. 이용자 안내 문서 작성.
- **코드 보완은 지금 필요하지 않습니다.**

---

## 1. 조사 대상과 기준

| 저장소 | 기준 commit | 접근 |
|---|---|---|
| `Renagang21/o4o-retail` | `1ac4f02` (main `161220c` + 선행 조사 문서만) | 이 문서만 추가 |
| `Renagang21/o4o-platform` (약국) | `ed3b58e2` | **읽기 전용** |

시험 도구는 다음과 같습니다.
- 운영 조회: curl
- 로컬 실증: 로컬 PostgreSQL 16 + Retail 통합 시험 환경(`apps/api/test/helpers.ts`, 실제 Fastify 경로를 `app.inject`로 부름)
- 실제 클라이언트: Claude Code CLI 2.1.353. 사용자 설정과 분리된 임시 홈 폴더에서 실행했습니다.

Claude 공식 문서(2026-12-20 확인)
- https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
- https://code.claude.com/docs/en/mcp
- (지시서에 있던 `…/11503834-building-custom-connectors…`는 404였습니다.)

---

## 2. Claude 쪽 연결 조건 (공식 문서)

| 항목 | 내용 |
|---|---|
| 요금제 | Free, Pro, Max, Ultra, Team, Enterprise 모두 가능. **Free는 사용자 정의 커넥터 1개로 제한** |
| 추가 권한 | 개인 요금제는 본인이 추가. **Team은 Owner·Primary Owner만**, Enterprise는 Owner·Primary Owner와 '라이브러리 관리' 권한자만 추가. 조직에 추가한 뒤 각 구성원이 개별로 로그인함 |
| 표면 | claude.ai 웹, Claude Desktop, Cowork. 모바일 앱도 커넥터를 **쓸 수는** 있다고 읽히지만 모바일에서 **추가**하는 절차는 문서에 없음. Desktop의 Windows·Mac 구분은 문서에 없음 |
| 접속 위치 | **Anthropic 클라우드에서 O4O 서버로 접속.** Desktop에서도 원격 커넥터는 Claude 계정을 거쳐 클라우드가 중개함. 서버는 공용 인터넷 443 포트로 열려 있어야 함 |
| 로그인 방식 | OAuth / API 키 / 로그인 없음. OAuth 클라이언트 식별은 'Claude의 클라이언트(CIMD)', '자동 등록(DCR)', '직접 입력' 세 가지 |
| 콜백 주소 | `https://claude.ai/api/mcp/auth_callback` (claude.com 변형은 문서에 없음. Retail 코드는 두 가지 모두 대비) |
| 로그인 유지 | 서버 안내의 `scopes_supported`에 `offline_access`가 있으면 Claude가 요청하고, 갱신 토큰으로 로그인을 유지함 |
| 필요할 때 로그인 | 'Other options'의 "Sign in when needed": 인증 없는 도구를 먼저 쓰고 필요할 때 로그인 |
| 대화에서 쓰기 | 대화창 "+" → Connectors에서 대화마다 켜고 끔. 'Search and tools'에서 도구별로 끔. 도구 실행 승인("Allow always" 주의) |
| 해제 | claude.ai/customize/connectors 에서 Remove. 편집은 지우고 다시 추가 |
| Claude Code | `claude mcp add --transport http <이름> <주소>` 후 `/mcp`에서 로그인. 콜백은 `http://localhost:<무작위 포트>/callback`(`--callback-port`로 고정 가능). claude.ai 계정으로 로그인한 Claude Code에는 claude.ai 커넥터가 자동으로 보임 |
| 비용 | 문서에 명시 문구 없음. 대화는 이용자의 Claude 요금제 사용량으로 처리됨(구조상 판단) |

---

## 3. 기존 연결 기반 확인 (지시서 A)

| 항목 | O4O Retail (`o4o-retail.co.kr`) | retailtok (`retailtok.co.kr`) | O4O 약국 (`api.neture.co.kr`) |
|---|---|---|---|
| MCP 주소 | `/mcp` | `/mcp` | `/api/external-ai/mcp`(Service Connect), `/api/external-ai/pharmacy/mcp`(Pharmacy) |
| 전송 방식 | Streamable HTTP, stateless JSON | 같음 | 같음 |
| 토큰 없는 요청 | **401 + `WWW-Authenticate: Bearer resource_metadata=…`** (성공(운영)) | 공개 도구는 200, 회원 도구 호출은 401 + resource_metadata (성공(운영)) | **401 + resource_metadata + `scope="o4o:read"`** (성공(운영)) |
| 프로토콜 버전 | `2025-06-18`·`2025-11-25`는 그대로, **`2026-07-28` 요청에는 `2025-11-25`로 응답**(성공(로컬)). 규격상 정상 협상 | 운영 초기화 `2025-06-18` 응답 확인 | 미확인(이번에 협상 시험 안 함) |
| 인가 서버 | `/api/auth`(Better Auth). RFC 8414·OIDC 안내 | 같은 구조(발급자 retailtok) | 자체 구현. 루트(`/`)와 `/pharmacy-ai` 두 발급자 |
| 자동 등록(DCR) | **지원, 인증 없이 열림**(`registration_endpoint` 안내 확인) | 같음 | **지원.** 단 콜백이 `EXTERNAL_AI_REDIRECT_URIS`와 **정확히 일치**해야 함(`EA/auth/oauth-provider.ts` 283–290행). 목록 밖이면 400 "등록되지 않은 연결 반환 주소입니다." |
| CIMD | 안내에 `client_id_metadata_document_supported` 없음 → Claude는 DCR 사용 예상 | 같음 | 없음 → DCR |
| 콜백 허용 목록 | `OAUTH_REDIRECT_ALLOWLIST`가 **비어 있으면 모두 받고**, 있으면 그 안만 받음. 운영 값은 미확인. 코드 주석의 운영 권장값에 `claude.ai`·`claude.com` 콜백 포함(`env.ts:103`). 동의 화면은 claude.ai를 '잘 알려진 AI'로 보여 경고를 약하게 함(`apps/web/src/pages/Consent.tsx:11`) | 허용 목록 없음(`PLAYMCP-SUBMISSION-V1.md:119`) | 운영 값은 저장소 변수라 미확인. 약국 문서에 Claude 콜백 등록 기록 없음(ChatGPT 우선 운영) |
| `offline_access` 안내 | **있음** → Claude가 요청해 갱신 토큰 받음 | 있음 | **없음.** 다만 약국은 범위와 무관하게 항상 갱신 토큰을 발급(`EA/auth/oauth-provider.ts:594`)하므로 로그인 유지에는 지장 없음(코드 판단, 미검증) |
| PKCE | S256 | S256 | S256 |
| 토큰 수명 | 접근 1시간, 갱신 30일, 갱신마다 교체 | 접근 1년(PlayMCP 사정) | 접근 15분, 연결 30일 |
| 연결 해제 | 회원 웹 'AI 연결'에서 해제 → 토큰·사용 기록 삭제, `/mcp`가 매 호출 동의 재확인 | 같음 | `/api/external-ai/connections` 해제, OAuth `/revoke` |
| Claude 식별 | 콜백 규칙상 **`general`**(Claude, 그 밖의 AI 모두). 따로 'claude'로 구분하지 않음 | play 경로는 연결 종류와 무관하게 **공통 17개** | 플랫폼 구분 없음 |
| 받는 도구 | **legacy 62개, PC 도구 5개 포함**. `pc:use` 범위도 남음(ChatGPT·PlayMCP는 뺌) | 17개(공개 3 + 소비자 2 + 경영자 12) | 62개(역할별 호출 시점 판정) |
| 권한·사업체 제한 | 토큰은 회원에만 묶임. 도구마다 `orgId`를 받아 구성원·역할·구독을 매번 확인 | 같음 | 호출마다 역할·관계·자격 판정 |
| Origin 검사 | 상태 변경 `/api/*`만 검사, `/mcp`는 Bearer | 같음 | Origin 헤더가 **있으면** 자기 주소만 허용(`EA/mcp/mcp.routes.ts:600-606`). 서버 간 호출은 보통 Origin이 없어 ChatGPT와 같은 조건(미검증) |

---

## 4. 실제 연결 시험 결과 (지시서 B)

### 4-1. 일반 Claude 화면 vs Claude Code 구분

| 단계 | 일반 Claude(claude.ai 웹·Desktop) | Claude Code(CLI) | 로컬 실증(같은 서버 코드, Claude 콜백) |
|---|---|---|---|
| 1. MCP 주소 등록 | **미검증**(개발 세션에서 claude.ai 화면을 쓸 수 없음) | **성공(Claude Code, 운영).** 4개 주소 모두 등록. `o4o-retail`·약국 2개는 "Needs authentication"(OAuth 인식), `retailtok`은 "Connected" | DCR 201(공개 클라이언트 `none`, 비밀값 `client_secret_post` 모두) |
| 2. 로그인·동의 | 미검증 | 미검증(O4O 회원 로그인이 필요하고, 운영 DCR은 기록이 남아 하지 않음) | **성공.** 동의 후 Claude 콜백으로 돌아옴, 접근·갱신 토큰 발급 |
| 3. 도구 목록 | 미검증 | retailtok **성공(운영)**: 17개. 나머지는 로그인 뒤라 미검증 | **성공.** 62개(PC 5개 포함), 연결 종류 `general`, 범위에 `pc:use` 포함 |
| 4. 작업공간 조회 | 미검증 | 미검증 | **성공.** `workspace` 소속 1곳 |
| 5. 공개 상품 또는 테스트 자료 조회 | 미검증 | retailtok `find_stores` **성공(운영)**(검색어 '마트', 결과 0건과 재고 안내문 정상) | **성공.** 시험 매장 `search_products` |
| 6. 비공개 초안 저장 | 미검증 | 미검증(운영 쓰기 금지) | **성공.** `save_content_draft` → `status=draft` |
| 7. 해제·재연결 | 미검증 | 미검증 | **성공.** 갱신 성공(토큰 교체) → 해제 후 기존 토큰 401, 갱신 400 → 재연결 후 `workspace` 정상 |

추가 확인 사항
- **로컬 자동 시험:** Claude 콜백을 포함한 Retail OAuth·MCP 기존 시험 6개 파일, 101건이 통과했습니다.
  - 대상 파일: `ai-connections`, `presubmit-r1`, `mcp-v2`, `mcp`, `oauth-client-auth`, `common-mcp`
- **7단계 실증 시험은 임시 파일로 실행하고 지웠습니다.** 커밋하지 않았습니다.
- **retailtok 회원 도구를 토큰 없이 부른 경우:** HTTP 401 + `WWW-Authenticate`가 옵니다. Claude가 이 응답으로 로그인 창을 띄우는지("Sign in when needed")는 **미검증**입니다.

### 4-2. 약국에서 확인하지 못한 것

- 운영 DCR에 Claude 콜백(`https://claude.ai/api/mcp/auth_callback`)을 보내면 201인지 400인지 확인하지 못했습니다. 운영 등록 기록이 생기므로 보내지 않았습니다.
- Claude Code 콜백은 `http://localhost:<포트>/callback`입니다. 정확히 일치하는 목록 방식에서는 **무작위 포트 때문에 실패**합니다. 포트를 고정(`--callback-port`)하고 그 주소를 목록에 넣어야 합니다.
- 결론적으로 약국은 대표자 시험(6장)에서 1단계(로그인 창이 뜨는지)를 먼저 확인해야 합니다.

---

## 5. 기존 기능 재사용 범위

**그대로 재사용하는 것(새 개발 없음)**
- MCP 서버 3개(Retail `/mcp`, retailtok `/mcp`, 약국 2개 주소)
- OAuth 인가 서버(DCR, PKCE, 갱신, 해제), 동의 화면
- 회원 권한·사업체 확인, 요청 제한, 중복 방지
- 회원 웹의 'AI 연결' 목록과 해제 화면
  - Retail은 Claude 연결을 `외부 AI(Claude 등)`로 보여 줍니다(`R:ai-channel.ts:54`).

**그대로 두는 것**
- MCP 도구 개수·이름·설명·권한
- ChatGPT·PlayMCP 심사본
- `aiChannelOf` 판정(Claude = `general`)

---

## 6. 이용자 연결 절차 (얼리어답터 안내 초안)

### 6-1. claude.ai 웹 또는 Claude Desktop (Windows·Mac)

1. Claude에 로그인합니다. Free 요금제는 사용자 정의 커넥터를 1개만 둘 수 있습니다.
   - Team·Enterprise는 조직 Owner가 먼저 추가해야 합니다.
2. **설정 → 커넥터(Customize → Connectors) → 사용자 정의 커넥터 추가**를 엽니다.
3. 이름과 주소를 넣습니다. 매장 업무는 `https://o4o-retail.co.kr/mcp`, 약국은 `https://api.neture.co.kr/api/external-ai/pharmacy/mcp`입니다(약국은 7장 보완 뒤).
   - 로그인 방식은 OAuth, 클라이언트는 자동 등록(DCR)을 고릅니다. 기본값으로 두면 됩니다.
4. **연결(Connect)**을 누르면 O4O 로그인 창이 뜹니다. O4O 회원으로 로그인합니다.
5. 동의 화면에서 연결 대상이 `claude.ai`인지 확인하고 허용합니다.
6. 새 대화에서 "+" → Connectors → O4O를 켭니다. 그리고 "내 매장 작업공간 보여 줘", "우유 상품 찾아 줘", "새 상품 소개 초안 만들어 줘"처럼 요청합니다.
7. 해제는 두 곳 중 한 곳에서 합니다: Claude 커넥터 화면의 Remove, 또는 O4O 웹 **내 정보 → AI 연결**의 연결 해제.

### 6-2. Claude Code (개발자·고급 이용자)

```bash
claude mcp add --transport http o4o-retail https://o4o-retail.co.kr/mcp
```

추가한 뒤 Claude Code 안에서 `/mcp`를 열어 o4o-retail을 고르고 로그인합니다. 브라우저 로그인 뒤 동의 화면의 전달 주소가 `localhost`로 보입니다.

### 6-3. 이용자 불편 사항

- 주소를 직접 입력해야 합니다. Free는 1개 제한이 있고, Team은 Owner만 추가할 수 있습니다.
- 대화마다 커넥터를 켜야 하고, 도구 실행 승인 창이 뜹니다.
- Retail 연결에서는 도구가 62개라 Claude가 도구를 고르는 데 혼선이 있을 수 있습니다(실사용에서 확인 필요). ChatGPT 공통 17개 전환 결정 시 Claude(general) 연결도 22개가 됩니다(`CHATGPT-COMMON-17-SWITCH-V1.md`).
- 접근 토큰 1시간, 갱신 30일입니다. 30일 넘게 쓰지 않으면 다시 연결해야 합니다(Retail). 약국은 연결 30일입니다.
- 모바일에서 커넥터를 추가하는 방법은 문서에 없습니다. 웹이나 Desktop에서 추가한 뒤 쓰는 것을 전제로 안내합니다.

### 6-4. 대표자 실제 시험 절차 (지시서 B, 결과를 이 표에 채움)

준비 사항
- 실제 환자정보와 운영 업무 데이터는 쓰지 않습니다.
- Retail은 심사용 sandbox 계정(`scripts/review-seed.ts`로 만든 `[심사용]` 매장)을 씁니다.
- 약국은 `o4o-platform/docs/TEST-ACCOUNTS.md`의 시험 계정을 씁니다.
- 비밀번호는 대표자가 보관하며 문서에 적지 않습니다.

| # | 시험 | Retail(claude.ai) | Retail(Desktop) | 약국 Pharmacy(claude.ai) | 성공 기준 |
|---|---|---|---|---|---|
| 1 | 커넥터 추가 → 연결 누름 | | | | O4O 로그인 창이 뜸. 약국에서 "등록되지 않은 연결 반환 주소" 오류가 나면 7장 보완 필요 |
| 2 | 로그인·동의 | | | | 동의 화면 전달 주소 `claude.ai`, 허용 후 Claude로 돌아와 "연결됨" |
| 3 | 도구 목록 | | | | Claude 커넥터 상세에 도구가 보임(Retail 62, 약국 62) |
| 4 | "내 작업공간 보여 줘" | | | | sandbox 매장 1곳 표시 |
| 5 | "우유 상품 검색해 줘" | | | | 결과 또는 '없음' 응답(오류 아님) |
| 6 | "시험 초안 하나 저장해 줘" | | | | 초안 저장, O4O 웹에서 비공개 초안 확인 후 삭제 |
| 7 | O4O 웹에서 해제 → Claude에서 다시 요청 → 다시 연결 | | | | 해제 뒤 실패, 재연결 뒤 정상 |
| 8 | 다음 날 다시 사용 | | | | 재로그인 없이 동작(갱신 토큰) |
| 9 | (선택) retailtok 주소로 "Sign in when needed" | | | — | 로그인 없이 `find_stores`, 회원 도구 요청 때 로그인 창 |

---

## 7. AI 비용 부담 구조

| 항목 | 판정 | 근거 |
|---|---|---|
| 대화·추론 비용 | **이용자의 Claude 요금제** | 커넥터는 이용자 Claude 계정에서 동작(Anthropic 클라우드가 O4O MCP를 호출) |
| O4O 쪽 LLM 비용 | **없음** | Retail `R:mcp/`·`R:mcp.ts`에 Gemini 호출 없음(검색 0건). 약국 `EA/tools`·`EA/mcp`에 외부 AI 호출 없음. 내장 AI(`/api/org/ai/*`, Gemini)는 MCP와 별개 |
| 사진·문서 판독 | 이용자의 Claude가 판독 | 거래명세서는 AI가 읽은 결과만 `prepare_trade_document`로 받음 |
| O4O 서버 부담 | 일반 MCP 호출 처리량만 | 기존 요청 제한 그대로(연결당 120/분 등) |

---

## 8. 기존 서비스 영향

- **영향 없음(이번 작업).** 코드, 설정, 도구, 심사본을 바꾸지 않았습니다. 운영에는 읽기 요청만 보냈습니다.
- 앞으로 Claude 이용자가 늘 때 고려할 점입니다.
  - Retail에서 Claude 연결은 `general`이라 ChatGPT 심사 범위(도구 묶음, 상품 제한)와 따로 동작합니다. 심사본에 영향이 없습니다.
  - retailtok은 공개 도구 호출을 IP당 600/분(`mcp-unauth`)으로 셉니다. 많은 Claude 이용자가 같은 Anthropic 송신 IP로 로그인 없이 부르면 한도에 먼저 닿을 수 있습니다(추론, 실사용 관찰 필요).
  - retailtok 경로는 연결 사용 기록(`ai_connection_usage`)을 남기지 않습니다(선행 조사 결과). Claude 연결의 마지막 호출 시각이 Retail 웹에 보이지 않습니다.
  - 약국 허용 목록에 Claude 콜백을 넣으면 Claude 외 누구나 그 콜백으로 등록할 수 있습니다. 하지만 코드는 Claude로만 전달되고 PKCE·로그인·동의는 그대로입니다. ChatGPT 콜백과 같은 위험 수준입니다.

---

## 9. 추가 개발·설정 TODO (지시서 D 분류)

| # | 항목 | 분류 | 최소 범위 | 담당 |
|---|---|---|---|---|
| D1 | Retail 서버 측 Claude 연결 | **기존 구조 그대로 이용 가능** | 없음 | — |
| D2 | Retail 운영 `OAUTH_REDIRECT_ALLOWLIST` 확인 | **설정 확인** | 비어 있으면 그대로 됨. 값이 있으면 `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback` 포함 여부 확인. Claude Code까지 열려면 `http://localhost:<고정 포트>/callback` 검토 | 병합·배포 세션(읽기 전용 확인) |
| D3 | 약국 운영 `EXTERNAL_AI_REDIRECT_URIS`에 Claude 콜백 추가 | **설정 보완(코드 변경 없음)** | 저장소 변수에 `https://claude.ai/api/mcp/auth_callback`(필요하면 claude.com 변형) 추가 → 재배포. 약국 Service Connect와 Pharmacy 둘 다 이 목록을 씀 | **약국 통합 담당**(이 세션은 약국을 바꾸지 않음) |
| D4 | 이용자 연결 안내 | **문서 보완** | 6장을 웹 안내 문구로 다듬기. Retail 공개 `/ai` 안내 화면에 Claude 연결 절차를 넣을지는 팀장 판단 | 팀장 판단 후 개발 세션 |
| D5 | 일반 Claude 화면 실제 연결 | **실제 시험 필요** | 6-4 절차(대표자) | 대표자 |
| D6 | retailtok "Sign in when needed" | **실제 시험 필요** | 6-4 9번 | 대표자(선택) |
| D7 | 약국 MCP 프로토콜 버전 협상 | **실제 시험 필요** | Claude 연결 시험에서 함께 확인됨 | 대표자 시험 결과로 판정 |
| D8 | Claude 별도 식별(`claude` 채널) | **보류(지금 불필요)** | 현재 `general`로 충분. 플랫폼별 구분은 선행 조사 10-4와 함께 결정 | 팀장·대표자 |
| D9 | Claude용 도구 묶음 축소(62개 → 공통) | **보류** | MCP 변경 원칙상 이번 범위 밖. 실사용 혼선이 확인되면 검토 | 대표자 결정 사항 |

**플랫폼 정책으로 연결 불가인 항목:** 없음. 다만 Team 요금제는 Owner만 추가할 수 있고 Free는 1개 제한이 있습니다.

---

## 10. 팀장 판단이 필요한 사항

1. **약국 콜백 추가(D3) 요청 여부와 경로.** 약국 저장소는 이 세션에서 읽기 전용이므로, 약국 통합 담당에게 변수 추가를 요청할지 판단이 필요합니다.
2. **Claude Code(localhost 콜백)까지 공식 지원할지.**
   - 일반 Claude만 지원하면 claude.ai 콜백만 있으면 됩니다.
   - Claude Code까지 지원하면 고정 포트 안내와 허용 목록 추가가 필요합니다.
3. **얼리어답터용 Retail 연결 주소.**
   - `o4o-retail.co.kr/mcp`: 62개, PC 도구 포함, 로그인 필수
   - `retailtok.co.kr/mcp`: 17개, 공개 도구는 로그인 없이
   - 대상이 매장 경영자면 전자, 소비자 체험이면 후자가 맞습니다.
4. **대표자 실제 시험(6-4) 일정.** CLAUDE.md 운영 검증 원칙(전체 개발 뒤 일괄)과 이번 단계별 검증 방식 중 어느 쪽으로 할지 정해야 합니다.

---

## 11. TODO 재검증 (지시서 항목별)

| 지시 항목 | 다룬 곳 | 상태 |
|---|---|---|
| A. 운영 MCP 엔드포인트 | 3장 | 확인(운영) |
| A. 전송 방식·프로토콜 호환 | 3장, 4장 | Retail 확인(로컬·운영), 약국 버전 협상 미확인(D7) |
| A. OAuth 방식, DCR·CIMD | 3장 | 확인(운영 안내). CIMD는 두 서비스 모두 미지원 → DCR |
| A. 로그인·동의·갱신·해제 | 4장 | Retail 성공(로컬), 운영은 미검증 |
| A. Claude 식별 | 3장 | Retail `general`, 약국 구분 없음 |
| A. 권한·사업체 제한 | 3장 | 기존 구조 그대로(선행 조사 6장) |
| B. 1~7단계 | 4장 | 로컬 전부 성공, Claude Code 1단계 성공(운영), 일반 Claude 화면 전부 미검증 → 6-4 |
| C. 요금제·표면·절차·불편·비용 | 2장, 6장, 7장 | 문서 기준 확인. 모바일 추가 방법·Windows Desktop 세부는 문서에 없음 |
| D. 분류 | 9장 | 완료 |
| 산출물 9개 항목 | 1~10장 | 완료 |

- 승인 없이 서비스 코드 수정, 운영 배포, MCP 도구 변경, 유료 AI API 사용을 하지 않았습니다.
- 이번 조사 중 이 개발 환경 네트워크 허용 목록에 `api.neture.co.kr`을 추가했습니다(약국 운영 OAuth 안내 조회용, 대표자 승인).
