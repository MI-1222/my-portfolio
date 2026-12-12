# sokuto-server の Cloud Run 構成

`/playground/sokuto/` のライブ推論に使う、`sokuto-server` (Tier 1、FP32) の Cloud Run への載せ方。
sokuto の配布イメージにモデルの 5 つのファイルを足し、認証必須の Cloud Run にデプロイする。呼び出すのはポートフォリオの Worker だけである。

## 置いてあるもの

| ファイル          | 内容                                                                                                                                                                                                                        |
| :---------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Dockerfile`      | 配布イメージ (ダイジェストで固定) に、モデルの `model.onnx`、`tokenizer.json`、`tokenizer_config.json`、`config.json`、`calibration.json` を足す。足したファイルは `SHA256SUMS.fp32` で検証し、不一致ならビルドを失敗させる |
| `SHA256SUMS.fp32` | Tier 1 の FP32 (`modernbert-130m-fp32`) の SHA-256                                                                                                                                                                          |
| `deploy.sh`       | ビルド、Artifact Registry への push、Cloud Run のデプロイ。FP32 専用で、サービス名の既定は `sokuto-fp32`                                                                                                                    |

- FP32 は Hugging Face Hub に公開していない。手元のファイルを `SOKUTO_FP32_MODEL_DIR` で渡す
- 実行時の設定 (契約 v1 の許可など) はイメージに焼き込まず、デプロイの指定で渡す

## 手順

前提として、GCP のプロジェクト、課金、Artifact Registry のリポジトリ、`docker` の認証 (`gcloud auth configure-docker <リージョン>-docker.pkg.dev`) が要る。プロジェクト ID は、リポジトリに置かず、環境変数で渡す。

1. 内容を確かめる (ビルドも push もしない)

   ```sh
   GCP_PROJECT=<プロジェクト ID> AR_REPOSITORY=<リポジトリ名> \
   SOKUTO_FP32_MODEL_DIR=<FP32 のモデルのディレクトリ> \
     ./deploy.sh --dry-run
   ```

2. デプロイする。メモリの既定は `2Gi` (実測のピークは約 1 GiB)。`--no-mem-arena` は `SOKUTO_NO_MEM_ARENA=true` を足す (この環境変数の bool は `true` か `false` だけで、`1` は起動時に拒否される)。実行用のサービスアカウントを分ける場合は、環境変数 `RUNTIME_SERVICE_ACCOUNT` で渡す

   ```sh
   GCP_PROJECT=<プロジェクト ID> AR_REPOSITORY=<リポジトリ名> \
   SOKUTO_FP32_MODEL_DIR=<FP32 のモデルのディレクトリ> \
     ./deploy.sh
   ```

3. 呼び出し用のサービスアカウントに、`roles/run.invoker` だけを与える。認証を付けずに呼ぶと、401 か 403 になり、インスタンスは起動しない

   ```sh
   gcloud run services add-iam-policy-binding <サービス名> \
     --project <プロジェクト ID> --region <リージョン> \
     --member serviceAccount:<サービスアカウントのメール> --role roles/run.invoker
   ```

デプロイの指定は次のとおりである。

- `asia-northeast1`、第 2 世代の実行環境、最小インスタンス数 0、最大インスタンス数 1
- サービス名 `sokuto-fp32` (環境変数 `SERVICE_NAME` で変えられる)
- 1 vCPU、メモリ 2 GiB、起動時の CPU ブースト、同時実行数 4、タイムアウト 60 秒、ポート 3000
- `--no-allow-unauthenticated`
- 課金は、リクエストを処理している間だけ CPU を割り当てる方式 (`--cpu-throttling`)。費用の試算は、この方式を前提にしている
- 環境変数は `SOKUTO_ALLOW_CONTRACT_V1=1`、`SOKUTO_POOL_SIZE=1`、`SOKUTO_INTRA_THREADS=1`、`SOKUTO_INTER_THREADS=1`。`SOKUTO_REFERENCE_TIME` は付けない
- startup probe は HTTP の `/ready` (5 秒ごと、24 回まで)。liveness probe は付けない (1 vCPU で推論中に応答が遅れ、再起動されるのを避ける)
- トラフィックの分割とタグ付きのリビジョンは使わない (タグ付きのリビジョンのインスタンスは、最大インスタンス数に数えられない)

`--platform linux/amd64` でビルドする。

## 手元での動作確認

Apple Silicon の手元では、`linux/arm64` でビルドして `--load` し、`docker run` で `/ready` と判定を確かめる。`SOKUTO_ALLOW_CONTRACT_V1=1` が無いと、契約 v1 のモデルの読み込みを拒否される。ポート 3000 を使うほかのコンテナと重ならないよう、ホスト側のポートは任意に選ぶ。

```sh
docker buildx build --platform linux/arm64 \
  --build-context model=<FP32 のモデルのディレクトリ> \
  --tag sokuto-cloud-run-check --load infra/sokuto-cloud-run

docker run -d --rm --name sokuto-cloud-run-check -p 3100:3000 \
  -e SOKUTO_ALLOW_CONTRACT_V1=1 -e SOKUTO_POOL_SIZE=1 \
  -e SOKUTO_INTRA_THREADS=1 -e SOKUTO_INTER_THREADS=1 \
  sokuto-cloud-run-check

curl -i http://localhost:3100/ready
curl -s http://localhost:3100/v1/systemone -H 'Content-Type: application/json' \
  -d '{"state":"ログインできず、管理画面でエラーが出ている。","questions":{"q1":{"type":"choice","instructions":"障害の重大度を選ぶ。","criteria":{"low":"軽微","high":"重大"}}}}'

docker stop sokuto-cloud-run-check
```

コマンドは、リポジトリのルートで実行する。

## 費用の前提

実測 (2026-12-12、FP32、1 vCPU、メモリ 2 GiB) は次のとおりである。

| 項目                                          | 値                                         |
| :-------------------------------------------- | :----------------------------------------- |
| ピークのメモリ                                | 約 1 GiB (2 GiB の約 50%)                  |
| コールドスタート                              | 約 10.4 秒 (10.392 秒、1 回の計測)         |
| 判定、最大入力 (1,000 文字、3 問、各 16 候補) | 中央値 5.09 秒 (メモリ 4 GiB では 5.86 秒) |
| 判定、短い入力                                | 中央値 0.38 秒                             |

- 最大インスタンス数 1 は、同時に動くインスタンスの上限にすぎず、費用の上限にならない (一時的に超えることがある)。旧構成 (1 vCPU、4 GiB) のインスタンスが 1 か月処理し続けると、無料枠を引いて約 83 USD になる試算だった。2 GiB での再計算はしていない
- 費用の上限は、Worker の Durable Object が持つ 1 日の回数の上限 (起動 30 回、判定 300 回、セッション 100 個。仮の値) で決める。稼働時間の目安は、起動 30 回 (約 312 秒) と判定 300 回の場合で、次のとおりである
  - すべて最大入力: 1 日約 1,840 秒 (月約 5.5 万秒)
  - 短い入力が中心: 1 日約 430 秒 (月約 1.3 万秒)
- どちらも、Cloud Run の無料枠 (月 18 万 vCPU 秒、36 万 GiB 秒) に収まる見込みである。2 GiB の場合、最大入力の月約 5.5 万秒は、約 11 万 GiB 秒にあたる
- 単価と無料枠は第三者の記事の値で、公式の料金ページでは確かめていない。起動時の CPU ブーストの課金は未確認で、仮に 2 倍の CPU が 30 秒続くなら、月に約 0.65 USD が増える
- 予備として、GCP の支出上限 (spend cap budget) を 3 USD 程度に置く。即時には止まらず、超えた分は請求される
- 固定費は Artifact Registry の保管料 (0.5 GB を超えた分に 0.10 USD/GB・月)。古いイメージを消す削除ポリシーを設定する

## 停止の手順

軽い順に並べる。

1. Worker の変数 `SOKUTO_LIVE_ENABLED` を偽にして再デプロイする。API は Cloud Run を呼ばずに 503 を返し、画面は事前計算だけになる
2. サービスアカウントから `roles/run.invoker` を外す。Worker からの呼び出しがすべて拒否される
3. サービスを削除する

   ```sh
   gcloud run services delete <サービス名> --project <プロジェクト ID> --region <リージョン>
   ```

   イメージは Artifact Registry に残る。保管料を止めるには、イメージも削除する
