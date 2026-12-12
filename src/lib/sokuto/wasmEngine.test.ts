/**
 * WASM のエンジン (`wasmEngine.ts`) のテスト。
 *
 * `sokuto-wasm` と onnxruntime-web は、記録を取る偽物に差し替える。
 * 実物を通した結果の一致は、実ブラウザの検証で確かめる。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createWasmEngine,
  DEFAULT_MAX_SEQUENCE_LENGTH,
  WasmEngineError,
  type ForwardInput,
  type WasmEngineErrorKind,
  type WasmPipeline,
  type WasmPrepared,
} from './wasmEngine';
import type { JudgeRequest } from './types';

/** 検査用の質問 1 つ分の入力の仕様。 */
interface FakeQuestion {
  readonly id: string;
  readonly sequenceLength: number;
  readonly candidates: number;
}

/** 検査用の `PreparedRequest`。`free` の回数を数える。 */
class FakePrepared implements WasmPrepared {
  freed = 0;
  readonly questions: readonly FakeQuestion[];
  constructor(questions: readonly FakeQuestion[]) {
    this.questions = questions;
  }
  get length(): number {
    return this.questions.length;
  }
  questionId(index: number): string {
    return this.questions[index].id;
  }
  inputIds(index: number): BigInt64Array {
    return new BigInt64Array(this.questions[index].sequenceLength).fill(7n);
  }
  attentionMask(index: number): BigInt64Array {
    return new BigInt64Array(this.questions[index].sequenceLength).fill(1n);
  }
  opIndices(index: number): BigInt64Array {
    return BigInt64Array.from(
      { length: this.questions[index].candidates },
      (_, i) => BigInt(i),
    );
  }
  questionType(index: number): bigint {
    return BigInt(index);
  }
  free(): void {
    this.freed += 1;
  }
}

/** 検査用の `SokutoPipeline`。呼び出しを記録する。 */
function fakePipeline(questions: readonly FakeQuestion[]) {
  const calls = {
    prepare: [] as { stateJson: string; questionsJson: string }[],
    finish: [] as { logits: Float32Array; prepared: FakePrepared }[],
    prepared: [] as FakePrepared[],
  };
  const pipeline: WasmPipeline = {
    prepare(stateJson, questionsJson) {
      calls.prepare.push({ stateJson, questionsJson });
      const prepared = new FakePrepared(questions);
      calls.prepared.push(prepared);
      return prepared;
    },
    finish(prepared, logits) {
      calls.finish.push({ logits, prepared: prepared as FakePrepared });
      return JSON.stringify({
        answers: { q: { type: 'noul', noul: 0.75 } },
        usage: { input_tokens: 10, output_tokens: 1 },
        routing: {
          aggregate_route: 'auto_execute',
          auto_execute_count: 1,
          confirm_count: 0,
          fallback_count: 0,
          escalation_needed: false,
        },
      });
    },
  };
  return { pipeline, calls };
}

const REQUEST: JudgeRequest = {
  tier: 'tier1',
  state: '例の状態。',
  questions: {
    a: { type: 'noul', instructions: '真か。' },
    b: { type: 'noul', instructions: '偽か。' },
  },
};

const TWO_QUESTIONS: readonly FakeQuestion[] = [
  { id: 'a', sequenceLength: 40, candidates: 2 },
  { id: 'b', sequenceLength: 60, candidates: 3 },
];

/** 時刻を 10 ミリ秒ずつ進める偽の時計。 */
function steppingClock(): () => number {
  let time = 0;
  return () => {
    time += 10;
    return time;
  };
}

/** 拒否が `WasmEngineError` で、指定の種別であることを確かめる。 */
function isEngineError(kind: WasmEngineErrorKind) {
  return (error: unknown) =>
    error instanceof WasmEngineError && error.kind === kind;
}

describe('createWasmEngine: 正常系', () => {
  test('質問の順に forward を呼び、連結したロジットを finish に渡す判定に成功。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const inputs: ForwardInput[] = [];
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'テスト用のモデル',
      forward: async (input) => {
        inputs.push(input);
        return Float32Array.from(
          { length: input.opIndices.length },
          (_, i) => inputs.length * 10 + i,
        );
      },
    });
    const result = await engine.judge(REQUEST);

    assert.equal(inputs.length, 2);
    assert.equal(inputs[0].inputIds.length, 40);
    assert.equal(inputs[1].inputIds.length, 60);
    assert.equal(inputs[0].attentionMask.length, 40);
    assert.equal(inputs[0].questionType, 0n);
    assert.equal(inputs[1].questionType, 1n);
    assert.deepEqual(Array.from(calls.finish[0].logits), [10, 11, 20, 21, 22]);
    assert.equal(result.response.model, 'テスト用のモデル');
    assert.deepEqual(result.response.usage, {
      input_tokens: 10,
      output_tokens: 1,
    });
    assert.equal(result.response.routing?.aggregate_route, 'auto_execute');
    assert.deepEqual(result.response.answers, {
      q: { type: 'noul', noul: 0.75 },
    });
    assert.equal(result.timing, null);
  });

  test('State と質問の JSON 文字列での prepare への受け渡しに成功。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async (input) => new Float32Array(input.opIndices.length),
    });
    await engine.judge(REQUEST);
    assert.equal(calls.prepare[0].stateJson, JSON.stringify(REQUEST.state));
    assert.equal(
      calls.prepare[0].questionsJson,
      JSON.stringify(REQUEST.questions),
    );
  });

  test('段階ごとの時間 (前処理、forward、後処理) の記録に成功。', async () => {
    // 時計は呼ぶたびに 10 ミリ秒進む。前処理、forward (全質問をまとめた区間)、後処理を、それぞれ 1 区間として測る。
    const { pipeline } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      now: steppingClock(),
      forward: async (input) => new Float32Array(input.opIndices.length),
    });
    const { phases } = await engine.judge(REQUEST);
    assert.deepEqual(phases, { prepareMs: 10, forwardMs: 10, finishMs: 10 });
  });

  test('前処理の結果の、成功後の 1 回だけの解放に成功。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async (input) => new Float32Array(input.opIndices.length),
    });
    await engine.judge(REQUEST);
    assert.equal(calls.prepared[0].freed, 1);
  });

  test('エンジンの識別子 wasm の取得に成功。', () => {
    const { pipeline } = fakePipeline([]);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async () => new Float32Array(),
    });
    assert.equal(engine.id, 'wasm');
  });
});

describe('createWasmEngine: 要求の検査', () => {
  const neverForward = async () => {
    throw new Error('呼ばれてはならない。');
  };

  test('tier2 の要求を、種別 unsupported-tier で拒否。何も処理しない。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: neverForward,
    });
    await assert.rejects(
      engine.judge({ ...REQUEST, tier: 'tier2' }),
      isEngineError('unsupported-tier'),
    );
    assert.equal(calls.prepare.length, 0);
  });

  test('gating の指定がある要求を、種別 unsupported-gating で拒否。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: neverForward,
    });
    await assert.rejects(
      engine.judge({ ...REQUEST, gating: { energy_threshold: 2.5 } }),
      isEngineError('unsupported-gating'),
    );
    assert.equal(calls.prepare.length, 0);
  });

  test('空の gating の指定 ({}) の拒否に成功。', async () => {
    const { pipeline } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: neverForward,
    });
    await assert.rejects(
      engine.judge({ ...REQUEST, gating: {} }),
      isEngineError('unsupported-gating'),
    );
  });
});

describe('createWasmEngine: 系列長の上限', () => {
  const lengths = (...values: number[]): readonly FakeQuestion[] =>
    values.map((sequenceLength, i) => ({
      id: `q${i}`,
      sequenceLength,
      candidates: 2,
    }));

  test('上限ちょうどの系列長の受理に成功。', async () => {
    const { pipeline } = fakePipeline(lengths(DEFAULT_MAX_SEQUENCE_LENGTH));
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async (input) => new Float32Array(input.opIndices.length),
    });
    await assert.doesNotReject(engine.judge(REQUEST));
  });

  test('上限を 1 超える系列長を、forward の前に、種別 too-long で拒否。解放は 1 回。', async () => {
    const { pipeline, calls } = fakePipeline(
      lengths(100, DEFAULT_MAX_SEQUENCE_LENGTH + 1),
    );
    let forwardCalls = 0;
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async (input) => {
        forwardCalls += 1;
        return new Float32Array(input.opIndices.length);
      },
    });
    await assert.rejects(engine.judge(REQUEST), isEngineError('too-long'));
    assert.equal(forwardCalls, 0);
    assert.equal(calls.prepared[0].freed, 1);
  });

  test('上限の指定による、既定の上限の置き換えに成功。', async () => {
    const { pipeline } = fakePipeline(lengths(65));
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      maxSequenceLength: 64,
      forward: async (input) => new Float32Array(input.opIndices.length),
    });
    await assert.rejects(engine.judge(REQUEST), isEngineError('too-long'));
  });
});

describe('createWasmEngine: 失敗の扱い', () => {
  test('prepare の失敗 (文字列の例外) を、種別 pipeline で拒否。', async () => {
    const pipeline: WasmPipeline = {
      prepare() {
        throw 'State 本文が空です。';
      },
      finish() {
        throw new Error('呼ばれてはならない。');
      },
    };
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async () => new Float32Array(),
    });
    await assert.rejects(
      engine.judge(REQUEST),
      (error: unknown) =>
        error instanceof WasmEngineError &&
        error.kind === 'pipeline' &&
        error.message.includes('State 本文が空です。'),
    );
  });

  test('finish の失敗を、種別 pipeline で拒否。前処理の結果は解放する。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const failing: WasmPipeline = {
      prepare: pipeline.prepare,
      finish() {
        throw new Error('ロジットの要素数が一致しません。');
      },
    };
    const engine = createWasmEngine({
      pipeline: failing,
      modelLabel: 'm',
      forward: async (input) => new Float32Array(input.opIndices.length),
    });
    await assert.rejects(engine.judge(REQUEST), isEngineError('pipeline'));
    assert.equal(calls.prepared[0].freed, 1);
  });

  test('forward の失敗の、元の例外のままでの伝播と、前処理の結果の解放に成功。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async () => {
        throw new Error('session failed');
      },
    });
    await assert.rejects(engine.judge(REQUEST), /session failed/);
    assert.equal(calls.prepared[0].freed, 1);
  });

  test('forward の出力の長さが候補の数と違う場合を、種別 invalid-output で拒否。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async (input) => new Float32Array(input.opIndices.length + 1),
    });
    await assert.rejects(
      engine.judge(REQUEST),
      isEngineError('invalid-output'),
    );
    assert.equal(calls.prepared[0].freed, 1);
  });

  const badOutputs: readonly [string, string][] = [
    ['JSON でない文字列', 'not json'],
    ['配列', '[]'],
    ['answers が無い', '{"usage":{"input_tokens":1,"output_tokens":1}}'],
    [
      'answers が配列',
      '{"answers":[],"usage":{"input_tokens":1,"output_tokens":1}}',
    ],
    ['usage が無い', '{"answers":{}}'],
  ];
  for (const [name, output] of badOutputs) {
    test(`finish の出力が ${name} の場合を、種別 invalid-output で拒否。`, async () => {
      const { pipeline } = fakePipeline(TWO_QUESTIONS);
      const engine = createWasmEngine({
        pipeline: { prepare: pipeline.prepare, finish: () => output },
        modelLabel: 'm',
        forward: async (input) => new Float32Array(input.opIndices.length),
      });
      await assert.rejects(
        engine.judge(REQUEST),
        isEngineError('invalid-output'),
      );
    });
  }

  test('routing が無い出力での、応答の組み立てに成功。', async () => {
    const { pipeline } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline: {
        prepare: pipeline.prepare,
        finish: () =>
          '{"answers":{},"usage":{"input_tokens":1,"output_tokens":0}}',
      },
      modelLabel: 'm',
      forward: async (input) => new Float32Array(input.opIndices.length),
    });
    const { response } = await engine.judge(REQUEST);
    assert.equal(response.routing, undefined);
  });
});

describe('createWasmEngine: 入力のバッファが転送される forward', () => {
  test('forward が入力のバッファを転送 (detach) しても、ロジットの数の検査に成功。', async () => {
    const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async (input) => {
        const count = input.opIndices.length;
        // Worker への転送と同じく、入力のバッファを使えなくする。
        structuredClone(input.opIndices, {
          transfer: [input.opIndices.buffer],
        });
        return new Float32Array(count);
      },
    });
    await assert.doesNotReject(engine.judge(REQUEST));
    assert.equal(calls.finish.length, 1);
  });
});

describe('createWasmEngine: 設定と出力の検査', () => {
  test('maxSequenceLength が 1 以上の整数でない場合に、生成が RangeError で失敗。', () => {
    const { pipeline } = fakePipeline([]);
    for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () =>
          createWasmEngine({
            pipeline,
            modelLabel: 'm',
            maxSequenceLength: value,
            forward: async () => new Float32Array(),
          }),
        RangeError,
      );
    }
  });

  for (const [name, bad] of [
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
  ] as const) {
    test(`forward のロジットに ${name} が含まれる場合を、種別 invalid-output で拒否。`, async () => {
      const { pipeline, calls } = fakePipeline(TWO_QUESTIONS);
      const engine = createWasmEngine({
        pipeline,
        modelLabel: 'm',
        forward: async (input) =>
          new Float32Array(input.opIndices.length).fill(bad),
      });
      await assert.rejects(
        engine.judge(REQUEST),
        isEngineError('invalid-output'),
      );
      assert.equal(calls.finish.length, 0);
      assert.equal(calls.prepared[0].freed, 1);
    });
  }

  test('usage の input_tokens が数値でない出力を、種別 invalid-output で拒否。', async () => {
    const { pipeline } = fakePipeline(TWO_QUESTIONS);
    const engine = createWasmEngine({
      pipeline: {
        prepare: pipeline.prepare,
        finish: () => '{"answers":{},"usage":{"output_tokens":1}}',
      },
      modelLabel: 'm',
      forward: async (input) => new Float32Array(input.opIndices.length),
    });
    await assert.rejects(
      engine.judge(REQUEST),
      isEngineError('invalid-output'),
    );
  });
});

describe('createWasmEngine: 並行して呼ばれた場合', () => {
  test('並行した呼び出しの、呼ばれた順の直列処理に成功 (forward は並行しない)。', async () => {
    const { pipeline } = fakePipeline([
      { id: 'a', sequenceLength: 10, candidates: 2 },
    ]);
    let running = 0;
    let maxRunning = 0;
    const order: number[] = [];
    let counter = 0;
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async (input) => {
        const id = counter++;
        running += 1;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push(id);
        running -= 1;
        return new Float32Array(input.opIndices.length);
      },
    });
    await Promise.all([
      engine.judge(REQUEST),
      engine.judge(REQUEST),
      engine.judge(REQUEST),
    ]);
    assert.equal(maxRunning, 1);
    assert.deepEqual(order, [0, 1, 2]);
  });

  test('先の判定が失敗した場合の、後の判定の処理に成功。', async () => {
    const { pipeline } = fakePipeline([
      { id: 'a', sequenceLength: 10, candidates: 2 },
    ]);
    let calls = 0;
    const engine = createWasmEngine({
      pipeline,
      modelLabel: 'm',
      forward: async (input) => {
        calls += 1;
        if (calls === 1) {
          throw new Error('first failed');
        }
        return new Float32Array(input.opIndices.length);
      },
    });
    const first = engine.judge(REQUEST);
    const second = engine.judge(REQUEST);
    await assert.rejects(first, /first failed/);
    await assert.doesNotReject(second);
  });
});
