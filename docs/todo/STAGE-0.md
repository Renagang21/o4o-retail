# STAGE-0 — 기존 개발 종료 · 초기화

- 시작: 2026-12-07 · 상태: 진행 중
- 근거: 사용자 지시(2026-12-07) 「O4O-Retail 기존 개발 종료 및 신규 개발 전환」

## 결정 (사용자 2026-12-07)

1. 기존 o4o-화장품 개발 방향을 폐기하고, 진행 중인 개발을 멈춘다(STAGE-5 공개 준비 · STAGE-6 ChatGPT 플러그인 포함).
2. o4o-화장품과 o4o-약국은 저장소 · 데이터베이스 · API 서버 · 회원 · 인증 · 관리자 · 운영 환경을 모두 따로 운영한다.
3. 기존 구현 소스를 모두 지우고 초기 상태로 만든다. 커밋 이력은 보존한다(force push · 이력 고쳐 쓰기 없음). 재사용 · 수정 방안은 조사하지 않는다.
4. o4o-약국에 넣은 화장품 관련 변경은 원복한다. o4o-약국의 정상 기능과 다른 작업에는 영향을 주지 않는다.
5. 예전 운영 환경 · 연결 설정을 정리한다. 운영 데이터가 있으면 보존 여부를 확인한 뒤 처리한다.
6. 다음은 SaaS 아키텍처 설계 확정이다. 설계 전에는 구현하지 않는다. o4o-약국 코드는 설계 뒤 필요한 부분만 골라 가져온다. 약국 전용 · 삭제 예정 · 퇴역 · 레거시 코드는 가져오지 않는다.

같은 날 o4o-약국 통합 담당도 같은 방향으로 결정했다: 지시서 `WO-O4O-PHARMACY-ONLY-AUTH-ROLLBACK-V1`(o4o-약국 PR #1766). O4O 가입 · 인증은 약국 · 약사 전용으로 돌린다.

## 1. 이 저장소 초기화

- [x] 지움: `apps/`(web-main · web-store · web-supplier · web-admin), `packages/`, `deploy/`, `scripts/`, `docs/`(기획 · 일정 · STAGE-1~6 · 배포 문서), `.github/workflows`(ci · deploy), pnpm · eslint · prettier · node 설정.
- [x] 남김: `README.md` · `CLAUDE.md`(새 방향으로 고침) · `.gitignore` · `.editorconfig` · 이 문서.
- 빌드 · 검사할 코드가 없어서 CI 도 없다. 설계 단계에서 새로 정한다.

## 2. o4o-약국 원복 (지시서 순서를 따름)

o4o-화장품 화면은 지웠으므로, 아래 API 를 쓰는 곳은 이제 없다.

- A. 가입 · 회원 통합: 가입 세션 담당. #1695(매장 경영자) · #1765 · #1737 · #1726 · #1717 · #1711 · #1740.
- B. kcos-store 를 o4o-약국에 붙인 작업: **이 저장소 담당 세션**. A 의 원복이 병합된 뒤 역순으로 되돌린다. lane(security-core · core-hub · 나머지)마다 PR 을 따로 낸다.
  - [ ] #1680 발주 처리 상태 · 송장 · 대표 사진
  - [ ] #1669 도메인 `cosmecare.co.kr` · 카카오 사이트 전용 콜백
  - [ ] #1654 공급자 주문 serviceKey 범위
  - [ ] #1653 화장품 정보 제안 (migration)
  - [ ] #1652 화장품 정보 확장 (migration)
  - [ ] #1651 매장 자료 · 공급자 사이니지
  - [ ] #1650 매장 상품 · 발주 · 주문 현황 API
  - [ ] #1649 공급자 승인형 주문 · 결제
  - [ ] #1648 매장 가입 신청 · 운영자 승인 API
  - [ ] #1647 `service_store_applications` (migration)
  - [ ] #1642 service key · 권한 · 운영자 범위 · seed
  - [ ] #1641 로그인 쿠키 Domain · CORS
- migration 3개의 테이블 삭제 여부는 C-2(아래 4) 결정 전까지 손대지 않는다. 코드만 되돌린다.
- 드래프트 #1683 · #1693 은 닫는다(통합 담당).

## 3. 운영 환경 · 연결 정리 (GCP · DNS 권한이 있는 사람이 함)

이 저장소에서 할 수 없다(클라우드 · 도메인 권한 없음). 실제 값은 여기 적지 않는다. **o4o-약국과 같이 쓰는 로드밸런서 · URL map · 인증서 map 은 화장품 항목만 지운다.** 지우기 전에 URL map 을 백업한다.

- [ ] Cloud Run 서비스 `cosmecare-web`(asia-northeast3)과 이미지 `gcr.io/<PROJECT_ID>/cosmecare-web`
- [ ] 공용 URL map: path matcher `path-matcher-cosmecare`, 웹 주소 다섯 개의 host rule, `api.cosmecare.co.kr` host rule
- [ ] backend service `backend-cosmecare-web`, serverless NEG `neg-cosmecare-web`
- [ ] 인증서 map entry `cm-entry-cosmecare-*`(6개), 인증서 `cm-cert-cosmecare`, DNS authorization `dns-auth-cosmecare-*`(6개)
- [ ] 서비스 계정 `cosmecare-deployer` · `cosmecare-web-runtime`과 그 권한, Workload Identity provider `o4o-retail`
- [ ] Gabia DNS: `cosmecare.co.kr` 의 A 레코드(`@` · www · store · supplier · admin · api)와 인증 CNAME. 새 플랫폼에서 도메인을 다시 쓸 때까지 비워 둘지는 사용자가 정한다.
- [ ] GitHub(이 저장소): Secrets `GCP_PROJECT_ID` · `GCP_WORKLOAD_IDENTITY_PROVIDER` · `GCP_DEPLOY_SERVICE_ACCOUNT` · `GCP_RUNTIME_SERVICE_ACCOUNT` 삭제, environment `production` 삭제
- [ ] Google OAuth 클라이언트의 「승인된 JavaScript 원본」에서 cosmecare 주소 네 개 빼기
- [ ] 카카오 개발자 콘솔의 cosmecare · k-cosmetics.site 콜백 · 도메인(통합 담당)

## 4. 운영 데이터 (보존 여부 확인 뒤 처리)

- 데이터는 o4o-약국 DB 에 있다: `service_store_applications` · `product_cosmetic_extensions` · `product_cosmetic_extension_proposals` 행, `kcos-store:*` 권한 부여, `kcos-store` 범위 주문, 「매장 경영자」로 가입한 계정.
- [ ] C-1 읽기 전용 건수 확인(통합 담당 · 건수와 날짜만)
- [ ] 사용자에게 보존 여부 확인 → C-2 테이블 처리(남김 / 삭제 migration). 주문이 있으면 주문 원장 보존이 우선이다.

## 다음 단계

- STAGE-1: SaaS 아키텍처 설계 확정. 구현은 그 뒤에 한다.
