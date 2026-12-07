# O4O Retail

전문매장·공급자·협동조합을 위한 독립 B2B 사업지원 SaaS.

- 기준 문서: [아키텍처](docs/architecture/ARCH-O4O-RETAIL-SAAS-V1.md) · [ADR-0001 확정 기술](docs/adr/ADR-0001-retail-technology-and-policy-decisions.md) · [ADR-0002 개발운영·Public 보안](docs/adr/ADR-0002-lean-development-operations-and-public-repo-safety.md) · [통합 개발 요청서](docs/work-orders/WO-O4O-RETAIL-SAAS-FOUNDATION-V1.md)
- 진행 상황: [CHECK 보고서](docs/checks/CHECK-O4O-RETAIL-SAAS-FOUNDATION-V1.md)

## 구조

```
apps/api         Fastify + Better Auth + Drizzle (Modular Monolith)
  src/modules    업무 모듈 (사업체·구성원, 협동조합, 상품·취급·주문 초안, 상품 자료, 사진 거래장, 콘텐츠·공개 채널, 구독·결제)
  src/content    콘텐츠 본문 정제 (공개 페이지 /pub/* 는 CSP sandbox 로 격리)
  src/billing    토스페이먼츠 자동결제·갱신·웹훅
  src/mcp.ts     외부 AI 연결 (OAuth 2.1 + MCP)
  src/http       사업체 범위·역할 검증, 오류 형식
  drizzle/       마이그레이션 (이 폴더 하나만 사용)
apps/web         React + Vite 화면
packages/shared  API 계약 (입력 스키마·상태 값)
```

## 로컬 실행

필요: Node 22, pnpm 10, Docker(로컬 PostgreSQL용)

```bash
pnpm install
cp .env.example .env          # BETTER_AUTH_SECRET 은 openssl rand -hex 32 로 바꾼다
docker compose up -d db
pnpm db:migrate
pnpm dev                      # API :3000, 화면 :5173
```

운영자 권한은 저장소가 아니라 DB에서 부여한다. 회원가입한 뒤:

```bash
pnpm --filter @o4o-retail/api admin:grant you@example.com
```

구독 갱신 결제는 하루 한 번 실행한다 (토스에는 정기결제 예약 기능이 없다):

```bash
pnpm --filter @o4o-retail/api billing:renew
```

외부 AI(Claude·ChatGPT 등)는 `{BETTER_AUTH_URL}/mcp` 를 MCP 커넥터로 등록하고, 로그인·동의 후 사용자 본인 권한으로만 도구를 쓴다.

QR·TV 화면·매장 홈페이지 공개 페이지(`/pub/*`)는 API 서버가 낸다. QR 에 찍히는 주소는 `WEB_ORIGINS` 의 첫 주소이므로, 운영에서는 그 주소의 `/pub` 를 API 로 보내야 한다(개발 중에는 Vite 가 넘겨 준다).

## 검사

```bash
pnpm typecheck
pnpm db:check                 # 스키마와 마이그레이션 일치
pnpm test                     # 실제 PostgreSQL(TEST_DATABASE_URL)에 마이그레이션 적용 후 통합 테스트
pnpm build
```

스키마를 바꾸면 `pnpm db:generate` 로 마이그레이션을 만든다. 다른 PR과 충돌하면 자기 마이그레이션을 지우고 main 반영 후 다시 생성한다 (ADR-0002 2.4).

## Public 저장소 주의

인증정보·운영자료·고객정보·실제 계정 목록·비공개 설정값을 커밋하지 않는다. 테스트 데이터는 가상 자료만 쓴다. CI가 비밀값 검사를 한다 (ADR-0002 2.7).
