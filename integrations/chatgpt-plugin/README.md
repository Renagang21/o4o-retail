# ChatGPT 플러그인 제출 패키지

OpenAI 플러그인 제출 형식(Agent Plugins `plugin.json` + `mcp.json`)으로 만든 O4O Retail 제출 자료다.
기준: <https://developers.openai.com/plugins/deploy/submission>, <https://developers.openai.com/plugins/plugin-guidelines> (2026-12-09 확인).

| 파일 | 내용 |
| --- | --- |
| `plugin.json` | 목록 이름·설명·주소·추천 질문, 심사 사례(양성 5·음성 3), 공개 국가·번역 |
| `mcp.json` | 운영 MCP 주소와 OAuth(동적 클라이언트 등록) 주소 |
| `assets/logo.png` | 공식 로고(512×512, `scripts/brand/generate.py` 의 icon-512) |

- 심사 계정 이메일·비밀번호는 **여기에 넣지 않는다**. 제출 화면의 심사 계정 칸에 대표자가 직접 넣는다.
- `review.demo_recording_url` 은 시연 영상을 올린 뒤 넣는다(제출 필수). 넣기 전까지는 제출하지 않는다.
- 심사 사례는 심사 환경(`apps/api/src/scripts/review-seed.ts`)의 가상 자료와 맞춰 두었고, 같은 내용을 `apps/api/test/review-seed.test.ts` 가 매번 시험한다.
- 형식 검사: `apps/api/test/chatgpt-plugin.test.ts`(글자 수, 사례 수, 도구 이름 존재, 주소, 자격증명 없음).
- 제출용 zip 은 이 폴더 안의 `plugin.json`·`mcp.json`·`assets/` 를 루트에 두고 묶는다.
  ```bash
  cd integrations/chatgpt-plugin && zip -r ../../o4o-retail-plugin.zip plugin.json mcp.json assets
  ```
