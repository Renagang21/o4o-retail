# Muse 심사 전용 계정·합성 시험 자료 준비 (V1)

> 작성 2026-12-22, 개발 1. 2026-12-22 개발 2 보완: 심사용 문의 격리(1장)와 O4O Retail 시험 자료(4장). 2026-12-26 개발 1: 운영 작업 정의 `retailtok-muse-seed`(3장). 2026-12-27 개발 2: 3장 제약 정정, Muse 가상 PC 자료·영문 시연 절차(5장).
> 코드: `apps/api/src/scripts/muse-seed.ts`·`retail-review-seed.ts`, `modules/store-messages.ts`. 시험: `muse-seed.test.ts`·`review-inquiry-isolation.test.ts`·`retail-review-seed.test.ts`.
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

### 심사용 문의 격리 (#45 12/22 결정, 개발 2)

- **규칙**(`modules/store-messages.ts` 의 문의 받는 매장 판정. 웹 화면·`/api/me/store-messages`·MCP `send_store_message` 가 모두 이 한 곳을 지난다):
  - 실제 회원은 실제 쪽 매장에만 보낸다(그대로).
  - 시험용 계정(시험·심사용 쪽 사람)은 **지정 매장**에만 새 문의·이어 쓰기를 보낸다. 실제 매장·공개 카카오 시범매장·다른 심사의 시험 매장에는 보낼 수 없다(`STORE_NOT_FOUND`).
  - 지정 매장은 시드가 그 계정의 첫 문의를 남긴 시험·심사용 매장이다(`seedCustomerMessage`). 회원과 매장을 잇는 기록으로 이미 있는 문의 행을 쓰므로 **DB 구조 변경이 없다.**
- 소비자 본인 문의 3건은 시드가 직접 기록한다. 기록 대상은 그 프로필의 시험·심사용 매장으로만 제한한다. 매장 쪽 답변·예약 확인·닫기는 운영 업무 함수를 그대로 쓴다.
- 이제 `send_store_message` 로 Muse 매장에 실제로 보내는 것도 된다(자동 시험으로 확인, #212 의 미검증 항목 해소).
- **회귀 시험으로 확인한 것**(`review-inquiry-isolation.test.ts`, 웹 API·MCP 둘 다):
  - Muse 소비자: 지정 매장에 새 문의·이어 쓰기·매장 답변 확인은 된다. 카카오 시범매장·실제 매장·다른 심사 매장에는 보낼 수 없고 기록도 남지 않는다.
  - 다른 심사 소비자·실제 회원: Muse 매장에 보낼 수 없다. 실제 회원은 실제 매장·카카오 시범매장에 그대로 보낸다.
  - 남의 문의에 이어 쓰기·다른 매장 문의함 보기·다른 매장 문의에 답하기·닫기는 모두 막힌다. 매장 쪽 MCP 도구도 자기 매장 문의만 본다.
  - Muse 쪽 메일 대기·발송 0, 결제 0, 실제↔시험 섞인 자료 늘지 않음.
- **계정**: 실제 회원과 다른 심사 계정은 다시 쓰지도, 정리하지도 않는다(`isMuseAccount`).
  - 다시 쓰거나 정리하는 계정은 이 시드가 만든 계정뿐이다: 시험용 표시 + 시드가 붙인 이름 + `[Muse 심사]` 시험 사업체 밖의 구성원 아님.
  - 이미 있는 다른 계정의 이메일을 주면 아무것도 만들지 않고 멈춘다. 정리 때 넘기면 정리하지 않고 `keptUsers` 로 셀 뿐이다.
- **격리 점검**: `review-seed --isolation-check` 에 "시험 매장에 실제 회원이 남긴 문의 수(`storeMessagesFromReal`)"를 더했다. 읽기 전용이다.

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
npx tsx src/scripts/muse-seed.ts --service retailtok --owner muse-owner@example.test --consumer muse-consumer@example.test
```

```bash
npx tsx src/scripts/muse-seed.ts --service retailtok --owner muse-owner@example.test --consumer muse-consumer@example.test --apply
```

```bash
npx tsx src/scripts/muse-seed.ts --service retailtok --check --owner muse-owner@example.test --consumer muse-consumer@example.test
```

```bash
npx tsx src/scripts/review-seed.ts --isolation-check
```

각 명령이 하는 일(`--service` 는 꼭 적어야 하고 `APP_SERVICE` 와 같아야 한다. 다르면 아무것도 하지 않고 멈춘다):
- `--apply` 없이 실행하면 미리 보기만 한다.
- `--apply` 로 만든다. 다시 실행해도 늘지 않는다.
- `--check` 는 남은 Muse 자료 수만 보여 준다(읽기 전용).
- `review-seed --isolation-check` 는 실제↔시험 쪽이 섞인 자료 수를 보여 준다. 0 이어야 한다.

정리할 때는 `muse-seed.ts --service retailtok --cleanup --owner … --consumer … --apply` 를 실행한다. Muse 사업체와 그 자료만 지우고, Muse 계정은 탈퇴 처리(익명화)한다.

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
| 로그인(서버 코드, 같은 DB, 수정 후 다시 만든 DB) | 경영자 200: `[Muse 심사] 시범매장 (owner)`, 진열 4, PC 화면 200<br>소비자 200: 사업체 없음, 본인 문의 3<br>틀린 비밀번호 401 |

자동 시험(`muse-seed.test.ts`, 실제 PostgreSQL)에서 확인한 것:
- 카카오 시범매장이 이미 있는 DB 에 만들어도 서로 섞이지 않는다.
- 다시 실행해도 늘지 않는다. 다른 비밀번호, 실제 회원, 다른 심사·시험 계정 이메일로는 실행이 거절되고 아무 계정도 만들지 않는다.
- 문의 격리: 실제 회원·다른 시험 계정은 Muse 매장에 보낼 수 없고, Muse 소비자는 카카오 시범매장에 보낼 수 없다. Muse 소비자는 지정 매장 문의에 이어 쓸 수 있다.
- 경영자는 업무 화면 API 를 쓰고, PC 연결 코드를 받는다.
- 소비자는 본인 문의만 본다.
- MCP(공통 20개, `/mcp` resource JWT)에서 `workspace`·`list_listings`·`list_customer_messages`·`list_my_store_messages`·`get_pc_connection` 이 동작한다. retailtok 시험·심사용 매장은 실제 PC 를 연결·사용할 수 없고(`PC_VIRTUAL_ONLY`), 서버 설정 `REVIEW_VIRTUAL_PC`(경영자 ID:매장 ID)로 지정한 쌍만 PC 3개가 가상 처리된다(WO-RT-MUSE-VPC-01, `review-virtual-pc.ts`, 격리 검증만·운영 설정 없음).
- 서로의 매장 자료에 접근하지 못한다. 공개 찾기에 Muse 매장이 나오지 않는다. 실제 회원은 Muse 매장에 문의하지 못한다.
- OpenAI 정리 대상에 Muse 자료가 들어가지 않는다. 섞인 자료 수가 늘지 않는다.
- 정리하면 Muse 자료만 지워지고 카카오 시범매장은 남는다. 실제·다른 시험 계정 이메일을 넘겨도 탈퇴되지 않고 로그인된다.

## 3. 실제 운영(retailtok) 계정 생성: 조건과 가능 여부

실행 순서(조건이 갖춰진 뒤 병합·배포 세션): 미리 보기 `gcloud run jobs execute retailtok-muse-seed --region asia-northeast3 --wait` → 만들기 `--args <정의된 인수>,--apply` → 점검 `--check`. 정리는 `--cleanup` 인수로 미리 보기 → `--apply`. 이메일·비밀번호는 저장소 비밀값·Secret Manager 에만 두고 문서·로그에 적지 않는다.

**지금 운영에서는 만들지 않는다.** 아래 조건이 갖춰지면 만들 수 있다.

| 조건 | 상태 | 담당 |
| --- | --- | --- |
| 시드 스크립트 main 반영 | 완료(`muse-seed.ts`) | — |
| 운영 계정·자료 생성 | 완료(2026-12-26, LOCAL-05: 심사 계정 2, 사업체 2, 상품 4, notSandbox 0, 격리 total 0). 다시 만들지 않는다 | 대표자·병합·배포 세션 |
| 운영 작업 정의 `retailtok-muse-seed`(deploy-retailtok, 저장소 비밀값 `RETAILTOK_MUSE_EMAILS` 가 있을 때만 정의, 실행 안 함, 비밀번호는 Secret `muse-seed-password`) | 정의 단계 추가(2026-12-26, RT-REVIEW-1226-R3). 병합·배포 전 | 병합·배포 세션 |
| 운영 DB 에 시험·심사용 격리(마이그레이션 0034) | 운영 적용분(스크립트가 실행 전에 확인) | — |
| Muse 전용 이메일 2개(경영자·소비자). 기존 카카오·OpenAI 심사 계정과 다른 주소, 대표자가 받을 수 있는 메일함 | 미정 | 대표자 |
| 비밀번호 비밀값(`MUSE_SEED_PASSWORD`, Secret Manager) 새로 만들기 | 없음 | 대표자 승인 |
| 운영 DB 백업 뒤 Cloud Run 작업으로 `--apply` 실행, `--check`·`--isolation-check` 확인 | 미실행 | 병합·배포 세션(대표자 승인) |
| Muse 에 계정 전달(비공개 경로) | 미실행 | 대표자 |

### 남는 제약

- **공개 도구 3개는 로그인한 Muse 소비자에게 지정 Muse 매장을 찾아 준다**(`find_stores`·`get_store_homepage`·`search_public_products`, #234 `designatedStores`). Muse 가 쓰는 `/mcp` 는 모든 호출에 로그인이 필요하므로 20개를 Muse 매장 하나로 시연할 수 있다. 실제 회원·비회원 검색에는 나오지 않는다(`review-inquiry-isolation.test.ts`).
- **운영 `https://retailtok.co.kr/mcp` 는 지금 공통 17개다.** PC 도구 3개(`get_pc_connection`·`request_pc_task`·`get_pc_task`)는 20개 전환(`MCP_TOOLSET=unified`, 별도 승인) 전에는 운영에서 시험할 수 없다.
- **심사용 실제 PC 는 없다.** Muse 경영자에게는 가상 PC(5장, 합성 자료, 읽기 두 업무만)를 쓰는 안을 격리 개발 중이다(WO-RT-MUSE-VPC-01). 분기는 개발 1팀, 자료는 개발 2팀이며 운영 반영은 별도 승인이다. 실제 PC 시험은 통합 운영 검증 때 한다.
- **Muse 실제 연결**(클라이언트 등록·로그인·토큰)은 확인하지 않았다.

## 4. O4O Retail 심사 시험 자료 (`retail-review-seed`, #45 12/22 결정, 개발 2)

Muse 시드의 생성·초기화 로직을 프로필(`RETAIL_REVIEW`)로 나눠 O4O Retail 에서도 별도 합성 매장·계정으로 시험한다.

| 구분 | Muse(`MUSE_REVIEW`) | O4O Retail(`RETAIL_REVIEW`) |
| --- | --- | --- |
| 서비스·DB | retailtok(`APP_SERVICE=retailtok`) | O4O Retail(`APP_SERVICE=o4o-retail`) |
| 이름 | `[Muse 심사] 시범매장`·`시범 공급자` | `[Retail 심사] 시범매장`·`시범 공급자` |
| 계정 이름 | `Muse 심사 경영자`·`소비자` | `Retail 심사 경영자`·`소비자` |
| 내부 계정 | `muse-…@review.o4o-retail.invalid` | `rtrv-…@review.o4o-retail.invalid` |
| 홈페이지 주소 | `muse-review` | `retail-review` |
| 비밀번호 환경변수 | `MUSE_SEED_PASSWORD` | `RETAIL_REVIEW_SEED_PASSWORD` |
| 구독 | 없음(retailtok 은 구독 없음) | 매장 구독을 결제 없이 1년 활성, 자동결제 없음(`role-test-seed` 와 같음) |

- 만드는 자료와 건수는 같다: 진열 4, 보낸 발주 1·초안 1, 소식 초안 1, 소비자 본인 문의 3. 문의 격리 규칙(1장)도 같다.
- **서비스 혼동·오실행 방지**:
  - 명령줄은 `--service <서비스>` 가 `APP_SERVICE`·프로필 서비스와 모두 같아야 실행한다.
  - 시드 함수도 서버가 다른 서비스로 떠 있으면 멈춘다. retailtok 서버에서 `[Retail 심사]`, O4O Retail 서버에서 `[Muse 심사]` 는 만들지 않는다.
  - `--apply` 가 없으면 미리 보기만 한다.
  - `review-seed` 의 직접 실행 판정이 `retail-review-seed` 이름에도 맞아 두 명령이 함께 돌던 문제를 고쳤다(경로 구분자 기준, 시험으로 확인).
  - 프로필마다 이름·내부 계정·바코드(`reviewGtin` 601~ / 621~)가 달라 서로의 계정·자료를 다시 쓰거나 지우지 않는다.
- 사용법(로컬 격리 DB, `APP_SERVICE=o4o-retail`):

```bash
npx tsx src/scripts/retail-review-seed.ts --service o4o-retail --owner retail-owner@example.test --consumer retail-consumer@example.test --apply
```

```bash
npx tsx src/scripts/retail-review-seed.ts --service o4o-retail --check
```

```bash
npx tsx src/scripts/retail-review-seed.ts --service o4o-retail --cleanup --owner retail-owner@example.test --consumer retail-consumer@example.test --apply
```

- **로컬 격리 DB 실제 명령 실행**(2026-12-22, 개발 2, `APP_SERVICE=o4o-retail`): `--service` 없음·`APP_SERVICE=retailtok` 은 거절. 미리 보기 → `--apply`(계정 2·사업체 2, 진열 4, 문의 3) → 다시 `--apply`(모두 `created: false`, 0·0) → `--check`(사업체 2, 전부 sandbox). 메일 대기열 0, 결제 0, 카드 0, 구독 활성·자동결제 없음. `--isolation-check` total 0. `--cleanup --apply` 뒤 0, 다시 만들면 같은 건수. 같은 DB 에서 Muse 명령은 거절.
- **자동 시험**(`retail-review-seed.test.ts`, 구독 제한을 켠 O4O Retail 서버, 실제 PostgreSQL) [모의]:
  - 생성, 다시 실행해도 늘지 않음, 실제 회원 이메일 거절, Muse 프로필 거절, `--service` 검사.
  - 경영자 업무 API, 소비자 본인 문의 3(웹 API·MCP).
  - 문의 격리(웹 API·MCP).
  - 메일: Retail 계정에게 0통이고, 실제 매장 경영자에게는 평소대로 갔다. 결제·카드 0, 섞인 자료 늘지 않음.
  - 정리: 실제 자료 지문(사업체·문의·진열·회원 수, 실제 매장 문의 본문)이 정리 전후로 같다.
  - 같은 이메일로 다시 만들면 같은 건수로 복원된다.
- **운영 생성은 하지 않았다.** 조건은 3장과 같다(이 PR·#212 병합과 배포, 대표자가 정한 전용 이메일 2개, 새 비밀값 `RETAIL_REVIEW_SEED_PASSWORD`, 운영 DB 백업 뒤 병합·배포 세션 실행). O4O Retail 일반 연결의 MCP 는 지금 기존 도구 구성(legacy)이라 소비자 문의 도구가 없다. MCP 로 소비자 문의를 시험하려면 공통 20개 전환(`MCP_TOOLSET=unified`)이 필요하고, 이것은 별도 결정이다.

## 5. Muse 가상 PC 자료와 영문 시연 절차 (WO-RT-MUSE-VPC-01, 개발 2, 격리 개발)

- 자료: `apps/api/src/review-pc-data.ts`(`REVIEW_PC`·`REVIEW_PC_NOTICE`·`reviewPcResult`, 이름·모양은 1팀과의 약속, 내용은 2팀). 공용 Demo 자료(`demo-pc-data.ts`)와 결과 모양은 같지만 따로 둔다.
  - 폴더는 `입고` 하나, 파일은 `입고예정.csv`·`거래처단가.csv` 두 개다.
  - 품목은 Muse 시드 상품 4종(현미 누룽지 200g, 보리차 1L, 대나무 칫솔 2입, 건전지 AA 4입)이고, 단가는 Muse 시범 공급자 공급가와 같다.
  - 표시는 `virtual: true`, '심사용 가상 PC (실제 PC 아님)'이다. 결과는 기존 `aiResult`를 거쳐 연락처가 가려진다.
- 범위: `files.list`·`excel.read`만 된다. 창·웹 업무, 절차, 다른 폴더·파일은 오류 모양을 낸다. 실제 기기·작업 큐는 쓰지 않는다.
- 누구에게 쓰는지는 개발 1팀 `review-virtual-pc.ts`가 정한다. 서버 설정 `REVIEW_VIRTUAL_PC`(경영자·매장 쌍) + retailtok + 양쪽 sandbox + 활성 owner + `pc.use`·`pc:use`가 모두 맞을 때만이고, 그 밖의 retailtok sandbox 매장은 실기로 보내지 않는다(`PC_VIRTUAL_ONLY`). 자료에는 판정이 없다.
- 시험: `apps/api/test/review-pc-data.test.ts`(시드 상품 대조, 공용 Demo와 분리, 지원 범위, `aiResult`, 실제 연결 프로그램 결과 모양).

### 영문 시연 절차(Store PC 부분, 20개 전환 뒤)

| # | Ask the AI (owner account, "Store PC use" allowed on the consent screen) | Tools | Expected result |
| --- | --- | --- | --- |
| P1 | "Check my store PC." | get_pc_connection | A **virtual review PC** ("심사용 가상 PC (실제 PC 아님)", `virtual: true`) with one folder `입고` and two tasks: file list and spreadsheet read. |
| P2 | "List the files in the 입고 folder." | request_pc_task (files.list) | `입고예정.csv` and `거래처단가.csv`. Status `completed`, `virtual: true`. |
| P3 | "Read 입고예정.csv and summarize items and quantities." | request_pc_task (excel.read) | 4 items, all products of the review store: brown rice crisps 12, barley tea 24, bamboo toothbrush 10, AA batteries 12 (58 in total). The contact column is masked. |
| P4 | "Show that result again." | get_pc_task | The same result for the same request; other accounts cannot see it. |

- Limits: synthetic files only. Window, web, procedure and any other tasks are refused (`DEMO_PC_UNSUPPORTED`). No real device, file or task queue is touched.
- Without the "Store PC use" consent, the three PC tools return `SCOPE_REQUIRED` and all other tools keep working.
