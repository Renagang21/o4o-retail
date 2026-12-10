# RETAIL-DESIGN-SYSTEM-V1 — O4O Retail 디자인 기준서

- 확정: 2026-12-10 (DS-1), 보강: 2026-12-11 (DS-2 목록·업무 화면). 근거와 약국 자산 비교는 `IR-O4O-RETAIL-FULL-DESIGN-SYSTEM-ADOPTION-V1.md`.
- 적용 범위: `apps/web` 전체. 서버가 만드는 공개 화면(`apps/api/src/modules/public-pages.ts`)은 DS-3 에서 같은 토큰으로 맞춘다.
- 대표자 결정(2026-12-10)
  - 화면 꾸미는 방식은 **지금 방식**(CSS 변수 + 의미 있는 클래스 + 작은 React 부품)을 유지한다. Tailwind 등 새 프레임워크는 쓰지 않는다.
  - 주색은 공식 로고의 **청록**을 유지한다.
  - 나머지(글꼴·하단 메뉴·토스트·캡처 검토)는 개발 판단: 아래 9장.
- 이 기준은 `apps/web/scripts/check-design.mjs`(CI 의 `pnpm test`)와 `apps/web/e2e/design.spec.ts` 가 자동으로 지킨다.

---

## 1. 파일 구조

`apps/web/src/styles/` 에 나눠 두고, `index.css` 가 아래 순서로 불러온다. 순서가 곧 우선순위다.

| 파일 | 내용 |
| --- | --- |
| `tokens.css` | 모든 값(색·간격·글자·곡률·그림자·z-index·움직임). **hex 색은 이 파일에만** 쓴다 |
| `base.css` | 기본 요소: 글꼴, 제목, 링크, 입력칸, 확인 칸, 포커스 표시, 안전 영역, 움직임 줄이기 |
| `components.css` | 공용 모양: 카드·표·배지·안내(note)·버튼·탭·칩·펼침 메뉴(dd)·확인창 |
| `layout.css` | 틀: 상단 바, 업무 공간(영역 탭·항목 줄·관리 메뉴), My Home, 관리자 |
| `pages.css` | 화면별: 로그인·동의·초대·상품 자료·거래장·콘텐츠·대화·알림·준비 점검·약관 비교·댓글 |
| `public.css` | 로그인 전 공개 화면(`.pub-*`) |
| `touch.css` | 손가락 조작 기기(`pointer: coarse`)의 44px 누름 영역. 항상 마지막 |

- 미디어 쿼리는 각 파일 끝에 화면 폭 기준별로 한 번씩만 둔다.
- 새 클래스를 만들기 전에 위 파일에서 같은 모양을 찾는다. 같은 모양을 두 번 정의하지 않는다.

## 2. 토큰

### 2-1. 색

| 이름 | 값 | 쓰임 |
| --- | --- | --- |
| `--accent` | `#127566` | 주색(로고 청록). 주 버튼, 선택 탭, 링크 |
| `--accent-hover` · `--accent-strong` | `#0e5f53` · `#0d4f45` | 눌림·강조, 정보 안내 글자(`--info`) |
| `--accent-soft` · `--accent-soft-hover` | `#e3f2ee` · `#cde9e2` | 선택 배경, 칩 |
| `--accent-ink` | `#fff` | 주색 위 글자 |
| `--text` · `--text-2` · `--muted` | `#1c2421` · `#3f4b46` · `#5f6c67` | 본문 · 보조 · 흐린 글자 |
| `--line` · `--line-strong` | `#e2e6e3` · `#c9d2ce` | 카드·표 선 |
| `--field-line` | `#8c9792` | 입력칸 테두리(흰 바탕 대비 3:1 이상) |
| `--bg` · `--surface` · `--surface-2` · `--neutral-soft` | `#f6f7f5` · `#fff` · `#f1f4f2` · `#eef0ee` | 바탕 · 카드 · 옅은 면 · 중립 배지 |
| `--side` · `--side-text` · `--side-accent` | `#14302b` · `#c9d8d3` · `#8fe0cc` | 관리자 어두운 옆 메뉴 |
| `--ok` / `--ok-soft` | `#1d6b3c` | 성공 |
| `--warn` / `--warn-soft` / `--warn-line` | `#8a5100` / `#fdf1dc` / `#e8b866` | 주의 |
| `--bad` / `--bad-soft` | `#a3302a` / `#fbe6e4` | 위험·오류·삭제 버튼 |
| `--star` | `#b07900` | 즐겨찾기 별 |

- 글자 대비(측정값): `--muted`/바탕 5.1, `--warn`/옅은 주의 5.8, `--bad` 5.8, `--ok` 5.7, 주색/흰색 5.6. 본문 4.5:1 이상, 큰 글자·테두리 3:1 이상을 지킨다.
- 예외: 소셜 로그인 버튼(`.btn-kakao`·`.btn-google`)은 각 회사 브랜드 색을 그대로 쓴다. 인쇄용 양식(`src/print.ts`)은 인쇄 전용 스타일을 쓴다.

### 2-2. 간격·글자·모양

| 묶음 | 값 |
| --- | --- |
| 간격 | `--space-1` 4px · `-2` 8 · `-2h` 12(업무 화면 보조) · `-3` 16 · `-4` 24 · `-5` 32 · `-6` 48 · `-7` 64 |
| 글자 크기 | `--text-title-xl`(clamp, 공개 화면 큰 제목) · `-title-lg` 1.5rem(h1) · `-title-md` 1.25 · `-title-sm` 1.05(h2) · `--text-body-lg` 1 · `--text-body` 0.9375(15px 기본) · `-body-sm` 0.85 · `--text-xs` 0.75(최소) |
| 글꼴 | `--font-sans`: Pretendard Variable → 시스템 한글 글꼴. `--font-mono`: 코드·자료 입력칸 |
| 곡률 | `--radius-sm` 6 · `--radius-md` 8 · `--radius` 10 · `--radius-lg` 14 · `--radius-full` 999 |
| 그림자 | `--shadow`(카드) · `--shadow-pop`(펼침 메뉴) · `--shadow-dialog`(확인창) · `--backdrop` |
| 겹침 순서 | `--z-dropdown` 100 · `--z-sticky` 200(상단 바) · `--z-modal` 300 · `--z-toast` 400(예비). 그 밖에는 같은 부품 안의 1·2 만 쓴다 |
| 움직임 | `--duration-fast` 150ms · `--duration-normal` 200ms. 움직임 줄이기 설정이면 0 |
| 틀 | `--topbar-h` 56px, `--focus-ring` |

## 3. 화면 폭 기준

| 이름 | 미디어 쿼리 | 바뀌는 것 |
| --- | --- | --- |
| 태블릿 이하 | `max-width: 1023px` | My Home 메뉴가 가로 줄로, 거래장·콘텐츠 2단 → 1단, 공개 화면 여백 |
| 휴대폰·작은 태블릿 | `max-width: 767px` | 2·3단 칸 → 1단, 표 셀 여백 축소, 대조 표 → 카드 |
| 휴대폰 | `max-width: 639px` | 여백 축소(로그인 상자 포함), 버튼 줄 줄바꿈 |

- 이 세 값 말고는 쓰지 않는다(자동 점검). CSS 변수는 미디어 쿼리에 쓸 수 없어 값을 이 표로 고정한다.
- 2·3단 격자는 `minmax(0, …fr)` 로 만들어 내용이 길어도 화면 밖으로 밀리지 않게 한다.
- 시험 폭: PC 1280 · 작은 PC 1024 · 태블릿 768 · 휴대폰 390 · 작은 휴대폰 320. 어느 폭에서도 가로로 넘치지 않는다.

## 4. 기본 요소

- **글꼴**: Pretendard(SIL OFL) 를 npm `pretendard` 패키지에서 가져와 빌드에 함께 묶는다(`main.tsx`). 외부 CDN 요청 없음. 한글 부분 집합 파일이라 실제로 쓰는 글자 묶음만 내려받는다.
- **링크**: 기본 주색, 밑줄 위치 2px 띄움. 화면별 링크 규칙이 있으면 그것이 이긴다(`:where(a)`, 우선순위 0).
- **입력칸**: `--field-line` 테두리, 포커스 때 주색 테두리. 확인 칸·선택 칸은 18px(손가락 조작 기기 22px), 주색.
- **포커스 표시**: 키보드로 옮길 때(`:focus-visible`) 링크·버튼·확인 칸·탭 등에 2px 주색 외곽선. 마우스 클릭에는 나타나지 않는다.
- **안전 영역**: `viewport-fit=cover` + `body` 좌우·아래에 `env(safe-area-inset-*)`. 아이폰 노치·홈 막대에 내용이 가리지 않는다.
- **화면 읽기 전용 글**: `.sr-only`(=`.visually-hidden`).

## 5. 부품 사용 규칙

| 필요 | 쓸 것 | 쓰지 않을 것 |
| --- | --- | --- |
| 삭제·제명 등 확인 | `confirmDialog(문구, { danger, confirmLabel })` | `window.confirm` |
| 사유·메모 입력 | `promptDialog(문구, { label, required, minLength, multiline })` — 취소면 `null` | `window.prompt` |
| 한 번 알림 | `noticeDialog(문구)` | `window.alert` |
| 화면 안 안내 | `.note` + `note-info` / `note-ok` / `note-warn` / `note-error` | 새 안내 클래스 |
| 불러오기·오류·빈 목록 | `useLoad` · `useAction` · `ErrorNote` · `Empty` | 직접 만든 상태 문구 |
| 상태 표시 | `.badge`(상태형), 선택형은 `.chip` | 색 글자만 |
| 탭 | `role="tablist"` + `role="tab"` + `aria-selected` — 화살표·Home·End 이동과 선택 탭 보이게 하기는 `a11y.ts` 가 전체에 자동으로 붙인다 | 탭 모양 버튼 줄만 |
| 펼침 메뉴 | `shell/TopBar.tsx` 의 `Dropdown`(열면 첫 항목, ↑↓·Home·End, Esc·Tab 으로 닫고 단추로 복귀) | 새 펼침 메뉴 |
| 목록 표(새로 만들 때) | `DataTable`(`ui.tsx`): 열 정의 → 표. `sort` 로 머리글 정렬(`aria-sort`), `select` + `bulk` 로 고르기·일괄 작업 줄, `expand` 로 행 아래 펼침, `caption` 으로 표 이름. 휴대폰 카드 보기 자동 | 직접 `<table>` 을 새로 짜기 |
| 기존 손으로 쓴 표 | `className="table table-cards"` + `<thead>`. `tables.ts` 가 머리글 글자를 칸 이름표(`data-label`)로 붙여 휴대폰에서 카드로 보인다. 첫 칸이 카드 제목, `td.actions` 는 카드 아래 단추 줄 | 휴대폰에서 옆으로 넘겨 보는 넓은 표 |
| 입력칸 | `Field`(`ui.tsx`): `<Field label hint error required><input/></Field>`. id·`aria-describedby`·`aria-invalid` 를 붙이고 오류는 칸 바로 아래 | `<label>` 안에 `<small>` 로 도움말 |
| 목록 검색·거르기 조건 | `useListQuery('이름', 기본값)`: 조건을 주소 `?이름.키=값` 에 남긴다(새로 고침·뒤로 가기·링크 공유에 유지). 이름은 화면마다 다르게(`orders`·`sorders`·`users`) | `useState` 만으로 들고 있기 |

- 확인창은 `<dialog>` 라 포커스가 창 안에 갇히고, 닫히면 연 단추로 돌아간다.
- 토스트(잠깐 뜨는 알림)는 쓰지 않는다. 결과는 화면 안 안내(`role=status`)로 보여준다.
- 휴대폰 하단 메뉴는 쓰지 않는다. 업무 공간은 영역 탭, 상단 바에 My Home 이 있다.

## 6. 화면 구성

- **업무 공간**: 상단 바(56px) → 사업체 이름 줄 → 영역 탭 + 오른쪽 관리 메뉴 → 항목 줄 → 본문. 업무 본문 최대 1280px, 공개 화면 1120px.
- **목록 화면 순서**: 제목 + 새로 만들기·내려받기(오른쪽 위) → 검색·필터(`role="search"`, 조건은 주소에) → 안내 → (고르면) 일괄 작업 줄 → 표 → 더 보기.
- **정렬**: 화면에 다 받은 목록(최근 100명 등)에만 머리글 정렬을 둔다. 서버가 나눠 주는 목록(발주처럼 '더 보기')은 서버 순서를 그대로 쓴다(일부만 정렬하면 헷갈림).
- **휴대폰 목록**: 표는 카드(`table-cards`), 누르는 목록 줄(`.row-btn`)은 좁으면 다음 줄로 넘긴다.
- **운영 관리**: PC 는 왼쪽 메뉴(묶음 바로가기), 1023px 이하는 위쪽 줄의 '☰ 메뉴' 단추로 여는 서랍(열면 첫 메뉴로 포커스, Esc·바깥 누름으로 닫고 단추로 복귀, 메뉴를 고르면 그 묶음으로 옮기고 포커스).
- **홈 순서**: 상태 → 처리할 일 → 지표 → 바로가기.
- **위험한 작업**: `btn-danger`(`--bad`) + `confirmDialog({ danger: true })`.

## 7. 자동 점검

| 점검 | 위치 | 내용 |
| --- | --- | --- |
| 디자인 규칙 | `apps/web/scripts/check-design.mjs` (`pnpm test`) | `.ts/.tsx` 의 hex 색 금지(소셜 로그인·인쇄 예외), `alert/confirm/prompt` 금지(`ui.tsx` 예외), CSS hex 는 `tokens.css` 에만(소셜 로그인 줄 예외), 미디어 쿼리 폭은 639·767·1023 만, `z-index` 는 `var(--z-*)` 또는 1·2 |
| 화면 폭 | `e2e/design.spec.ts` | 공개 6화면 × 5폭, My Home·매장 업무 모든 영역 × 1024·768 가로 넘침 없음 |
| 키보드 | `e2e/design.spec.ts` | 영역 탭 ←→·Home·End, 포커스 외곽선, 계정 메뉴 열면 첫 항목·↓·Esc 복귀 |
| 글꼴·확인 칸 | `e2e/design.spec.ts` | Pretendard 실제 적용, 확인 칸 기준 크기 |
| 확인창 | `e2e/coop.spec.ts`(커뮤니티 신고) | 사유 2자 미만이면 버튼 잠김, 취소면 보내지 않음, 접수 안내 |
| 휴대폰 | `e2e/mobile.spec.ts`·`spaces.spec.ts` | Pixel 7 에서 가로 넘침·44px 누름 영역 |
| 목록 표·서랍 | `e2e/design.spec.ts` | 회원 표 이름 정렬(오름·내림), 검색 조건 주소 유지(새로 고침), 390px 카드 보기(머리글 숨김·이름표), 768px 서랍 열기·Esc 복귀·메뉴로 이동, PC 왼쪽 메뉴 |
| 거르기 조건 | `e2e/design.spec.ts` | 발주 목록 상태 조건이 주소에 남고 새로 고쳐도 유지 |

## 8. 새 화면을 만들 때

1. 색·간격·곡률·그림자·겹침 순서는 토큰만 쓴다. `.tsx` 에 hex 나 인라인 색을 쓰지 않는다.
2. 확인·입력·알림·목록 표·입력칸·목록 조건은 5장의 부품을 쓴다. 브라우저 기본 창은 쓰지 않는다. 표는 `DataTable` 이나 `table-cards` 로 휴대폰 카드가 되게 한다.
3. 화면 폭 기준은 3장의 세 값만 쓴다. 격자는 `minmax(0, …)`.
4. 새 화면 경로는 `e2e/design.spec.ts` 의 화면 폭 점검에 넣는다.
5. 이 기준서를 바꿀 때는 `check-design.mjs`·시험도 함께 고친다.

## 9. 개발 판단으로 정한 것 (2026-12-10)

| # | 결정 |
| --- | --- |
| DS-D3 글꼴 | Pretendard 를 npm 패키지로 받아 빌드에 묶어 자체 제공. CDN 미사용(외부 전송 없음), 글꼴 파일을 저장소에 넣지 않음 |
| DS-D4 하단 메뉴 | 도입하지 않음. 실제 사용 뒤 다시 검토 |
| DS-D5 토스트 | 도입하지 않음 |
| DS-D6 캡처 검토 | 각 단계 PR 에 PC(1280)·휴대폰(390) 화면 캡처를 붙여 대표자에게 보낸다 |

## 10. 남은 단계

- **DS-2 완료**(2026-12-11): `DataTable`·`table-cards`(36개 표)·`Field`·`useListQuery`·운영 관리 서랍. 남은 손으로 쓴 표는 화면을 고칠 때 `DataTable` 로 옮긴다.
- **DS-3**: 서버 공개 화면(매장 홈페이지·QR·TV)을 같은 토큰으로, QR 없음·종료·재시도 화면, TV·태블릿 무인 동작.
- 실제 기기 확인(아이폰 안전 영역, 매장 TV·태블릿)은 전체 개발 뒤 한꺼번에(CHECK 4-2).
