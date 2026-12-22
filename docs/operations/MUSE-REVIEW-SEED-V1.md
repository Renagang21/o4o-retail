# Muse 심사 전용 계정·합성 시험 자료 준비 (V1)

> 작성 2026-12-22, 개발 1. 코드: `apps/api/src/scripts/muse-seed.ts`, 시험: `apps/api/test/muse-seed.test.ts`.
> 도구 설명서(영문)는 `docs/reference/MUSE-MCP-20-TOOLS.md`(별도 PR)를 따른다. 이 문서는 계정·자료 준비만 다룬다.

## 1. 무엇을 만드나

다른 심사 자료와 섞이지 않는 Muse 전용 자료를 만든다. 다른 심사 자료는 카카오 PlayMCP 시범매장(`retailtok-seed`)과 OpenAI `[심사용]` 자료(`review-seed`)다.

| 구분 | 내용 |
| --- | --- |
| 사업체 | `[Muse 심사] 시범매장`(매장) · `[Muse 심사] 시범 공급자`(공급자, 로그인하지 않는 내부 계정). 둘 다 **승인 전에 시험·심사용(sandbox)으로 지정** |
| 경영자 계정 | 시범매장 경영자. 진열 상품 4 · 보낸 발주 1 · 발주 초안 1 · 소식 초안 1 · 고객 문의 3. 매장 경영자라 `pc.use` 권한으로 PC 연결 코드를 만들고 PC 를 지정할 수 있다 |
| 소비자 계정 | 사업체 없음. 시범매장에 남긴 **본인 문의 3건**(답변 후 닫은 문의 1, 답할 차례 1, 매장이 확인한 방문 구매 예약 1) |
| 계정 표시 | 두 계정 모두 시험용 계정(`auth_user.sandbox`), 이메일 인증 완료(인증 메일 없음), 가입 약관 동의는 화면과 같은 경로 |
| PC | 연결하지 않는다(실제 PC 없음). `get_pc_connection` 은 지정 PC 없음과 연결 안내를 돌려준다 |

### 격리 방식 (기존 기능 사용)

- 시험·심사용 사업체(`organizations.sandbox`)는 실제 회원의 매장 찾기·공용 목록·공개 색인에 나오지 않는다. 카카오 시범매장·실제 매장과도 서로 보이지 않는다(`db/sandbox.ts`).
- 이름은 `[Muse 심사]` 로 시작하고, 내부 계정은 `muse-…@review.o4o-retail.invalid` 를 쓴다. 그래서 OpenAI 심사 정리(`review-seed --cleanup`, 대상 `[심사용]`·`review-…`)와 Muse 정리(`muse-seed --cleanup`)는 서로의 자료를 지우지 않는다.
- 다른 심사나 실제 사업체에 속한 계정은 Muse 계정으로 쓰지 않는다(스크립트가 거절).

### 이 작업에서 바꾼 런타임 한 가지

**시험·심사용 매장 문의**: 지금까지 시험·심사용 매장은 아무도 문의를 받지 못했다. 이제 **시험·심사용 회원만** 문의할 수 있다(`modules/store-messages.ts`).
- 실제 매장은 그대로 누구나 문의할 수 있다.
- 실제 회원은 시험 매장에 여전히 문의할 수 없다(`STORE_NOT_FOUND`).

이 변경이 없으면 소비자 본인 문의 자료(`list_my_store_messages`·`send_store_message`)를 격리된 매장에 만들 수 없다. 격리 점검(`review-seed --isolation-check`)에는 "시험 매장에 실제 회원이 남긴 문의 수(`storeMessagesFromReal`)"를 더했다.

## 2. 재현 절차 (로컬 격리 DB)

```bash
createdb muse_local
```

```bash
cd apps/api
export DATABASE_URL=postgres://<user>:<pw>@localhost:5432/muse_local APP_SERVICE=retailtok BETTER_AUTH_URL=http://localhost:3000 WEB_ORIGINS=http://localhost:5173 BETTER_AUTH_SECRET=$(openssl rand -hex 32)
```

```bash
npx tsx src/db/migrate.ts
```

```bash
export MUSE_SEED_PASSWORD=$(openssl rand -base64 24)
```

```bash
npx tsx src/scripts/muse-seed.ts --owner muse-owner@example.test --consumer muse-consumer@example.test
```

```bash
npx tsx src/scripts/muse-seed.ts --owner muse-owner@example.test --consumer muse-consumer@example.test --apply
```

```bash
npx tsx src/scripts/muse-seed.ts --check --owner muse-owner@example.test --consumer muse-consumer@example.test
```

```bash
npx tsx src/scripts/review-seed.ts --isolation-check
```

각 명령이 하는 일:
- `--apply` 없이 실행하면 미리 보기만 한다.
- `--apply` 로 만든다. 다시 실행해도 늘지 않는다.
- `--check` 는 남은 Muse 자료 수만 보여 준다(읽기 전용).
- `review-seed --isolation-check` 는 실제↔시험 쪽이 섞인 자료 수를 보여 준다. 0 이어야 한다.

정리할 때는 `muse-seed.ts --cleanup --owner … --consumer … --apply` 를 실행한다. Muse 사업체와 그 자료만 지우고, Muse 계정은 탈퇴 처리(익명화)한다.

- 출력은 계정·사업체 ID와 건수뿐이다. 이메일·비밀번호·토큰은 출력하지 않는다.
- 비밀번호는 환경변수로만 넘긴다. 문서·이슈·채팅에 적지 않는다.

### 2026-12-22 로컬 실행 결과 (개발 1)

| 단계 | 결과 |
| --- | --- |
| 마이그레이션 | 새 DB(`muse_local`)에 적용 |
| 첫 `--apply` | 계정 2·사업체 2 생성, 진열 4, 문의 3, 홈페이지 `muse-review` |
| 다시 `--apply` | 모두 `created: false`, 진열 0, 문의 0(늘지 않음) |
| `--check` | 사업체 2(전부 sandbox), 상품 4 |
| 격리 점검 | `ok: true`, `total: 0`(`storeMessagesFromReal` 0) |
| 로그인(서버 코드, 같은 DB) | 경영자 200: `[Muse 심사] 시범매장 (owner)`, 진열 4, PC 화면 200<br>소비자 200: 사업체 없음, 본인 문의 3<br>틀린 비밀번호 401 |

자동 시험(`muse-seed.test.ts`, 실제 PostgreSQL)에서 확인한 것:
- 카카오 시범매장이 이미 있는 DB 에 만들어도 서로 섞이지 않는다.
- 다시 실행해도 늘지 않는다. 다른 비밀번호나 다른 심사 계정으로는 실행이 거절된다.
- 경영자는 업무 화면 API 를 쓰고, PC 연결 코드를 받는다.
- 소비자는 본인 문의만 본다.
- MCP(공통 20개, `/mcp` resource JWT)에서 `workspace`·`list_listings`·`list_customer_messages`·`list_my_store_messages`·`get_pc_connection` 이 동작한다. 가상 PC 프로그램으로 연결하면 지정 PC 가 된다(실제 PC 아님).
- 서로의 매장 자료에 접근하지 못한다. 공개 찾기에 Muse 매장이 나오지 않는다. 실제 회원은 Muse 매장에 문의하지 못한다.
- OpenAI 정리 대상에 Muse 자료가 들어가지 않는다. 섞인 자료 수가 늘지 않는다.
- 정리하면 Muse 자료만 지워지고 카카오 시범매장은 남는다.

## 3. 실제 운영(retailtok) 계정 생성: 조건과 가능 여부

**지금 운영에서는 만들지 않는다.** 아래 조건이 갖춰지면 만들 수 있다.

| 조건 | 상태 | 담당 |
| --- | --- | --- |
| 이 PR 병합·retailtok 배포(시험 매장 문의 규칙 포함) | 미병합 | 병합·배포 세션 |
| 운영 DB 에 시험·심사용 격리(마이그레이션 0034) | 운영 적용분(스크립트가 실행 전에 확인) | — |
| Muse 전용 이메일 2개(경영자·소비자). 기존 카카오·OpenAI 심사 계정과 다른 주소, 대표자가 받을 수 있는 메일함 | 미정 | 대표자 |
| 비밀번호 비밀값(`MUSE_SEED_PASSWORD`, Secret Manager) 새로 만들기 | 없음 | 대표자 승인 |
| 운영 DB 백업 뒤 Cloud Run 작업으로 `--apply` 실행, `--check`·`--isolation-check` 확인 | 미실행 | 병합·배포 세션(대표자 승인) |
| Muse 에 계정 전달(비공개 경로) | 미실행 | 대표자 |

### 남는 제약

- **공개 도구 3개는 Muse 매장을 찾지 못한다.** `find_stores`·`get_store_homepage`·`search_public_products` 가 그렇다. Muse 매장이 시험·심사용이라 공개 목록에서 빠지기 때문이다. 공개 도구는 실제 공개 매장(예: 카카오 시범매장)을 읽기만 하게 된다. 반면 `send_store_message`·`list_my_store_messages` 는 Muse 매장 홈페이지 주소(`muse-review`)로 동작한다. 공개 도구도 Muse 매장으로 시험해야 한다면 공개 매장으로 따로 만들어야 하고, 그러면 실제 회원에게도 보인다. 이 부분은 대표자 결정이 필요하다.
- **운영 `https://retailtok.co.kr/mcp` 는 지금 공통 17개다.** PC 도구 3개(`get_pc_connection`·`request_pc_task`·`get_pc_task`)는 20개 전환(`MCP_TOOLSET=unified`, 별도 승인) 전에는 운영에서 시험할 수 없다.
- **심사용 지정 PC 는 없다.** 실제 Windows PC 에 연결 프로그램을 설치하고 Muse 경영자 계정으로 연결해야 한다. 실제 PC 시험은 통합 운영 검증 때 한다.
- **Muse 실제 연결**(클라이언트 등록·로그인·토큰)은 확인하지 않았다.
