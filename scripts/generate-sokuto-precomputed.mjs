/**
 * sokuto の Playground の事前計算を作るスクリプト。
 *
 * 手元でビルドした `sokuto-server` を、階層 (Tier 1、Tier 2) ごとに FP32 のモデルで起動し、
 * `src/data/sokuto/samples.ts` の例文を送って、応答を `src/data/sokuto/precomputed.json` に書く。
 * サーバーは、このスクリプトが環境変数を明示して起動し、終わると止める。実行環境の記録が、実際の設定と食い違わないようにするためである。
 *
 * 記録するもの:
 * - sokuto の版とコミット、前処理の基準時刻、機械、サーバーの設定、モデルの名前と `model.onnx` の SHA-256
 * - 例文ごと、階層とゲーティングの設定ごとの、要求と応答
 * - サーバー内の時間。1 回の要求の前後で `/metrics` を読み、増分を求める。1 回の呼び出しを温め (結果に含めない)、
 *   続く `--runs` 回の中央値を使う
 *
 * 同じ要求の応答が回ごとに違えば、失敗する。FP32 の推論は、同じスレッド数で決定的なはずのため。
 * 書き込む前に、結果の検証 (`validatePrecomputed`) と、例文との対応の検査 (`checkCorrespondence`) を行う。
 *
 * 使い方:
 *
 *     pnpm run generate:sokuto \
 *       --server-bin <sokuto-server の実行ファイル> \
 *       --sokuto-version 0.4.0-beta.1 --sokuto-commit <コミット> \
 *       --tier1-model-dir <130M の FP32 のモデルのディレクトリ> \
 *       --tier2-model-dir <310M の FP32 のモデルのディレクトリ>
 *
 * 契約 v1 のモデルは、サーバーの設定 `SOKUTO_ALLOW_CONTRACT_V1=1` を付けて読み込む。
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  medianOf,
  readSummary,
  stripPromptTemplates,
  timingBetween,
} from './lib/sokuto-precompute.mjs';
import { samples } from '../src/data/sokuto/samples.ts';
import {
  checkCorrespondence,
  validatePrecomputed,
} from '../src/lib/sokuto/precomputed.ts';
import {
  availableGatingModes,
  buildRequest,
  toWireBody,
} from '../src/lib/sokuto/request.ts';

/** リポジトリのルート。 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 階層ごとの、記録するモデルの名前。 */
const MODEL_NAMES = { tier1: '130M-FP32', tier2: '310M-FP32' };

/** サーバーが `/ready` に応答するまでの待ち時間の上限 (ミリ秒)。 */
const READY_TIMEOUT_MS = 120_000;

const { values: options } = parseArgs({
  options: {
    'server-bin': { type: 'string' },
    'sokuto-version': { type: 'string' },
    'sokuto-commit': { type: 'string' },
    'tier1-model-dir': { type: 'string' },
    'tier2-model-dir': { type: 'string' },
    'reference-time': { type: 'string', default: '2026-12-12T00:00:00Z' },
    runs: { type: 'string', default: '5' },
    'pool-size': { type: 'string', default: '1' },
    'intra-threads': { type: 'string', default: '4' },
    'inter-threads': { type: 'string', default: '1' },
    'tier1-port': { type: 'string', default: '38101' },
    'tier2-port': { type: 'string', default: '38102' },
    'machine-chip': { type: 'string' },
    out: {
      type: 'string',
      default: path.join(ROOT, 'src/data/sokuto/precomputed.json'),
    },
  },
});

/**
 * 必須の引数を取り出す。
 *
 * @param {string} name 引数の名前。
 * @returns {string} 値。
 * @throws {Error} 指定が無い場合。
 */
function required(name) {
  const value = options[name];
  if (value === undefined || value === '') {
    throw new Error(`--${name} を指定してください。`);
  }
  return value;
}

/**
 * 正の整数の引数を取り出す。
 *
 * @param {string} name 引数の名前。
 * @returns {number} 値。
 * @throws {Error} 正の整数でない場合。
 */
function positiveInteger(name) {
  const value = Number(options[name]);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`--${name} は 1 以上の整数にしてください。`);
  }
  return value;
}

/**
 * ファイルの SHA-256 を、小文字の 16 進数で求める。大きなファイルのため、ストリームで読む。
 *
 * @param {string} filePath ファイルのパス。
 * @returns {Promise<string>} SHA-256。
 */
function sha256OfFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(filePath)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * 実行している機械のチップの名前を返す。macOS 以外では `--machine-chip` が要る。
 *
 * @returns {string} チップの名前。
 */
function machineChip() {
  if (options['machine-chip'] !== undefined) {
    return options['machine-chip'];
  }
  if (process.platform !== 'darwin') {
    throw new Error('macOS 以外では、--machine-chip を指定してください。');
  }
  return execFileSync('sysctl', ['-n', 'machdep.cpu.brand_string'], {
    encoding: 'utf8',
  }).trim();
}

/**
 * `sokuto-server` を起動し、`/ready` が通るまで待つ。
 * 環境は明示した値だけにし、手元の `SOKUTO_*` が混ざらないようにする。
 *
 * @param {string} tier 階層。
 * @param {number} port ポート。
 * @param {string} modelDir モデルのディレクトリ。
 * @returns {Promise<{ base: string, stop: () => Promise<void> }>} サーバーの URL と、止める関数。
 */
async function startServer(tier, port, modelDir) {
  const env = {
    PATH: process.env.PATH ?? '',
    SOKUTO_MODEL_DIR: path.resolve(modelDir),
    SOKUTO_HOST: '127.0.0.1',
    SOKUTO_PORT: String(port),
    SOKUTO_ALLOW_CONTRACT_V1: '1',
    SOKUTO_POOL_SIZE: String(positiveInteger('pool-size')),
    SOKUTO_INTRA_THREADS: String(positiveInteger('intra-threads')),
    SOKUTO_INTER_THREADS: String(positiveInteger('inter-threads')),
    SOKUTO_REFERENCE_TIME: required('reference-time'),
    SOKUTO_MODEL_NAME: `sokuto-${tier}-fp32`,
  };
  const child = spawn(required('server-bin'), [], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let startupLog = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      startupLog += chunk.toString();
    });
  }
  const exited = new Promise((_, reject) => {
    child.once('exit', (code, signal) =>
      reject(
        new Error(
          `${tier} のサーバーが終了しました (code=${code}, signal=${signal})。`,
        ),
      ),
    );
  });
  exited.catch(() => {});

  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    const closed = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    await closed;
    clearTimeout(timer);
  };

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + READY_TIMEOUT_MS;
  try {
    for (;;) {
      if (Date.now() > deadline) {
        throw new Error(
          `${tier} のサーバーが ${READY_TIMEOUT_MS} ms 以内に /ready を返しませんでした。`,
        );
      }
      const ready = await Promise.race([
        fetch(`${base}/ready`).then(
          (response) => response.ok,
          () => false,
        ),
        exited,
      ]);
      if (ready === true) {
        assertServerVersion(tier, startupLog);
        return { base, stop };
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  } catch (error) {
    await stop();
    throw error;
  }
}

/**
 * 起動したサーバーの版が、`--sokuto-version` と一致することを確かめる。
 * サーバーは起動時に `sokuto-server v<版>` をログに出す。取り違えた実行ファイルの結果を、別の版として記録しないための検査である。
 * コミットは、サーバーが報告しないため確かめられない。呼び出し側の指定を信じる。
 *
 * @param {string} tier 階層。
 * @param {string} startupLog サーバーの標準出力と標準エラー出力。
 * @throws {Error} ログに版が無い、または指定と違う場合。
 */
function assertServerVersion(tier, startupLog) {
  const plain = startupLog.replace(/\u001b\[[0-9;]*m/g, '');
  const match = /sokuto-server v(\S+)/.exec(plain);
  const expected = required('sokuto-version');
  if (match === null || match[1] !== expected) {
    throw new Error(
      `${tier} のサーバーの版が、指定 (${expected}) と一致しません (ログ: ${match?.[1] ?? '見つからない'})。`,
    );
  }
}

/**
 * `/metrics` から、`/v1/systemone` の HTTP の処理時間と推論時間の累計を読む。
 *
 * @param {string} base サーバーの URL。
 * @returns {Promise<{ http: { sum: number, count: number }, inference: { sum: number, count: number } }>} 累計。
 */
async function readMetrics(base) {
  const text = await (await fetch(`${base}/metrics`)).text();
  return {
    http: readSummary(text, 'sokuto_http_duration_seconds', {
      endpoint: '/v1/systemone',
    }),
    inference: readSummary(text, 'sokuto_inference_duration_seconds'),
  };
}

/**
 * 要求を 1 回送り、応答と、サーバー内の時間を返す。
 *
 * @param {string} base サーバーの URL。
 * @param {Record<string, unknown>} body 要求の本文。
 * @returns {Promise<{ response: any, timing: { httpMs: number, inferenceMs: number } }>} 応答と時間。
 * @throws {Error} 状態コードが 200 でない場合。
 */
async function judgeOnce(base, body) {
  const before = await readMetrics(base);
  const result = await fetch(`${base}/v1/systemone`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await result.text();
  if (!result.ok) {
    throw new Error(`状態コード ${result.status}: ${text.slice(0, 300)}`);
  }
  const after = await readMetrics(base);
  return { response: JSON.parse(text), timing: timingBetween(before, after) };
}

/**
 * 1 つの要求を、温めてから `runs` 回送り、応答と中央値の時間を返す。
 *
 * @param {string} base サーバーの URL。
 * @param {import('../src/lib/sokuto/types').JudgeRequest} request 要求。
 * @param {number} runs 測る回数。
 * @returns {Promise<{ response: any, timing: { httpMs: number, inferenceMs: number, runs: number } }>} 結果。
 * @throws {Error} 回ごとの応答が一致しない場合。
 */
async function measure(base, request, runs) {
  const body = toWireBody(request);
  const warm = await judgeOnce(base, body);
  const reference = JSON.stringify(warm.response);
  const httpTimes = [];
  const inferenceTimes = [];
  for (let run = 0; run < runs; run += 1) {
    const { response, timing } = await judgeOnce(base, body);
    if (JSON.stringify(response) !== reference) {
      throw new Error('同じ要求の応答が、回ごとに一致しませんでした。');
    }
    httpTimes.push(timing.httpMs);
    inferenceTimes.push(timing.inferenceMs);
  }
  return {
    response: warm.response,
    timing: {
      httpMs: medianOf(httpTimes),
      inferenceMs: medianOf(inferenceTimes),
      runs,
    },
  };
}

/** 全体の処理。 */
async function main() {
  const runs = positiveInteger('runs');
  const tiers = [
    {
      tier: 'tier1',
      port: positiveInteger('tier1-port'),
      modelDir: required('tier1-model-dir'),
    },
    {
      tier: 'tier2',
      port: positiveInteger('tier2-port'),
      modelDir: required('tier2-model-dir'),
    },
  ];

  const models = {};
  const results = [];
  for (const { tier, port, modelDir } of tiers) {
    const sha256 = await sha256OfFile(path.join(modelDir, 'model.onnx'));
    models[tier] = { name: MODEL_NAMES[tier], precision: 'FP32', sha256 };

    const server = await startServer(tier, port, modelDir);
    try {
      for (const sample of samples) {
        for (const gatingMode of availableGatingModes(tier)) {
          const request = buildRequest(sample, tier, gatingMode);
          let measured;
          try {
            measured = await measure(server.base, request, runs);
          } catch (error) {
            throw new Error(
              `例文 ${sample.id} の ${tier} / ${gatingMode} で失敗: ${error instanceof Error ? error.message : error}`,
            );
          }
          results.push({
            sampleId: sample.id,
            gatingMode,
            request,
            response: stripPromptTemplates(measured.response),
            timing: measured.timing,
          });
          process.stdout.write(
            `${tier} / ${gatingMode} / ${sample.id}: HTTP ${measured.timing.httpMs} ms、推論 ${measured.timing.inferenceMs} ms\n`,
          );
        }
      }
    } finally {
      await server.stop();
    }
  }

  const data = {
    schemaVersion: 1,
    meta: {
      sokuto: {
        version: required('sokuto-version'),
        commit: required('sokuto-commit'),
      },
      referenceTime: required('reference-time'),
      machine: {
        chip: machineChip(),
        os: process.platform === 'darwin' ? 'macOS' : process.platform,
        arch: process.arch,
      },
      server: {
        poolSize: positiveInteger('pool-size'),
        intraThreads: positiveInteger('intra-threads'),
        interThreads: positiveInteger('inter-threads'),
      },
      models,
    },
    results,
  };

  const validated = validatePrecomputed(data);
  const problems = checkCorrespondence(validated, samples);
  if (problems.length > 0) {
    throw new Error(`例文との対応に問題があります: ${problems.join(' / ')}`);
  }

  const outPath = path.resolve(options.out);
  await writeFile(outPath, `${JSON.stringify(validated, null, 2)}\n`);
  execFileSync('pnpm', ['exec', 'prettier', '--write', outPath], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  process.stdout.write(
    `${results.length} 件の結果を ${outPath} に書き込みました。\n`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
