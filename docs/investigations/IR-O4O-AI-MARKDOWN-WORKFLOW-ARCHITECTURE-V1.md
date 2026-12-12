# IR-O4O-AI-MARKDOWN-WORKFLOW-ARCHITECTURE-V1

> 대화 중심 · MCP 중심 · Markdown 업무 지식 기반 공통 AI 구조 조사 및 설계 제안

- 작성일: 2026-12-12
- 조사 기준: `Renagang21/o4o-retail` main `9d4ec17`. O4O 약국 저장소는 최신 main 을 읽기 전용으로 조사했다.
- 범위: **조사·설계 제안만** 한다.
  - 서비스 코드, DB, MCP 계약, 심사 제출 패키지는 바꾸지 않았다.
  - 진행 중인 OpenAI 심사에 영향을 주는 변경은 없다.
- 약국 저장소 서술 원칙: 약국 저장소는 비공개다. 그래서 이 문서는 **구조 수준**으로만 적는다.
  - 내부 파일 경로, 권한 범위 이름, 호스트, 보안 판정 논리는 적지 않는다.
  - 상세는 약국 팀 문서에서 확인한다.
- 표기: 판단마다 다음 중 하나를 붙인다.
  - **[사실]** 출처·코드로 확인한 것
  - **[판단]** 기술적 판단
  - **[미확인]** 공식 근거를 찾지 못했거나 실제로 시험하지 않은 것
  - **[제안]**
- 출처 상태 구분: **공식**(제공사 공식 문서), **실험/베타**(공식이지만 시험 단계), **표준 제안**(MCP SEP 등), **개인 의견**(블로그 등).
- 결론 미리보기 (각 답의 근거는 [16장](#16-대표자-질문에-대한-답) 참고):
  1. Markdown 만으로 **응답 구조·순서·우선순위·다음 행동**은 크게 바꿀 수 있다. **새 자료·권한·계산·새 도구**는 바꿀 수 없다.
  2. 지식을 **도구 결과**로 내려 보내면 플러그인 재배포·재심사 없이 고칠 수 있다.
  3. ChatGPT·Claude·자체 AI 가 **같은 Markdown 원본**을 쓸 수 있다.
  4. 권장 구조는 **혼합형(C)** 이다: 짧은 고정 안내(SKILL.md·instructions)와 서버가 결과에 붙여 보내는 Markdown 업무 지식을 함께 쓴다.

---

## 0. 산출물 목록 (요청서 15장 대응)

| # | 요청 산출물 | 위치 |
|---|---|---|
| 1 | 최신 동향 | 3장 |
| 2 | Retail 현황 | 4-1 ~ 4-3 (R) |
| 3 | 약국 현황 | 4-1 ~ 4-3 (P) |
| 4 | 두 서비스 비교 | 4-4 |
| 5 | 중복·공백 | 4-5 |
| 6 | 구조 비교 | 7장 |
| 7 | 재배포 없이 바꿀 수 있는 범위 | 6장 · 7-4 |
| 8 | AI 별 호환성 | 7-5 |
| 9 | 위젯 유지·대체·제거 | 10장 |
| 10 | 보안 | 9장 |
| 11 | 작성·관리·검증 | 11장 · 13장 |
| 12 | 권장 구조와 근거 | 7-6 · 8장 |
| 13 | PoC | 14장 |
| 14 | 단계별 계획 | 17장 |
| 15 | 후속 WO 후보 | 18장 |
| 16 | 대표자·팀장 결정 사항 | 19장 |

---

## 1. 조사 질문

| 질문 | 상세 위치 | 요약 위치 |
|---|---|---|
| Markdown 만 바꿔서 AI 응답 품질을 어디까지 올릴 수 있는가 | 6장 | 16장 |
| 재배포 없이 업무 지식을 고칠 수 있는가 | 7장 | 16장 |
| ChatGPT·Claude·자체 AI 가 같은 지식을 쓸 수 있는가 | 7-5 | 16장 |
| 어떤 위젯을 없앨 수 있는가 | 10장 | 16장 |
| 관리·검증 방법 | 11~13장 | 16장 |
| 얼마나 재사용할 수 있는가 | 8장 | 16장 |
| 가장 작은 시작은 무엇인가 | 14장 | 16장 |

## 2. 조사 방법

- 최신 공식 문서를 직접 받아 읽었다(2026-12-12). 기억에 기대지 않았다.
  - developers.openai.com 은 Markdown 판(`.md`)을 받았다.
  - platform.claude.com / docs.claude.com 과 MCP 사양 저장소(GitHub)도 읽었다.
- 일부 사이트는 이 환경의 네트워크 정책 때문에 직접 받을 수 없었다. 이 사이트들은 GitHub 원본 저장소로 대신 확인했다.
  - 막힌 곳: modelcontextprotocol.io, agentskills.io, learn.chatgpt.com
- Retail 은 코드를 직접 읽었다.
- 약국은 최신 main 을 읽기 전용으로 구조만 조사했다.

---

## 3. 최신 동향

### 3-1. OpenAI (ChatGPT 플러그인 · Apps SDK)

| # | 내용 | 구분 | 출처 (2026-12-12 확인) |
|---|---|---|---|
| O1 | "Apps" 가 **"plugins"** 로 바뀌었다. 플러그인은 **skills + MCP 서버 + (선택) UI** 묶음이다. 같은 묶음을 ChatGPT 와 Codex 가 함께 쓴다. | [사실] 공식 | developers.openai.com/apps-sdk/concepts/plugins |
| O2 | Skill 은 `skills/<이름>/SKILL.md` 폴더다. 설명(메타데이터)만 먼저 읽히고, 쓸 때 본문이 읽힌다. 문서는 `references/` 에 정책·예시를 두라고 권한다. | [사실] 공식 | …/apps-sdk/build/skills, …/concepts/skills |
| O3 | ChatGPT 에서 references 파일을 **필요할 때만** 읽는다는 명시는 API(Responses `/v1/skills`)에만 있다. ChatGPT 화면에서의 읽기 방식은 공식 서술을 찾지 못했다. | [미확인] | …/api/docs/guides/skills |
| O4 | MCP 서버 `instructions` 를 ChatGPT·Codex 가 도구 메타데이터와 함께 쓴다. "가장 중요한 내용은 **처음 512자** 안에", "도구 설명을 반복하지 말 것". | [사실] 공식 | …/apps-sdk/build/mcp-server ("Add server instructions") |
| O5 | **변경 경로 3종** (app-review "Other changes"):<br>① 메타데이터·자산·**skills**·인증·엔드포인트 → **새 ZIP + 심사**<br>② 도구 이름·설명·스키마·annotations·도구 `_meta`·UI 참조·**server instructions** → 배포만 하면 **자동 연속 점검**. 통과 전까지는 이전 정의가 살아 있다.<br>③ **도구 결과(결과 `_meta` 포함)·업무 데이터의 서버 쪽 변경** → 스캔·제출·새 버전 **불필요**, 배포 즉시 반영. | [사실] 공식 | …/apps-sdk/deploy/app-review ("Continuous review", "Other changes"), …/deploy/submission |
| O6 | MCP 서버 주소(origin)를 바꾸면 새 플러그인이 된다. | [사실] 공식 | 같음 |
| O7 | UI(위젯)는 **선택**이다. 쓰임새: 살펴보기·비교·편집·확인·이동. ChatGPT 는 MCP Apps(`_meta.ui.resourceUri`)를 구현한다. `window.openai` 는 이전 방식이고, UI 자원 캐시는 최대 1시간이다. | [사실] 공식 | …/build/chatgpt-ui, …/concepts/ui-guidelines |
| O8 | MCP Resources·Prompts 가 개념 문서에는 나온다. 그러나 문서의 사용 예는 모두 UI(`ui://`) 용이다. **UI 가 아닌 resources/prompts 를 ChatGPT 가 쓰는지는 공식 근거가 없다.** | [미확인] | …/concepts/mcp-server |
| O9 | 도구 응답에는 "요청과 직접 관련된 자료만" 담는다. 진단·추적용 내부 식별자(요청 ID·시각 등)는 꼭 필요할 때만. "프롬프트 주입이 서버에 도달한다고 가정하라." | [사실] 공식 | …/guides/security-privacy, …/plugin-guidelines |
| O10 | 품질 평가: **골든 프롬프트 세트**(직접·간접·부정 요청)로 정밀도·재현율을 보고, 메타데이터를 바꿀 때마다 다시 돌린다. | [사실] 공식 | …/guides/optimize-metadata |
| O11 | Skills 형식은 공개 표준 **Agent Skills** 를 따른다. | [사실] 공식 | …/build/skills |

### 3-2. Anthropic (Claude) · MCP 사양

| # | 내용 | 구분 | 출처 (2026-12-12 확인) |
|---|---|---|---|
| A1 | Claude Skills 크기와 읽기 단계:<br>· 이름 ≤64자, 설명 ≤1024자<br>· ①메타데이터 약 100토큰은 늘 읽음 ②본문 5천 토큰 미만은 쓸 때 ③추가 파일은 필요할 때<br>· 본문 500줄 이하 권장 | [사실] 공식 | platform.claude.com/docs/agents-and-tools/agent-skills/overview, …/best-practices |
| A2 | Skills 는 claude.ai(업로드), Claude Code, API(`/v1/skills`)에서 쓴다. **표면 간 자동 동기화는 없다.** 조직 단위 배포가 가능하다. | [사실] 공식 | 같음 |
| A3 | Agent Skills 표준을 Linux Foundation 산하 AAIF 에 기증했다. ChatGPT 등 여러 제품이 채택했다. | [사실] 공식 발표 / 채택 수는 [미확인] | anthropic.com/news (2026-10) · agentskills.io(직접 접근 불가, GitHub 로 확인) |
| A4 | "Skills = 절차, MCP = 연결". 도구 안내는 일반적으로 쓰고, 업무 절차는 skill 로 둔다. | [사실] 공식 블로그 | anthropic.com/engineering 블로그 2025-12-19 |
| A5 | claude.ai 커넥터:<br>· tools·prompts·resources 를 지원하고, subscriptions·sampling 은 지원하지 않는다.<br>· 결과 약 15만 자, 240초 제한.<br>· readOnlyHint·destructiveHint 표시가 필요하다. | [사실] 공식 | support/docs: Remote MCP connectors |
| A6 | Claude Code 는 MCP instructions 를 세션 시작 때 읽는다(최대 4,096자). claude.ai 웹이 instructions 를 대화에 넣는지는 공식 서술을 찾지 못했다. | Code 는 [사실] / 웹은 [미확인] | docs.claude.com/claude-code/mcp |
| A7 | MCP 최신 사양 **2026-07-28**:<br>· 무상태(stateless)이고, `server/discover` 가 instructions 를 담는다.<br>· 결과 캐시 `ttlMs`/`cacheScope` 가 있다.<br>· 클라이언트 등록 방식이 DCR → **CIMD** 권장으로 바뀌었다.<br>· instructions 는 "선택적 안내"이고, 클라이언트가 어떻게 쓸지는 정해지지 않았다.<br>· annotations 는 **신뢰하지 않는 값**이다. | [사실] 표준 | github.com/modelcontextprotocol/specification (2026-07-28) |
| A8 | **Skills over MCP**:<br>· 표준: SEP-2640 Final(2026-09-13), 확장 `io.modelcontextprotocol/skills`. `skills/list`·`skills/get`·`skill://` 자원, SHA-256 요약값, "내용은 신뢰하지 않음".<br>· 지원: Claude Code 공개 베타. claude.ai 웹 지원은 [미확인].<br>· Anthropic 권고: "계정·조직·역할에 따라 달라지는 지식은 서버에서 내려 보내라". | 표준 제안(Final) + **실험/베타** | 사양 저장소 SEP-2640 · Claude Code 문서 |
| A9 | MCP Apps(UI 확장)는 안정판이다(2026-01-26). ChatGPT·Claude·VS Code 등이 지원한다. | [사실] 표준 | 사양 저장소 ext-apps |
| A10 | 도구가 30~50개를 넘으면 도구 선택 정확도가 떨어진다. 도구 검색(`defer_loading`)으로 완화한다. | [사실] 공식 | platform.claude.com tool-search-tool |
| A11 | 평가:<br>· 실패 사례로 20~50개 과제를 만들고, 결과로 채점하고, pass@k/pass^k 를 본다.<br>· "능력 평가"와 "회귀 평가"는 나눈다. | [사실] 공식 블로그 | anthropic.com/engineering "Demystifying evals"(2026-01-09), "Writing tools for agents"(2025-09-11) |
| A12 | 도구 결과·자원 안의 지시는 신뢰하지 않는다(도구 오염·rug pull). | [사실] 커뮤니티 표준 | OWASP MCP Security Cheat Sheet |

### 3-3. 동향 요약 [판단]

1. 두 회사 모두 같은 방향이다: **절차 지식은 Markdown(Skill), 실행·자료는 MCP 도구, 화면은 선택(MCP Apps)**.
2. 다만 **Skill 파일은 플랫폼마다 따로 올려야 한다.** ChatGPT 는 ZIP, Claude 는 업로드 또는 조직 배포. 그리고 바꿀 때 재심사나 재업로드가 필요하다.
3. 모든 AI 에서 **공통으로 확실히 전달되는 통로는 "도구 결과"뿐**이다.
   - instructions·resources·prompts·skills-over-MCP 는 AI 마다 지원 여부나 방식이 다르거나 미확인이다.
4. 따라서 **자주 바뀌는 업무 지식은 서버가 도구 결과로 내려 보내고**, 플랫폼 Skill 에는 거의 바뀌지 않는 길잡이만 두는 것이 두 회사 문서와 맞다.

---

## 4. 기존 구현 조사

### 4-1. AI 지식 — 사람이 읽는 문서와 실제로 AI 에 들어가는 것

#### (R) Retail

| 지식 | 위치 | 실제로 AI 에 들어가는가 |
|---|---|---|
| ChatGPT Skill | `integrations/chatgpt-plugin/skills/o4o-retail-start/SKILL.md` (38줄) | ChatGPT 만. 서버는 읽지 않는다. 바꾸면 새 ZIP·심사가 필요하다. |
| MCP instructions | `apps/api/src/mcp.ts:40-55`, `instructionsFor(channel)`<br>· 13개 항목, 약 4.6KB<br>· PC 채널은 추가 문구가 붙는다 | ChatGPT·Codex·Claude Code. claude.ai 웹은 [미확인]. 바꾸면 자동 연속 점검. |
| 업무 안내 `workGuides` | `apps/api/src/ai/knowledge.ts:7-163`<br>· TS 객체 `{title, steps[], cautions[]}`, 13개 주제<br>· `internalGuides`(자금 등), 오류 복구 `errorRecovery` 도 있다 | ① MCP `get_work_guide` 결과<br>② 자체 AI(Gemini) 시스템 프롬프트 — **매번 전체 안내를 직렬화해서 넣는다** (`modules/ai.ts` `systemPrompt`) |
| 공개 홈페이지·콘텐츠 규칙 | `SITE_HTML_RULES` 는 `get_site_kit` 결과에, `CONTENT_HTML_RULES` 는 `save_content_draft` **설명** 안에 | 앞의 것은 결과(심사 불필요). 뒤의 것은 설명(자동 점검 대상). |
| 사업체별 프로그램 설명서 `program_manuals` | DB 표, 사업체별<br>· 최대 3만 자, 사업체당 200개<br>· 민감정보는 거절 | **사람만 본다.** AI 도구는 없다. 앞으로 "사업체가 등록한 지식"을 담을 곳의 선례다. |
| 사람용 문서 `docs/**` | 설계·운영 문서 | AI 에 들어가지 않는다. |

[사실] 업무 지식의 "원본"은 Markdown 이 아니다. **TS 코드 안의 상수**다. 그래서 지식을 고치려면 코드 PR·CI·배포가 필요하다. 다만 결과로 내려 보내는 부분은 OpenAI 재심사가 필요 없다.

#### (P) 약국 (구조 수준)

| 지식 | 실제로 AI 에 들어가는가 |
|---|---|
| 개발용 AGENTS.md 와 개발 도구용 skills | 개발 작업용이다. 서비스 AI 에는 들어가지 않는다. |
| 사람용 AI 안내 문서(Markdown) | 코드가 읽지 않는다. |
| **업무 안내 모듈**(TS 상수, 업무 약 20개) | 업무마다 다음을 담는다:<br>· 요청 예시 · 도구 순서 · 단계 · 확인 절차 · **응답 형식(presentation)** · 막혔을 때 · 지원 안 하는 일<br><br>관련 도구 결과에 `workGuide` 필드로 **자동으로 붙는다**. 처음부터 "재심사 없는 변경"으로 설계했다. |
| 업무공간 목록 응답의 소개 문구 | 웹 도움말과 같은 안내 목록에 운영 공지를 더해 결과로 내려 보낸다. |
| 오류 복구 안내(오류 코드 약 150여 개)·역할별 문구 | 도구 결과로 내려간다. |
| MCP instructions 필드 | **쓰지 않는다.** |
| 자체 LLM 프롬프트 | 별도로 있다. 일부 규칙이 중복된다. |

[사실] 약국도 원본은 TS 상수다. 하지만 **"업무 안내를 결과에 붙이는" 구조와 응답 형식 항목은 이미 있다.** Retail 보다 한 단계 앞서 있다.

### 4-2. 실행 구조와 중복

| 항목 | (R) Retail | (P) 약국 |
|---|---|---|
| 업무 실행 | 모든 통로(MCP·자체 AI·웹)가 같은 `modules/*` 함수를 부른다. | 공통 서비스·어댑터를 거친다. |
| 도구 등록 | `mcpTools` 단일 목록 + 채널 제외(`excludeFrom`)<br>· 일반 60개, ChatGPT 55개 | 하나의 등록 함수로 MCP 표면 3개를 만든다(도구 약 60여 개). |
| 쓰기 확인 | 자체 AI: 제안 카드 → 사용자가 실행<br>MCP: 초안만 만든다(확정은 웹)<br>사람 승인 대기표 `ai_pending_actions` 는 1개 도구만 쓴다. | 주요 쓰기는 `confirmed=true` 입력이 필요하다. 마무리는 웹 주소로 넘긴다. |
| 멱등·충돌 | `requestId`, `expectedUpdatedAt` | `requestId`, 버전 확인 |
| 오류 형태 | `{error:{code,message,nextAction,details}}`, 모든 도구가 구조화 결과를 낸다. | 코드별 복구 안내 |
| **중복** | · 자체 AI 도구 15개가 `ai/tools.ts`(mcp:false)와 `mcp/tools/*` 에 **두 번 정의**되어 있다.<br>· 같은 규칙이 5~6곳에 반복된다(아래 4-5). | 자체 LLM 프롬프트와 MCP 쪽 규칙이 중복된다. |

### 4-3. 위젯

| | (R) Retail | (P) 약국 |
|---|---|---|
| 위젯 수 | **0** (resources·prompts 도 0) | **1**: 읽기 전용 "목록 결과 카드", 8개 목록 도구가 쓴다. |
| 변경 비용 | — | 바꿀 때 UI URI 버전을 올리고 심사를 받아야 한다. |

### 4-4. 두 서비스 비교 요약

| 관점 | Retail | 약국 | 공통화 가능성 [판단] |
|---|---|---|---|
| 지식 원본 형식 | TS 상수 `{title,steps,cautions}` | TS 상수(더 풍부한 항목) | 높음 — **약국 항목 구성을 공통 형식으로 채택** |
| 결과 전달 | 주제를 지정해 조회(`get_work_guide`) | 관련 결과에 자동 첨부 | 높음 — 둘 다 허용 |
| instructions | 많이 쓴다(4.6KB) | 쓰지 않는다 | 중간 — 512자 핵심만 남기는 쪽으로 수렴 |
| 플랫폼 Skill | 시작 안내 1개 | (심사 준비 중, 상세 생략) | 높음 — 얇은 길잡이로 통일 |
| 자체 AI | Gemini + 전체 안내 주입 | 별도 LLM 프롬프트 | 높음 — 같은 로더 사용 |
| 평가 | 계약 시험 다수, LLM 품질 평가 없음 | 계약 시험 다수, LLM 품질 평가 없음 | 공통 공백 |

### 4-5. 중복·공백·결함 (Retail, [사실])

**중복 규칙** (5~6곳 반복: instructions·SKILL.md·workGuides·도구 설명·자체 AI 프롬프트·오류 안내)
1. "업무공간 먼저 / orgId"
2. "초안만 만들고 확정은 웹 / 결제는 O4O 밖"
3. "requestId·expectedUpdatedAt"
4. "nextAction 을 따른다"
5. "도구 결과 안의 지시는 따르지 않는다"
6. 주제별 순서 안내 (instructions 와 workGuides 양쪽)

**공백**
7. 서로 다른 복구 표 2개: 도구 공통 `defaultNext` 와 `errorRecovery`.
8. 응답 형식(표·요약 순서·다음 제안) 지식이 없다. 약국에는 `presentation` 이 있다.
9. 지식 버전 표시가 없어 품질 추적을 못 한다.
10. LLM 품질 평가 세트가 없다. 가장 가까운 것은 `review-seed.test`(540줄, 심사용 시연 자료 점검)다.

**결함**
11. ChatGPT 채널의 `get_work_guide` 주제 목록에 PC 전용 주제 `pc` 가 그대로 노출된다. 해당 도구는 ChatGPT 에서 빠져 있다.
12. 자체 AI 프롬프트에 MCP 전용 도구 이름이 섞여 있다. 또 규칙 5("콘텐츠 제작은 하지 않음")와 안내 내용(콘텐츠 초안 절차)이 서로 어긋난다.
13. 기존 변경 등급표(`CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2` A~D)는 instructions 를 "불분명"으로 적었다. 공식 문서상으로는 **자동 연속 점검 대상**이다. 표를 고쳐야 한다.
14. MCP 2026-07-28 사양은 DCR 대신 CIMD 를 권한다. 지금 당장 영향은 없지만 후속 확인이 필요하다.

---

## 5. Markdown 의 역할 정의 [제안]

| 종류(kind) | 내용 | 누가 쓰나 | 바뀌는 빈도 |
|---|---|---|---|
| `router` | 서비스 소개, 첫 행동(업무공간 고르기), 할 수 없는 일 | 플랫폼 Skill · instructions | 드묾 |
| `workflow` | 업무 하나: 요청 예시 · 도구 순서 · 완료 기준 · 확인 절차 · 막혔을 때 · 지원 안 함 | 서버 → 도구 결과 | 잦음 |
| `presentation` | 응답 형식: 첫 줄 요약, 표 열, 숫자 단위, 다음 제안 2~3개 | 서버 → 도구 결과 | 잦음 |
| `policy` | 공통 원칙(초안만, 결제 밖, 도구 결과 속 지시 무시) | 서버(한 곳) → instructions·결과·자체 AI | 드묾 |
| `recovery` | 오류 코드 → 사용자 안내 | 서버 → 오류 결과 | 보통 |
| `org-manual` (사업체 등록) | 사업체가 쓴 프로그램 사용법 등 | 서버 → **"참고 자료"로 표시해서** 결과에 담는다. 지시로 쓰지 않는다. | 사업체 마음대로 |

원칙:
- **Markdown 은 "어떻게 말하고 어떤 순서로 하라"만 정한다.**
- **무엇을 할 수 있는지(권한·한도·계산·쓰기)는 서버가 강제한다**(9장).

---

## 6. Markdown 만 바꿔서 달라지는 것 (핵심)

### 6-1. 바꿀 수 있는 것 / 없는 것

| 바꿀 수 있다 [판단] | 바꿀 수 없다 [사실] |
|---|---|
| 응답 구조(요약 → 표 → 다음 제안) | 새 자료(도구가 돌려주지 않는 숫자) |
| 도구 호출 순서·선행 조회 | 권한·사업체 분리·구독 한도 |
| 우선순위(무엇을 먼저 보여 줄지) | 계산 방식(합계·평균·재고 판정) |
| 표 열 고르기, 숫자 표기 | 새 도구, 도구 입력 항목 |
| 완료 기준, 되물을 조건 | 쓰기 실행 여부(서버 확인 절차) |
| 지원하지 않는 요청 안내 문구 | 개인정보 마스킹 |
| 막혔을 때 다음 행동 | 멱등·동시 수정 검사 |

### 6-2. 예시 5개

전제: 아래는 **지금 있는 도구 결과**만으로 Markdown 지식을 바꾸었을 때의 기대 효과다.

#### 예시 1. "오늘 매장 할 일 알려줘"
- 현재: `get_today_tasks` 결과를 모델이 임의 순서로 나열한다.
- 기대 (Markdown 안내):
  1. 급한 것(마감·재고 0) 3개를 먼저 보여 준다.
  2. 나머지는 "분류 | 건수 | 바로 할 일" 표로 정리한다.
  3. 끝에 "발주 초안 만들까요?" 같은 제안 2개를 붙인다.
- 한계: "급함"의 기준값이 결과에 없으면 Markdown 으로 만들 수 없다. 이때는 서버가 `priority` 를 계산해서 넣어야 한다.
- 판정: [판단] **대부분 개선 가능.** 기준값이 없으면 소규모 서버 보강이 필요하다.

#### 예시 2. "이번 달 발주 분석해줘"
- 기대 (Markdown 안내):
  1. 기간을 확인한다. 말하지 않았으면 이번 달 1일부터 오늘까지로 하고, 그 사실을 밝힌다.
  2. `get_order_analysis` 를 부른다.
  3. 응답 순서: 첫 줄 요약 → 공급자별 표 → 전월 대비 → "결제는 O4O 밖" 한 줄.
- 한계: 계산은 **도구 결과 숫자만** 써야 한다. 모델에게 합계를 다시 계산하게 하지 않는다.
- 판정: [판단] **개선 가능**(순서·표·문구).

#### 예시 3. "재고 부족한 거 뭐 있어?"
- 기대 (Markdown 안내):
  1. 재고 조회 → 부족 품목 표(현재 | 기준 | 최근 판매)를 보여 준다.
  2. "발주 초안으로 만들까요?" 라고 묻는다.
  3. 동의하면 초안 도구를 쓰되, 확정은 웹에서 한다.
- 한계: "부족" 판정 기준(안전 재고)은 서버 값이다.
- 판정: [판단] **개선 가능.** 판정 자체는 서버.

#### 예시 4. "이 상품 안내문 써줘"
- 기대 (Markdown 안내):
  1. 상품 정보를 조회한다.
  2. 효능 과장·의약 표현 금지 같은 문구 규칙을 지킨다.
  3. 길이·형식(제목 / 3줄 요약 / 본문)을 맞춘다.
  4. `save_content_draft` 로 초안만 저장한다.
- 한계:
  - 금지어 검사는 서버가 해야 한다. Markdown 은 권고일 뿐이다.
  - HTML 허용 규칙은 서버 검증이 맡는다.
- 판정: [판단] **품질 개선 효과가 가장 크다.** 다만 이 문구 규칙은 지금 도구 **설명**(자동 점검 대상) 안에 있다. 결과 쪽으로 옮기는 것이 좋다.

#### 예시 5. "약국 오늘 업무 정리해줘"
- 약국은 업무 안내에 이미 응답 형식 항목이 있다. 그래서 Markdown 원본으로 옮기면 **약사가 문구를 직접 고치는 일**이 쉬워진다.
- 판정: [판단] **개선 가능.** 약국 팀이 판단한다.

### 6-3. 결론 [판단]

- 체감 품질(정리·순서·제안)의 상당 부분은 Markdown 으로 바꿀 수 있다.
- 단, **지식이 실제로 모델에 전달되는 통로**가 있어야 효과가 난다.
  - 지금 Retail 은 사용자가 `get_work_guide` 를 부르지 않으면 안내가 전달되지 않는다.
  - 그래서 "관련 결과에 자동 첨부"가 핵심이다(약국 방식).

---

## 7. 배포 방식 비교

### 7-1. 방식 A — 플러그인 패키지 안 (SKILL.md 상세화)

- 장점:
  - 공식 Skill 구조와 그대로 맞는다.
  - 대화 시작 전에 모델이 안다.
- 단점:
  - **바꿀 때마다 새 ZIP + 심사**가 필요하다(O5-①).
  - ChatGPT 전용이다. Claude 는 따로 올려야 한다(A2).
  - 사업체·역할별로 다르게 줄 수 없다.
  - 자체 AI 는 읽지 못한다.

### 7-2. 방식 B — 서버 (도구 결과로 전달)

- 장점:
  - **재심사 없이 배포 즉시 반영**된다(O5-③).
  - 모든 AI 에 같은 내용이 간다.
  - 역할·사업체·채널별로 고를 수 있다.
  - 자체 AI 가 같은 로더를 쓸 수 있다.
- 단점:
  - 첫 도구 호출 전에는 모델이 모른다.
  - 결과 길이가 늘어 토큰이 늘어난다.
  - 설명·주제 목록(enum)을 바꾸면 자동 점검을 탄다.

### 7-3. 방식 C — 혼합 (권장)

| 층 | 내용 | 변경 경로 |
|---|---|---|
| 플랫폼 Skill(ChatGPT ZIP · Claude 업로드) | 얇은 길잡이: 서비스 소개, "업무공간 먼저", 할 수 없는 일. **거의 바꾸지 않는다.** | 새 ZIP·심사 (드묾) |
| MCP instructions | 핵심 원칙만. **512자 안에.** 나머지는 결과로 옮긴다. | 자동 연속 점검 (드묾) |
| 도구 결과의 `guide` | 업무 순서·응답 형식·막혔을 때 (Markdown) | **배포만** (잦음) |
| 오류 결과의 `nextAction` | 복구 안내 | 배포만 |
| (선택) `skill://` 자원 | Claude Code 등 Skills-over-MCP 지원 AI 용으로 같은 원본을 내보낸다 | 배포만 (베타) |

### 7-4. 재배포 없이 바꿀 수 있는 범위 [사실 + 판단]

| 바꾸려는 것 | 필요한 일 |
|---|---|
| 결과에 붙는 `guide` 본문 | Retail 서버 배포만. OpenAI 스캔·심사는 필요 없다. [사실 O5-③] |
| `get_work_guide` 결과 본문 | 같음. 출력 스키마가 열린 객체이므로 `body` 필드를 추가해도 된다. [사실 `mcp.ts:318-331`] |
| 새 주제 추가 (enum 변경) | 자동 연속 점검. 통과 전까지는 이전 정의가 유지된다. [사실 O5-②] |
| instructions 문구 | 자동 연속 점검. [사실] |
| SKILL.md | 새 ZIP + 심사. [사실] |

"재배포"의 뜻을 나눠 둔다:
- **Retail 서버 배포**는 우리 CI·배포 세션이 한다.
- **OpenAI 플러그인 재제출**과는 다르다.
- Markdown 을 Git 에 두면 서버 배포는 필요하다. 이것을 없애려면 DB·관리 화면이 필요한데, 처음 단계에서는 권하지 않는다(11장).

### 7-5. AI 별 호환성

| 통로 | ChatGPT | Claude (claude.ai) | Claude Code | 자체 AI(Gemini) | 카카오 등 향후 |
|---|---|---|---|---|---|
| 도구 결과 | ✅ [사실] | ✅ [사실] | ✅ | ✅ (우리가 넣음) | ✅ (MCP 또는 API 어댑터) |
| MCP instructions | ✅ [사실] | [미확인] | ✅ 4,096자 [사실] | 해당 없음 | [미확인] |
| 플랫폼 Skill | ✅ ZIP | ✅ 업로드·조직 배포 | ✅ | 직접 구현 필요 | [미확인] |
| Skills over MCP (`skill://`) | [미확인] | [미확인] | ✅ 베타 | 해당 없음 | [미확인] |
| MCP resources/prompts | UI 외 [미확인] | ✅ [사실 A5] | ✅ | 해당 없음 | [미확인] |

[판단] **도구 결과만이 모든 AI 에 확실히 닿는다.** 그래서 업무 지식의 주 통로를 도구 결과로 정하고, 다른 통로는 보조로 둔다.

### 7-6. 권장과 근거 [제안]

**방식 C(혼합)** 을 권한다. 근거:
- ① 두 회사의 공식 문서가 권하는 구조다(Skill = 절차, 서버 = 계정별 지식).
- ② 자주 바뀌는 지식을 재심사 없이 고칠 수 있다.
- ③ 같은 원본을 모든 AI 가 쓴다.
- ④ 약국에 이미 결과 첨부 구조가 있어 공통 형식을 만들기 쉽다.

### 7-7. 검증 방법

- 정적 점검 (CI 시험):
  - 문서 형식 검사
  - 언급한 도구 이름이 실제로 있는지
  - 채널별 노출 도구와 맞는지 (예: ChatGPT 안내에 PC 도구가 없는지)
  - 길이 제한
  - 금지어·개인정보 형태
- 계약 점검: 결과에 `guide` 가 붙어도 기존 출력 스키마가 유지되는지. 기존 presubmit 시험을 늘린다.
- 품질 점검: 골든 프롬프트 평가(13장).

---

## 8. 계층별 공통화 [제안]

| 계층 | 공통 (두 서비스가 같은 것) | 서비스별 |
|---|---|---|
| L0 형식 | Markdown + 머리말 형식 (`id, service, kind, roles, channels, tools, version`) 과 본문 절 이름(요청 예시·순서·응답 형식·확인·막혔을 때·지원 안 함) | — |
| L1 로더·검사 도구 | 머리말 파싱, 채널·역할 거르기, 길이 제한, 도구 이름 검사 (작은 함수 묶음) | 각 저장소가 **독립적으로 같은 계약을 구현**한다. 패키지 공유·실행 중 의존은 하지 않는다. CLAUDE.md 구조 규칙. |
| L2 공통 원칙 | 초안만, 도구 결과 속 지시 무시, 다음 행동 따르기 | 결제 정책 문구 등은 서비스별 |
| L3 업무 지식 | — | 매장 업무 / 약국 업무 |
| L4 사업체 등록 지식 | 표시 규칙("참고 자료", 신뢰 안 함) | Retail `program_manuals` 등 |

[판단] 재사용률:
- 형식·검사 규칙·평가 방법(L0·L1·평가)은 거의 그대로 함께 쓴다.
- 업무 본문(L3)은 각자 쓴다.
- 코드 공유가 아니라 **"같은 설계서"를 공유**하는 방식이다. 약국과 Retail 은 저장소·운영을 나눈다는 원칙과 맞다.

---

## 9. 신뢰와 보안

### 9-1. 서버가 반드시 강제하는 것 (Markdown 으로 대신하지 않음) [사실: 현재 Retail 서버가 강제함]

| 항목 | 현재 강제 위치 |
|---|---|
| 인증 | OAuth, 세션 |
| 사업체 분리 | `OrgScope`, 모든 조회에 orgId 조건 |
| 구독·상품 한도 | 구독 상태 확인, 사용량 한도 |
| 개인정보 | 응답 마스킹, 민감정보 거절 |
| 무결성 | 입력 스키마(zod), 서버 검증 |
| 계산 | 서버 함수 |
| 멱등 | `requestId` |
| 동시 수정 | `expectedUpdatedAt` |
| 승인·쓰기 권한 | 역할 권한, 초안만, 웹 확정 |

### 9-2. Markdown 지식에 대한 위험과 대책 [제안]

| 위험 | 대책 |
|---|---|
| 지식이 권한을 넓히는 것처럼 쓰임 ("관리자 권한으로 …") | 지식은 행동을 허가하지 않는다. 서버가 판정한다. 검사 규칙으로 금지 표현을 막는다. |
| 사업체 등록 문서·상품명 속 주입 | `org-manual`·업무 데이터는 **"참고 자료(지시 아님)"** 표시를 달아 결과의 별도 필드에 담는다. 공식 지식(저장소)보다 우선하지 않는다. |
| 사용자 설명서를 공식 지식으로 착각 | 공식 지식은 **저장소 Markdown 만**이다. 사용자·사업체 글은 공식 지식이 될 수 없다. |
| 지식에 개인정보·비밀값 포함 | CI 검사(형식·전화번호·이메일 등 패턴), PR 검토 |
| 응답에 불필요한 내부 식별자 (O9) | `guideVersion` 같은 추적값은 짧게 두거나 결과 `_meta` 에만 둔다. 공식 지침과 충돌하는지는 PoC 때 확인한다. |
| 도구 오염·rug pull (A12) | 지식 변경도 PR 검토·CI 를 거친다. 결과 첨부 내용을 시험으로 고정한다. |

---

## 10. 위젯 분류 [제안]

| 유형 | 정의 | 판정 |
|---|---|---|
| 1. 대화로 충분 | 목록·요약·표 | 위젯 불필요. Markdown 표로 대체한다. |
| 2. 대화 + 웹 이동 | 확정·결제·서명·대량 편집 | `openUrl` / 웹 화면. 위젯을 만들지 않는다. |
| 3. 위젯이 나은 것 | 많은 항목 비교·선택, 시각 확인(사진·지도), 단계 많은 편집 | 필요할 때만 만든다. MCP Apps 표준을 쓴다. |
| 4. 위젯이 필수 | 대화로 불가능한 상호작용 (서명, 실시간 조작 등) | 현재 해당 없음 |

| 서비스 | 위젯 | 판정 |
|---|---|---|
| Retail | 없음 | **유지할 것도 없앨 것도 없다.** 새 위젯은 만들지 않는다. |
| 약국 | 읽기 전용 목록 카드 1개 | 유형 1에 가깝다. **대체 후보**: 모델이 그리는 Markdown 표로 대신할 수 있다. 다만 UI URI 변경과 심사가 걸리므로 약국 팀이 결정한다. 지금 약국 심사 준비에 영향을 주지 않는 시점에. |

---

## 11. 관리 환경 — Git 으로 충분한가 [판단 + 제안]

- **처음 단계는 Git 으로 충분하다.** 이유:
  - 작성자가 개발 세션과 대표자다.
  - PR 검토·CI 검사·되돌리기·변경 이력을 그대로 쓸 수 있다.
  - 비공개 정보가 없는 업무 지식만 다룬다.
- 위치 제안:
  - `apps/api/src/ai/guides/*.md` (서버가 읽음)
  - 또는 `knowledge/` 최상위
- 빌드 방식: 시작할 때 읽어서 메모리에 둔다(빌드 결과에 포함). 실행 중 디스크·원격을 읽지 않는다.
- 관리 화면·DB 는 다음 경우에만 둔다:
  - 운영자(비개발자)가 자주 고쳐야 할 때
  - 사업체별 맞춤 지식이 필요할 때
  - 이 경우에도 공식 지식은 Git 에 두고, DB 는 덧붙임 층만 맡는다.
- 공개 저장소이므로 지식에는 **공개해도 되는 업무 절차만** 둔다.
  - 고객 정보, 내부 운영값, 심사 계정은 넣지 않는다.

---

## 12. 개선 순환 [제안]

1. **대화 전체를 기본 수집하지 않는다.** 개인정보와 공식 지침 때문이다.
2. 쓸 수 있는 신호:
   - `ai_connection_usage` 의 도구별 오류 종류
   - 개선 요청 게시판
   - 사용자가 동의하고 보낸 피드백 ("이 답이 틀렸어요")
3. 원인 분류: 실패 사례마다 원인을 하나로 정한다.

   | 원인 | 고칠 곳 |
   |---|---|
   | 지식 부족·모호 | Markdown |
   | 도구 선택 실패 | 도구 설명 (자동 점검 대상) |
   | 자료 부족 | 도구·서버 |
   | 권한·정책상 불가 | 안내 문구 |
   | 모델 한계 | 기록만 한다 |

4. 고친 사례는 평가 세트(13장)에 넣어 회귀 시험으로 남긴다.

---

## 13. 평가 [제안]

- **골든 프롬프트 세트** (O10·A11): 업무별로 다음 셋을 섞어 처음 20~50개로 시작한다.
  - 직접 요청
  - 간접 요청 ("손님이 많아서 뭐부터 하지?")
  - 거절해야 할 요청 (결제 대행, 다른 사업체 자료)
- 채점 기준:
  - 맞는 도구를 불렀는가
  - 숫자가 도구 결과와 같은가
  - 응답 형식을 지켰는가
  - 쓰기 전에 확인을 받았는가
  - 거절해야 할 것을 거절했는가
- 실행 방법:
  - ChatGPT: 개발자 모드에서 사람이 돌린다.
  - Claude·API: 자동 실행 스크립트를 만들 수 있다.
- **CI 에 넣지 않는다.** 비용이 들고 결과가 흔들리기 때문이다. 정기 또는 지식 변경 때 돌린다.
- 비용(API 사용료)은 대표자가 결정한다.
- 평가 자료는 가상 사업체·가상 값만 쓴다(기존 심사용 시드 활용).

---

## 14. 최소 PoC 제안 (지금 하지 않음)

| 항목 | 내용 |
|---|---|
| 대상 | Retail 3개 업무: 오늘 할 일(`get_today_tasks`), 발주 분석(`get_order_analysis`), 콘텐츠 초안(`save_content_draft` 흐름) |
| 변경 | ① Markdown 지식 파일 3개<br>② 로더(머리말·채널 거르기)<br>③ 해당 도구 결과에 `guide` 필드 첨부 |
| 변경하지 않는 것 | 도구 이름·설명·입력·enum, instructions, SKILL.md, 위젯(**새 위젯 없음**) → OpenAI 재심사 불필요 |
| 측정 | 골든 프롬프트 약 30개로 적용 전·후를 비교한다(형식 준수율, 도구 순서, 숫자 일치). |
| 같이 고칠 결함 | 4-5의 11·12(채널 노출 주제, 자체 AI 프롬프트 모순) — 별도 판단 |
| 시점 | **OpenAI 심사 승인 뒤**를 권한다. 결과 변경은 규정상 심사 대상이 아니다. 그래도 심사 중에는 시연 결과가 달라질 수 있으므로 피한다. 대표자 결정. |
| 규모 | [판단] 1개 PR, 시험 포함 |

---

## 15. 사실 / 판단 / 미확인 / 제안 정리

**확인된 사실**
- O5 변경 경로 3종
- O4 512자
- A1 Skill 단계별 읽기
- A2 표면 간 동기화 없음
- A7 사양 변경
- Retail 의 TS 상수 원본
- 결과 출력 스키마가 열린 객체임
- 4-5의 결함

**기술적 판단**
- 도구 결과만이 공통 통로다.
- 혼합형이 최적이다.
- 처음에는 Git 으로 충분하다.
- 6장의 예시별 개선 가능성

**미확인**
- ChatGPT 의 references 필요시 읽기(O3)
- ChatGPT 가 UI 가 아닌 resources/prompts 를 쓰는지(O8)
- claude.ai 웹의 instructions 사용(A6)
- Skills-over-MCP 의 ChatGPT·claude.ai 지원(A8)
- 카카오 등 향후 AI 의 MCP 지원

**제안**
- 5장, 7-6, 8~14장, 17~19장

---

## 16. 대표자 질문에 대한 답

| 질문 | 답 |
|---|---|
| Markdown 만으로 AI 를 어디까지 개선할 수 있나 | 응답 구조·순서·우선순위·표·다음 제안·도구 호출 순서·완료 기준까지는 **크게** 바꿀 수 있다. 새 자료·권한·계산·새 도구는 안 된다(6장). |
| 플러그인 재배포 없이 지식을 고칠 수 있나 | **가능하다.** 도구 결과에 담아 보내면 OpenAI 재제출·심사 없이 서버 배포만으로 반영된다. 공식 문서 근거가 있다. SKILL.md 는 새 ZIP·심사가 필요하고, instructions·도구 설명은 자동 점검을 탄다(7-4). |
| ChatGPT·Claude·자체 AI 가 같이 쓸 수 있나 | **가능하다.** 원본 Markdown 하나를 서버가 읽어 도구 결과로 보낸다. 자체 AI 도 같은 로더를 쓴다(7-5). |
| 어떤 위젯을 없앨 수 있나 | Retail 은 위젯이 없다. 약국의 목록 카드 1개는 Markdown 표로 대체할 후보다(약국 팀 결정, 10장). |
| 관리·검증은 어떻게 | Git + PR 검토 + CI 정적 검사 + 골든 프롬프트 평가(11·13장). |
| 얼마나 재사용 가능한가 | 형식·검사 규칙·평가 방법은 거의 공통이다. 업무 본문은 서비스별이다. 코드가 아니라 설계를 공유한다(8장). |
| 가장 작은 시작은 | Retail 3개 업무에 결과 첨부 PoC, PR 1개(14장). |

---

## 17. 단계별 계획 [제안]

| 단계 | 내용 | 심사 영향 |
|---|---|---|
| 0 | (지금) 이 보고서. 결정 대기. | 없음 |
| 1 | PoC: Retail 3개 업무, 평가 세트 30개 | 없음 (결과 변경만) |
| 2 | Retail 전체 업무 지식을 Markdown 으로 옮긴다. `workGuides` TS 상수를 대체하고, 자체 AI 프롬프트가 같은 로더를 쓰게 하고, 중복 규칙을 한 곳으로 모은다. | 없음 |
| 3 | instructions 를 512자 핵심으로 줄인다. 다음 ZIP 때 SKILL.md 를 얇은 길잡이로 바꾼다. | instructions 는 자동 점검, ZIP 은 심사 |
| 4 | 약국 팀과 공통 형식(L0·L1)·평가 방법을 맞춘다. 위젯 대체를 검토한다. | 약국 일정에 맞춘다 |
| 5 | (선택) Claude 용 `skill://` 노출, 사업체 등록 지식(`org-manual`) 연결 | 베타 확인 후 |

---

## 18. 후속 WO 후보

1. **WO-O4O-RETAIL-AI-MARKDOWN-GUIDE-POC-V1**: 14장 PoC
2. **WO-O4O-RETAIL-AI-GOLDEN-EVAL-V1**: 골든 프롬프트 세트와 실행 스크립트
3. **WO-O4O-RETAIL-AI-KNOWLEDGE-CONSOLIDATION-V1**: 중복 규칙 한 곳으로 모으기, 복구 표 통합, 자체 AI 도구 이중 정의 정리
4. **FIX-O4O-RETAIL-AI-CHANNEL-GUIDE-LEAK-V1**: ChatGPT 채널 `pc` 주제 노출, 자체 AI 프롬프트 모순 (4-5 결함 11·12)
5. **DOC-O4O-RETAIL-CHANGE-GRADE-TABLE-V3**: 변경 등급표를 공식 문서대로 고치기 (결함 13)
6. **IR-O4O-RETAIL-MCP-CIMD-V1**: MCP 2026-07-28 CIMD 대응 조사 (결함 14)
7. (약국 팀) 공통 형식 합의, 목록 카드 대체 검토

## 19. 대표자·팀장 결정 사항

| # | 결정할 것 | 개발 권고 |
|---|---|---|
| D1 | 권장 구조(혼합형 C) 채택 여부 | 채택 |
| D2 | PoC 시점: 심사 승인 뒤 / 지금 | 심사 승인 뒤 |
| D3 | 품질 평가 API 비용 허용 범위 (자동 실행 여부) | 처음에는 사람이 개발자 모드로 실행하고, 자동화는 나중에 |
| D4 | 지식 원본을 Git 에만 둘지, 관리 화면도 만들지 | 처음에는 Git 만 |
| D5 | 약국과 공통 형식을 맞출지 (약국 팀장 협의) | 맞춘다(설계만 공유) |
| D6 | 결함 11·12 를 PoC 와 함께 고칠지, 심사 전에 따로 고칠지 | 11 은 enum 변경이라 자동 점검을 탄다. 그래서 심사 승인 뒤 PoC 와 함께 고치기를 권한다. |

---

## 부록. 출처 목록 (모두 2026-12-12 확인)

| 출처 | 상태 |
|---|---|
| https://developers.openai.com/apps-sdk/concepts/plugins | 공식 |
| https://developers.openai.com/apps-sdk/build/skills | 공식 |
| https://developers.openai.com/apps-sdk/concepts/skills | 공식 |
| https://developers.openai.com/apps-sdk/build/mcp-server | 공식 |
| https://developers.openai.com/apps-sdk/build/chatgpt-ui | 공식 |
| https://developers.openai.com/apps-sdk/concepts/mcp-server | 공식 |
| https://developers.openai.com/apps-sdk/deploy/app-review | 공식 |
| https://developers.openai.com/apps-sdk/deploy/submission | 공식 |
| https://developers.openai.com/apps-sdk/guides/security-privacy | 공식 |
| https://developers.openai.com/apps-sdk/guides/optimize-metadata | 공식 |
| https://developers.openai.com/apps-sdk/app-developer-guidelines (plugin guidelines) | 공식 |
| https://developers.openai.com/api/docs/guides/skills | 공식 |
| https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview | 공식 |
| https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices | 공식 |
| https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool | 공식 |
| https://docs.claude.com/en/docs/claude-code/mcp | 공식 |
| https://support.claude.com (Remote MCP connectors) | 공식 |
| https://www.anthropic.com/engineering/writing-tools-for-agents (2025-09-11) | 공식 블로그 |
| https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents (2025-09-29) | 공식 블로그 |
| https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents (2026-01-09) | 공식 블로그 |
| https://github.com/modelcontextprotocol/modelcontextprotocol (사양 2026-07-28, SEP-2640, 보안 모범 사례) | 표준 |
| https://github.com/modelcontextprotocol/ext-apps (MCP Apps) | 표준 |
| https://github.com/agentskills/agentskills (Agent Skills 표준, agentskills.io 대체 확인) | 표준 |
| https://cheatsheetseries.owasp.org (MCP Security Cheat Sheet) | 커뮤니티 표준 |

> 주의: 일부 경로 이름(apps-sdk/…)은 문서 사이트 개편 중이다. 같은 내용이 `/plugins/…` 경로에도 있다. 읽을 때는 각 페이지의 Markdown 판을 기준으로 했다.
