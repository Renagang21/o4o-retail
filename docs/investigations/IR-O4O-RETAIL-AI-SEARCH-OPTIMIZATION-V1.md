# IR-O4O-RETAIL-AI-SEARCH-OPTIMIZATION-V1 — AI 검색 최적화 조사·TODO

- 작업: WO-O4O-RETAIL-AI-SEARCH-OPTIMIZATION-V1 (개발 2, 2026-12-16)
- 대상: o4o-retail.co.kr(공개 주소 pub.o4o-retail.co.kr) · retailtok.co.kr(공개 주소 = 대표 주소). 같은 코드, DB·인증 분리.
- 원칙: 매장 경영자가 지금처럼 홈페이지를 운영하면 O4O 가 검색·AI 에 맞는 환경을 자동으로 만든다. 경영자 SEO 설정·입력 없음.

## 1. 조사 결과 — 이미 있는 것 (재사용)

| 영역 | 있는 것 | 위치 |
|---|---|---|
| 서버 렌더링 | `/pub/h/:slug[/:page]` 로그인·JS 없이 읽히는 HTML. 매장 정보·상품·소식은 그릴 때마다 현재 자료로 채움 | `modules/public-pages.ts` `renderSitePage` |
| 기본 메타 | title(페이지 제목—홈페이지 제목), description(페이지 설명 또는 소개), canonical, og:title/url | 같은 곳 |
| 구조화 정보 | Store JSON-LD(이름·주소·전화·소개), 상품 ItemList(Product+Offer), 협업체 Organization | `storeJsonLd`, `productLd` |
| 색인 상태 | `x-robots-tag` 공개=all, 시험(sandbox)·미리보기=noindex. 꺼진 홈페이지·정지 매장 410 | `page()`, `openSite` |
| 검색 안내 | robots.txt(공개 주소: /pub/h·coop·c·m 만 허용), sitemap.xml(lastmod = 게시 시각) | `searchRoutes` |
| 공개 콘텐츠 | `/pub/c/:key` 매장 콘텐츠(사본·자체). 홈페이지 노출일 때만 index | 같은 파일 |
| 외부 AI | PlayMCP 공개 도구 find_stores·get_store_homepage·search_public_products(공통 17개 안) | `mcp/tools/account.ts` |
| 문의 체계 | 문의 대화방(문의·구비 요청·방문 구매 예약), 매장 알림, 답변 알림·메일, 시간당 10건, 민감 숫자 차단 | `modules/store-messages.ts` |
| 로그인 복귀 | 비로그인으로 /my/* 열면 `/login?next=` 로 갔다가 돌아옴 | `App.tsx` |
| 브랜드 | 서비스별 로고·파비콘(O4O `/brand/v1/`, retailtok `/brand/retailtok/v1/` + 공간 9종) | `http/static.ts`, `packages/shared/src/spaces.ts` |

## 2. 발견한 문제

1. **상품 300개 제한**: `siteProducts` 가 이름순 300개만 읽는다. 홈페이지에 301번째부터 안 보이고, MCP `search_public_products` 는 그 300개 안에서만 JS 로 걸러 **뒤쪽 상품이 검색에서 빠진다**.
2. **재고 오해**: 상품 JSON-LD 에 `availability: InStoreOnly`(매장 재고 있음 뜻) — 실제 재고를 모른다.
3. **공개 콘텐츠 페이지**(`/pub/c`): canonical·description·구조화 정보·매장 홈페이지로 돌아가는 링크가 없다.
4. **공급자 콘텐츠 복제**: 공급자 원본의 매장 사본(origin=copy)이 매장마다 index 된다(같은 글 대량 중복).
5. retailtok 공개 홈페이지에 확정 '공개 홈페이지' 아이콘이 없음(`data:,`), 홈페이지 바닥글·협업체 소개에 "O4O Retail" 고정(retailtok 에서 브랜드 섞임). O4O 공개 매장 페이지의 빈 아이콘은 2026-12-10 결정(매장 자체 브랜드)이라 그대로 둔다.
6. **홈페이지에서 문의할 길 없음**: 웹에 새 문의 작성 화면이 없다(내 문의는 이어 쓰기만). MCP 없는 소비자는 매장에 문의 불가.
7. **sitemap lastmod**: 상품·소식이 바뀌어도 게시 시각 그대로.
8. **robots.txt**: AI 검색 수집과 AI 학습 수집 구분 없음.
9. 새 게시·변경을 검색엔진에 알리는 수단 없음(사이트맵 재방문만 기다림).

## 3. TODO (확정)

| # | 할 일 | 방식 | 상태 |
|---|---|---|---|
| T1 | 상품 300개 제한 해소 | 홈페이지 상품 목록은 쪽 나눔(60개, `?p=` 링크 — 로봇이 따라감). MCP 상품 검색은 SQL 로 이름 검색(최대 12개, 계약 동일) | 완료 |
| T2 | 상품 구조화 정보 정리 | `availability` 제거, 가격은 기존 정책대로 유지, 브랜드(있을 때)·검증된 상품의 바코드(gtin) 추가. 화면에 "재고는 매장에 문의" 안내 | 완료 |
| T3 | 매장 구조화 정보 | `@id`(홈 주소#store) 추가, 상품 목록·콘텐츠가 같은 매장을 가리키게. 추측 정보(영업시간 변환 등) 넣지 않음 | 완료 |
| T4 | 공개 콘텐츠 보완 | canonical·description(요약)·Article JSON-LD(제목·수정일·발행 매장)·매장 홈페이지 링크 | 완료 |
| T5 | 공급자 사본 중복 방지 | 사본(origin=copy)은 계속 보이되 noindex. 매장 자체 글만 색인 | 완료 |
| T6 | 공개 화면 브랜드 | retailtok 공개 화면에 확정 '공개 홈페이지' 아이콘(O4O 는 매장 자체 브랜드라 빈 아이콘 유지), 바닥글·협업체 소개 서비스 이름. 공개 호스트에서 /brand 파일을 낼 수 있게 함 | 완료 |
| T7 | 홈페이지 → 매장 문의 | 홈페이지 바닥글 "이 매장에 문의하기", 상품마다 "문의" 링크 → `대표 주소/my/messages?store=…&product=…`. 내 문의 화면에 새 문의 작성(문의·구비 요청·방문 구매 예약). 기존 API·알림 그대로 | 완료 |
| T8 | robots.txt AI 구분 | 검색·AI 검색 수집기는 허용(지금과 같음), AI 학습 전용 수집기(GPTBot·Google-Extended·CCBot·ClaudeBot 등)는 막음. 목록 한 곳 | 완료 |
| T9 | sitemap lastmod | 상품 블록 쪽은 상품 변경 시각, 소식 블록 쪽은 소식 변경 시각까지 반영 | 완료 |
| T10 | IndexNow | 게시·되돌리기·홈페이지 설정·소식 노출·상품 변경 때 공개 주소를 알림. 운영(https)에서만, 1분 모아 보내기, 실패 무시(로그만), 키는 기존 비밀값에서 만들어 저장 안 함 | 완료 |
| T11 | llms.txt 시범 | 공개 자료로 만든 서비스 안내 + 매장 홈페이지 목록 + 사이트맵·MCP 주소 | 완료 |
| T12 | schema-dts | JSON-LD 를 타입으로 검사(개발 의존성, 실행 코드 없음) | 완료 |
| T13 | Lighthouse | 개발 확인용으로 한 번 실행·기록. CI 에는 넣지 않음(점수 맞추기 금지) | 완료 |
| T14 | 시험 | API 시험(쪽 나눔·300개 초과 검색·JSON-LD·noindex·robots·sitemap·IndexNow·llms·문의 연결), e2e(홈페이지 → 문의 작성), MCP 회귀 | 완료 |

## 4. 하지 않는 것 (WO 금지·보류)

- SEO/GEO 관리 화면, 키워드 입력, 순위 추적, 별도 검색 서버·벡터 DB, AI·임베딩 호출, Markdown for Agents, WebMCP.
- **상품 상세 페이지**(상품마다 주소) — 보류. 같은 공급 상품 설명이 매장마다 반복되는 얇은 페이지가 대량으로 생기고(T5 와 같은 중복 문제), 상품 관리가 늘어난다. 목록 + 구조화 정보 + MCP 검색으로 충분. 필요하면 QR 상품 페이지(`/pub/q`)를 재사용해 따로 검토.
- 홈페이지 상품 검색창 — 보류. 공개 페이지는 격리(sandbox, 폼 금지) 상태라 폼을 열면 격리를 풀어야 한다. 쪽 나눔 링크로 로봇·사람 모두 전체 상품에 닿는다.
- Lighthouse CI — 보류. 비용 0 이지만 점수 기준 관리가 생긴다. 개발 확인 도구로만.
- MCP 도구 추가·변경 없음(17개 공통·ChatGPT 55개·OAuth 그대로). `search_public_products` 내부 조회만 SQL 로(입출력 같음, 개발 1 통보).

## 5. 배포 뒤 확인(코드 시험 통과 ≠ 검색 노출)

- 네이버 서치어드바이저·Google Search Console·Bing Webmaster 에 공개 주소·사이트맵 등록(소유 확인 DNS/파일은 병합·배포 + 가비아).
- IndexNow 수신 확인(Bing Webmaster 의 IndexNow 보고).
- 실제 색인·ChatGPT 검색 결과 노출은 수 주 단위로 관찰. CHECK 4-2 에 쌓는다.

## 6. 개발 결과 (2026-12-16)

- 변경 파일: `modules/public-pages.ts`(쪽 나눔·구조화 정보·문의 링크·콘텐츠·robots·sitemap·llms.txt·키 파일), `indexnow.ts`(새 기반 파일), `http/hosts.ts`(공개 호스트에서 낼 파일), `modules/store-messages.ts`(문의 받을 매장 이름 조회 1개), 쓰기 지점 알림(`site`·`content`·`catalog`·`product-data`·`cooperation`), 웹 `MyStoreMessages.tsx`(새 문의 작성).
- DB 변경·마이그레이션·환경변수 없음. IndexNow 는 `NODE_ENV=production` + https 공개 주소면 자동으로 켜진다(키는 BETTER_AUTH_SECRET 에서 만든다).
- 서버 부하: 홈페이지 한 쪽당 상품 60개만 읽는다(이전 300개). MCP 상품 검색은 12개만 읽는다. sitemap 은 매장별 상품 수·최근 변경을 한 번의 묶음 조회로 읽는다. IndexNow 는 1분에 한 번 최대 1회 요청.
- Lighthouse 13.8(개발 확인, 상품 130개 매장 2쪽, 정적 복사본): 성능 99 · 접근성 100 · 권장사항 100 · SEO 100. CI 에는 넣지 않는다.
- 시험 환경 주의: e2e 는 세 서비스 서버를 한 프로세스에서 띄운다. 공개 화면의 서비스 이름을 앱마다 기억하게 해 섞이지 않게 했다(운영은 서버마다 서비스 하나).
