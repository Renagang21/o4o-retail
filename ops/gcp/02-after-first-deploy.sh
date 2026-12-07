#!/usr/bin/env bash
# O4O Retail 운영환경 2단계 (DEPLOY-O4O-RETAIL-V1 5장 11)
# - 첫 deploy 워크플로가 Cloud Run 작업(o4o-retail-billing-renew·o4o-retail-storage-purge)을 만든 뒤 실행한다.
# - Cloud Shell 에서, 프로젝트 소유자 계정으로. 여러 번 실행해도 된다.
set -euo pipefail

# 프로젝트는 Cloud Shell 에서 선택한 프로젝트를 쓴다(저장소에 프로젝트 ID 를 두지 않는다). 시작 전에 확인을 받는다.
PROJECT="${PROJECT:-$(gcloud config get-value project 2>/dev/null)}"
if [ -z "$PROJECT" ]; then echo "Cloud Shell 위쪽에서 Retail 프로젝트를 선택한 뒤 다시 실행하세요."; exit 1; fi
read -r -p "프로젝트 '${PROJECT}' 에 O4O Retail 운영 자원을 만듭니다. 맞으면 yes 입력: " ok </dev/tty
[ "$ok" = "yes" ] || { echo "중단했습니다."; exit 1; }
REGION=asia-northeast3
SCHED_SA="o4o-retail-scheduler@${PROJECT}.iam.gserviceaccount.com"

gcloud config set project "$PROJECT" >/dev/null 2>&1

for job in o4o-retail-billing-renew o4o-retail-storage-purge; do
  if ! gcloud run jobs describe "$job" --region="$REGION" >/dev/null 2>&1; then
    echo "작업 $job 이 아직 없습니다. GitHub 에서 deploy 워크플로를 먼저 실행하세요."
    exit 1
  fi
  # 정기 작업 계정은 이 작업 실행만 할 수 있다
  gcloud run jobs add-iam-policy-binding "$job" --region="$REGION" \
    --member="serviceAccount:$SCHED_SA" --role=roles/run.invoker >/dev/null
done

schedule() { # 이름 시각(cron, KST) 작업
  local uri="https://run.googleapis.com/v2/projects/${PROJECT}/locations/${REGION}/jobs/$3:run"
  if gcloud scheduler jobs describe "$1" --location="$REGION" >/dev/null 2>&1; then
    gcloud scheduler jobs update http "$1" --location="$REGION" --schedule="$2" --time-zone=Asia/Seoul \
      --uri="$uri" --http-method=POST --oauth-service-account-email="$SCHED_SA" >/dev/null
  else
    gcloud scheduler jobs create http "$1" --location="$REGION" --schedule="$2" --time-zone=Asia/Seoul \
      --uri="$uri" --http-method=POST --oauth-service-account-email="$SCHED_SA" \
      --oauth-token-scope=https://www.googleapis.com/auth/cloud-platform >/dev/null
  fi
  echo "등록: $1 ($2 KST)"
}
schedule o4o-retail-billing-renew-daily "10 4 * * *" o4o-retail-billing-renew
schedule o4o-retail-storage-purge-daily "40 4 * * *" o4o-retail-storage-purge

echo
echo "인증서 상태(ACTIVE 가 되어야 https 접속 가능, DNS 연결 뒤 수십 분~수 시간):"
gcloud compute ssl-certificates describe o4o-retail-cert --global --format='value(managed.status, managed.domainStatus)'
