/**
 * ブラウザの WASM で推論する判定のエンジン。
 *
 * 前処理と後処理は `sokuto-wasm` (Rust)、モデルの forward は onnxruntime-web が受け持つ。
 * どちらもブラウザ固有の部品のため、このモジュールは、最小の形の依存として受け取る。
 * 入力の検査と、`sokuto-wasm` の結果の組み立てだけを、ここで行う。
 */
import type { SokutoEngine } from './engine';
import type { JudgeRequest, JudgeResult, SystemOneResponse } from './types';

/** `sokuto-wasm` の `PreparedRequest` のうち、このモジュールが使う部分。 */
export interface WasmPrepared {
  /** 質問の数。 */
  readonly length: number;
  questionId(index: number): string;
  inputIds(index: number): BigInt64Array;
  attentionMask(index: number): BigInt64Array;
  opIndices(index: number): BigInt64Array;
  /** 質問の型の番号。モデルが `question_type` の入力を持つ場合にだけ使う。 */
  questionType(index: number): bigint;
  /** 使い終えたら解放する。 */
  free(): void;
}

/** `sokuto-wasm` の `SokutoPipeline` のうち、このモジュールが使う部分。 */
export interface WasmPipeline {
  prepare(stateJson: string, questionsJson: string): WasmPrepared;
  /** 質問の順に連結したロジットから、`answers`、`usage`、`routing` を持つ JSON 文字列を返す。 */
  finish(prepared: WasmPrepared, logits: Float32Array): string;
}

/**
 * 質問 1 つ分の forward の入力。
 * forward は、バッファを Worker に転送して使えなくすることがある。呼び出し側は、入力を再び読まない。
 */
export interface ForwardInput {
  readonly inputIds: BigInt64Array;
  readonly attentionMask: BigInt64Array;
  readonly opIndices: BigInt64Array;
  readonly questionType: bigint;
}

/**
 * モデルの forward。質問 1 つ分の入力から、候補ごとのロジットを返す。
 * 要素数は `opIndices` の長さと等しい。
 */
export type WasmForward = (input: ForwardInput) => Promise<Float32Array>;

/** エンジンを作るときの依存と設定。 */
export interface WasmEngineOptions {
  readonly pipeline: WasmPipeline;
  readonly forward: WasmForward;
  /** 応答の `model` に入れる表示名。 */
  readonly modelLabel: string;
  /** 時刻 (ミリ秒) を返す関数。段階ごとの時間を測る。既定は `performance.now`。 */
  readonly now?: () => number;
  /** 質問 1 つあたりの系列長 (トークン数) の上限。既定は {@link DEFAULT_MAX_SEQUENCE_LENGTH}。 */
  readonly maxSequenceLength?: number;
}

/**
 * 質問 1 つあたりの系列長 (トークン数) の既定の上限。
 *
 * Playground の入力規則 (`SOKUTO_INPUT_LIMITS`) の最大の入力 (State 1,000 文字、候補 16 個) で、
 * 質問 1 つの系列長は 528 だった。それを収めたうえで、約 2 倍の余裕を持たせた値である。
 * 実ブラウザでの forward は、系列長にほぼ比例し、1 トークンあたり約 0.9ms (4 スレッド) から約 3.4ms (1 スレッド) だった。
 */
export const DEFAULT_MAX_SEQUENCE_LENGTH = 1024;

/** エンジンの失敗の種別。 */
export type WasmEngineErrorKind =
  /** WASM モードが対応しない階層 (Tier 1 だけを推論する)。 */
  | 'unsupported-tier'
  /** WASM モードが対応しない、ゲーティングの指定。 */
  | 'unsupported-gating'
  /** 入力が長く、系列長の上限を超える。 */
  | 'too-long'
  /** `sokuto-wasm` が入力を拒否した、または失敗した。 */
  | 'pipeline'
  /** forward の出力が、期待した形でない。 */
  | 'invalid-output';

/** WASM のエンジンの失敗を表す例外。 */
export class WasmEngineError extends Error {
  readonly kind: WasmEngineErrorKind;

  constructor(kind: WasmEngineErrorKind, message: string) {
    super(message);
    this.name = 'WasmEngineError';
    this.kind = kind;
  }
}

/**
 * WASM のエンジンを作る。
 *
 * `judge` は、次の順に処理する。
 * 1. 要求の検査。`tier` が `tier1` でない、または `gating` がある場合は拒否する。
 * 2. 前処理 (`prepare`)。質問ごとの系列長が上限を超える場合は、forward の前に拒否する。
 * 3. 質問ごとの forward。質問の順に 1 つずつ実行する。
 * 4. 後処理 (`finish`)。結果の JSON を、判定の応答にする。
 *
 * 同時に呼ばれた場合は、呼ばれた順に 1 つずつ処理する (セッションを並行して使わない)。
 * 前処理の結果は、成功しても失敗しても解放する。
 *
 * @param options 依存と設定。
 * @returns エンジン。失敗は {@link WasmEngineError} で拒否する。
 * @throws {RangeError} `maxSequenceLength` が 1 以上の整数でない場合。
 */
export function createWasmEngine(options: WasmEngineOptions): SokutoEngine {
  const now = options.now ?? (() => performance.now());
  const maxSequenceLength =
    options.maxSequenceLength ?? DEFAULT_MAX_SEQUENCE_LENGTH;
  if (!Number.isInteger(maxSequenceLength) || maxSequenceLength < 1) {
    throw new RangeError(
      `maxSequenceLength (${maxSequenceLength}) が 1 以上の整数ではありません。`,
    );
  }
  /** 直前までの判定の完了。次の判定は、これが終わってから始める。 */
  let queue: Promise<unknown> = Promise.resolve();

  const run = async (request: JudgeRequest): Promise<JudgeResult> => {
    assertSupported(request);

    const prepareStart = now();
    const prepared = callPipeline(() =>
      options.pipeline.prepare(
        JSON.stringify(request.state),
        JSON.stringify(request.questions),
      ),
    );
    try {
      const prepareEnd = now();
      assertSequenceLengths(prepared, maxSequenceLength);

      const forwardStart = now();
      const logits = await runForward(prepared, options.forward);
      const forwardEnd = now();

      const output = callPipeline(() =>
        options.pipeline.finish(prepared, logits),
      );
      const finishEnd = now();
      return {
        response: toResponse(output, options.modelLabel),
        timing: null,
        phases: {
          prepareMs: prepareEnd - prepareStart,
          forwardMs: forwardEnd - forwardStart,
          finishMs: finishEnd - forwardEnd,
        },
      };
    } finally {
      prepared.free();
    }
  };

  return {
    id: 'wasm',
    judge(request) {
      const result = queue.then(() => run(request));
      // 失敗しても、後続の判定を止めない。
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

/** WASM モードが対応しない要求を拒否する。 */
function assertSupported(request: JudgeRequest): void {
  if (request.tier !== 'tier1') {
    throw new WasmEngineError(
      'unsupported-tier',
      'WASM モードは Tier 1 だけに対応します。',
    );
  }
  if (request.gating !== undefined) {
    throw new WasmEngineError(
      'unsupported-gating',
      'WASM モードは、ゲーティングの指定に対応しません。',
    );
  }
}

/** `sokuto-wasm` の呼び出しの失敗を、{@link WasmEngineError} にして投げ直す。 */
function callPipeline<T>(call: () => T): T {
  try {
    return call();
  } catch (error) {
    // wasm-bindgen は、`Result` の `Err` を文字列や `Error` の例外にする。
    const message = error instanceof Error ? error.message : String(error);
    throw new WasmEngineError('pipeline', message);
  }
}

/** 系列長が上限を超える質問があれば、forward の前に拒否する。 */
function assertSequenceLengths(
  prepared: WasmPrepared,
  maxSequenceLength: number,
): void {
  for (let index = 0; index < prepared.length; index += 1) {
    const length = prepared.inputIds(index).length;
    if (length > maxSequenceLength) {
      throw new WasmEngineError(
        'too-long',
        `質問 '${prepared.questionId(index)}' の系列長 (${length}) が、上限 (${maxSequenceLength}) を超えています。入力を短くしてください。`,
      );
    }
  }
}

/** 質問の順に forward を実行し、ロジットを連結して返す。 */
async function runForward(
  prepared: WasmPrepared,
  forward: WasmForward,
): Promise<Float32Array> {
  const parts: Float32Array[] = [];
  let total = 0;
  for (let index = 0; index < prepared.length; index += 1) {
    const opIndices = prepared.opIndices(index);
    // forward は入力のバッファを Worker に転送することがあり、転送すると長さが 0 になる。先に控える。
    const candidateCount = opIndices.length;
    const logits = await forward({
      inputIds: prepared.inputIds(index),
      attentionMask: prepared.attentionMask(index),
      opIndices,
      questionType: prepared.questionType(index),
    });
    if (logits.length !== candidateCount) {
      throw new WasmEngineError(
        'invalid-output',
        `質問 '${prepared.questionId(index)}' のロジットの数 (${logits.length}) が、候補の数 (${candidateCount}) と一致しません。`,
      );
    }
    if (!logits.every(Number.isFinite)) {
      throw new WasmEngineError(
        'invalid-output',
        `質問 '${prepared.questionId(index)}' のロジットに、有限でない値 (NaN、Infinity) が含まれます。`,
      );
    }
    parts.push(logits);
    total += logits.length;
  }
  const joined = new Float32Array(total);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

/** 値が、配列でないオブジェクトか。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `finish` の出力 (JSON 文字列) を、判定の応答にする。 */
function toResponse(output: string, modelLabel: string): SystemOneResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new WasmEngineError(
      'invalid-output',
      '後処理の出力が JSON として解析できません。',
    );
  }
  if (
    !isRecord(parsed) ||
    !isRecord(parsed.answers) ||
    !isRecord(parsed.usage) ||
    !Number.isFinite(parsed.usage.input_tokens) ||
    !Number.isFinite(parsed.usage.output_tokens)
  ) {
    throw new WasmEngineError(
      'invalid-output',
      '後処理の出力に、answers と、数値の usage (input_tokens、output_tokens) がありません。',
    );
  }
  return {
    model: modelLabel,
    answers: parsed.answers as SystemOneResponse['answers'],
    usage: parsed.usage as SystemOneResponse['usage'],
    ...(isRecord(parsed.routing)
      ? { routing: parsed.routing as unknown as SystemOneResponse['routing'] }
      : {}),
  };
}
