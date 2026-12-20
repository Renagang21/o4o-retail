# DRAFT-PRIVACY-POLICY-V2-EXTERNAL-AI — 개인정보처리방침 제2판 문안 초안(외부 AI 연결 부분)

> **대체됨**: 최종 문안은 [PRIVACY-POLICY-V2-FINAL-DRAFT](PRIVACY-POLICY-V2-FINAL-DRAFT.md)다. 이 초안의 'ChatGPT 연결에는 PC 도구가 없다'는 2026-12-19 결정(모든 연결 PC 3개, 별도 동의)으로 바뀌었다.

- 작성: 2026-12-12, 개발 1 세션 (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1 R1-14)
- 성격: **문서 초안만.** 게시·시행은 대표자가 정하고, 게시 전 개인정보 전문가 검토가 필요하다. 법률 자문이 아니다.
- 바탕: [REVIEW-PRIVACY-POLICY-V1](REVIEW-PRIVACY-POLICY-V1.md)(제1판 대조·수정안), [IR 심사 전 전수 조사 7장](../investigations/IR-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FULL-AUDIT-V1.md), 코드 사실(아래 근거 열).
- 원칙: **확인되지 않은 처리자·국외 이전 조건·보유기간은 지어내지 않는다.** 코드로 확인한 사실만 문안에 넣고, 정해야 할 값은 `[대표자 확인]`, 법적 판단이 필요한 곳은 `[전문가 검토]` 로 비워 둔다.

---

## 1. 바뀐 사실(제1판 이후, 코드 기준)

| 사실 | 근거(코드) | 방침 반영 |
| --- | --- | --- |
| 회원이 직접 연결한 외부 AI(ChatGPT·Claude 등)가 OAuth 동의 범위 안에서 회원 권한으로 O4O 업무 자료를 읽고 초안을 만든다 | `apps/api/src/mcp.ts`, `auth.ts`(oauthProvider) | 2-1 신설 조문 |
| 외부 AI 로 보내는 결과에서 **사용자 ID·이메일·처리자 ID·내부 식별자를 뺀다**(이름은 workspace 에서 연결한 본인 이름만) | `mcp/sanitize.ts`, `mcp.ts` workspace | 2-1 ③ |
| 발주 **목록**에서 배송지·송장·단계 시각을 뺀다. 발주 **상세**에는 배송지가 남는다 | `mcp/views.ts` | 2-1 ② 표 |
| 알림은 업무 종류만(결제·구독·계약·상품 런칭·캠페인 제외) 종류·내용·날짜·읽음만 보낸다 | `aiNotificationKinds`(shared ordering.ts), `mcp/tools/workday.ts` | 2-1 ② 표 |
| ChatGPT 연결에는 PC 도구가 없다(PC 파일 이름·엑셀 내용이 ChatGPT 로 가지 않는다). 다른 외부 AI 연결에는 있다 | `mcp/channel.ts`, `mcp/tools/pc.ts` excludeFrom | 2-1 ② 표 |
| 외부 AI 쓰기·감사 기록은 `mcp:클라이언트` 경로로 남고 **730일** 보관 뒤 지운다 | `retention.ts` RETENTION_DAYS.auditLogs | 2-1 ④ |
| 같은 요청 재전송 처리를 위해 요청 결과를 저장한다(사업체별) | `http/idempotency.ts`(import_requests) | 보유기간 `[대표자 확인]` — 코드에 정리 작업 없음 |
| 연결 해제(웹 ‘AI 연결’ 화면)하면 그 AI 의 갱신·접근 토큰을 지우고 다음 호출부터 막는다 | `auth.ts` revokeConsentTokens, `mcp.ts` 동의 확인 | 2-1 ⑤ |
| 갱신 토큰은 30일, 접근 토큰은 1시간. 회전 직후 30초 안 재사용은 같은 응답 | `auth.ts`(resources accessTokenTtl, refreshTokenReuseInterval) | 2-1 ④ |

## 2. 문안 초안

### 2-1. 제○조(회원이 연결한 외부 AI 서비스) — 신설

① 회원은 OpenAI 의 ChatGPT, Anthropic 의 Claude 등 외부 AI 서비스(이하 "외부 AI")를 자신의 O4O Retail 계정에 직접 연결할 수 있습니다. 연결할 때 회원이 허용한 범위(읽기·쓰기·거래장·콘텐츠 등) 안에서, 회원 본인의 사업체 권한으로만 외부 AI 가 O4O Retail 자료를 조회하거나 초안을 만듭니다.

② 외부 AI 가 회원의 요청에 따라 가져가는 자료는 다음과 같습니다.

| 구분 | 항목 | 비고 |
| --- | --- | --- |
| 계정 | 연결한 회원의 이름, 소속 사업체 이름·종류·역할 | 이메일·내부 회원 번호는 보내지 않습니다 |
| 업무 자료 | 상품·취급상품·매장 판매가, 발주(품목·수량·공급가·상태), 공급 상품·재고, 판매·재고 분석 | 발주 목록에는 배송지·송장을 넣지 않습니다 |
| 거래 상대 정보 | 발주 상세의 배송지·공급자 연락처, 거래명세서의 거래 상대 상호·사업자등록번호 | 회원이 상세를 요청할 때만 |
| 회원이 쓴 글 | 협업체 가입 답변·공지, 모집 신청 메모, 문의 | |
| 알림 | 발주·모집·협업체·문의 관련 알림의 종류·내용·날짜 | 결제·구독 알림은 보내지 않습니다 |
| 매장 PC 업무 | PC 에서 읽은 파일 이름·엑셀 내용 | **ChatGPT 연결에는 제공하지 않습니다.** 그 밖의 외부 AI 연결에서 회원이 PC 업무를 요청할 때만 |

③ 회사는 외부 AI 로 보내는 결과에서 회원 번호·이메일 주소·처리한 직원의 회원 번호 등 업무에 필요 없는 식별 정보를 빼고 보냅니다.

④ 회사는 외부 AI 를 통한 쓰기 요청의 기록(어느 연결에서, 어떤 도구로, 언제)을 보안·분쟁 대응을 위해 730일 동안 보관한 뒤 지웁니다. 외부 AI 의 연결 정보(갱신 토큰)는 30일, 접근 토큰은 1시간 동안 유효합니다.

⑤ 회원은 언제든지 O4O Retail 의 ‘AI 연결’ 화면에서 연결을 해제할 수 있으며, 해제하면 그 외부 AI 는 즉시 O4O Retail 자료에 접근할 수 없습니다. 외부 AI 쪽에서 연결을 지운 경우에도 O4O Retail 의 ‘AI 연결’ 화면에서 해제해 주십시오.

⑥ 외부 AI 로 넘어간 자료는 그 외부 AI 사업자의 개인정보처리방침과 이용약관에 따라 처리됩니다. `[전문가 검토 E1: 회원이 직접 연결해 가져가는 구조의 법적 성격 — 위탁·제3자 제공·정보주체의 요청에 따른 전송 중 무엇으로 적을지]`

⑦ `[전문가 검토 E2: 국외 이전 고지(법 제28조의8) 필요 여부와 형식]` 외부 AI 사업자가 국외에 있는 경우, 이전받는 자·국가·항목·시기·방법·보유기간 6가지는 **확인된 값만** 적는다. 지금 확인된 값이 없어 표를 비워 둔다.

| 이전받는 자 | 국가 | 이전 항목 | 시기·방법 | 보유·이용 기간 | 거부 방법 |
| --- | --- | --- | --- | --- | --- |
| `[대표자 확인 P1]` | `[대표자 확인]` | 2-1 ② 표 중 회원이 요청한 것 | 회원이 외부 AI 에서 요청할 때, 암호화된 통신(HTTPS) | `[외부 AI 사업자 방침 확인]` | 연결하지 않거나 ‘AI 연결’ 화면에서 해제 |

⑧ 외부 AI 에서는 담배·니코틴 제품·의약품을 다루지 않습니다(O4O Retail 전체 취급 제외). 연결한 외부 AI 에 따라 그 서비스의 정책으로 다룰 수 없는 상품(예: ChatGPT 의 주류·성인용품 등)은 결과에서 빠집니다. — `[대표자 확인 P4: 방침에 넣을지, 이용약관·안내에만 둘지]`

### 2-2. 영문 요약 추가 문단(초안)

> **AI assistants you connect.** You can connect an AI assistant such as ChatGPT or Claude to your O4O Retail account. It acts only within the scopes you approve and your role in each business. Results sent to the assistant do not include your member ID or email address; order lists omit delivery addresses. Store-PC tools are not available to ChatGPT. Records of write actions made through an assistant are kept for 730 days. You can disconnect at any time in “AI connections”, which stops access immediately. Data the assistant receives is then handled under that provider's own privacy policy.

## 3. 확인 목록

### 3-1. 대표자 확인

| # | 내용 | 왜 필요한가 |
| --- | --- | --- |
| P1 | 국외 이전 표의 '이전받는 자'를 OpenAI·Anthropic 처럼 회사명으로 적을지, '회원이 연결한 외부 AI 사업자'로 유형화할지 | 회사가 고르는 수탁자가 아니라 회원이 고르는 서비스다 |
| P2 | 재전송 처리용 요청 결과(import_requests)의 보유기간 | 지금 코드에 정리 작업이 없다(정하면 retention.ts 에 넣는다) |
| P3 | 방침 제2판 시행일·공지 방법(중대한 변경이면 대조표 안내) | 작성지침 p.83~85 |
| P4 | 상품 취급 제외(담배·니코틴·의약품)와 AI 채널 제한을 방침에 적을지 | 개인정보 처리 사항은 아니다. 약관·안내로 충분할 수 있다 |

### 3-2. 전문가 검토

| # | 내용 |
| --- | --- |
| E1 | 회원이 직접 연결한 외부 AI 가 O4O 자료를 가져가는 구조: 위탁·제3자 제공·정보주체 요청 전송 중 무엇인지(작성지침 부록에 직접 사례 없음, REVIEW-PRIVACY-POLICY-V1 5-2 #3) |
| E2 | 거래 상대(개인사업자 포함)의 정보가 회원 요청으로 국외 AI 로 갈 때 국외 이전 고지(제28조의8) 필요 여부 |
| E3 | 2-1 ⑥ "외부 AI 사업자의 방침에 따라 처리" 문장의 책임 범위 표현 |
| E4 | 감사 기록 730일 보관의 근거 표기(정당한 이익 vs 법령) |

## 4. 하지 않은 것

- 게시 중인 제1판 본문·DB 의 약관 판은 바꾸지 않았다(게시는 대표자).
- 외부 AI 사업자의 보유기간·서버 위치를 추정해 적지 않았다.
- 새 수탁자를 넣지 않았다(외부 AI 는 회사가 위탁한 수탁자가 아니다).
