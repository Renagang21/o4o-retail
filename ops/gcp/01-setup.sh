#!/usr/bin/env bash
# O4O Retail 운영환경 1단계 구축 (DEPLOY-O4O-RETAIL-V1 5장 1~7·9)
# - Google Cloud 콘솔의 Cloud Shell 에서, 프로젝트 소유자 계정으로 실행한다.
# - 여러 번 실행해도 된다: 이미 있는 자원은 건너뛴다.
# - 비밀값(DB 비밀번호·로그인 서명 키)은 여기서 만들어 Secret Manager 에 바로 넣는다. 화면에 출력하지 않는다.
# - 약국 프로젝트는 건드리지 않는다. 아래 PROJECT 하나만 다룬다.
set -euo pipefail

# 프로젝트는 Cloud Shell 에서 선택한 프로젝트를 쓴다(저장소에 프로젝트 ID 를 두지 않는다). 시작 전에 확인을 받는다.
PROJECT="${PROJECT:-$(gcloud config get-value project 2>/dev/null)}"
if [ -z "$PROJECT" ]; then echo "Cloud Shell 위쪽에서 Retail 프로젝트를 선택한 뒤 다시 실행하세요."; exit 1; fi
read -r -p "프로젝트 '${PROJECT}' 에 O4O Retail 운영 자원을 만듭니다. 맞으면 yes 입력: " ok </dev/tty
[ "$ok" = "yes" ] || { echo "중단했습니다."; exit 1; }
REGION=asia-northeast3
GH_REPO=Renagang21/o4o-retail  # 공개 저장소
GH_REPO_ID=1486506487
SQL_INSTANCE=o4o-retail-db
PRIVATE_BUCKET="${PROJECT}-private"
PUBLIC_BUCKET="${PROJECT}-public"
DOMAINS="o4o-retail.co.kr,www.o4o-retail.co.kr,pub.o4o-retail.co.kr"

RUN_SA="o4o-retail-run@${PROJECT}.iam.gserviceaccount.com"
DEPLOY_SA="o4o-retail-deploy@${PROJECT}.iam.gserviceaccount.com"
SCHED_SA="o4o-retail-scheduler@${PROJECT}.iam.gserviceaccount.com"

step() { echo; echo "=== $* ==="; }
quiet() { "$@" >/dev/null 2>&1; }

gcloud config set project "$PROJECT" >/dev/null 2>&1
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')

step "0. 결제 연결 확인"
if [ "$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)')" != "True" ]; then
  echo "이 프로젝트에 결제 계정이 연결되어 있지 않습니다. 콘솔 → 결제에서 연결한 뒤 다시 실행하세요."
  exit 1
fi
echo "결제 연결됨"

step "1. API 켜기 (몇 분 걸릴 수 있음)"
gcloud services enable \
  run.googleapis.com sqladmin.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com iam.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com compute.googleapis.com \
  storage.googleapis.com speech.googleapis.com texttospeech.googleapis.com \
  cloudresourcemanager.googleapis.com

step "2. Artifact Registry 저장소"
if ! quiet gcloud artifacts repositories describe o4o-retail --location="$REGION"; then
  gcloud artifacts repositories create o4o-retail --repository-format=docker --location="$REGION" \
    --description="O4O Retail 배포 이미지"
fi
cat > /tmp/o4o-ar-policy.json <<'EOF'
[
  {"name": "keep-recent-10", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 10}},
  {"name": "delete-older-30d", "action": {"type": "Delete"}, "condition": {"tagState": "ANY", "olderThan": "30d"}}
]
EOF
gcloud artifacts repositories set-cleanup-policies o4o-retail --location="$REGION" \
  --policy=/tmp/o4o-ar-policy.json --no-dry-run >/dev/null
echo "정리 정책: 최근 10개 보존, 30일 지난 나머지 삭제"

step "3. Cloud SQL (처음 만들 때 10분 안팎 걸림)"
if ! quiet gcloud sql instances describe "$SQL_INSTANCE"; then
  # 백업 03:00 KST(18:00 UTC), 유지보수 월요일 04:00 KST(일요일 19:00 UTC)
  gcloud sql instances create "$SQL_INSTANCE" \
    --database-version=POSTGRES_16 --edition=ENTERPRISE --tier=db-f1-micro \
    --region="$REGION" --availability-type=zonal \
    --storage-type=SSD --storage-size=10 --storage-auto-increase \
    --backup-start-time=18:00 --retained-backups-count=7 \
    --enable-point-in-time-recovery --retained-transaction-log-days=7 \
    --maintenance-window-day=SUN --maintenance-window-hour=19 \
    --deletion-protection
fi
if ! quiet gcloud sql databases describe retail --instance="$SQL_INSTANCE"; then
  gcloud sql databases create retail --instance="$SQL_INSTANCE"
fi

step "4. DB 사용자·Secret Manager"
if ! quiet gcloud secrets describe retail-database-url; then
  DB_PASS=$(openssl rand -hex 24)
  if quiet gcloud sql users describe retail --instance="$SQL_INSTANCE"; then
    gcloud sql users set-password retail --instance="$SQL_INSTANCE" --password="$DB_PASS" >/dev/null
  else
    gcloud sql users create retail --instance="$SQL_INSTANCE" --password="$DB_PASS" >/dev/null
  fi
  printf 'postgres://retail:%s@/retail?host=/cloudsql/%s:%s:%s' "$DB_PASS" "$PROJECT" "$REGION" "$SQL_INSTANCE" |
    gcloud secrets create retail-database-url --replication-policy=user-managed --locations="$REGION" --data-file=- >/dev/null
  unset DB_PASS
  echo "retail-database-url 만듦 (DB 비밀번호는 출력하지 않음)"
else
  echo "retail-database-url 이미 있음"
fi
if ! quiet gcloud secrets describe retail-auth-secret; then
  # 운영 중 바꾸면 모든 로그인·외부 AI 토큰이 끊긴다. 유출 때만 교체.
  openssl rand -hex 32 | tr -d '\n' |
    gcloud secrets create retail-auth-secret --replication-policy=user-managed --locations="$REGION" --data-file=- >/dev/null
  echo "retail-auth-secret 만듦"
else
  echo "retail-auth-secret 이미 있음"
fi

step "5. GCS 버킷 2개 (서울·균일 권한·공개 차단·소프트 삭제 7일)"
for b in "$PRIVATE_BUCKET" "$PUBLIC_BUCKET"; do
  if ! quiet gcloud storage buckets describe "gs://$b"; then
    gcloud storage buckets create "gs://$b" --location="$REGION" \
      --uniform-bucket-level-access --public-access-prevention --soft-delete-duration=7d
  fi
done

step "6. 서비스 계정·권한"
for sa in run:"O4O Retail 실행" deploy:"O4O Retail GitHub 배포" scheduler:"O4O Retail 정기 작업 실행"; do
  name="o4o-retail-${sa%%:*}"
  if ! quiet gcloud iam service-accounts describe "${name}@${PROJECT}.iam.gserviceaccount.com"; then
    gcloud iam service-accounts create "$name" --display-name="${sa#*:}"
  fi
done
bind_project() { gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$1" --role="$2" --condition=None >/dev/null; }

# 실행 계정: DB 접속, 비밀값 2개, 버킷 2개, 음성 인식
bind_project "$RUN_SA" roles/cloudsql.client
bind_project "$RUN_SA" roles/speech.client
for s in retail-database-url retail-auth-secret; do
  gcloud secrets add-iam-policy-binding "$s" --member="serviceAccount:$RUN_SA" --role=roles/secretmanager.secretAccessor >/dev/null
done
for b in "$PRIVATE_BUCKET" "$PUBLIC_BUCKET"; do
  gcloud storage buckets add-iam-policy-binding "gs://$b" --member="serviceAccount:$RUN_SA" --role=roles/storage.objectAdmin >/dev/null
done

# 배포 계정: 이미지 올리기(저장소 한정), Cloud Run 배포, 실행 계정으로 실행시키기(그 계정 한정)
# run.admin: 첫 배포의 공개 접근 허용(--allow-unauthenticated)이 IAM 정책 설정 권한을 요구한다.
gcloud artifacts repositories add-iam-policy-binding o4o-retail --location="$REGION" \
  --member="serviceAccount:$DEPLOY_SA" --role=roles/artifactregistry.writer >/dev/null
bind_project "$DEPLOY_SA" roles/run.admin
gcloud iam service-accounts add-iam-policy-binding "$RUN_SA" \
  --member="serviceAccount:$DEPLOY_SA" --role=roles/iam.serviceAccountUser >/dev/null
echo "권한 설정 완료 (정기 작업 실행 권한은 첫 배포 뒤 2단계 스크립트에서)"

step "7. GitHub 배포 인증 (WIF: 이 저장소·main·production 환경만)"
if ! quiet gcloud iam workload-identity-pools describe github --location=global; then
  gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
fi
if ! quiet gcloud iam workload-identity-pools providers describe o4o-retail --workload-identity-pool=github --location=global; then
  gcloud iam workload-identity-pools providers create-oidc o4o-retail \
    --workload-identity-pool=github --location=global \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref,attribute.environment=assertion.environment" \
    --attribute-condition="assertion.repository_id == '${GH_REPO_ID}' && assertion.ref == 'refs/heads/main' && assertion.environment == 'production'"
fi
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository_id/${GH_REPO_ID}" >/dev/null
WIF_PROVIDER="projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/providers/o4o-retail"

step "9. 부하분산기 (고정 IP·인증서·www 이동·HTTP→HTTPS)"
quiet gcloud compute addresses describe o4o-retail-ip --global ||
  gcloud compute addresses create o4o-retail-ip --global --ip-version=IPV4
quiet gcloud compute network-endpoint-groups describe o4o-retail-neg --region="$REGION" ||
  gcloud compute network-endpoint-groups create o4o-retail-neg --region="$REGION" \
    --network-endpoint-type=serverless --cloud-run-service=o4o-retail
if ! quiet gcloud compute backend-services describe o4o-retail-backend --global; then
  gcloud compute backend-services create o4o-retail-backend --global --load-balancing-scheme=EXTERNAL_MANAGED
  gcloud compute backend-services add-backend o4o-retail-backend --global \
    --network-endpoint-group=o4o-retail-neg --network-endpoint-group-region="$REGION"
fi
cat > /tmp/o4o-urlmap.yaml <<EOF
name: o4o-retail-urlmap
defaultService: https://www.googleapis.com/compute/v1/projects/${PROJECT}/global/backendServices/o4o-retail-backend
hostRules:
- hosts: ['www.o4o-retail.co.kr']
  pathMatcher: www
pathMatchers:
- name: www
  defaultUrlRedirect:
    hostRedirect: o4o-retail.co.kr
    httpsRedirect: true
    redirectResponseCode: MOVED_PERMANENTLY_DEFAULT
    stripQuery: false
EOF
gcloud compute url-maps import o4o-retail-urlmap --global --source=/tmp/o4o-urlmap.yaml --quiet >/dev/null
quiet gcloud compute ssl-certificates describe o4o-retail-cert --global ||
  gcloud compute ssl-certificates create o4o-retail-cert --global --domains="$DOMAINS"
quiet gcloud compute ssl-policies describe o4o-retail-tls --global ||
  gcloud compute ssl-policies create o4o-retail-tls --global --profile=MODERN --min-tls-version=1.2
quiet gcloud compute target-https-proxies describe o4o-retail-https --global ||
  gcloud compute target-https-proxies create o4o-retail-https --global \
    --url-map=o4o-retail-urlmap --ssl-certificates=o4o-retail-cert --ssl-policy=o4o-retail-tls
quiet gcloud compute forwarding-rules describe o4o-retail-https-rule --global ||
  gcloud compute forwarding-rules create o4o-retail-https-rule --global \
    --load-balancing-scheme=EXTERNAL_MANAGED --address=o4o-retail-ip \
    --target-https-proxy=o4o-retail-https --ports=443
# HTTP(80) 는 HTTPS 로 이동만
cat > /tmp/o4o-http-redirect.yaml <<'EOF'
name: o4o-retail-http-redirect
defaultUrlRedirect:
  httpsRedirect: true
  redirectResponseCode: MOVED_PERMANENTLY_DEFAULT
  stripQuery: false
EOF
gcloud compute url-maps import o4o-retail-http-redirect --global --source=/tmp/o4o-http-redirect.yaml --quiet >/dev/null
quiet gcloud compute target-http-proxies describe o4o-retail-http --global ||
  gcloud compute target-http-proxies create o4o-retail-http --global --url-map=o4o-retail-http-redirect
quiet gcloud compute forwarding-rules describe o4o-retail-http-rule --global ||
  gcloud compute forwarding-rules create o4o-retail-http-rule --global \
    --load-balancing-scheme=EXTERNAL_MANAGED --address=o4o-retail-ip \
    --target-http-proxy=o4o-retail-http --ports=80
LB_IP=$(gcloud compute addresses describe o4o-retail-ip --global --format='value(address)')

step "완료 — 아래 내용을 병합·배포 세션에 그대로 알려 주세요 (비밀값 없음)"
cat <<EOF
[GitHub 저장소 변수]
GCP_PROJECT_ID=${PROJECT}
GCP_REGION=${REGION}
GCP_SQL_INSTANCE=${SQL_INSTANCE}
GCP_WIF_PROVIDER=${WIF_PROVIDER}
GCP_DEPLOY_SA=${DEPLOY_SA}
GCS_PRIVATE_BUCKET=${PRIVATE_BUCKET}
GCS_PUBLIC_BUCKET=${PUBLIC_BUCKET}

[DNS: 도메인 등록 업체에 A 레코드 3개]
o4o-retail.co.kr      A  ${LB_IP}
www.o4o-retail.co.kr  A  ${LB_IP}
pub.o4o-retail.co.kr  A  ${LB_IP}
EOF
