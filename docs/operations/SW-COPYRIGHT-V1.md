# SW-COPYRIGHT-V1 — O4O Retail 프로그램 저작권 등록 기술 자료

- 작성: 2026-12-09 (WO-O4O-RETAIL-COMMERCIAL-FINAL-IMPLEMENTATION-V1, 대표자 결정 10 B)
- 용도: 한국저작권위원회 **프로그램 저작물 등록** 신청서의 기술 항목과 제출 복제물(소스코드 일부)을 준비하기 위한 사실 정리.
  개발자가 이 자료를 준비하고 **신청·제출은 대표자**가 한다.
- 저장소에 두지 않는 것: 저작자·저작권자 이름, 사업자번호, 주소, 연락처. 신청서에 직접 적는다.
- 신청 서식·제출 범위·수수료는 해마다 바뀔 수 있다. **신청할 때 위원회 안내를 다시 확인**하고, 이 문서와 다르면 위원회 안내를 따른다.

## 1. 등록 대상

| 항목 | 내용 |
| --- | --- |
| 제호(프로그램 이름) | O4O Retail (오포오 리테일) — 동네 전문매장용 업무 SaaS |
| 종류 | 응용 프로그램(업무용 웹 서비스) + 매장 PC 연결 프로그램 |
| 창작 시작 | 2026-12-07 (저장소 첫 커밋) |
| 공표 | 운영 주소 배포일(병합·배포 세션 기록으로 확인해 적는다). 공표 전이면 ‘미공표’ |
| 작성 언어 | TypeScript(서버·화면·공용 계약), SQL(DB 변경), PowerShell·JavaScript(매장 PC 연결 프로그램), CSS |
| 실행 환경 | 서버: Node.js 22 이상, PostgreSQL 16. 화면: 최신 웹 브라우저. 매장 PC: Windows 10/11 + PowerShell 5.1(창 조작), Node.js 실행 파일은 연결 프로그램 배포판에 포함 |
| 규모(2026-12-09) | 소스 약 5만 3천 줄(시험 코드 포함), 파일: 서버 TS 130·SQL 28, 화면 TSX 50·TS 13, 공용 TS 17, PC 연결 PS1 10·MJS 5 |
| 저작자·권리자 | 신청서에 직접 적는다(업무상 저작물이면 법인) |

## 2. 프로그램 구성

```
apps/api        업무 API 서버(Fastify) — 인증(better-auth)·권한·업무 모듈·외부 AI 연결(MCP)·정기 작업
  src/modules   업무별 모듈(상품·발주·거래장·콘텐츠·홈페이지·협력·협동조합·커뮤니티·판매·재고·PC·결제·약관·계약 등)
  src/db        DB 표 정의(drizzle) / drizzle: DB 변경 SQL
apps/web        사업체·운영자 화면(React 19 + Vite)
apps/pc-agent   매장 PC 연결 프로그램(Windows 설치·자동 시작·업데이트·엑셀 읽기·창 조작)
packages/shared 서버·화면 공용 입력 계약(zod)과 상태 값
```

## 3. 주요 기능 (신청서 ‘프로그램의 내용’ 항목용)

1. 사업체(매장·공급자·협동조합) 가입·운영자 승인, 구성원 초대·역할(경영자·관리자·직원)별 권한, 사업체 간 자료 격리.
2. 공통 상품 DB와 매장 취급상품, 매장 엑셀 대조·등록 요청, 공급자 상품 일괄 등록·운영자 검수.
3. 매장 → 공급자 발주(초안·보내기·접수·출고·배송), 알림. 발주 대금은 다루지 않음.
4. 사진 거래장: 거래명세서 사진 → AI 초안 → 사람 확정, 매입·반품 통계.
5. 매장 판매·재고 수집: POS 내보내기 자료를 날짜별 기록으로 모아 판매 요약·발주 추천(계산값).
6. 고객 안내 채널: 콘텐츠 자료함, QR 상품 안내(언어별), TV·태블릿 화면, 매장 홈페이지(초안·미리보기·게시·되돌리기), 인쇄물.
7. 협력: 판매 매장 모집, 매장 참여형 상품 런칭, 크리에이터 캠페인, 협동조합 소개·가입·공지·공급 제안, 커뮤니티.
8. 매장 PC 업무 자동화: 정해진 업무 종류만, 위험 작업은 사람 확인, 여러 단계 절차.
9. 업무 AI: 내장 AI(대화·음성)와 외부 AI 연결(OAuth 2.1 + MCP), 쓰기 작업은 사람 확인.
10. 구독·자동결제·환불, 약관 판 관리·동의 기록, 이용계약 해지·자료 반환, 회원 탈퇴.

## 4. 제출 복제물 만들기

위원회가 정한 분량(예: 소스코드 앞·뒤 일부 쪽수)을 확인한 뒤, 아래 순서로 **비밀값이 없는** 출력본을 만든다.

1. 등록할 판을 정한다: 배포한 `main` 의 커밋(예: `git rev-parse HEAD`)을 신청서·출력본 첫 쪽에 적는다.
2. 대상 파일 순서(사람이 읽기 쉬운 핵심 흐름 순):
   `apps/api/src/app.ts` → `apps/api/src/http/context.ts` → `apps/api/src/http/permissions.ts` → `apps/api/src/modules/ordering.ts` →
   `apps/api/src/modules/store-data.ts` → `apps/api/src/modules/site.ts` → `apps/api/src/mcp.ts` → `apps/web/src/App.tsx` → `apps/pc-agent/agent.mjs`
3. 출력 예(쪽 머리에 파일 경로가 나오게):

```bash
git ls-files apps/api/src/app.ts apps/api/src/http/context.ts apps/api/src/http/permissions.ts apps/api/src/modules/ordering.ts apps/api/src/modules/store-data.ts apps/api/src/modules/site.ts apps/api/src/mcp.ts apps/web/src/App.tsx apps/pc-agent/agent.mjs | xargs -I{} sh -c 'echo "==== {} ===="; cat -n "{}"' > copyright-source.txt
```

4. 출력본에 비밀값이 없는지 확인한다: 저장소에는 비밀값을 두지 않으며(CI 비밀 검사), `.env`·운영 설정은 출력 대상이 아니다.
5. 영업비밀로 보호할 부분이 있으면 위원회의 ‘비밀 유지(일부 제출)’ 방식을 확인한다.

## 5. 함께 내면 좋은 설명 자료

- 화면 갈무리: 사업체 첫 화면(처음 해 둘 일), 발주, 판매·재고, 홈페이지 디자인, 매장 PC 화면.
- API 목록: [`docs/reference/API-ROUTES.md`](../reference/API-ROUTES.md), DB 구조: [`docs/reference/ERD.md`](../reference/ERD.md).
- 개발 경과: [CHECK 문서](../checks/CHECK-O4O-RETAIL-SAAS-FOUNDATION-V1.md) 이력 표(작업 단위·PR).

## 6. 쓰지 않는 표현

- 실제 운영에서 확인하지 않은 기능(CHECK 4-2)을 ‘운영 중’으로 적지 않는다.
- 다른 회사 제품명·상표를 기능 이름처럼 쓰지 않는다(외부 AI 는 ‘연결 가능한 외부 AI’로 적는다).
