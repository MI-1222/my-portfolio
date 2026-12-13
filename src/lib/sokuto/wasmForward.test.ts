/**
 * onnxruntime-web による forward の組み立て (`wasmForward.ts`) のテスト。
 *
 * `Tensor` とセッションは、受け取った値を記録する偽物に差し替える。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createOrtForward,
  type OrtSessionLike,
  type OrtTensorLike,
} from './wasmForward';

/** 作られたテンソルの記録。 */
interface CreatedTensor extends OrtTensorLike {
  readonly type: string;
  readonly dims: readonly number[];
}

/** 検査用の `Tensor` のクラスと、作られたテンソルの一覧。 */
function fakeTensor() {
  const created: CreatedTensor[] = [];
  class Tensor implements CreatedTensor {
    readonly type: string;
    readonly data: unknown;
    readonly dims: readonly number[];
    constructor(type: string, data: unknown, dims: readonly number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
      created.push(this);
    }
  }
  return { Tensor: Tensor as never, created };
}

/** 検査用のセッション。受け取った入力を記録し、`logits` を返す。 */
function fakeSession(
  inputNames: readonly string[],
  logits: Float32Array,
  outputName = 'logits',
) {
  const feeds: Record<string, OrtTensorLike>[] = [];
  const session: OrtSessionLike = {
    inputNames,
    async run(received) {
      feeds.push(received);
      return { [outputName]: { data: logits } };
    },
  };
  return { session, feeds };
}

const INPUT = {
  inputIds: BigInt64Array.of(1n, 2n, 3n, 4n),
  attentionMask: BigInt64Array.of(1n, 1n, 1n, 0n),
  opIndices: BigInt64Array.of(1n, 3n),
  questionType: 2n,
};

describe('createOrtForward', () => {
  test('3 つの入力の、int64 で形 [1, 長さ] のテンソルとしての受け渡しに成功。', async () => {
    const { Tensor, created } = fakeTensor();
    const { session, feeds } = fakeSession(
      ['input_ids', 'attention_mask', 'op_indices'],
      Float32Array.of(0.5, -1.5),
    );
    const forward = createOrtForward(Tensor, session);
    await forward(INPUT);

    assert.deepEqual(Object.keys(feeds[0]).sort(), [
      'attention_mask',
      'input_ids',
      'op_indices',
    ]);
    assert.equal(created.length, 3);
    for (const tensor of created) {
      assert.equal(tensor.type, 'int64');
    }
    const byName = feeds[0] as Record<string, CreatedTensor>;
    assert.deepEqual(byName.input_ids.dims, [1, 4]);
    assert.deepEqual(byName.attention_mask.dims, [1, 4]);
    assert.deepEqual(byName.op_indices.dims, [1, 2]);
    assert.deepEqual(byName.input_ids.data, INPUT.inputIds);
    assert.deepEqual(byName.op_indices.data, INPUT.opIndices);
  });

  test('question_type を持たないセッションで、question_type を渡さない動作に成功。', async () => {
    const { Tensor } = fakeTensor();
    const { session, feeds } = fakeSession(
      ['input_ids', 'attention_mask', 'op_indices'],
      Float32Array.of(0, 0),
    );
    await createOrtForward(Tensor, session)(INPUT);
    assert.equal('question_type' in feeds[0], false);
  });

  test('question_type を持つセッションでの、形 [1] の int64 の受け渡しに成功。', async () => {
    const { Tensor } = fakeTensor();
    const { session, feeds } = fakeSession(
      ['input_ids', 'attention_mask', 'op_indices', 'question_type'],
      Float32Array.of(0, 0),
    );
    await createOrtForward(Tensor, session)(INPUT);
    const questionType = feeds[0].question_type as CreatedTensor;
    assert.equal(questionType.type, 'int64');
    assert.deepEqual(questionType.dims, [1]);
    assert.deepEqual(questionType.data, BigInt64Array.of(2n));
  });

  test('logits の、セッションのバッファとは別の複製の Float32Array としての取得に成功。', async () => {
    const { Tensor } = fakeTensor();
    const original = Float32Array.of(0.25, -2);
    const { session } = fakeSession(['input_ids'], original);
    const result = await createOrtForward(Tensor, session)(INPUT);
    assert.deepEqual(result, Float32Array.of(0.25, -2));
    assert.notEqual(result.buffer, original.buffer);
    original[0] = 99;
    assert.equal(result[0], 0.25);
  });

  test('セッションが入力のバッファを転送 (detach) しても、logits の要素数の検査に成功。', async () => {
    const { Tensor } = fakeTensor();
    const session: OrtSessionLike = {
      inputNames: ['input_ids'],
      run: async (feeds) => {
        // Worker への転送と同じく、入力のバッファを使えなくする。
        for (const tensor of Object.values(feeds)) {
          const data = tensor.data as BigInt64Array;
          structuredClone(data, { transfer: [data.buffer] });
        }
        return { logits: { data: Float32Array.of(0.5, -1.5) } };
      },
    };
    const input = {
      ...INPUT,
      inputIds: INPUT.inputIds.slice(),
      attentionMask: INPUT.attentionMask.slice(),
      opIndices: INPUT.opIndices.slice(),
    };
    const result = await createOrtForward(Tensor, session)(input);
    assert.deepEqual(result, Float32Array.of(0.5, -1.5));
  });

  test('出力に logits が無い場合に失敗。', async () => {
    const { Tensor } = fakeTensor();
    const { session } = fakeSession(
      ['input_ids'],
      Float32Array.of(1, 2),
      'other',
    );
    await assert.rejects(createOrtForward(Tensor, session)(INPUT), /logits/);
  });

  test('logits が Float32Array でない場合に失敗。', async () => {
    const { Tensor } = fakeTensor();
    const session: OrtSessionLike = {
      inputNames: ['input_ids'],
      run: async () => ({ logits: { data: [1, 2] } }),
    };
    await assert.rejects(createOrtForward(Tensor, session)(INPUT), /logits/);
  });

  test('logits の要素数が op_indices の長さと違う場合に失敗。', async () => {
    const { Tensor } = fakeTensor();
    const { session } = fakeSession(['input_ids'], Float32Array.of(1, 2, 3));
    await assert.rejects(
      createOrtForward(Tensor, session)(INPUT),
      /logits.*候補/,
    );
  });

  test('セッションの失敗の、そのままの伝播に成功。', async () => {
    const { Tensor } = fakeTensor();
    const session: OrtSessionLike = {
      inputNames: [],
      run: async () => {
        throw new Error('session failed');
      },
    };
    await assert.rejects(
      createOrtForward(Tensor, session)(INPUT),
      /session failed/,
    );
  });
});
