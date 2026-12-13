/**
 * onnxruntime-web による forward の組み立て。
 *
 * onnxruntime-web は依存に持たず、`/demos/` に置いた配布物を動的に読み込む。
 * そのため、型は、ここで使う部分だけを最小の形で定義する。
 */
import type { WasmForward } from './wasmEngine';

/** onnxruntime-web の `Tensor` のうち、ここで使う部分。 */
export interface OrtTensorLike {
  readonly data: unknown;
}

/** onnxruntime-web の `Tensor` のコンストラクタ。 */
export type OrtTensorConstructor = new (
  type: 'int64',
  data: BigInt64Array,
  dims: readonly number[],
) => OrtTensorLike;

/** onnxruntime-web の `InferenceSession` のうち、ここで使う部分。 */
export interface OrtSessionLike {
  readonly inputNames: readonly string[];
  run(
    feeds: Record<string, OrtTensorLike>,
  ): Promise<Record<string, OrtTensorLike>>;
}

/**
 * セッションを使う forward を作る。
 *
 * - 入力は `input_ids`、`attention_mask`、`op_indices` (どれも `int64` で、形は `[1, 長さ]`)。
 *   セッションが `question_type` の入力を持つ場合に限り、`[1]` の `int64` で足す。
 * - 出力は `logits`。要素の数が `op_indices` の長さと異なる場合は、例外を投げる。
 * - 返す配列は、セッションが持つバッファの複製である。
 *
 * @param Tensor onnxruntime-web の `Tensor`。
 * @param session 作成済みのセッション。
 * @returns 質問 1 つ分の forward。
 */
export function createOrtForward(
  Tensor: OrtTensorConstructor,
  session: OrtSessionLike,
): WasmForward {
  const hasQuestionType = session.inputNames.includes('question_type');
  return async (input) => {
    // onnxruntime-web は、Worker で動かす設定のとき、入力のバッファを転送して長さを 0 にする。先に控える。
    const candidateCount = input.opIndices.length;
    const feeds: Record<string, OrtTensorLike> = {
      input_ids: new Tensor('int64', input.inputIds, [
        1,
        input.inputIds.length,
      ]),
      attention_mask: new Tensor('int64', input.attentionMask, [
        1,
        input.attentionMask.length,
      ]),
      op_indices: new Tensor('int64', input.opIndices, [
        1,
        input.opIndices.length,
      ]),
    };
    if (hasQuestionType) {
      feeds.question_type = new Tensor(
        'int64',
        BigInt64Array.of(input.questionType),
        [1],
      );
    }
    const outputs = await session.run(feeds);
    const data = outputs.logits?.data;
    if (!(data instanceof Float32Array)) {
      throw new Error('出力 logits が Float32Array で得られませんでした。');
    }
    if (data.length !== candidateCount) {
      throw new Error(
        `出力 logits の要素数 (${data.length}) が、候補の数 (${candidateCount}) と一致しません。`,
      );
    }
    return Float32Array.from(data);
  };
}
