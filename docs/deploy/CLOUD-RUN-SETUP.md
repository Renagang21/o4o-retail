# 배포 1회 설정 — Cloud Run `cosmecare-web`

o4o-화장품 웹(대표 · 매장 · 공급자 · 운영자)은 **Cloud Run 서비스 하나**(`cosmecare-web`, `asia-northeast3`)로 배포된다. 이미지 안의 nginx 가 들어온 주소(Host)로 화면을 고른다(`deploy/web/`). API 는 새로 만들지 않고 o4o-약국 API 서버를 `api.cosmecare.co.kr` 주소로 함께 쓴다.

- 결정(2026-12-05): GCP 프로젝트는 o4o-약국과 같이 쓰고, 웹서버만 따로 둔다. 업종 공통(계정 센터 · 인플루언서 · 펀딩 · 강의)은 기존 Neture 웹에 그대로 둔다.
- 경로: 브라우저 → 공용 글로벌 HTTPS 로드밸런서 → serverless NEG → Cloud Run. 인증서는 Certificate Manager, DNS 는 Gabia(o4o-약국 웹서비스와 같은 방식).
- 배포: `main` 의 CI 통과 → `.github/workflows/deploy.yml` → 이미지 빌드 · 푸시 → `gcloud run deploy`. 인증은 Workload Identity Federation(키 파일 없음).

> **공개 저장소다.** 아래 `<…>` 자리의 실제 값(프로젝트 ID · 번호 · 로드밸런서 이름 · IP · 인증 값)은 이 문서나 PR 에 적지 않는다. 값은 통합 담당 PC 에서만 쓰고, workflow 가 쓰는 값은 GitHub Secrets 에만 넣는다.

설정 순서: 1 → 2 → 3(첫 배포) → 4 → 5 → 6 → 7. **2026-12-05 1~6 완료**(7 DNS · 인증서 발급 대기). 1~5 · 7 은 GCP 권한이 있는 통합 담당이 한 번만 한다.

## 자리 표시

| 자리                 | 뜻                                                        |
| -------------------- | --------------------------------------------------------- |
| `<PROJECT_ID>`       | GCP 프로젝트 ID(o4o-약국과 같음)                          |
| `<PROJECT_NUMBER>`   | 같은 프로젝트의 번호                                      |
| `<POOL>`             | 기존 Workload Identity 풀 이름(o4o-약국 배포가 쓰는 풀)   |
| `<URL_MAP>`          | 공용 로드밸런서 URL map 이름                              |
| `<CERT_MAP>`         | 공용 Certificate Manager map 이름                         |
| `<API_PATH_MATCHER>` | URL map 에서 `api.neture.co.kr` 을 받는 path matcher 이름 |
| `<LB_IP>`            | 공용 로드밸런서 IP                                        |

## 1. 서비스 계정 두 개

배포용(GitHub Actions)과 실행용(Cloud Run)을 o4o-약국 계정과 **따로** 만든다 — 공개 저장소에서 쓰는 권한을 이 서비스 하나로 좁히기 위해서다.

```bash
gcloud iam service-accounts create cosmecare-deployer --project=<PROJECT_ID> --display-name="o4o-retail deploy"
gcloud iam service-accounts create cosmecare-web-runtime --project=<PROJECT_ID> --display-name="cosmecare-web runtime"
```

실행용 계정에는 역할을 주지 않는다(정적 파일만 서빙).

배포용 계정 권한:

```bash
# 이미지 푸시(gcr.io 저장소)
gcloud artifacts repositories add-iam-policy-binding gcr.io --location=us --project=<PROJECT_ID> \
  --member="serviceAccount:cosmecare-deployer@<PROJECT_ID>.iam.gserviceaccount.com" --role=roles/artifactregistry.writer
# 실행용 계정으로 배포할 수 있게
gcloud iam service-accounts add-iam-policy-binding cosmecare-web-runtime@<PROJECT_ID>.iam.gserviceaccount.com --project=<PROJECT_ID> \
  --member="serviceAccount:cosmecare-deployer@<PROJECT_ID>.iam.gserviceaccount.com" --role=roles/iam.serviceAccountUser
```

Cloud Run 배포 권한은 3단계에서 서비스가 생긴 뒤 **그 서비스에만** 준다.

## 2. Workload Identity — 이 저장소의 main 만

기존 풀에 이 저장소 전용 provider 를 추가한다(o4o-약국 provider 는 건드리지 않는다).

```bash
gcloud iam workload-identity-pools providers create-oidc o4o-retail \
  --project=<PROJECT_ID> --location=global --workload-identity-pool=<POOL> \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository=='Renagang21/o4o-retail' && assertion.ref=='refs/heads/main'"

gcloud iam service-accounts add-iam-policy-binding cosmecare-deployer@<PROJECT_ID>.iam.gserviceaccount.com --project=<PROJECT_ID> \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL>/attribute.repository/Renagang21/o4o-retail"
```

## 3. 첫 배포(서비스 만들기) · 공개 · 배포 권한

```bash
gcloud run deploy cosmecare-web --project=<PROJECT_ID> --region=asia-northeast3 \
  --image=us-docker.pkg.dev/cloudrun/container/hello \
  --service-account=cosmecare-web-runtime@<PROJECT_ID>.iam.gserviceaccount.com \
  --allow-unauthenticated --port=8080 --min-instances=0 --max-instances=5

gcloud run services add-iam-policy-binding cosmecare-web --project=<PROJECT_ID> --region=asia-northeast3 \
  --member="serviceAccount:cosmecare-deployer@<PROJECT_ID>.iam.gserviceaccount.com" --role=roles/run.developer
```

## 4. GitHub Secrets (저장소 Settings → Secrets and variables → Actions)

| 이름                             | 값                                                                                             |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `GCP_PROJECT_ID`                 | `<PROJECT_ID>`                                                                                 |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL>/providers/o4o-retail` |
| `GCP_DEPLOY_SERVICE_ACCOUNT`     | `cosmecare-deployer@<PROJECT_ID>.iam.gserviceaccount.com`                                      |
| `GCP_RUNTIME_SERVICE_ACCOUNT`    | `cosmecare-web-runtime@<PROJECT_ID>.iam.gserviceaccount.com`                                   |

넣은 뒤 Actions → Deploy → Run workflow(main) 로 한 번 돌려 실제 이미지로 바꾼다. 이후로는 main 병합마다 자동이다. workflow 는 `production` environment 를 쓰므로, 원하면 그 environment 에 승인자를 걸어 배포 전 확인을 넣을 수 있다.

## 5. 로드밸런서 연결

먼저 현재 URL map 을 백업한다: `gcloud compute url-maps export <URL_MAP> --project=<PROJECT_ID> --destination=url-map-backup.yaml`(저장소에 넣지 않는다).

```bash
gcloud compute network-endpoint-groups create neg-cosmecare-web --project=<PROJECT_ID> \
  --region=asia-northeast3 --network-endpoint-type=serverless --cloud-run-service=cosmecare-web

# --port-name=http 필수: 빼면 gcloud 가 https 로 정하고, serverless NEG 는 그 값을 받지 않아 add-backend 가 실패한다.
gcloud compute backend-services create backend-cosmecare-web --project=<PROJECT_ID> --global \
  --load-balancing-scheme=EXTERNAL_MANAGED --protocol=HTTPS --port-name=http
gcloud compute backend-services add-backend backend-cosmecare-web --project=<PROJECT_ID> --global \
  --network-endpoint-group=neg-cosmecare-web --network-endpoint-group-region=asia-northeast3

# 웹 주소 다섯 개 → 이 서비스
gcloud compute url-maps add-path-matcher <URL_MAP> --project=<PROJECT_ID> \
  --path-matcher-name=path-matcher-cosmecare --default-service=backend-cosmecare-web \
  --new-hosts=cosmecare.co.kr,www.cosmecare.co.kr,store.cosmecare.co.kr,supplier.cosmecare.co.kr,admin.cosmecare.co.kr

# API 주소 → 기존 API 서버(api.neture.co.kr 과 같은 path matcher). 그 이름 찾기:
gcloud compute url-maps describe <URL_MAP> --project=<PROJECT_ID> --format=json \
  | python3 -c "import json,sys; [print(r['pathMatcher'], r['hosts']) for r in json.load(sys.stdin)['hostRules'] if any('api' in h for h in r['hosts'])]"
gcloud compute url-maps add-host-rule <URL_MAP> --project=<PROJECT_ID> \
  --hosts=api.cosmecare.co.kr --path-matcher-name=<API_PATH_MATCHER>

gcloud compute url-maps validate --project=<PROJECT_ID> --source=<(gcloud compute url-maps export <URL_MAP> --project=<PROJECT_ID>)
```

## 6. 인증서(Certificate Manager)

주소마다 DNS authorization 을 만들고, 인증서 하나에 묶어 공용 map 에 entry 를 단다.

```bash
for h in cosmecare.co.kr www.cosmecare.co.kr store.cosmecare.co.kr supplier.cosmecare.co.kr admin.cosmecare.co.kr api.cosmecare.co.kr; do
  name="dns-auth-cosmecare-$(echo "$h" | sed 's/\.cosmecare\.co\.kr$//; s/^cosmecare\.co\.kr$/root/')"
  gcloud certificate-manager dns-authorizations create "$name" --project=<PROJECT_ID> --domain="$h"
done
gcloud certificate-manager dns-authorizations list --project=<PROJECT_ID> --filter="name~dns-auth-cosmecare" \
  --format="table(domain,dnsResourceRecord.name,dnsResourceRecord.data)"   # → 7단계 CNAME 값

gcloud certificate-manager certificates create cm-cert-cosmecare --project=<PROJECT_ID> \
  --domains="cosmecare.co.kr,www.cosmecare.co.kr,store.cosmecare.co.kr,supplier.cosmecare.co.kr,admin.cosmecare.co.kr,api.cosmecare.co.kr" \
  --dns-authorizations="dns-auth-cosmecare-root,dns-auth-cosmecare-www,dns-auth-cosmecare-store,dns-auth-cosmecare-supplier,dns-auth-cosmecare-admin,dns-auth-cosmecare-api"

for h in cosmecare.co.kr www.cosmecare.co.kr store.cosmecare.co.kr supplier.cosmecare.co.kr admin.cosmecare.co.kr api.cosmecare.co.kr; do
  name="cm-entry-cosmecare-$(echo "$h" | sed 's/\.cosmecare\.co\.kr$//; s/^cosmecare\.co\.kr$/root/')"
  gcloud certificate-manager maps entries create "$name" --project=<PROJECT_ID> --map=<CERT_MAP> \
    --hostname="$h" --certificates=cm-cert-cosmecare
done
```

## 7. DNS (Gabia → DNS 관리 → cosmecare.co.kr → 레코드 수정)

| 타입  | 호스트                       | 값                                           |
| ----- | ---------------------------- | -------------------------------------------- |
| A     | `@`                          | `<LB_IP>`                                    |
| A     | `www`                        | `<LB_IP>`                                    |
| A     | `store`                      | `<LB_IP>`                                    |
| A     | `supplier`                   | `<LB_IP>`                                    |
| A     | `admin`                      | `<LB_IP>`                                    |
| A     | `api`                        | `<LB_IP>`                                    |
| CNAME | `_acme-challenge` 외 다섯 개 | 6단계 `dns-authorizations list` 의 값 그대로 |

인증서가 `ACTIVE` 가 되기까지(DNS 전파 포함) 수십 분 걸릴 수 있다: `gcloud certificate-manager certificates describe cm-cert-cosmecare --project=<PROJECT_ID> --format="value(managed.state)"`.

## 8. 로그인이 되려면 (API 쪽)

- o4o-약국 API 의 CORS · 쿠키 도메인에 cosmecare 가 들어간 변경(o4o-약국 PR #1669)이 **병합 · 배포**돼 있어야 한다. 그 전에는 화면은 열리지만 로그인이 되지 않는다.
- Google: OAuth 클라이언트 「승인된 JavaScript 원본」에 `https://cosmecare.co.kr` · `https://store.cosmecare.co.kr` · `https://supplier.cosmecare.co.kr` · `https://admin.cosmecare.co.kr`.
- 카카오: 교차 도메인 수정(o4o-약국) + 카카오 콘솔 Redirect URI 등록 — `docs/todo/STAGE-1.md` 「확인된 문제」.

## 확인

```bash
for h in cosmecare.co.kr store.cosmecare.co.kr supplier.cosmecare.co.kr admin.cosmecare.co.kr; do curl -s "https://$h/health"; done   # ok main / ok store / ok supplier / ok admin
curl -sI https://www.cosmecare.co.kr/ | grep -i location                                                                            # https://cosmecare.co.kr/
curl -s https://api.cosmecare.co.kr/health
```

배포 workflow 의 Smoke test 도 공개 주소 네 곳의 `/health` 를 확인한다(연결 전이면 경고만).
