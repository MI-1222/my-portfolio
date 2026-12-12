#!/usr/bin/env bash
# ==============================================================================
# sokuto-server を Cloud Run にデプロイする。
#
# 1. モデルのディレクトリを用意する。fp32 は手元のファイル、int8 は Hugging Face Hub のリビジョンから取得する。
# 2. linux/amd64 のイメージをビルドし、Artifact Registry に push する。
# 3. Cloud Run のサービスを認証必須でデプロイする。
#
# 使い方は次のとおり。
#   GCP_PROJECT=<プロジェクト ID> AR_REPOSITORY=<リポジトリ名> \
#   SOKUTO_FP32_MODEL_DIR=<FP32 のモデルのディレクトリ> \
#     ./deploy.sh --model fp32 [--memory 4Gi] [--no-mem-arena] [--dry-run]
#
# プロジェクト ID は、リポジトリに置かず、環境変数で渡す。
# 任意の環境変数: GCP_REGION (既定は asia-northeast1)、SERVICE_NAME (既定は sokuto)、
# RUNTIME_SERVICE_ACCOUNT (実行用のサービスアカウント。省略すると Compute Engine の既定のものになる)。
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# sokuto の配布の版。Dockerfile の既定のイメージの版と合わせる。
readonly SOKUTO_VERSION="0.4.0-beta.1"
# INT8 のモデルを取得する Hugging Face Hub のリポジトリとリビジョン。
readonly INT8_REPO="MI-1222/sokuto-ja-130m-int8"
readonly INT8_REVISION="bd7b27daad8b561c24709b97c85408608079c3bf"
readonly MODEL_FILES=(model.onnx tokenizer.json tokenizer_config.json config.json calibration.json)

readonly REGION="${GCP_REGION:-asia-northeast1}"
readonly SERVICE_NAME="${SERVICE_NAME:-sokuto}"

precision=""
memory="4Gi"
no_mem_arena="false"
dry_run="false"

usage() {
  sed -n '2,18p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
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
    --model)
      require_value "$@"
      precision="$2"
      shift 2
      ;;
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

if [[ "${precision}" != "fp32" && "${precision}" != "int8" ]]; then
  echo "[ERROR] --model には fp32 か int8 を指定する。" >&2
  usage
fi
if [[ -z "${GCP_PROJECT:-}" || -z "${AR_REPOSITORY:-}" ]]; then
  echo "[ERROR] 環境変数 GCP_PROJECT と AR_REPOSITORY が要る。" >&2
  usage
fi
if [[ "${precision}" == "fp32" && -z "${SOKUTO_FP32_MODEL_DIR:-}" ]]; then
  echo "[ERROR] fp32 には環境変数 SOKUTO_FP32_MODEL_DIR (モデルのディレクトリ) が要る。" >&2
  usage
fi

readonly IMAGE="${REGION}-docker.pkg.dev/${GCP_PROJECT}/${AR_REPOSITORY}/sokuto:${SOKUTO_VERSION}-${precision}"

# 実行するコマンドを表示し、--dry-run でなければ実行する。
run() {
  printf '+'
  printf ' %q' "$@"
  printf '\n'
  if [[ "${dry_run}" != "true" ]]; then
    "$@"
  fi
}

# Hub の固定したリビジョンから INT8 のモデルを取得する。取得したファイルの検証は、Dockerfile の SHA256SUMS が行う。
fetch_int8_model() {
  local dest="$1"
  local file
  for file in "${MODEL_FILES[@]}"; do
    run curl --fail --silent --show-error --location --retry 3 \
      --output "${dest}/${file}" \
      "https://huggingface.co/${INT8_REPO}/resolve/${INT8_REVISION}/${file}"
  done
}

work_dir="$(mktemp -d)"
trap 'rm -rf "${work_dir}"' EXIT

if [[ "${precision}" == "fp32" ]]; then
  model_dir="${SOKUTO_FP32_MODEL_DIR}"
else
  model_dir="${work_dir}/model"
  mkdir -p "${model_dir}"
  fetch_int8_model "${model_dir}"
fi

run docker buildx build \
  --platform linux/amd64 \
  --build-context "model=${model_dir}" \
  --build-arg "MODEL_PRECISION=${precision}" \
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
