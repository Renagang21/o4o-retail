# ARCH-O4O-RETAIL-SAAS-V1 — 독립 전문매장 SaaS 아키텍처 기준안

- 작성: 2026-12-07
- 상태: 확정 사업/기술 의사결정 반영 설계 기준 (개발 착수·배포 승인 아님)
- 개정: 2026-12-07 — 인증 Better Auth, API Fastify, ORM Drizzle, 결제 Toss 확정. 내부 서비스 무료/유료 기능 구분 없음.
- 저장소: Renagang21/o4o-retail
- 원칙: O4O-약국과 저장소·DB·인증·API·관리자·공급자·결제·운영·파일·캐시·인프라 완전 독립

## 1. 사업 범위 및 조직

- Retail은 일반 전문제품 오프라인 매장의 B2B 사업지원 SaaS다. 약국·의약품 전용 기능과 약품 DB는 포함하지 않는다.
- 이용자는 Retail에 독립 가입한다. 모든 Retail 매장은 하나의 '내 매장'을 가지며, 기본 Retail 서비스 가입과 업종별 협동조합 참여는 별개다.
- 화장품은 첫 업종 협동조합이고 다른 업종도 같은 운영구조를 사용한다.
- 협동조합별 가입기준·회비·사업정책·특화서비스는 각 협동조합이 결정한다. 매장은 여러 협동조합에 참여할 수 있다.
- 공급자는 개별 매장 또는 협동조합과 거래할 수 있다. 상품·유통·공동사업 로직은 이후 필요한 약국 코드만 선별 이관한다.

## 2. 기술 경계

1. **Identity / Auth**: **Better Auth 채택 확정**. Retail 사용자, 세션, 소셜 로그인, OAuth/MCP 동의·토큰 및 API 리소스 식별자 모두 독립. OAuth/MCP 연결 규격 및 라이브러리 버전은 구현 시 호환·보안 검증한다. 사업체/협동조합 관계 원장은 인증 라이브러리의 조직 기능과 중복 생성하지 않는다.
2. **Business organization**: 매장·공급자·협동조합의 사업 데이터는 인증 라이브러리의 사용자/팀 정보와 혼동하거나 중복 원장으로 관리하지 않는다. Org 종류, 역할, 상호 가입/거래관계를 별도 도메인 모델로 정의한다.
3. **SaaS control plane**: 단일 기본 SaaS 서비스. Subscription / Billing / Toss Payment / Usage / Subsidy(지원사업) 등 필요한 관리기능만 업무 도메인과 분리하여 모듈화한다. **무료·유료 내부 기능 등급, 기능별 과금, 플랜별 기능 게이트를 만들지 않는다.** 구독 상태와 사업 참여/권한/계약 종료는 다른 개념이다. 초기에는 하나의 Modular Monolith 서버로 시작하고 별도 마이크로서비스를 선제 도입하지 않는다.
4. **Business core**: 조회·주문·재고·자료·QR/화면·공급자·협동조합 등 실제 업무 구현. UI, 내장 AI, 외부 AI가 동일한 애플리케이션 서비스를 호출한다.
5. **Tenant isolation**: actor_user_id + active_org_id + scope/role + resource ownership + **사업 참여 및 계약 상태**를 매 요청 서버에서 검증한다. 내부 기능별 유료 entitlement 체크는 하지 않는다. 위험한 데이터 영역은 RLS/DB role의 보조 방어를 검토한다. RLS 적용 시 BYPASSRLS·테이블 소유자·커넥션 풀의 tenant context 유출 방지 필수.
6. **Deployment**: Retail 전용 Cloud 프로젝트/서비스 계정/Cloud SQL/Storage/Secrets/CI/CD/백업; 과금 및 리소스 한도 모니터링. Cloud Run·PostgreSQL 우선 검토, Redis는 필요 근거가 생길 때 채택.
7. **Source code transfer**: O4O-약국은 계속 개발하는 독립 플랫폼. 약국 코드의 보존·호환성 때문에 신규 Retail 기술구조를 왜곡하지 않는다. **AI/특화 업무의 최신 유효 정책, 사용자 흐름, 검증 로직 및 UX를 우선 참조**하며 신규 Fastify/Drizzle 구조에서 재구현 또는 필요한 코드만 선별 이관한다. 직접 런타임 호출·인증/DB 공유·Git 패키지 의존성은 금지. 약국 DB 정리 완료를 기다리지 않는다.
8. **확정 기술 스택**: TypeScript/Node.js, pnpm Monorepo, React/Vite, **Fastify**, **Better Auth**, PostgreSQL/**Drizzle**, **토스페이먼츠**, Google AI(업무·음성), Cloud Run/Cloud SQL/Storage/GitHub Actions. 안정 버전 고정과 검증은 실제 구현의 품질 게이트이지 기술선정을 다시 시작하는 절차가 아니다.

## 3. AI 범위

- **내부 AI**는 사용자의 실제 매장 경영활동에 한정: 상품·주문·발주·경영자료 조회, 요약·분석, 필요한 업무 명령 및 음성 UI.
- **콘텐츠 제작·홈페이지 디자인·이미지/영상/POP 생성 AI**는 내부에 만들지 않는다. 외부 AI가 생성하고 Retail은 등록·검증·저장·공개·활용만 담당한다.
- Google Gemini 및 Google 음성 API를 초기 후보로 사용한다. 추후 모두의 AI의 공식 API가 제공되고 계약/인증/비용 조건이 확인되면 Google과 병용 가능하도록 관리자별 Provider 설정을 둔다. 모두의 AI의 API 접근 가능성은 미확인: 없는 엔드포인트를 가정하여 구현하지 않는다.
- 외부 AI(모두의 AI 우선 사업 방향, ChatGPT 등)는 Retail 독립 API/MCP + 사용자 동의 OAuth를 통해 **해당 Retail 사용자 자신의 권한**으로만 업무를 수행한다.
- AI 공급자와 무관하게 Business Core만 실제 업무 실행. 모든 변경·결제·삭제·가입은 사용자 승인과 멱등성 확인. LLM이 DB/SQL을 임의 실행하지 않음.
- 관리자에서는 제공자·모델·비용·이용량·장애/대체정책·Secret 참조를 관리한다. AI 토큰 재판매·범용 에이전트/콘텐츠 생성 엔진은 기본 범위에서 제외한다.

## 4. SaaS와 협동조합 정책의 분리

- Retail 구독은 **매장 단위**를 우선 검토. 동일 매장의 다수 협동조합 참여가 Retail 구독을 중복 발생시키지 않음.
- 각 협동조합 회비·특화상품/사업 참여는 Retail 플랫폼 기본 구독과 분리된다.
- **Retail 내부 서비스에는 무료/유료 기능 구분이 없다.** 기능별 플랜·업그레이드·차등 권한을 만들지 않는다. 요금 수납, 구독기간, 정부 지원금 처리와 실제 사업 참여자 정책은 별개로 관리한다.
- **단순 SaaS 구독 만료는 계약 종료·자료 파기·회원/매장/협동조합 탈퇴와 동일시하지 않는다.** 실제 접근, 계약 종료, 자료 반환·파기는 기존 O4O 사업참여자 정책의 최신 유효 계약을 조사하여 계승한다. 고객에게 제공할 수 있는 범위를 확인 없이 임의로 제한하지 않는다.
- 정부 스마트상점 지원금은 비용부담 주체 및 계약/지원기간 관리 정보로 구독과 연결; 일반 상품과 별도 코드 분기 최소화. 세부 정산 방식과 2027 공고 요건은 공식 공고 확인 후 확정.

## 5. 데이터 모델 초안 (실제 테이블명 미확정)

- identity: users, credentials, sessions, oauth_clients, grants
- organization: organizations, organization_members, roles, role_assignments
- relationship: cooperative_memberships, supplier_store_relations, business_program_participations
- SaaS: subscriptions, billing_accounts, toss_payments, usage_events, subsidy_records (필요 시 단일 기본상품의 가격 개정 이력). 기능별 entitlement/plan-feature 매핑과 등급별 과금 원장은 만들지 않는다.
- business: products, offers, store_listings, orders, order_items, media_assets, store_websites, website_revisions
- operation: audit_logs, idempotency_keys, provider_config_refs

## 6. 첫 출시 전 필수 수용시험

- 서로 다른 두 매장 간 개인정보/주문·재고/자료 접근 차단(웹, 내부 AI, 외부 AI 모두).
- 매장 한 곳이 협동조합 두 곳에 가입해도 하나의 업무공간과 하나의 Retail 기본 구독 유지.
- 협동조합 운영자가 다른 협동조합이나 매장의 데이터/정책을 변경할 수 없음.
- 약국과 Retail 간 세션·JWT·OAuth 토큰·DB 연결정보·파일/비밀값 격리 시험.
- 토스페이먼츠 결제 승인 중복·콜백 재전송·구독 만료·취소·환불·장애·재시도 시 멱등성/원장 일치. 단순 구독 만료와 계약 종료/파기를 혼동하지 않음.
- AI 업무의 인증·사용자 동의·조직 범위·민감 행위 승인과 감사로그.
- 외부 AI 생성 홈페이지를 임의 서버 코드 실행 없이 안전하게 배포·철회 가능.
- 자동화·정산·음성/API 사용비용 제한과 장애시 안전한 축소 동작.

## 7. 단계 및 기술 의사결정 게이트

### Stage 1 — 설계 확인 / POC
- Better Auth + Fastify + Drizzle 안정 버전 호환·인증 흐름 확인(기술 재선정 아님)
- PostgreSQL 조직 경계·RLS·커넥션 풀·마이그레이션 테스트
- 토스페이먼츠 정기결제 계약·청구주기·취소/환불 검증 및 정부 지원 정산 요구 확인
- 외부 홈페이지 산출물의 구조화 템플릿·정적 호스팅 허용 정책
- 내부 AI Tool Calling/Google 음성 POC, 모두의 AI는 공식 API 확인까지 가상 Adapter 계약만

### Stage 2 — 독립 SaaS 기반
- 인증/조직, DB, API, 운영관리, CI/CD, Secret, 감사로그, 테넌트 경계
- 단일 SaaS 구독·토스페이먼츠 결제·사업 접근 정책(기능별 무료/유료 구분 없음)

### Stage 3 — Business Core 선별 이관
- 상품·공급자·매장·협동조합·주문·AI/카메라 전표·엑셀 상품 DB 확충·콘텐츠/POP·PC 자동화·인플루언서 등 O4O 특화 업무를 우선 조사하고, 검증된 업무 흐름을 재구현하거나 적합한 코드만 선택적으로 활용

### Stage 4 — 운영 및 AI
- 홈페이지 등록·공개·QR/TV/자료, 내장 업무 AI, 외부 AI 연결, 실측 이용현황

### Stage 5 — 상용화
- 스마트상점 공급기업 관련 실제 자격·상용화 기준 검증, 모두의 AI 협력/입점 규격 확인

## 8. 구현 제한

- 이 문서는 합의된 설계 전제이며 기능 구현, 운영 배포, 외부 API 계약, DB 생성, 결제 시작을 승인하지 않는다.
- Better Auth / Fastify / Drizzle / PostgreSQL / Toss는 사용자가 확정한 기술이다. 구현 시 호환·안정 버전·보안·운영 검증을 수행하며, 결정 기록 ADR로 추적하되 기존 코드 호환성만을 위한 재선정은 하지 않는다.
- 운영 데이터 또는 기존 O4O-약국 환경에 변경을 가하지 않는다.
