/**
 * 事前計算のエンジン (`precomputedEngine.ts`) のテスト。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { NotPrecomputedError } from './engine';
import { createPrecomputedEngine } from './precomputedEngine';
import type { JudgeRequest, PrecomputedData, SystemOneResponse } from './types';

/** 応答を区別するための、検査用の応答。 */
function responseOf(model: string): SystemOneResponse {
  return {
    model,
    answers: {},
    usage: { input_tokens: 1, output_tokens: 0 },
  };
}

/** 検査用の要求。 */
const request: JudgeRequest = {
  tier: 'tier1',
  state: 'ログインできません。',
  questions: { q: { type: 'noul', instructions: '返金を求めている。' } },
};

/** 検査用のデータ。要求の既定値と調整後の結果を持つ。 */
const data = {
  schemaVersion: 1,
  meta: {},
  results: [
    {
      sampleId: 'a',
      gatingMode: 'default',
      request,
      response: responseOf('default'),
      timing: { httpMs: 10, inferenceMs: 9, runs: 5 },
    },
    {
      sampleId: 'a',
      gatingMode: 'tuned',
      request: { ...request, gating: { energy_threshold: 2.5 } },
      response: responseOf('tuned'),
      timing: { httpMs: 20, inferenceMs: 19, runs: 5 },
    },
  ],
} as unknown as PrecomputedData;

describe('createPrecomputedEngine', () => {
  const engine = createPrecomputedEngine(data);

  test('識別子は precomputed。', () => {
    assert.equal(engine.id, 'precomputed');
  });

  test('既定値の要求には、既定値の結果と時間を返す。', async () => {
    const result = await engine.judge(request);
    assert.equal(result.response.model, 'default');
    assert.deepEqual(result.timing, { httpMs: 10, inferenceMs: 9, runs: 5 });
  });

  test('調整後の要求には、調整後の結果を返す。', async () => {
    const result = await engine.judge({
      ...request,
      gating: { energy_threshold: 2.5 },
    });
    assert.equal(result.response.model, 'tuned');
  });

  test('対応する結果が無い要求は、NotPrecomputedError で拒否する。', async () => {
    await assert.rejects(
      engine.judge({ ...request, state: '別の文です。' }),
      NotPrecomputedError,
    );
  });

  test('階層が違う要求は、NotPrecomputedError で拒否する。', async () => {
    await assert.rejects(
      engine.judge({ ...request, tier: 'tier2' }),
      NotPrecomputedError,
    );
  });

  test('結果が空のデータでは、すべての要求を拒否する。', async () => {
    const empty = createPrecomputedEngine({ ...data, results: [] });
    await assert.rejects(empty.judge(request), NotPrecomputedError);
  });
});
