# ADR-0003 — 도메인·출처 구성

- 작성: 2026-12-07
- 상태: **대표자 확정 결정 기록** (설계안: 병합·배포 세션, 코드 검토 보완: 개발 세션)
- 적용 범위: 운영환경 주소, 인증·외부 AI 연결 주소, 공개 페이지 출처, 배포 준비 코드 작업
- 관련: [ADR-0001](ADR-0001-retail-technology-and-policy-decisions.md), [ADR-0002](ADR-0002-lean-development-operations-and-public-repo-safety.md), [CHECK](../checks/CHECK-O4O-RETAIL-SAAS-FOUNDATION-V1.md)

## 1. 대표자 결정

- 공식 대표 도메인은 **o4o-retail.co.kr** 이다(등록 신청 완료).
- 운영환경·배포 설계에 이 도메인을 적용한다.
- 서브도메인은 꼭 필요한 것만 쓴다.
- DNS·HTTPS 인증서·OAuth 리디렉션·CORS·GCS·Google Cloud 연결은 최초 클라우드 배포 준비 때 병합·배포 세션이 한꺼번에 진행한다.
- O4O 약국의 도메인과 운영환경에는 영향을 주지 않는다.

## 2. 주소 구성

| 주소 | 용도 |
| --- | --- |
| `https://o4o-retail.co.kr` | 웹 앱, `/api`, `/mcp`, `/.well-known` 을 한 출처에서 경로로 나눠 제공한다. 운영자 화면도 같은 앱의 경로로 둔다 |
| `https://www.o4o-retail.co.kr` | 대표 도메인으로 301 이동만 한다 |
| `https://pub.o4o-retail.co.kr` | 공개 페이지 `/pub/*` 전용이다(QR·TV/태블릿 화면·매장 홈페이지·공개 콘텐츠·이미지) |

`api.`·`mcp.`·`admin.` 서브도메인과 와일드카드 인증서는 쓰지 않는다. 매장 홈페이지는 서브도메인이 아닌 경로(`/pub/h/:slug`)로 둔다. 다른 서브도메인(메일 발송용 DNS 레코드 등)은 실제로 필요해질 때 추가한다.

### 환경변수
- `BETTER_AUTH_URL`·`WEB_ORIGINS` 는 둘 다 `https://o4o-retail.co.kr` 로 둔다.
  - 외부 AI 연결의 MCP resource 는 `https://o4o-retail.co.kr/mcp` 가 된다.
  - 앱과 API 가 같은 출처라 CORS·교차 출처 쿠키가 필요 없다.
- `PUBLIC_ORIGIN` 은 새로 추가하며 값은 `https://pub.o4o-retail.co.kr` 이다(아래 3장).

## 3. 공개 출처를 따로 두는 이유
1. 사용자가 만든 HTML 을 로그인 앱과 다른 출처에서 연다. sandbox 없이 여는 TV/태블릿 화면도 앱 쿠키·API 에 닿지 못한다.
   - 지금은 같은 출처에서 CSP sandbox 로 격리한다(ARCH 공개 페이지 결정). 출처 분리는 그 위의 추가 방어다.
2. 인쇄된 QR 주소가 앱 구조와 관계없이 고정된다.

## 4. 배포 준비 때 할 코드 작업 (배포 준비 묶음에서 함께)

> 완료(2026-12-07): 1~4 를 구현했다. 등록되지 않은 호스트(Cloud Run 기본 주소)에는 `/health` 만 응답하고, 앱 주소로 온 공개 HTML GET 은 `pub.` 로 301 이동한다. 배포 구성은 [DEPLOY-O4O-RETAIL-V1](../operations/DEPLOY-O4O-RETAIL-V1.md).

1. **`PUBLIC_ORIGIN` 추가**
   - QR·화면·홈페이지 주소에 쓴다. 비우면 지금처럼 앱 출처(`WEB_ORIGINS` 첫 값)를 쓴다.
   - 웹 앱 '공개 채널' 화면은 지금 `window.location.origin + path` 로 주소를 만든다. API 가 돌려주는 `publicOrigin` 을 쓰도록 고친다.
   - QR SVG 는 이미 서버의 `publicOrigin` 을 쓴다.
2. **호스트 검사**
   - HTML 공개 페이지(`/pub/q`·`/pub/c`·`/pub/s`·`/pub/h`)와 직원 호출 `POST /pub/s/:key/call` 은 `PUBLIC_ORIGIN` 호스트에서만 응답한다.
   - 앱 경로는 앱 호스트에서만 응답한다.
3. **이미지 `/pub/m/*` 는 두 호스트에서 모두 응답한다**(개발 세션 보완)
   - 콘텐츠 본문은 이미지를 상대경로 `/pub/m/{id}` 로 저장한다. 정제·사본 복사·사용 중 검사가 이 문자열에 의존한다.
   - 앱 출처의 미리보기·POP·편집 화면이 이 경로를 앱 호스트로 요청한다.
   - 이미지는 HTML 이 아니고 내용이 바뀌지 않는다(`content-security-policy: default-src 'none'`, `nosniff`). 그래서 양쪽에서 내도 격리가 약해지지 않는다.
   - 저장된 본문을 고치지 않아도 되고, 미리보기 CSP `img-src 'self'` 도 그대로 둔다.
4. 직원 호출 폼은 상대 `action` 이라 공개 출처에서 그대로 동작한다(`form-action 'self'`).
   - 프록시·CDN 에서 `/pub/*` POST 를 허용해야 한다(병합·배포 세션 배포 준비 목록).

## 5. 결과
- 출처는 앱 하나와 공개 하나, 두 개만 둔다. 인증 쿠키·CORS 설정이 단순하다.
- 공개 HTML 과 로그인 앱의 출처가 분리된다.
- 배포 전까지 개발·시험 환경은 지금처럼 한 출처로 동작한다(`PUBLIC_ORIGIN` 비움).

## 6. 모두의 AI용 매장 서비스 도메인 (대표자 결정 2026-12-15)

- 모두의 AI용 신규 매장 서비스의 대표 도메인은 **retailtok.co.kr** 이다. 기존 구독제 SaaS(`o4o-retail.co.kr`)는 그대로 유지한다.
- 카카오 PlayMCP 최초 심사는 이 도메인의 주소 **`https://retailtok.co.kr/mcp`** 로 신청한다.
- retailtok 서비스에는 기존 o4o-retail 의 SaaS 업무 화면과 구독제가 없다(대표자 결정 2026-12-15). 이 호스트에서는 구독·결제·업무 화면을 열지 않는다.
- 같은 서버·같은 부하분산기를 쓰고 호스트로 나눈다(새 Cloud Run 서비스·DB 없음). 환경변수 `RETAILTOK_ORIGIN`(운영 `https://retailtok.co.kr`, 비우면 꺼짐).

| 주소 | 내는 것 |
| --- | --- |
| `https://retailtok.co.kr/mcp` | PlayMCP 연결(공통 17개: 공개 3개는 인증 없이, 회원 14개는 retailtok 회원 OAuth) |
| `https://retailtok.co.kr/` | 서비스 소개 첫 화면(연결 주소·운영자 안내) |
| `/privacy`·`/terms` | 대표 주소 `o4o-retail.co.kr` 의 처리방침·약관으로 301 |
| `/health` | 상태 확인 |
| 그 밖 | retailtok 자체 회원·업무 화면·OAuth(아래 서비스 분리) |

- 대표 주소의 `/mcp`(OAuth 연결, 지금 ChatGPT 55개·일반 62개, `MCP_TOOLSET=unified` 전환 뒤 모두 공통 20개)는 바뀌지 않는다. 대표 주소 `/mcp/play` 도 그대로 둔다(시험·되돌리기).
- 로그인 쿠키는 지금처럼 `o4o-retail.co.kr` 에만 있다. 등록 가능 도메인이 달라 쿠키를 나눠 쓸 수 없으므로 retailtok 에는 로그인 화면을 두지 않는다.
- **회원 도구를 붙일 때(심사 기간, 공통 MCP 와 함께) 정할 것**: OAuth 발급자·`/.well-known` 을 retailtok 에 둘지, 대표 주소 발급자를 그대로 쓰고 보호 자원만 retailtok 로 둘지. 카카오 콘솔 인증 복귀 주소는 이때 확정한다. 지금 등록본은 인증이 없어 복귀 주소가 필요 없다.
- DNS·인증서·부하분산기 호스트 규칙은 [DEPLOY 6-6](../operations/DEPLOY-O4O-RETAIL-V1.md) 대로 병합·배포 세션이 한다.
- **서비스 분리(대표자 지시 2026-12-15)**: retailtok 은 별도 Cloud Run 서비스·별도 데이터베이스로 운영한다(같은 저장소·이미지·SQL 인스턴스). 앱은 `APP_SERVICE=retailtok` 으로 뜨고, 대표 주소 `retailtok.co.kr` 에 `pub.`·`admin.`·`store.`·`supplier.` 를 둔다. 계정·세션은 DB 가 달라 o4o-retail 과 섞이지 않는다. 절차는 [DEPLOY 6-7](../operations/DEPLOY-O4O-RETAIL-V1.md).
