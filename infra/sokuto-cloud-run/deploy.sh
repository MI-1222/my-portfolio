#!/usr/bin/env bash
# ==============================================================================
# sokuto-server (FP32 のモデル) を Cloud Run にデプロイする。
#
# 1. linux/amd64 のイメージをビルドし、Artifact Registry に push する。モデルは手元のディレクトリから足す。
# 2. Cloud Run のサービスを認証必須でデプロイする。
#
# 使い方は次のとおり。
#   GCP_PROJECT=<プロジェクト ID> AR_REPOSITORY=<リポジトリ名> \
#   SOKUTO_FP32_MODEL_DIR=<FP32 のモデルのディレクトリ> \
#     ./deploy.sh [--memory 2Gi] [--no-mem-arena] [--dry-run]
#
# プロジェクト ID は、リポジトリに置かず、環境変数で渡す。
# 任意の環境変数: GCP_REGION (既定は asia-northeast1)、SERVICE_NAME (既定は sokuto-fp32)、
# RUNTIME_SERVICE_ACCOUNT (実行用のサービスアカウント。省略すると Compute Engine の既定のものになる)。
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# sokuto の配布の版。Dockerfile の既定のイメージの版と合わせる。
readonly SOKUTO_VERSION="0.4.0-beta.1"

readonly REGION="${GCP_REGION:-asia-northeast1}"
readonly SERVICE_NAME="${SERVICE_NAME:-sokuto-fp32}"

memory="2Gi"
no_mem_arena="false"
dry_run="false"

usage() {
  sed -n '2,16p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
  exit 2
}

# 値を取る引数の値を返す。値が無い、または別の引数である場合は異常終了する。
require_value() {
  if [[ $# -lt 2 || -z "$2" || "$2" == --* ]]; then
    echo "[ERROR] $1 には値が要る。" >&2
    usage
  fi
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --memory)
      require_value "$@"
      memory="$2"
      shift 2
      ;;
    --no-mem-arena)
      no_mem_arena="true"
      shift
      ;;
    --dry-run)
      dry_run="true"
      shift
      ;;
    -h | --help)
      usage
      ;;
    *)
      echo "[ERROR] 未知の引数: $1" >&2
      usage
      ;;
  esac
done

if [[ -z "${GCP_PROJECT:-}" || -z "${AR_REPOSITORY:-}" ]]; then
  echo "[ERROR] 環境変数 GCP_PROJECT と AR_REPOSITORY が要る。" >&2
  usage
fi
if [[ -z "${SOKUTO_FP32_MODEL_DIR:-}" ]]; then
  echo "[ERROR] 環境変数 SOKUTO_FP32_MODEL_DIR (FP32 のモデルのディレクトリ) が要る。" >&2
  usage
fi

readonly IMAGE="${REGION}-docker.pkg.dev/${GCP_PROJECT}/${AR_REPOSITORY}/sokuto:${SOKUTO_VERSION}-fp32"

# 実行するコマンドを表示し、--dry-run でなければ実行する。
run() {
  printf '+'
  printf ' %q' "$@"
  printf '\n'
  if [[ "${dry_run}" != "true" ]]; then
    "$@"
  fi
}

run docker buildx build \
  --platform linux/amd64 \
  --build-context "model=${SOKUTO_FP32_MODEL_DIR}" \
  --tag "${IMAGE}" \
  --push \
  "${SCRIPT_DIR}"

# 契約 v1 の許可は、配布イメージの方針どおり、イメージに焼き込まず実行時に渡す。
env_vars="SOKUTO_ALLOW_CONTRACT_V1=1,SOKUTO_POOL_SIZE=1,SOKUTO_INTRA_THREADS=1,SOKUTO_INTER_THREADS=1"
if [[ "${no_mem_arena}" == "true" ]]; then
  # この環境変数の bool は true か false だけを受け付ける (1 は起動時の引数の検査で拒否される)。
  env_vars="${env_vars},SOKUTO_NO_MEM_ARENA=true"
fi

# トラフィックの分割とタグ付きのリビジョンは使わない (タグ付きのリビジョンのインスタンスは、最大インスタンス数に数えられない)。
# liveness probe は付けない (1 vCPU で推論中に応答が遅れ、再起動されるのを避ける)。
# 課金は、リクエストを処理している間だけ CPU を割り当てる方式 (--cpu-throttling) を明示する。再デプロイで既存の設定が残らないようにする。
deploy_args=(
  --project "${GCP_PROJECT}"
  --region "${REGION}"
  --image "${IMAGE}"
  --execution-environment gen2
  --min-instances 0
  --max-instances 1
  --cpu 1
  --memory "${memory}"
  --cpu-boost
  --cpu-throttling
  --concurrency 4
  --timeout 60
  --port 3000
  --no-allow-unauthenticated
  --set-env-vars "${env_vars}"
  --startup-probe "httpGet.path=/ready,httpGet.port=3000,periodSeconds=5,timeoutSeconds=3,failureThreshold=24"
)
if [[ -n "${RUNTIME_SERVICE_ACCOUNT:-}" ]]; then
  deploy_args+=(--service-account "${RUNTIME_SERVICE_ACCOUNT}")
fi
run gcloud run deploy "${SERVICE_NAME}" "${deploy_args[@]}"
