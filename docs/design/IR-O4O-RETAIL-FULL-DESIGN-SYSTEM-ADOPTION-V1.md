# IR-O4O-RETAIL-FULL-DESIGN-SYSTEM-ADOPTION-V1 — 약국 O4O 디자인 자산 전체 조사·Retail 도입 계획

- 작성: 2026-12-10, 개발 세션
- 대체: IR-O4O-RETAIL-RESPONSIVE-DESIGN-SYSTEM-ADOPTION-V1(반응형 한정 조사)
- 상태: **조사·계획 완료, DS-1~DS-4 구현 완료(디자인 시스템 도입 마침).** 대표자 결정은 9장 끝, 확정 기준서는 `RETAIL-DESIGN-SYSTEM-V1.md`.
- 조사 대상
  - 약국 O4O `o4o-platform` (origin/main `709b07fc`, 읽기 전용)
  - Retail `apps/web` 전체와 서버가 만드는 공개 화면(`apps/api/src/modules/public-pages.ts`)
- 이 문서의 줄 번호는 위 커밋 기준이다.

---

## 0. 요약

1. **약국의 디자인 수준은 "문서는 앞서 있고, 코드는 서비스마다 다르다".**
   - 기준서는 잘 갖춰져 있다. 디자인 기준선, 반응형 사이드바 표준, 표·양식 기준선, 접근성 점검 기록이 있다.
   - 코드는 서비스마다 Tailwind 설정과 색이 다르다. 토큰 정의도 네 군데로 나뉘어 있다.
   - 디자인 규칙을 자동으로 막는 도구는 없다. 린트도 CI 점검도 없고, 수동 Playwright 점검만 있다.
2. **Retail 은 "작지만 일관된" 상태다.** 많이 다듬어야 할 것은 아니다.
   - 전역 CSS 하나(571줄)와 클래스 어휘로 화면을 만든다.
   - 화면 코드의 인라인 스타일은 3곳, 하드코딩 색은 0곳이다(소셜 로그인 로고 제외).
   - 데이터 상태 처리 부품(`useLoad`·`useAction`·`ErrorNote`)을 약 130곳에서 쓴다.
   - 대신 다음 네 가지가 부족하다.
     - **토큰 체계**: 간격·글자 크기·z-index·화면 폭 기준이 없다.
     - **공통 부품**: 표·입력·탭·알림 부품이 없다.
     - **접근성 세부**: 포커스 표시, 키보드로 탭 이동하기.
     - **서버 공개 화면**: 매장 홈페이지·QR·TV 화면이 앱과 다른 색(파랑)을 쓴다.
3. **권장 방향**
   - 약국의 **기준(값·규칙·점검 방법)과 검증된 부품의 동작**을 가져온다.
   - 약국의 **코드 묶음(Tailwind·패키지)은 가져오지 않는다.** 두 저장소는 독립으로 유지한다.
   - Retail 은 지금 방식(CSS 변수 + 의미 있는 클래스 + 작은 React 부품)을 유지하고, 그 위에 다음을 더한다.
     - 약국의 토큰 값 체계(8px 간격, 글자 크기 단계, 곡률, 그림자, z-index, 화면 폭 기준)
     - 부품 동작(확인창 포커스 가두기, 표 정렬·선택, 상태 화면, 모바일 카드 목록)
4. **새 프레임워크(Tailwind 등)는 도입하지 않는 것을 권장한다.** 이유는 3장에 있다.
5. 단계별 구현 계획은 8장에, 대표자 결정 필요사항 6건은 9장에 있다.

---

## 1. 약국 O4O 디자인 기준서·코드 전체 목록 (산출물 1)

### 1-1. 기준서·규칙 문서

| 문서 | 상태 | 핵심 규칙 | 일반/약국 전용 |
| --- | --- | --- | --- |
| `docs/design/O4O-DESIGN-SYSTEM-BASELINE.md` | 기준(2026-05), 일부 낡음 | 3층 구조(Theme CSS 변수 → Template 토큰 → Components). 간격 8px 단계 `--space-1..7` = 4/8/16/24/32/48/64. 글자 title-xl 1.875rem … body-sm 0.75rem. 금지: `bg-blue-600` 같은 색 직접 지정, 인라인 색, 서비스별 분기로 스타일 바꾸기 | 일반 |
| `docs/design/O4O-DESIGN-REFINEMENT-SUMMARY.md` | 확정(2026-05) | 반응형 목록 규칙: md 이상은 표, 아래는 카드 목록(카드는 3줄: 제목 / 보조 정보 / 숫자·버튼). 자료·필터·페이지는 두 보기가 공유 | 일반 |
| `docs/design/O4O-TEMPLATE-PRESETS.md` | 기준(2026-10) | 서비스별 느낌 묶음(`kpa` 단정형, `referenceA` 실험형). 코드가 기준 | 묶음 내용은 약국 전용, 구조는 일반 |
| `docs/rules/DESIGN-CORE-GOVERNANCE.md` | 기준 | 새 화면은 공통 디자인 코어 사용. 앱별 디자인 시스템·부품 복제·인라인 우회 금지. 바꿀 때는 작업지시(WO)로. AI 입력창 표준(높이 56px, 16px 글자, 둥근 12px, 최대 768px, Enter 보내기·Shift+Enter 줄바꿈·한글 조합 중 전송 안 함) | 일반 |
| `docs/rules/CARD-DESIGN-GOVERNANCE.md` | 기준 | 대시보드 카드는 읽기 전용. 링크 1~2개만, 카드 안 스크롤·탭 금지, 카드 하나에 메시지 하나 | 일반 |
| `docs/architecture/ui/O4O-HOME-LAYOUT-SYSTEM-V1.md` | 기준 | 본문 폭 최대 1280px, 좌우 여백 16/24/32px. 섹션 간격 48px, 첫 영역 64px | 일반 |
| `docs/baseline/O4O-RESPONSIVE-SIDEBAR-NAVIGATION-STANDARD-V1.md` | 표준 | 사이드바는 1024px 이상에서 고정, 아래에서는 햄버거 + 서랍. 서랍은 배경·링크를 누르면 닫히고, Esc 로도 닫힘. 메뉴 높이 42~44px, 활성 표시는 연한 주색 배경 + 굵게. 가로 스크롤 0 | 일반 |
| `docs/architecture/ui/GLOBAL-HEADER-STANDARD-V1.md` | 기준 | 상단 바 높이 64px. 실제 높이를 `--o4o-global-header-height` 로 넘겨 사이드바·서랍 위치를 맞춤 | 일반 |
| `docs/baseline/O4O-GLOBAL-ICON-SYSTEM-STANDARD-V1.md` | 지향 | 선 아이콘 한 종류(lucide). 크기: 메뉴 18~20px, 카드 22~24px. **터치 영역 최소 44px**. 같은 기능에 다른 아이콘 금지 | 일반 |
| `docs/baseline/O4O-TABLE-STANDARD-BASELINE-V1.md` | 동결(지향) | 열 순서 고정(선택 → 주 항목 → 보조 → 상태 배지 → 날짜 → 작업). 상태는 글자만 쓰지 않고 배지로. 페이지 이동은 표 아래 | 일반(운영자 화면) |
| `docs/baseline/O4O-FORM-STANDARD-BASELINE-V1.md` | 동결(지향) | 상세·수정은 오른쪽 서랍(480~640px). 모달·표 안 수정 금지. 오류는 토스트, `alert` 금지 | 일반(운영자 화면) |
| `docs/baseline/UX-CORE-FREEZE-V1.md` | 동결 | 운영자 대시보드 5블록(KPI 4개 이상·처리할 일·활동·바로가기 6~8) | 일반 |
| `ui-guidelines/` (3종) | 참고용 | 화면 성격별 밀도. 관리(촘촘, 둥근 12px 이하, 그라데이션 금지), 전문 서비스(카드 중심), 소비자(14px 미만 글자 금지, 회색 위주 금지) | 일반 |
| `docs/checks/CHECK-O4O-FRONTEND-DESIGN-ACCESSIBILITY-V1.md` | 완료 기록 | 1440/390/320px 점검. 라벨 클릭 시 포커스 이동, 포커스 표시, 터치 44px(`any-pointer: coarse`), 가로 넘침 0, 페이지 오류 0 | 일반 |
| `docs/checks/CHECK-O4O-CROSS-SERVICE-UI-UX-STANDARDIZATION-V1.md` | 완료 기록 | 1280/390 점검, 움직임 줄이기 설정 존중, 자동 넘김 배너 정지 버튼, Esc 뒤 포커스 되돌리기 | 일반 |
| `docs/work-orders/TODO-O4O-UI-UX-DECISIONS-V1.md` | 결정 기록 | 768px 미만에서 장바구니는 카드 목록. 모달은 `aria-modal`·Esc·배경 비활성·Tab 가두기 | 일반 |
| `docs/design/DESIGN-O4O-KPA-TABLET-OPERATOR-UX-DIRECTION-V1.md` | 기록 | 실제 상품 사진만 쓰고 빈 자리 블록·깨진 화면을 두지 않음 | 약국 태블릿 |

**자동 강제 수단**
- 린트(`eslint.config.js`)에는 디자인 규칙이 없다(jsx-a11y 도 없음).
- `scripts/quality/ui-shell-smoke.mjs` 와 `remaining-ui-smoke.mjs` 가 1280/390 가로 넘침과 Esc 포커스를 점검하지만 **CI 에서 돌지 않는다.**
- 결국 기준서는 사람의 검토로만 지켜진다. Retail 은 이 점을 개선해서 들여와야 한다(7장).

### 1-2. 디자인 코드 패키지

| 패키지 | 규모 | 내용 | 실제 사용 | 판단 |
| --- | --- | --- | --- | --- |
| `packages/ui` | 125파일·2만 줄 | 표 묶음(BaseTable 정렬·선택·열 숨김, ActionBar 일괄 작업, RowActionMenu, BaseDetailDrawer, BulkResultModal, ConfirmActionDialog), 상태 화면(LoadError·AccessDenied·NotFound), GlobalHeader, ResponsiveTabBar, MobileSafeArea | 표 묶음·확인창은 많이 씀(ActionBar 133곳, ConfirmActionDialog 39곳). 기본 부품(Button·Input·Tabs 등)과 `theme/tokens.ts` 는 거의 쓰지 않음, AG* 부품은 0곳 | 동작만 참고·이식 |
| `packages/store-ui-core` | 167파일·3만 줄 | 매장 대시보드 틀(StoreHomeShell: 상태 → 처리할 일 → KPI → AI 요약 순서), 지표 카드, 사이드바 서랍, `tailwind-theme.mjs`(토큰 → Tailwind 이름), `STORE_ACCENT_CLASSES`(강조색 바꾸기) | web-store 74곳 | 화면 구성 참고 |
| `packages/operator-ux-core` | 43파일 | DataTable, Pagination, SearchBar, `useStandardListQuery`(페이지·검색·정렬을 주소에 저장), 운영자 대시보드 블록 | 많이 씀 | `useStandardListQuery` 개념 이식 |
| `packages/error-handling` | 8파일 | 토스트(react-hot-toast), 오류 경계, `parseApiError`, 오류 코드별 한글 문구 | 48곳 | 개념 참고(Retail 은 `ApiFailure`·`nextAction` 이 더 발전됨) |
| `packages/store-products-ui` | 9파일 | `useDialogA11y`(모달 접근성: 포커스 이동·복귀, Esc 는 맨 위 모달만, Tab 가두기) | web-store | **동작 이식** |
| `packages/account-ui` | 57파일 | My Page 틀, 알림 종·시트, 모바일 하단 메뉴(`MobileBottomNav`, 안전 영역 포함) | web-neture·pharmacy-business | 하단 메뉴는 9장 결정 |
| `packages/auth-react` | 64파일 | 로그인 화면, 서비스 전환, 계정 메뉴(경로가 바뀌면·Esc·바깥 클릭 시 닫히고 포커스 복귀), 하단 정보, `public-brand/tokens.css`(공개 화면 토큰: 본문 1120px, 여백 24/16px, 제목 `clamp(32px,5.2vw,52px)`) | 전 서비스 | 공개 화면 토큰 참고 |
| `packages/shared-space-ui` | 150파일 | 공개 홈 틀(Hero·공지·최근 활동·앱 진입·안내 블록), 포럼, 약관 보기, SEO 도우미, 느낌 묶음(`templates.ts`) | 많이 씀, 약국 결합 큼(107/151 파일) | 블록 구성만 참고 |
| `packages/tablet-kiosk-core` | — | 태블릿 키오스크(둘러보기·상세·완료·대기 화면, 2분 무조작 초기화, `clamp(vw)` 글자, 재시도 간격 `min(60s, 5s·2^n)`) | web-store | 동작 참고 |
| `store-ui-core/signage/SignagePlaybackView` | — | TV 재생: 전체화면 선택 화면, 3초 뒤 조작부 숨김, 15초마다 재생목록 갱신, 일시 오류 때 직전 목록 유지, 대기 중일 때만 새 배포로 새로고침 | web-store | 동작 이식 |
| `packages/appearance-system` | 5파일 | 워드프레스 시절 CSS 생성기 | 관리자 1곳 | 제외(과거 코드) |
| `packages/admin-ux-core` | 9파일 | 관리자 대시보드 블록 | 실사용 0 | 제외 |
| `packages/operator-core-ui` | 274파일 | 운영자 업무 기능 전체 | 많이 씀, API 결합 | 제외(업무 기능) |
| `packages/o4o-ai-components` | 6파일 | AI 패널 | 약국 API 결합 | 제외 |
| `content-editor`(TipTap) | — | 서식 있는 글 편집기 | 많이 씀 | 향후 검토 |

**토큰 정의가 네 군데로 나뉘어 있다.** 이 점은 들여오지 않는다.
1. `services/web-store/src/index.css:17-172`(실제 기준)
2. `packages/ui/src/theme/tokens.ts`(쓰이지 않음)
3. `packages/appearance-system`
4. 관리자 화면의 shadcn HSL 변수

웹 매장 `index.css` 의 211줄 이후에는 토큰과 다른 손으로 압축한 CSS 가 따로 있다(`#302b73` 등).

### 1-3. 레이아웃·이동 (코드)

| 항목 | 약국 구현 | 비고 |
| --- | --- | --- |
| 상단 바 | `packages/ui/src/layout/GlobalHeader.tsx`. 네 칸(브랜드·주 메뉴·도구·계정), 64px. 실제 높이를 CSS 변수로 기록. md 미만에서는 햄버거 | 웹 매장은 따로 만든 헤더 사용(통일 안 됨) |
| 업무영역 선택 | `web-store/.../StoreWorkspaceShell.tsx`. 영역 탭을 `grid-cols-3 sm:grid-cols-5` **줄바꿈 격자**로(가로 스크롤 대신 글자 잘림 방지), 각 44px. 둘째 줄은 "{영역} 전체" + "다른 업무 열기" | Retail 영역 탭과 가장 가까움 |
| 모바일 하단 메뉴 | `account-ui/mobile-nav`. `md` 미만, `env(safe-area-inset-bottom)` 반영, 본문 가림 방지 간격 부품 | 웹 매장에는 없음 |
| 탭 | `ResponsiveTabBar`. 가로 스크롤, 선택 탭을 가운데로 자동 이동 | 거의 안 씀 |
| 위치 표시 | 탭의 `aria-current="page"` + "{영역} 전체" 돌아가기 링크. 경로 표시(breadcrumb)는 거의 안 씀 | |
| 화면 폭 기준 | Tailwind 기본(640/768/1024)과 손 CSS(720/760/782 등)가 섞임 | 통일 안 됨 |
| `viewport-fit=cover` | pharmacy-business 한 곳만. 나머지는 안전 영역 코드가 iOS 에서 0 으로 동작 | 들여올 때 고칠 점 |

### 1-4. 화면 시험

- 웹 매장 e2e(1440×900·390×844 터치): 가로 넘침 없음 검사(`scrollWidth - innerWidth <= 1`). API 는 가짜 응답을 쓴다.
- My Home e2e(1440/375/320): 넘침 검사와 전체 화면 캡처를 한다. 캡처는 기준 이미지와 비교하지 않는다.
- 화면 회귀 비교(`toHaveScreenshot`)는 없다.

---

## 2. 실제 운영에서 쓰는 약국 디자인 자산 (산출물 2)

| 쓰임 | 자산 |
| --- | --- |
| **많이 씀(검증됨)** | ActionBar, ConfirmActionDialog, BulkResultModal, RowActionMenu, BaseTable(+operator DataTable), BaseDetailDrawer, Pagination·SearchBar·`useStandardListQuery`, LoadError·AccessDenied·NotFound, 토스트, `useDialogA11y`, StoreHome* 대시보드 부품, GlobalHeader, 서비스 전환·계정 메뉴·하단 정보, 공개 토큰 `tokens.css`, TV 재생·태블릿 키오스크, 웹 매장 CSS 변수 |
| **있지만 거의 안 씀** | `packages/ui` 기본 부품(Button·Input·Select·Tabs·Dialog 등은 shadcn 클래스에 의존하지만 서비스에는 정의가 없어 사실상 스타일 없음), ResponsiveGrid, ResponsiveTabBar, MobileSafeArea, AGBreadcrumb, SelectionTable, InlineEditCells, `useVirtualScroll`, `theme/tokens.ts` |
| **쓰지 않음(과거·실험)** | AG* 부품, appearance-system, admin-ux-core, hub-core, operator-core, `poc/`, corner-display, store-blocks, K-Cosmetics 묶음(2026-10 폐지) |

---

## 3. 약국 ↔ Retail 디자인 시스템 비교 (산출물 3)

| 영역 | 약국 | Retail 현재 | 판단 |
| --- | --- | --- | --- |
| 스타일 방식 | Tailwind 3 유틸리티 클래스 + CSS 변수, 서비스마다 설정 | 전역 CSS 1개 + 의미 있는 클래스(`.card`·`.btn-primary`) + CSS 변수 | **Retail 방식 유지** |
| 주색 | 파랑 `#2563EB`(서비스마다 초록·하늘색 등) | 청록 `--accent #127566`(공식 로고와 맞춤) | **Retail 유지**(브랜드) |
| 중립색 | slate 10단계(`#0F172A`…`#F8FAFC`) + 글자·배경·선 의미 변수 | `--text`·`--muted`·`--line`·`--bg`·`--surface` 5개 | 약국 체계로 **단계 보강** |
| 상태색 | success `#059669`·warning `#D97706`·error `#DC2626`·info | `--ok`·`--warn`·`--bad` + 연한 배경. CSS 곳곳에 다른 주황 3종·빨강 1종 | Retail 값 유지, **흩어진 색 정리** |
| 간격 | 8px 단계 `--space-1..7` | 숫자 직접(4/6/8/10/12/14/16/20) | **도입** |
| 글자 | 7단계 크기·굵기 4단계·줄 간격 3단계, Pretendard 를 CDN 으로 불러옴 | h1~h3 와 기본 15px. Pretendard 를 지정했지만 **불러오지 않아** 시스템 글꼴로 보임 | **도입**(글꼴은 9장 결정) |
| 곡률·그림자 | 곡률 4/8/12/16/9999, 그림자 sm/md/lg | `--radius 10px` 하나, 그 밖은 숫자 직접. 그림자 1종 + 드롭다운 직접값 | **도입** |
| z-index | dropdown 100·sticky 200·modal 300·toast 400 | 없음(숫자 직접) | **도입** |
| 화면 폭 기준 | Tailwind 640/768/1024(+손 CSS 혼재) | 600/640/720/760/860/900/1000 이 흩어짐 | **3단계로 통일**(5장) |
| 상단 바 | 64px, 높이 변수, 서비스 전환·My Home·계정 | 56px, 서비스 전환·My Home·계정, 720px 미만에서 축약 | Retail 유지 + 높이 변수 |
| 업무 이동 | 영역 탭 줄바꿈 격자 + "다른 업무 열기" | 영역 탭(가로 스크롤) + 항목 줄 + 관리 메뉴, 메뉴를 데이터로 정의 | Retail 유지, **줄바꿈 격자 검토** |
| 사이드바 | 1024px 기준 고정/서랍 | 업무 공간은 사이드바 없음(영역 탭). 관리자만 옛 사이드바 | 관리자에 **서랍 기준 도입** |
| 표 | BaseTable(정렬·선택·열 숨김·저장), 모바일은 가로 스크롤 + 안내 문구 | `<table class="table">`, 760px 미만 가로 스크롤, 대조 표 하나만 카드형 | **수정 도입**(정렬·선택·모바일 카드) |
| 목록 검색·페이지 | SearchBar·Pagination·주소 동기화 | 화면마다 입력창, "더 보기"만 | **수정 도입** |
| 양식 | 손 검증, `aria-invalid` 거의 없음. 지향 기준은 서랍 양식 | 네이티브 검증(`required` 등), 오류는 서버 메시지 하나, `aria-invalid` 0 | **둘 다 약함 → Retail 자체 기준** |
| 확인창 | ConfirmActionDialog(포커스 가두기, 사유 입력) | `confirmDialog()`(네이티브 `<dialog>`, Esc, 위험 표시) 33곳. 단 `window.prompt` 4곳·`window.alert` 2곳이 남아 있음 | Retail 유지 + **사유 입력·prompt 대체** |
| 알림(토스트) | react-hot-toast | 없음. 화면 안 안내문(`role=status`) | **화면 안 안내 유지**, 토스트는 9장 결정 |
| 상태 화면 | LoadError·AccessDenied·NotFound·EmptyState | `ErrorNote`(다시 시도·다음 할 일)·`Empty`·`Blocked`·`OrgNotMine` | **Retail 이 더 발전.** 권한 없음 화면만 공통화 |
| 접근성 | 모달 a11y 훅, 표 `aria-sort`, 점검 기록 | aria 라벨 174, 탭·메뉴 role. **포커스 표시는 입력칸만**, 탭 화살표 키 없음 | **도입**(포커스·키보드) |
| 터치 | `min-h-11`(44px) 관례 | 거친 포인터에서 44px·입력 16px(확대 방지) | 같음, 유지 |
| 공개 화면 | 공개 토큰 `tokens.css`, QR 화면은 404·410·재시도 구분 | 서버 HTML 이 **다른 팔레트(파랑 `#0b69a3`)** 사용 | **Retail 토큰으로 통일** |
| TV·태블릿 | 전체화면 선택·조작부 숨김·주기 갱신·오류 때 직전 목록 유지·대기 중 새로고침 | 서버 HTML(vh/vw 크기), 직원 호출 | **동작 도입** |
| 디자인 검증 | 수동 스크립트(CI 밖) | e2e 가로 넘침 검사(휴대폰), 44px 검사 **CI 안** | **Retail 이 더 강함**, 범위만 넓힘 |

**Tailwind 를 들여오지 않는 이유**
- Retail 의 49개 화면은 이미 클래스 어휘로 일관되게 짜여 있다. 바꾸려면 모든 화면을 다시 써야 하는데, 디자인 품질은 그만큼 오르지 않는다.
- 약국에서도 Tailwind 설정이 서비스마다 달라 일관성 문제가 있다. Tailwind 가 일관성을 보장하지는 않는다.
- 핵심은 **토큰과 부품**이다. 이것은 지금 방식으로도 충분히 만들 수 있다.

---

## 4. 도입·수정 도입·유지·제외 목록 (산출물 4)

분류: ① 그대로 도입 ② 수정 도입 ③ Retail 유지 ④ 향후 검토 ⑤ 불필요.
"그대로"도 코드를 복사한다는 뜻이 아니다. **규칙·값·동작을 그대로 따른다**는 뜻이다. 약국 코드는 Tailwind 와 약국 API 에 묶여 있으므로 Retail 방식으로 다시 쓴다.

| # | 항목 | 분류 | 약국 원본 | 현재 사용처 | Retail 대응 | 이유 | 예상 범위 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 간격 8px 단계 토큰 | ① | `web-store/src/index.css:17-172` | web-store·pharmacy-business | `styles.css :root` | 숫자 직접 사용 정리 | CSS |
| 2 | 글자 크기·굵기·줄 간격 토큰 | ① | 같음 | 같음 | `styles.css` | 제목·본문 단계 통일 | CSS |
| 3 | 곡률·그림자·z-index·움직임 시간 토큰 | ① | 같음 | 같음 | `styles.css` | 드롭다운·확인창 겹침 기준 | CSS |
| 4 | 중립색 단계·의미 변수(글자 1~3단, 배경 1~3단, 선) | ② | 같음 | 같음 | `--text`·`--muted`… 확장 | 청록 주색과 맞는 회녹색 계열로 다시 정함 | CSS |
| 5 | 주색·상태색 | ③ | — | — | `--accent #127566` 등 | 공식 로고·브랜드 | 흩어진 색 정리만 |
| 6 | 화면 폭 기준 3단계 | ② | 반응형 사이드바 표준(1024), Tailwind 640/768 | — | 600/640/720/760/860/900/1000 → 640/768/1024 | 기준 통일 | CSS·e2e |
| 7 | Pretendard 글꼴 | ② | `web-store/index.html:10` (jsDelivr CDN) | 전 서비스 | 지정만 하고 불러오지 않음 | 지정한 글꼴이 실제로 보이게 | 9장 결정 |
| 8 | `viewport-fit=cover` + 안전 영역 | ② | `web-pharmacy-business/index.html:8`, `MobileSafeArea` | 한 곳 | 없음 | 아이폰 하단 막대·노치 | HTML·CSS |
| 9 | 모달 접근성(포커스 이동·복귀·Tab 가두기, Esc 는 맨 위만) | ① | `store-products-ui` `useDialogA11y`, `ConfirmActionDialog` | 많음 | `ConfirmHost`(네이티브 `<dialog>` 가 대부분 해결) | 남은 부분 보강 + 테스트 | `ui.tsx` |
| 10 | 확인창 사유 입력 | ② | ConfirmActionDialog `reason` | 운영자 화면 | `window.prompt` 4곳 | 브라우저 기본 창 제거 | `ui.tsx` + 4화면 |
| 11 | `window.alert` 제거 | ① | 양식 기준선 "alert 금지" | — | 2곳 | 일관성 | 2화면 |
| 12 | 표: 정렬 표시(`aria-sort`)·선택 열·일괄 작업 줄 | ② | `ui/components/table/BaseTable.tsx`, `ActionBar.tsx` | 매우 많음 | 화면마다 손으로 만듦 | 상품·발주 목록에서 효과가 큼 | 새 `DataTable` 부품 |
| 13 | 표 모바일 카드 보기(3줄 카드) | ② | 디자인 정제 요약 6장(코드는 미구현) | — | 가로 스크롤 | 휴대폰에서 주요 목록 읽기 | 주요 목록 6~8개 |
| 14 | 검색·필터·페이지를 주소에 저장 | ② | `operator-ux-core` `useStandardListQuery` | 많음 | 화면 상태 | 새로고침·뒤로가기 때 유지 | 훅 1개 + 목록 화면 |
| 15 | 페이지 번호 이동 | ④ | Pagination | 많음 | "더 보기" | 지금 자료량에는 "더 보기"로 충분 | — |
| 16 | 열 숨김·순서 저장 | ⑤ | BaseTable | — | — | 업무 규모에 비해 복잡 | — |
| 17 | 상태 화면(불러오기 오류·빈 화면) | ③ | LoadError·EmptyState | — | `ErrorNote`·`Empty` | Retail 이 더 발전(다음 할 일 안내) | — |
| 18 | 권한 없음·찾을 수 없음 공통 화면 | ② | AccessDenied·NotFound | — | `Blocked`·`OrgNotMine`·`EmptySpace` 가 따로 있음 | 하나의 부품으로 | `ui.tsx` |
| 19 | 포커스 표시(`:focus-visible`) | ① | 접근성 점검 기록 | — | 입력칸만 | 키보드 사용자 | CSS |
| 20 | 탭 화살표 키·드롭다운 키보드 이동 | ② | `ResponsiveTabBar`, 계정 메뉴 포커스 복귀 | — | 없음 | 접근성 | `TopBar`·탭 |
| 21 | 선택 탭 자동 가운데 이동 | ① | `ResponsiveTabBar.tsx:90-127` | — | 가로 스크롤만 | 휴대폰에서 선택한 탭이 안 보이는 문제 | 탭 |
| 22 | 영역 탭 줄바꿈 격자(잘림 방지) | ④ | `StoreWorkspaceShell.tsx:75-92` | web-store | 가로 스크롤 + 짧은 이름 | 지금 방식도 e2e 로 검증됨. 화면 확인 뒤 결정 | — |
| 23 | 상단 바 높이 변수 | ① | `GlobalHeader.tsx:144-161` | — | 56px 고정 | 고정 요소 위치 계산 | `TopBar` |
| 24 | 관리자 사이드바 서랍(1024px 기준) | ① | 반응형 사이드바 표준 | admin | 관리자 옛 사이드바(휴대폰에서 가로 줄) | 관리자 휴대폰 사용 | `AdminApp` |
| 25 | 모바일 하단 메뉴 | ④ | `account-ui/mobile-nav` | pharmacy-business·neture | 없음 | 업무 공간에는 영역 탭이 있어 겹침 | 9장 결정 |
| 26 | 토스트 알림 | ④ | `error-handling` | 많음 | 화면 안 안내 | 9장 결정 | — |
| 27 | 대시보드 구성 순서(상태 → 처리할 일 → 지표 → 요약) | ② | `StoreHomeShell.tsx`, 카드 규칙 | web-store | 매장 홈·하루 점검 | 홈 화면 순서 통일 | 홈 화면 |
| 28 | 카드 규칙(읽기 전용, 링크 1~2개) | ① | `CARD-DESIGN-GOVERNANCE.md` | — | 요약 카드 | 기준서에 넣음 | 문서 |
| 29 | AI 입력창 표준 | ② | `DESIGN-CORE-GOVERNANCE.md:51` | 약국 AI | AI 연결·업무 AI 입력 | 한글 조합 중 전송 방지 등 | 입력 부품 |
| 30 | 공개 화면 토큰(본문 폭, 제목 `clamp`) | ② | `auth-react/public-brand/tokens.css` | 전 서비스 | `.pub-*` | 대표 홈·안내 화면 | CSS |
| 31 | 서버 공개 화면 색 통일 | ② | — | — | `public-pages.ts` `STYLE`·`SITE_STYLE`(파랑) | 앱과 같은 청록 토큰 | 서버 CSS |
| 32 | QR 화면 상태 구분(없음 404·종료 410·재시도) | ② | `QrLandingPage.tsx` | 약국 | 서버 QR 화면 | 고객 안내 | 서버 |
| 33 | TV 재생 동작(전체화면 선택, 조작부 숨김, 주기 갱신, 오류 때 직전 목록 유지) | ② | `SignagePlaybackView.tsx` | web-store | 서버 TV 화면 | 무인 화면 안정성 | 서버 화면 + 작은 스크립트 |
| 34 | 태블릿 무조작 초기화·재시도 간격 | ② | `tablet-kiosk-core`, `retryDelay.ts` | web-store | 서버 태블릿 화면 | 매장 상담 태블릿 | 서버 화면 |
| 35 | 아이콘 체계(선 아이콘 한 종류) | ④ | 아이콘 표준 | — | 아이콘 거의 없음(글자 중심) | 글자 중심이 업무 화면에 맞음. 쓸 때 기준만 둠 | 문서 |
| 36 | 서식 편집기(TipTap) | ④ | `content-editor` | 많음 | 콘텐츠 정제 화면 | 필요할 때 | — |
| 37 | 서랍 양식 기준 | ⑤ | 양식 기준선 | 지향만 | 같은 화면 안 양식 | 업무 흐름이 바뀜 | — |
| 38 | 느낌 묶음(TemplateProvider) | ⑤ | `shared-space-ui/templates.ts` | 한 서비스 | — | Retail 은 서비스 하나 | — |
| 39 | appearance-system·admin-ux-core·AG*·ui 기본 부품 | ⑤ | — | 안 씀 | — | 과거 코드 | — |
| 40 | 약국 전용(KPA 묶음·약사 자격 화면·분회·K-Cosmetics) | ⑤ | — | — | — | 업무 다름 | — |
| 41 | 디자인 점검 자동화(가로 넘침·44px·포커스) | ② | 점검 기록·스크립트(CI 밖) | — | e2e(CI 안) | 범위를 넓혀 CI 로 지킴 | e2e |

---

## 5. Retail 디자인 시스템 구성안 (산출물 5)

**원칙**
- 지금 구조를 유지한다: CSS 변수, 의미 있는 클래스, `ui.tsx` 부품.
- 공식 로고와 청록 브랜드를 유지한다.
- 새 프레임워크는 쓰지 않는다.
- "구조는 약국과 같은 수준, 느낌은 Retail".

### 5-1. 토큰 (`styles.css :root`, 이름은 약국과 맞춤)

| 묶음 | 값 |
| --- | --- |
| 간격 | `--space-1` 4px · `-2` 8 · `-3` 16 · `-4` 24 · `-5` 32 · `-6` 48 · `-7` 64. 업무 화면 보조로 `--space-2h` 12px 하나를 허용 |
| 글자 크기 | `--text-title-lg` 1.5rem(h1) · `-md` 1.25rem · `-sm` 1.125rem · `--text-body-lg` 1rem · `-md` 0.9375rem(15px 기본 유지) · `-sm` 0.8125rem · `-xs` 0.75rem(최소) |
| 굵기·줄 간격 | 400/500/600/700 · 1.25/1.5/1.65 |
| 글꼴 | `'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif` |
| 주색 | `--accent #127566`, `--accent-hover #0e5f53`, `--accent-soft #e3f2ee`, `--accent-ink #fff`(현재 값 유지) |
| 중립 | `--text #1c2421`, `--text-2 #4a5752`, `--muted #66736e`(작은 글자 대비 확인 후 조정), `--line #e2e6e3`, `--line-strong #cbd3cf`, `--bg #f6f7f5`, `--surface #fff`, `--surface-2 #f1f4f2` |
| 상태 | `--ok/#1d6b3c`, `--warn/#9a5b00`, `--bad/#a3302a`, `--info`(청록 계열) + 각 `-soft`. **CSS 의 다른 주황 3종·빨강 `#b42318` 은 이 값으로 합침** |
| 곡률 | `--radius-sm` 6px · `--radius` 10px(유지) · `--radius-lg` 14px · `--radius-full` 999px |
| 그림자 | `--shadow`(유지) · `--shadow-pop`(드롭다운·확인창) |
| z-index | `--z-dropdown` 100 · `--z-sticky` 200 · `--z-modal` 300 · `--z-toast` 400 |
| 움직임 | 150/200ms, `prefers-reduced-motion` 이면 0 |
| 화면 폭 기준 | **휴대폰 < 640 ≤ 태블릿 < 1024 ≤ PC.** 보조 기준 768(표 → 카드 전환). CSS 변수는 미디어 쿼리에 쓸 수 없으므로 기준서에 값을 정하고 주석 이름으로 통일 |

### 5-2. 공통 부품 (`apps/web/src/ui/` 로 나누기)

| 부품 | 상태 | 내용 |
| --- | --- | --- |
| `useLoad`·`useAction`·`ErrorNote`·`Section`·`Empty`·`Badge` | 유지 | 지금 그대로 |
| `confirmDialog` | 보강 | 사유 입력(`reason`), 포커스 복귀, Tab 가두기 테스트 |
| `DataTable` | 새로 | 열 정의 → 표. 정렬 표시, 선택 열, 일괄 작업 줄, **768px 미만 카드 보기**(제목 / 보조 정보 / 숫자·버튼 3줄). 빈 화면과 불러오기 상태 포함 |
| `ListToolbar` + `useListQuery` | 새로 | 검색(`type="search"`)·필터·"더 보기"를 주소 쿼리에 저장 |
| `Field` | 새로 | 라벨·도움말·오류 문구 연결(`aria-describedby`·`aria-invalid`) |
| `Tabs` | 새로 | `role=tablist`, 화살표·Home·End 키, 선택 탭 자동 가운데 이동 |
| `Notice` | 정리 | `.note`·`.notice`·`.notice-band`·`.policy-banner`·`.pub-load-error`·`.error` 를 정보·성공·주의·위험 4종으로 합침 |
| `StatePage` | 새로 | 권한 없음·찾을 수 없음·승인 대기·이용 정지 화면 하나로(`Blocked`·`OrgNotMine`·`EmptySpace` 대체) |
| `Dropdown` | 보강 | 열 때 첫 항목으로 포커스, 화살표 이동, 닫힐 때 포커스 복귀 |
| 버튼·입력 | 클래스 유지 | `.btn`·`.btn-primary`·`.btn-danger`(색은 `--bad`)·`.btn-ghost`, 크기 2종 |

### 5-3. 레이아웃

- **상단 바**: 56px 유지. 실제 높이를 `--topbar-h` 에 기록한다.
- **업무 공간**: 영역 탭 + 항목 줄 + 관리 메뉴(지금 구조)를 유지한다.
- **관리자**: 1024px 미만에서 서랍 사이드바를 쓴다.
- **본문 폭**: 업무 화면은 최대 1280px, 공개·안내 화면은 1120px. 좌우 여백은 16 / 24 / 32px(휴대폰 / 태블릿 / PC).
- **하단 정보**: `PublicFooter`·`WorkFooter` 유지.

### 5-4. 업무 화면 기준

- **목록 화면 순서**: 제목 + 새로 만들기(오른쪽 위) → 검색·필터 → 안내 → 선택 시 일괄 작업 줄 → 표 → 더 보기.
- **홈·대시보드 순서**: 상태 → 처리할 일 → 지표 → 요약·바로가기. 카드는 읽기 전용, 링크 1~2개.
- **등록·수정**: 같은 화면 안 양식을 유지한다. 오류는 칸 옆과 위쪽 요약 두 곳에 보여준다. 위험한 작업은 확인창으로 확인한다.
- **상태 표시**: 글자만 쓰지 않고 배지로 표시한다. 색은 상태 토큰만 쓴다.

### 5-5. 공개·디스플레이 화면

- 서버가 만드는 HTML 도 같은 토큰을 쓴다. `public-pages.ts` 에 토큰 CSS 를 공유한다.
- TV·태블릿 화면 크기는 `vh/vw` + `clamp()` 로 정한다. 무인 화면에는 다음을 넣는다.
  - 주기 갱신
  - 오류가 나면 직전 내용을 유지
  - 재시도 간격 늘리기
  - 조작부 자동 숨김

### 5-6. 접근성·편의 기준

- 모든 조작 요소에 `:focus-visible` 표시를 한다(2px 청록 외곽선, 바깥으로 2px).
- 터치 영역은 44px 이상이다(지금 유지).
- 글자 대비는 본문 4.5:1 이상, 큰 글자 3:1 이상이다.
- 브라우저 200% 확대에서 가로 넘침이 없어야 한다.
- 긴 한글 이름은 `overflow-wrap:anywhere` 와 말줄임으로 처리한다.
- 움직임 줄이기 설정을 존중한다.

### 5-7. 디자인 검증 기준 (CI 안)

- 지금 하는 휴대폰 가로 넘침·44px 검사를 다음으로 넓힌다.
  - **화면 폭 4종**: 1280 / 1024 / 768 / 390, 그리고 320 일부.
  - **모든 주요 경로**: 대표 홈, My Home, 매장·공급자·협업체 각 영역, 관리자, 로그인, 약관, 공개 매장 홈페이지, QR, TV.
- 키보드 검사를 추가한다: Tab 으로 주요 버튼에 닿는지, 포커스가 보이는지, Esc 뒤 포커스가 돌아오는지.
- 스타일 검사를 추가한다: `.tsx` 의 새 인라인 색·hex 를 금지한다. `styles.css` 에서 토큰 밖 hex 는 허용 목록으로만 둔다.
- 화면 캡처 비교(`toHaveScreenshot`)는 화면이 자주 바뀌는 지금은 넣지 않는다(4번 분류 '향후 검토').

### 5-8. 신규 화면 개발 규칙 (기준서 확정 뒤 CLAUDE.md 에 넣을 내용 초안)

1. 색·간격·곡률·그림자는 토큰만 쓴다. `.tsx` 에 hex 나 인라인 스타일을 쓰지 않는다.
2. 목록은 `DataTable`, 확인은 `confirmDialog`, 상태는 `ErrorNote`·`Empty`·`StatePage`, 입력은 `Field` 를 쓴다. `window.alert/confirm/prompt` 는 쓰지 않는다.
3. 새 화면은 e2e 화면 폭 점검 목록에 경로를 추가한다.
4. 새 클래스를 만들기 전에 기존 클래스를 찾는다. 같은 모양을 두 번 정의하지 않는다.
5. 디자인 기준서를 바꿀 때는 이 문서와 기준서를 함께 고친다.

---

## 6. 화면별 개선사항 (산출물 6)

| 화면 | 개선 |
| --- | --- |
| 공통(`styles.css`) | 토큰 도입. 중복 정의 정리(`.link` 54·193줄, `.card-head` 65·203줄, `.brand` 41·564줄, `.sr-only`/`.visually-hidden`). 정의되지 않은 클래스 처리(`error`·`cart`·`list` 등 9개). 토큰과 다른 대체값 정리(`var(--accent,#0b69a3)` 등). 같은 화면 폭 기준을 한곳으로 |
| 대표 홈·공개 안내 | 공개 토큰(본문 1120px, 제목 `clamp`), Pretendard 적용 |
| 로그인·가입·약관 | 포커스 표시, 오류를 칸에 연결, 약관 탭에 키보드 이동 |
| My Home | 860px 미만 가로 메뉴를 640/1024 기준에 맞춤, 선택 메뉴 자동 가운데 이동 |
| 매장·공급자·협업체 업무 공간 | 영역 탭 키보드 이동·자동 가운데 이동. 상품·발주·거래장·공급 상품·주문 접수 목록에 `DataTable`(정렬·선택·모바일 카드) |
| 커뮤니티·협동조합 | `window.prompt`·`alert` 대체(`Community.tsx:279,283`, `Cooperatives.tsx:278`, `CoopSupply.tsx:924`, `AdminCommunity.tsx:126`, `Ledger.tsx:133`) |
| 펀딩·캠페인 | 목록 `DataTable`, 상태 배지 통일 |
| 관리자 | 1024px 기준 서랍 사이드바, `.error` 를 `Notice` 로(`AdminApp.tsx:77`), 서버 공개 화면 하단 글자·메일 바닥글 대비(`#9aa5b1`, 약 2.6:1, `public-pages.ts:67`·`mail/templates.ts:20`) 수정 |
| 공개 매장 홈페이지·QR·콘텐츠 | 서버 CSS 를 청록 토큰으로, QR 의 없음·종료·재시도 화면 구분 |
| TV·태블릿 | 전체화면 선택, 조작부 숨김, 주기 갱신·오류 때 유지, 무조작 초기화, 재시도 간격 |
| 휴대폰 전반 | `viewport-fit=cover` + 안전 영역, 200% 확대 점검 |

---

## 7. 공통화·중복 제거 계획 (산출물 7)

1. **`styles.css` 를 나눈다.** 지금은 PR 마다 끝에 덧붙인 한 파일이다. 다음처럼 나눈다.
   - `tokens.css`(토큰)
   - `base.css`(기본 요소)
   - `components.css`(버튼·카드·표·안내·탭·드롭다운)
   - `layout.css`(상단 바·업무 공간·My Home·관리자)
   - `public.css`(공개 화면)
   - 화면 폭 기준별 미디어 쿼리는 각 파일 끝에 한 번씩만 둔다.
2. **색을 정리한다.** `styles.css` 의 토큰 밖 hex 38종을 토큰으로 바꾼다(브랜드 소셜 로그인 색은 예외 목록).
3. **안내문을 하나로 모은다.** 6종 → `Notice` 4종.
4. **칩·알약 모양을 정리한다.** `.chip`·`.chips li`·`.item-bar button`·`.badge`·`.signal` → `.chip`(선택형)·`.badge`(상태형) 2종.
5. **작은 글자를 통일한다.** `.small` 과 `.muted.small`, px 로 적은 글자(13px·16px·26px)를 토큰 단계로 바꾼다.
6. **서버 공개 화면 CSS** 를 `packages/shared` 또는 `apps/api` 공용 토큰 문자열로 옮겨 웹 토큰과 같은 값을 쓰게 한다. 두 곳에 값을 따로 두지 않도록 생성하거나 시험으로 대조한다.
7. **자동 점검을 붙인다.** 정리가 끝나면 hex·인라인 스타일 금지 검사를 CI 에 넣어 되돌아가지 않게 한다.

---

## 8. 단계별 구현 계획 (산출물 8)

CLAUDE.md 원칙에 따라 큰 단위로 묶는다. **PR 3개를 예상한다.** 각 PR 은 기존 업무 기능·API·DB·권한을 바꾸지 않는다.

| 단계 | 내용 | 검증 |
| --- | --- | --- |
| **DS-1 기반**(PR 1) | 토큰 도입, `styles.css` 분할, 색·중복 정리, 포커스 표시, `viewport-fit`·안전 영역, 화면 폭 기준 통일, Pretendard(결정 시), `Notice`·`StatePage`·`Field`·`Tabs`(키보드)·`Dropdown` 보강, `confirmDialog` 사유 입력 + `prompt`/`alert` 6곳 대체, 디자인 기준서 확정본(`docs/design/RETAIL-DESIGN-SYSTEM-V1.md`), CLAUDE.md 규칙 추가 | e2e: 화면 폭 4종 × 주요 경로 가로 넘침, 키보드 포커스·Esc 복귀, 기존 e2e 전부 |
| **DS-2 목록·업무 화면**(PR 2) | `DataTable`(정렬·선택·모바일 카드)·`ListToolbar`·`useListQuery`. 주요 목록 8개 전환(상품, 발주, 공급자 주문 접수, 거래장, 공급 상품, 펀딩, 캠페인, 관리자 회원). 홈 화면 순서 통일. 관리자 서랍 사이드바 | e2e: 휴대폰에서 카드 보기, 정렬·선택·일괄 작업, 주소 쿼리 유지 |
| **DS-3 공개·디스플레이**(PR 3) | 서버 공개 화면 토큰 통일, QR 상태 화면, TV 재생 동작, 태블릿 무조작 초기화·재시도 간격, 공개 토큰(대표 홈) | API 통합 시험(HTML 에 토큰 CSS 포함), e2e: QR·TV·매장 홈페이지 화면 폭 점검 |

- 실제 기기 확인(아이폰 안전 영역, 매장 TV·태블릿)은 CLAUDE.md 에 따라 전체 개발을 마친 뒤 한꺼번에 하고, CHECK 4-2 에 쌓는다.
- 각 단계 PR 에 화면 캡처(1280·390)를 첨부해 대표자 검토를 받는다.

---

## 9. 대표자 결정 필요사항 (산출물 9)

| # | 결정 | 개발 권장 |
| --- | --- | --- |
| DS-D1 | 스타일 방식: 지금 방식(CSS 변수 + 클래스) 유지 vs 약국처럼 Tailwind 도입 | **유지.** 3장 이유 |
| DS-D2 | 주색: Retail 청록(`#127566`, 공식 로고) 유지 vs 약국 파랑으로 통일 | **청록 유지.** 브랜드 정체성 |
| DS-D3 | Pretendard 글꼴 불러오기 | 아래 두 방식 중 선택. 지금은 지정만 하고 불러오지 않는다. 쓰지 않기로 하면 지정에서 빼서 시스템 글꼴로 정리 |
| DS-D4 | 휴대폰 하단 메뉴(약국 `MobileBottomNav`) 도입 | **도입하지 않음.** 업무 공간에는 영역 탭이 있고, 상단 바에 My Home 이 있다. 실제 사용 뒤 다시 검토 |
| DS-D5 | 토스트 알림 도입 | **도입하지 않음.** 화면 안 안내(`role=status`)가 위치와 맥락을 보여주고 접근성이 좋다. 저장처럼 화면이 바뀌지 않는 짧은 성공 알림만 나중에 검토 |
| DS-D6 | 단계별 화면 캡처 검토 방식 | 각 PR 에 1280·390 캡처 첨부, 대표자 확인 후 병합 |

**DS-D3 Pretendard 불러오기 방식**
- **약국과 같은 jsDelivr CDN.** 가장 간단하다. 다만 외부 요청이 생기므로 개인정보처리방침의 외부 전송 항목에 영향이 있는지 확인이 필요하다.
- **저장소에 글꼴 파일을 넣어 직접 제공.** 개발 권장이다. SIL OFL 라이선스로 허용되며, 부분 집합 woff2 로 약 수백 KB 다.

---

**결정 결과 (2026-12-10)**
- 대표자: "화면 꾸미는 방식 → 지금 방식, 나머지는 개발이 판단해서 진행".
- DS-D1 지금 방식 유지(대표자). DS-D2 청록 유지.
- DS-D3 **저장소에 글꼴 파일을 넣지 않고** npm `pretendard` 패키지를 빌드에 묶어 자체 제공한다(CDN·외부 전송 없음, 한글 부분 집합 파일).
- DS-D4 하단 메뉴 도입 안 함, DS-D5 토스트 도입 안 함, DS-D6 PR 마다 1280·390 캡처를 대표자에게 보낸다.

---

## 10. 진행

### 10-1. DS-1 디자인 기반 — 완료 (PR #47)

| 계획 | 결과 |
| --- | --- |
| 토큰 도입 | `styles/tokens.css`. 5-1 안에서 `--muted` `#5f6c67`·`--warn` `#8a5100` 로 대비 보강, 입력칸 테두리 `--field-line`, 별 `--star` 추가 |
| `styles.css` 분할·색·중복 정리 | 7개 파일(`tokens`·`base`·`components`·`layout`·`pages`·`public`·`touch`). 토큰 밖 hex 0(소셜 로그인 예외), 중복 정의(`.link`·`.card-head`·`.brand`·`.sr-only`) 하나로, `.error` → `.note note-error` |
| 포커스 표시·안전 영역·화면 폭 통일 | `:focus-visible` 외곽선, `viewport-fit=cover` + 안전 영역, 미디어 쿼리 폭 639·767·1023 세 값(My Home 가로 메뉴 860 → 1023) |
| Pretendard | 위 결정대로 적용 |
| 확인창 보강 + 브라우저 기본 창 6곳 대체 | `confirmDialog`·`promptDialog`(사유 입력·글자 수 확인)·`noticeDialog`. 커뮤니티 신고, 조합 제명, 운영자 커뮤니티 반려, 조합 공급 반려·종료, 거래장 CSV 오류. **반려·종료에서 취소를 눌러도 처리되던 문제를 함께 고침** |
| `Tabs` 키보드 | 부품을 새로 만들지 않고 `a11y.ts` 가 모든 `role=tablist` 에 화살표·Home·End 와 선택 탭 보이게 하기를 붙인다(탭이 있는 기존 12개 화면 그대로) |
| `Dropdown` 보강 | 열면 첫 항목, ↑↓·Home·End, Esc 복귀, Tab 닫기 |
| `Notice` | 새 부품 대신 `.note` 4종(`note-info`·`ok`·`warn`·`error`)으로 정리 |
| `StatePage` | **유지.** `Blocked`·`OrgNotMine`·`EmptySpace` 가 이미 같은 틀을 써서 합칠 이득이 작다 |
| `Field` | **DS-2 로 옮김.** 목록·입력 화면을 다시 짤 때 함께 적용 |
| `--topbar-h` | 높이를 토큰으로 고정(56px). 실측(ResizeObserver)은 필요 없어 넣지 않음 |
| 자동 점검 | `scripts/check-design.mjs`(CI `pnpm test`), `e2e/design.spec.ts`(5폭 가로 넘침·키보드·글꼴·확인 칸), 커뮤니티 신고 확인창 시험 |
| 기준서·CLAUDE.md | `RETAIL-DESIGN-SYSTEM-V1.md` 확정, CLAUDE.md 에 화면 개발 규칙 추가 |

- 시험 중 찾아 고친 것: 768px 매장 업무 화면과 320px 로그인 화면의 가로 넘침(2·3단 격자가 내용 폭 아래로 줄지 않음 → `minmax(0, …)`), 링크가 브라우저 기본 파란색으로 보이던 것.

### 10-2. DS-2 목록·업무 화면 — 완료

| 계획 | 결과 |
| --- | --- |
| `DataTable`(정렬·선택·휴대폰 카드) | `parts/DataTable.tsx`. 열 정의, 머리글 정렬(`aria-sort`, 빈 값은 뒤로·같으면 원래 순서), 고르기 칸 + 일괄 작업 줄, 행 펼침, 숨은 표 이름. 운영 관리 회원 표에 적용 |
| 주요 목록 8개 전환 | **방식을 바꿈.** 발주·받은 발주는 서버가 나눠 주는 목록(더 보기)이라 화면 정렬이 맞지 않고, 상품·공급 상품 표는 펼침 편집이 많아 통째로 바꾸면 위험이 크다. 대신 머리글이 있는 기록형 표 36개에 **카드 보기(`table-cards`)** 를 켜서 휴대폰에서 옆으로 넘기지 않게 했고(`tables.ts` 가 머리글을 칸 이름표로), 정렬이 의미 있는 운영 관리 회원 표만 `DataTable` 로 옮겼다. 나머지는 화면을 고칠 때 옮긴다 |
| `ListToolbar` + `useListQuery` | `useListQuery` 만 만듦(툴바는 기존 `form-inline` + `role="search"` 로 충분). 발주 목록(상태·기간), 받은 발주(상태 탭), 운영 관리 회원(검색어·탈퇴 회원) 조건이 주소에 남는다 |
| `Field` | `parts/Field.tsx`. 로그인·가입, 비밀번호 찾기, 새 비밀번호(두 칸이 다르면 확인 칸 아래 오류)에 적용 |
| 관리자 서랍 | 위쪽 고정 바로가기 줄을 왼쪽 메뉴로 옮기고, 1023px 이하에서 서랍. 키보드·포커스 처리 |
| 홈 순서 통일 | 매장·공급자·협업체 홈이 이미 '처리할 일 → 처음 해 둘 일 → 요약' 순서라 바꾸지 않음 |
| 함께 고친 것 | `/privacy` 320px 약관 판 이력 표 4px 넘침(운영에서 발견 → 카드 보기), 운영 관리 로고 밑줄, 좁은 화면 발주 목록 줄 겹침 |

### 10-3. DS-3 공개·디스플레이 — 완료

| 계획 | 결과 |
| --- | --- |
| 서버 공개 화면 토큰 통일 | `apps/api/src/design/tokens.ts`(웹 `tokens.css` 와 같은 값, 시험으로 일치 확인)를 공개 페이지 CSS 앞에 `:root` 변수로 넣음. 공개 페이지의 파란 링크·호출 단추·언어 선택 등 hex 색을 모두 토큰으로. 메일 서식도 같은 값(인라인). 바닥글 글자 대비 보정 |
| QR 상태 화면 | 끝남(410)·쉼(403)·없음(404)·일시 오류(503) 를 같은 모양으로. 휴대폰 오류 화면에 '다시 시도' |
| TV 재생·재시도 간격 | 일시 오류 때 30→60→120→240→300초로 늘려 다시 읽음(`Retry-After` 도 같은 값). 상담 호출 실패는 화면 주소로 복귀. TV 포인터 숨김 |
| 태블릿 무조작 초기화 | 이미 있음(호출 완료 화면이 정해진 시간 뒤 처음 화면으로) |
| 오류 때 직전 내용 유지 | **하지 않음.** 공개 화면은 보안 정책상 스크립트를 쓰지 않아 불가능. 상태 화면을 보였다가 다시 읽기로 저절로 돌아온다 |
| 시험 | API: 토큰 일치·hex 금지·재시도 간격·오류 화면(4건). e2e: 매장 홈페이지·끈 QR·없는 QR·끈 TV × 1280·390·320 폭과 상태 안내 |

### 10-4. DS-4 마무리 — 완료

| 항목 | 결과 |
| --- | --- |
| 머리글 없는 표 | 34개에 휴대폰 묶음 보기 `table-stack`(행 = 카드, 칸은 이어 붙여 줄바꿈). 이로써 웹의 모든 표가 휴대폰에서 카드로 보임(옆으로 넘기는 편집 표 2개 제외) |
| 자동 점검 확장 | `check-design.mjs`: 모든 `.table` 에 휴대폰 보기 클래스 필수, 색 대비 35쌍 WCAG AA 계산 |
| 입력칸 이름 | 매장 업무 모든 세부 화면·관리 메뉴·운영 관리를 도는 시험. 조사 결과 이름 없는 입력칸 0개 → 회귀 시험으로 유지. 그래서 입력칸을 `Field` 로 일괄 바꾸지는 않음(화면을 고칠 때 옮김) |
| 200% 확대 | 640px 폭에서 공개·My Home·매장 업무 모든 영역 가로 넘침 없음(시험) |
| 함께 고친 것 | 카드 제목 칸 안의 회색 보조 줄이 굵게 보이던 것 |
| 매장 홈페이지 서식 색 | 매장이 고르는 디자인 내용이라 토큰 규칙 밖으로 정함(기준서 11장) |

### 10-5. 이후

1. 디자인 시스템 도입은 DS-4 로 마친다. 새 화면은 기준서 8장 규칙과 자동 점검으로 유지한다.
2. 실제 기기 확인(아이폰 안전 영역, 매장 TV·태블릿, 메일 앱)은 CHECK 4-2 에 쌓아 전체 개발 뒤 한꺼번에 한다.
