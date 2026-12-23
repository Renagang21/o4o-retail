# ChatGPT 플러그인 제출 패키지

OpenAI 플러그인 제출 형식(Agent Plugins `plugin.json` + `mcp.json`)으로 만든 O4O Retail 제출 자료다.
기준: <https://developers.openai.com/plugins/deploy/submission>, <https://developers.openai.com/plugins/build/plugins>, <https://developers.openai.com/plugins/plugin-guidelines> (2026-12-12 확인, V2).

| 파일 | 내용 |
| --- | --- |
| `plugin.json` | 목록 이름·설명·주소·추천 질문, 심사 사례(양성 5·음성 3), 공개 국가·번역 |
| `mcp.json` | 운영 MCP 주소와 OAuth(동적 클라이언트 등록) 주소, 처음 연결 때 요청할 범위(`baseScopes`: 동의 범위 6개(`pc:use` 제외) + `offline_access`) |
| `skills/o4o-retail-start/SKILL.md` | 온보딩 skill: 사업체 고르기, 웹에서만 하는 일, 확인 대기 안내 |
| `assets/logo.png` | 공식 로고(512×512, `scripts/brand/generate.py` 의 icon-512). `logo`·`composerIcon` 모두 이 파일 |

- 심사 계정 이메일·비밀번호는 **여기에 넣지 않는다**. 제출 화면의 심사 계정 칸에 대표자가 직접 넣는다.
- `review.demo_recording_url` 은 시연 영상을 올린 뒤 넣는다(제출 필수). 넣기 전까지는 제출하지 않는다.
- 심사 사례는 심사 환경(`apps/api/src/scripts/review-seed.ts`)의 가상 자료와 맞춰 두었고, 같은 내용을 `apps/api/test/review-seed.test.ts` 가 매번 시험한다.
- 형식 검사: `apps/api/test/chatgpt-plugin.test.ts`(글자 수, 사례 수, 도구 이름 존재, 주소, 자격증명 없음).
- `interface.category` 는 제출 화면(대시보드)에 있는 분류 이름을 쓴다. 지금 값 `Productivity` 는 공식 문서 예시이며, 심사 세션이 업로드할 때 대시보드 목록에서 확인하고 다르면 알려 준다(바꾸면 시험도 함께).
- `brandColor` 는 웹 토큰 `--accent`(로고 청록)와 같고, 흰 배경 대비 2:1 이상인지 시험이 확인한다.
- 도구별 목적·표시 근거·동의 범위·권한: `docs/reference/CHATGPT-SUBMISSION-TOOLS.md`(코드에서 생성, 시험이 일치 확인).
- 제출용 ZIP 은 스크립트로 만든다. 파일 목록이 고정돼 있고, 목록 밖 파일이나 자격증명 같은 문자열(비밀번호·토큰·키·이메일 주소)이 있으면 실패한다. 만든 ZIP 은 커밋하지 않는다(`dist/`).
  ```bash
  node scripts/build-chatgpt-plugin-zip.mjs
  ```
