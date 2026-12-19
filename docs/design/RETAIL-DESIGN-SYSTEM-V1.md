# RETAIL-DESIGN-SYSTEM-V1 — O4O Retail 디자인 기준서

- 확정: 2026-12-10 (DS-1), 보강: 2026-12-11 (DS-2 목록·업무 화면, DS-3 서버 공개 화면, DS-4 마무리). 근거와 약국 자산 비교는 `IR-O4O-RETAIL-FULL-DESIGN-SYSTEM-ADOPTION-V1.md`.
- 적용 범위: `apps/web` 전체와 서버가 만드는 공개 화면·메일(`apps/api/src/modules/public-pages.ts`·`mail/templates.ts`, 11장).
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
| 업무 목록(모든 목록) | **표준 목록** `ListWorkspace` + `DataTable`(`ui.tsx`, 12장): 제목·상단 업무 버튼 → 검색·필터 → 고른 항목 작업 줄 → 표 → 쪽 이동, 불러오는 중·실패(다시 시도)·빈 목록·검색 결과 없음. 열 순서 (고르기) → 이름 → 보조 정보 → 상태(`Badge`) → 날짜 → 행 업무 메뉴(⋯ `menu`). 쪽은 `usePage`, 고르기는 `useListSelection`. 휴대폰 카드 보기 자동 | 직접 `<table>`·행마다 단추 줄·목록마다 다른 검색·빈 목록 문구 |
| 입력칸 | `Field`(`ui.tsx`): `<Field label hint error required><input/></Field>`. id·`aria-describedby`·`aria-invalid` 를 붙이고 오류는 칸 바로 아래 | `<label>` 안에 `<small>` 로 도움말 |
| 목록 검색·거르기 조건 | `useListQuery('이름', 기본값)`: 조건을 주소 `?이름.키=값` 에 남긴다(새로 고침·뒤로 가기·링크 공유에 유지). 이름은 화면마다 다르게(`orders`·`sorders`·`users`) | `useState` 만으로 들고 있기 |

- 확인창은 `<dialog>` 라 포커스가 창 안에 갇히고, 닫히면 연 단추로 돌아간다.
- 토스트(잠깐 뜨는 알림)는 쓰지 않는다. 결과는 화면 안 안내(`role=status`)로 보여준다.
- 휴대폰 하단 메뉴는 쓰지 않는다. 업무 공간은 영역 탭, 상단 바에 My Home 이 있다.
- **Enter 로 보내기·저장**: 한글 조합 중 Enter 는 무시한다(`a11y.ts` 의 `isImeComposing(e)`). 조합 중 처리하면 마지막 글자가 빠지거나 두 번 보내진다. 자동 점검이 같은 파일에서 거르는지 본다.
- **아이콘**: 글자 없이 아이콘만 쓰지 않는다. 아이콘은 꾸밈(`aria-hidden="true"`)이고 뜻은 옆 글자나 `aria-label` 로 준다. 그림 글자(이모지)는 메뉴 단추(☰)처럼 이미 쓰는 곳만, 새 아이콘 묶음은 들이지 않는다.

## 6. 화면 구성

- **업무 공간**: 상단 바(56px) → 사업체 이름 줄 → 영역 탭 + 오른쪽 관리 메뉴 → 항목 줄 → 본문. 업무 본문 최대 1280px, 공개 화면 1120px.
- **목록 화면 순서**: 표준 목록(12장)이 정한다. 제목 + 새로 만들기·내려받기(오른쪽 위) → 검색·필터(`role="search"`, 조건은 주소에) → (고르면) 일괄 작업 줄 → 표 → 쪽 이동.
- **정렬**: 화면에 다 받은 목록(최근 100명 등)에만 머리글 정렬을 둔다. 서버가 나눠 주는 목록(발주처럼 '더 보기')은 서버 순서를 그대로 쓴다(일부만 정렬하면 헷갈림).
- **휴대폰 목록**: 표는 카드(머리글 있으면 `table-cards`, 없으면 `table-stack`), 누르는 목록 줄(`.row-btn`)은 좁으면 다음 줄로 넘긴다.
- **운영 관리**: PC 는 왼쪽 메뉴(묶음 바로가기), 1023px 이하는 위쪽 줄의 '☰ 메뉴' 단추로 여는 서랍(열면 첫 메뉴로 포커스, Esc·바깥 누름으로 닫고 단추로 복귀, 메뉴를 고르면 그 묶음으로 옮기고 포커스).
- **홈 순서**: (이용 제한 등 상태 안내가 있으면 맨 위) → 처리할 일 → 처음 해 둘 일 → 요약 지표 → 바로가기. 상태 안내가 없을 때는 처리할 일부터 시작한다(업무 홈 `WorkspaceHome` 실제 순서와 같음, 2026-12-11 정리).
- **위험한 작업**: `btn-danger`(`--bad`) + `confirmDialog({ danger: true })`.

## 7. 자동 점검

| 점검 | 위치 | 내용 |
| --- | --- | --- |
| 디자인 규칙 | `apps/web/scripts/check-design.mjs` (`pnpm test`) | Enter 처리 파일은 `isImeComposing` 사용, `.ts/.tsx` 의 hex 색 금지(소셜 로그인·인쇄 예외), `alert/confirm/prompt` 금지(`ui.tsx` 예외), CSS hex 는 `tokens.css` 에만(소셜 로그인 줄 예외), 미디어 쿼리 폭은 639·767·1023 만, `z-index` 는 `var(--z-*)` 또는 1·2, 모든 `.table` 에 `table-cards`·`table-stack`(옆으로 넘기는 편집 표 `match-table`·`ledger-rows` 만 예외) |
| 색 대비 | `check-design.mjs` | `tokens.css` 값으로 글자·배경 35쌍의 대비 계산: 본문 글자 4.5:1, 입력칸 테두리·별 3:1 이상(WCAG AA) |
| 서버 공개 화면 | `apps/api/test/design-tokens.test.ts`, `e2e/design.spec.ts` | API 토큰 값 = 웹 `tokens.css`, 공개 페이지·메일 서식에 hex 없음, TV 다시 읽기 간격(30→300초), 오류 화면 다시 시도. 매장 홈페이지·끈 QR·없는 QR·끈 TV × 1280·390·320 폭과 상태 안내 |
| 입력칸 이름 | `e2e/design.spec.ts` | 매장 업무 모든 세부 화면·관리 메뉴·운영 관리에서 보이는 입력칸이 모두 이름(label·aria-label 등)을 가진다 |
| 200% 확대 | `e2e/design.spec.ts` | 640px 폭(PC 1280 을 200% 로 키운 것)에서 공개·My Home·매장 업무 모든 영역 가로 넘침 없음 |
| 화면 폭 | `e2e/design.spec.ts` | 공개 6화면 × 5폭, My Home·매장 업무 모든 영역 × 1024·768 가로 넘침 없음 |
| 키보드 | `e2e/design.spec.ts` | 영역 탭 ←→·Home·End, 포커스 외곽선, 계정 메뉴 열면 첫 항목·↓·Esc 복귀 |
| 글꼴·확인 칸 | `e2e/design.spec.ts` | Pretendard 실제 적용, 확인 칸 기준 크기 |
| 확인창 | `e2e/coop.spec.ts`(커뮤니티 신고) | 사유 2자 미만이면 버튼 잠김, 취소면 보내지 않음, 접수 안내 |
| 휴대폰 | `e2e/mobile.spec.ts`·`spaces.spec.ts` | Pixel 7 에서 가로 넘침·44px 누름 영역 |
| 목록 표·서랍 | `e2e/design.spec.ts` | 회원 표 이름 정렬(오름·내림), 검색 조건 주소 유지(새로 고침), 390px 카드 보기(머리글 숨김·이름표), 768px 서랍 열기·Esc 복귀·메뉴로 이동, PC 왼쪽 메뉴 |
| 거르기 조건 | `e2e/design.spec.ts` | 발주 목록 상태 조건이 주소에 남고 새로 고쳐도 유지 |

## 8. 새 화면을 만들 때

1. 색·간격·곡률·그림자·겹침 순서는 토큰만 쓴다. `.tsx` 에 hex 나 인라인 색을 쓰지 않는다.
2. 확인·입력·알림·입력칸·목록 조건은 5장의 부품을 쓴다. 브라우저 기본 창은 쓰지 않는다. 업무 목록은 모두 12장 표준 목록으로 만든다.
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

## 10. 진행 상태

- **DS-1 완료**(2026-12-10): 토큰·CSS 분리·글꼴·포커스·안전 영역·대화상자·키보드·자동 점검.
- **DS-2 완료**(2026-12-11): `DataTable`·`table-cards`(36개 표)·`Field`·`useListQuery`·운영 관리 서랍.
- **DS-3 완료**(2026-12-11): 서버 공개 화면·메일을 같은 토큰으로(11장), 상태 화면, TV 다시 읽기 간격.
- **DS-4 완료**(2026-12-11): 머리글 없는 표 34개 `table-stack`, 표 휴대폰 보기·색 대비를 자동 점검에 넣음, 입력칸 이름·200% 확대 시험. 웹 화면의 모든 표가 휴대폰 카드로 보인다(편집 표 2개 제외).
- 디자인 시스템 도입은 여기서 마친다. 이후 화면은 8장 규칙과 자동 점검으로 유지한다.
- **표준 목록 전체 적용**(2026-12-14, WO-O4O-RETAIL-STANDARD-LIST-FULL-ADOPTION-V1): 모든 업무 목록을 12장 표준 목록으로 옮겼다. 손으로 쓴 업무 표와 그 보조 코드(`tables.ts`)는 없앴다. 점진 전환 규칙은 끝났다.
- 실제 기기 확인(아이폰 안전 영역, 매장 TV·태블릿, 실제 메일 앱)은 전체 개발 뒤 한꺼번에(CHECK 4-2).

## 11. 서버 공개 화면·메일 (DS-3)

- **대상**: 매장 홈페이지(`/pub/h/…`), QR 안내(`/pub/q/…`), TV·태블릿 화면(`/pub/s/…`), 조합·콘텐츠 공개 페이지, 메일 서식. 서버가 HTML 을 만들고 보안 정책상 스크립트·외부 글꼴을 쓰지 않는다(`default-src 'none'`).
- **토큰**: `apps/api/src/design/tokens.ts` 가 웹 `tokens.css` 와 같은 색·곡률·글꼴 값을 갖고 `:root` CSS 변수로 페이지 앞에 넣는다. 시험이 두 값이 같은지 확인하므로 `tokens.css` 색을 바꾸면 이 파일도 함께 바꾼다. 메일은 CSS 변수를 못 쓰는 앱이 있어 같은 값을 인라인으로 넣는다.
- **글꼴**: Pretendard 를 우선 이름으로 두고 기기 글꼴로 내려간다(공개 화면은 글꼴 파일을 받지 않는다).
- **상태 화면**: 끝남(410 "안내가 끝났습니다", 끈 QR·끈 TV 포함), 쉼(403 "잠시 쉬고 있습니다", 매장 구독이 멈춘 동안), 없음(404 "페이지를 찾을 수 없습니다"), 일시 오류(503·429) 모두 같은 가운데 정렬 모양(`.state`). 휴대폰 오류 화면에는 '다시 시도' 단추.
- **TV·태블릿 무인 동작**: 화면은 정해진 간격으로 다시 읽는다. 일시 오류면 30→60→120→240→300초로 간격을 늘려 다시 읽고(`?retry=n`, `Retry-After`), 상담 호출 실패는 화면 주소로 돌아간다. 끈 TV·구독이 멈춘 TV 는 5분마다 다시 확인해 다시 켜면 사람 손 없이 돌아온다. TV 화면은 마우스 포인터를 숨긴다(호출 단추 위에서는 보임). 스크립트를 쓰지 않으므로 '오류 때 직전 내용 유지'는 하지 않고 상태 화면을 보였다가 저절로 돌아온다.
- **매장 홈페이지 서식 색**: 매장이 고르는 홈페이지 서식(`content/site-templates.ts`)의 색은 매장 디자인 내용이라 토큰 규칙 밖이다.

## 12. 표준 목록 (O4O 표준 리스트, 2026-12-14)

O4O 약국 표준 목록 계약(O4O-STANDARD-LIST-WORKSPACE-CONTRACT-V1, 표 구조 O4O-OPERATOR-TABLE-CANONICAL-V1)을 Retail 부품으로 옮긴 것이다. 약국 코드는 가져오지 않았다. 부품은 `parts/ListWorkspace.tsx`·`parts/DataTable.tsx` 둘뿐이다.

```text
제목                         [상단 업무 버튼]      ← title · actions (하나가 원칙)
검색·필터                                          ← filters (role=search, useListQuery 로 주소에)
N개 고름 [선택 항목 작업] [고르기 풀기]                  ← selection (고른 것이 있을 때만)
표: (고르기) 이름 · 보조 정보 · 상태 · 날짜 · ⋯     ← DataTable (select · menu)
200건 중 1–20  [이전] 1 2 3 … [다음]               ← pagination (쪽이 둘 이상일 때만)
```

| 규칙 | 내용 |
| --- | --- |
| 상태 | 처음 불러오는 중(`listState(useLoad)`), 불러오기 실패는 오류 + 다시 시도(빈 목록으로 보이지 않음), 빈 목록은 `emptyMessage`(+ 가운데 첫 등록 단추 `emptyAction`), 검색 결과 없음은 `noResultsMessage`(`filterActive`) |
| 행 업무 | 마지막 열 ⋯ 메뉴(`menu` → `RowMenu`, 상단 메뉴와 같은 펼침 메뉴·키보드). 가장 자주 하는 일 하나만 `inline` 으로 밖에. 위험한 일은 `danger` + `confirm` 문구(확인창). 권한·상태로 못 하는 일은 `hidden`(눌러도 안 되는 단추를 두지 않음) |
| 고르기 | 회원·조회 목록도 현재 쪽 전체 선택과 상단 작업을 제공한다. 기본은 한 건 선택 후 글 열기 등 실제 작업(`selectedAction` 또는 행 메뉴), 여러 건은 선택한 항목만 모아 본다. 일괄 처리는 기존 `select` + `selection`으로만 제공한다. 사업체·탭·검색·페이지 변경 시 수동 선택은 비운다. 송장 파일 일치와 실패 재시도는 별도 범위로 관리한다. 고를 수 없는 행은 `select.disabled` |
| 상세·서랍 | 행을 열어 보는 상세 카드·서랍은 `ListWorkspace` 밖에 둔다(목록이 비어도 열린 상세가 사라지지 않게). 양식 안에 넣은 고르기 목록은 카드 테두리 없이 보인다 |
| 쪽 이동 | 20건씩. 화면에 받은 목록은 `usePage(rows, 조건)`(조건이 바뀌면 1쪽), 서버가 나눠 주는 목록은 `Pagination` 에 쪽·전체 건수를 넘긴다 |
| 정렬 | 화면에 다 받은 목록에만 머리글 정렬(`sort`) |
| 만들지 않는 것 | 실제 업무가 없는 고르기 칸·상태 바꾸기 단추·삭제 단추를 형식으로 넣지 않는다 |
| 목록이 아닌 것 | 상품 진열·콘텐츠 갤러리·카드형 둘러보기·게시글 읽기·홈 요약·알림 흐름, 칸을 직접 고치는 작업 표(`match-table`·`ledger-rows`), 항목→값 상세(`dl.kv`). 입력칸이 있는 작은 표·미리보기 표도 `DataTable`(메뉴 없이)로 그린다 |
| 자동 점검 | `check-design.mjs`: `<table>` 은 `parts/DataTable.tsx` 와 작업 표(`match-table`·`ledger-rows`)에서만(인쇄용 `print.ts` 제외). `filters` 가 있는 목록 화면은 `useListQuery` 를 써야 한다(찾아서 고르는 도구·안내만 둔 곳은 예외 파일) |

## 13. 사업 명칭: 상품 런칭 (대표자 지시 2026-12-16)

사용자에게 보이는 글(화면·메뉴·버튼·상태·안내·알림·메일·오류·공개 페이지·약관·CSV 파일 이름·업무 지식 MD·운영 문서)에는 '펀딩'을 쓰지 않는다.
공급업체가 상품 런칭을 주도하고 매장이 자율적으로 참여하는 구조임을 드러낸다. 사업 절차·참여 조건·권한·결제 구조는 바뀌지 않았다.

| 쓰는 곳 | 명칭 |
| --- | --- |
| 공식 사업 명칭(약관·소개·사업 문서의 첫 언급) | 매장 참여형 상품 런칭 |
| 서비스 명칭(공간 이름·관리자 메뉴·카드·알림) | 상품 런칭 |
| 공급업체 메뉴·화면 제목 | 상품 런칭 등록 |
| 매장 메뉴·화면 제목 | 상품 런칭 참여 |
| CSV 파일 | 상품런칭.csv(공급업체), 상품런칭참여.csv(매장) |

내부 식별자는 명칭 변경만을 위해 바꾸지 않는다. 새 명칭과의 관계:

| 내부 식별자 | 뜻 |
| --- | --- |
| DB 표 `fundings`·`funding_participants`·`funding_accounts`·`funding_entries`·`funding_notices` | 상품 런칭·참여·입금 계좌·입금 기록·공지·공지 확인 |
| 권한 `fundings.read`·`fundings.join`·`fundings.manage` 등, 관리자 업무 `cooperation.fundings`·`cooperation.funding_accounts` | 상품 런칭 보기·참여·운영, 검토·입금 계좌 검토 |
| (바꿈) 업무 항목 id `launches`(매장)·`supplier-launches`(공급업체). 옛 `fundings`·`supplier-fundings` 주소는 `legacyWorkItemIds` 로 그대로 열린다. 공간 키 `funding` 은 유지 | 상품 런칭 참여·상품 런칭 등록·상품 런칭 공간 |
| API `/api/org/fundings`·`/api/admin/fundings`·`/api/admin/funding-accounts` 등, 알림 종류 `funding.*`, 오류 코드 `FUNDING_*` | 상품 런칭 관련 API·알림·오류 |
| (바꿈) 내장 AI 업무 지식 `ai/guides/launch.md`, topic `launch`(예전 `funding.md`·`funding`) | 상품 런칭·크리에이터 캠페인 업무 안내 |
| (바꿈) 공간 주소 `launch.o4o-retail.co.kr`(공간 키는 `funding` 그대로, `spaceHostLabel`) | 상품 런칭 공간. 옛 `funding.` 은 같은 경로로 `launch.` 에 301 |

`apps/web/scripts/check-design.mjs` 가 웹 화면 글에 '펀딩'이 다시 들어오는지 검사한다(서버 글은 `apps/api/test/launch-name.test.ts`).
