# syntax=docker/dockerfile:1

# sokuto の配布イメージに、モデルの 5 つのファイルを足して Cloud Run に載せるイメージを作る。
#
# モデルは名前付きのビルドコンテキスト `model` で渡す。
#   docker buildx build --platform linux/amd64 \
#     --build-context model=<モデルのディレクトリ> \
#     --build-arg MODEL_PRECISION=fp32 .
# 足したファイルは SHA256SUMS.<精度> で検証し、一致しなければビルドを失敗させる。
# 契約 v1 の許可 (`SOKUTO_ALLOW_CONTRACT_V1`) などの実行時の設定は、ここに焼き込まず、デプロイの指定で渡す。

# 配布イメージ。タグではなくダイジェストで固定する。
ARG BASE_IMAGE=ghcr.io/mi-1222/sokuto:0.4.0-beta.1@sha256:2301a7535947a540e1ebf27bb58c0b0129aaed419bb5b615278838d0f4e2df80
FROM ${BASE_IMAGE}

# 検証に使う SHA256SUMS の精度。fp32 または int8。
ARG MODEL_PRECISION=fp32

USER root

# 配布イメージのモデルの置き場 (`SOKUTO_MODEL_DIR`) と、実行ユーザー (jev、UID 10001) の所有に合わせる。
COPY --from=model --chown=10001:10001 \
  model.onnx tokenizer.json tokenizer_config.json config.json calibration.json \
  /models/default/
COPY SHA256SUMS.${MODEL_PRECISION} /tmp/SHA256SUMS

RUN cd /models/default && sha256sum --check --strict /tmp/SHA256SUMS && rm /tmp/SHA256SUMS

USER jev
