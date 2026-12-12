/**
 * 事前計算を作るスクリプトの純粋な関数 (`scripts/lib/sokuto-precompute.mjs`) のテスト。
 *
 * 期待値は、Prometheus のテキスト形式の仕様と、中央値の定義から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  medianOf,
  readSummary,
  stripPromptTemplates,
  timingBetween,
} from './sokuto-precompute.mjs';

/** 実際の `/metrics` に似た本文。 */
const METRICS = `# TYPE sokuto_http_duration_seconds summary
sokuto_http_duration_seconds{endpoint="/v1/systemone",quantile="0.5"} 0.02
sokuto_http_duration_seconds_sum{endpoint="/ready"} 0.000065792
sokuto_http_duration_seconds_count{endpoint="/ready"} 1
sokuto_http_duration_seconds_sum{endpoint="/v1/systemone"} 0.029872417
sokuto_http_duration_seconds_count{endpoint="/v1/systemone"} 3
sokuto_inference_duration_seconds{quantile="0.5"} 0.028
sokuto_inference_duration_seconds_sum 1.5e-2
sokuto_inference_duration_seconds_count 3
`;

describe('readSummary', () => {
  test('ラベルが一致する行の合計と件数を返す。', () => {
    assert.deepEqual(
      readSummary(METRICS, 'sokuto_http_duration_seconds', {
        endpoint: '/v1/systemone',
      }),
      { sum: 0.029872417, count: 3 },
    );
  });

  test('別のラベルの行を取り違えない。', () => {
    assert.deepEqual(
      readSummary(METRICS, 'sokuto_http_duration_seconds', {
        endpoint: '/ready',
      }),
      { sum: 0.000065792, count: 1 },
    );
  });

  test('ラベルの無い行は、ラベルを省略して読む。指数表記も読める。', () => {
    assert.deepEqual(
      readSummary(METRICS, 'sokuto_inference_duration_seconds'),
      {
        sum: 0.015,
        count: 3,
      },
    );
  });

  test('ラベルを省略すると、ラベル付きの行は対象にしない。', () => {
    assert.throws(
      () => readSummary(METRICS, 'sokuto_http_duration_seconds'),
      /sokuto_http_duration_seconds/,
    );
  });

  test('該当する行が無ければ、名前を挙げて失敗する。', () => {
    assert.throws(
      () => readSummary(METRICS, 'sokuto_no_such_metric'),
      /sokuto_no_such_metric/,
    );
  });

  test('値が数でなければ失敗する。', () => {
    assert.throws(() => readSummary('m_sum abc\nm_count 1\n', 'm'), /m_sum/);
  });

  test('空の本文では失敗する。', () => {
    assert.throws(() => readSummary('', 'm'), /m/);
  });
});

describe('timingBetween', () => {
  /** 指標の読み取りの値を作る。 */
  const snapshot = (httpSum, httpCount, inferenceSum, inferenceCount) => ({
    http: { sum: httpSum, count: httpCount },
    inference: { sum: inferenceSum, count: inferenceCount },
  });

  test('増分をミリ秒にし、小数第 3 位に丸める。', () => {
    assert.deepEqual(
      timingBetween(
        snapshot(1, 4, 0.5, 4),
        snapshot(1.0298724, 5, 0.5280496, 5),
      ),
      { httpMs: 29.872, inferenceMs: 28.05 },
    );
  });

  test('件数が増えていなければ失敗する。', () => {
    assert.throws(
      () => timingBetween(snapshot(1, 4, 1, 4), snapshot(1, 4, 1, 4)),
      /件数/,
    );
  });

  test('件数が 2 つ増えていれば失敗する (別の要求が混ざった)。', () => {
    assert.throws(
      () => timingBetween(snapshot(1, 4, 1, 4), snapshot(1.1, 6, 1.1, 5)),
      /件数/,
    );
  });

  test('推論の件数だけが増えていない場合も失敗する。', () => {
    assert.throws(
      () => timingBetween(snapshot(1, 4, 1, 4), snapshot(1.1, 5, 1.1, 4)),
      /件数/,
    );
  });
});

describe('medianOf', () => {
  /** 数の並び、期待する中央値。 */
  const cases = [
    [[5], 5],
    [[3, 1, 2], 2],
    [[4, 1, 3, 2], 2.5],
    [[10, 10, 10], 10],
    [[0, 100], 50],
    [[-1, -3, -2], -2],
  ];
  for (const [values, expected] of cases) {
    test(`${JSON.stringify(values)} の中央値は ${expected}。`, () => {
      assert.equal(medianOf(values), expected);
    });
  }

  test('入力の並びを変えない。', () => {
    const values = [3, 1, 2];
    medianOf(values);
    assert.deepEqual(values, [3, 1, 2]);
  });

  test('空の並びは RangeError。', () => {
    assert.throws(() => medianOf([]), RangeError);
  });

  test('有限でない数が混ざれば RangeError。', () => {
    assert.throws(() => medianOf([1, Number.NaN]), RangeError);
    assert.throws(() => medianOf([1, Number.POSITIVE_INFINITY]), RangeError);
  });
});

describe('stripPromptTemplates', () => {
  /** 2 つの回答を持つ応答。片方だけが prompt_template を持つ。 */
  const response = () => ({
    model: 'm',
    answers: {
      a: {
        type: 'choice',
        gating: {
          route: 'fallback',
          escalation: {
            top_candidates: [{ candidate: 'x', probability: 0.5 }],
            uncertainty_reason: '理由',
            prompt_template: '長い指示文',
          },
        },
      },
      b: { type: 'noul', noul: 0.1, gating: { route: 'auto_execute' } },
    },
  });

  test('prompt_template だけを取り除く。', () => {
    const stripped = stripPromptTemplates(response());
    assert.equal(
      'prompt_template' in stripped.answers.a.gating.escalation,
      false,
    );
    assert.deepEqual(stripped.answers.a.gating.escalation.top_candidates, [
      { candidate: 'x', probability: 0.5 },
    ]);
    assert.equal(
      stripped.answers.a.gating.escalation.uncertainty_reason,
      '理由',
    );
    assert.deepEqual(stripped.answers.b, response().answers.b);
  });

  test('元の応答を変えない。', () => {
    const original = response();
    stripPromptTemplates(original);
    assert.equal(
      original.answers.a.gating.escalation.prompt_template,
      '長い指示文',
    );
  });

  test('gating や escalation が無い回答は、そのまま通す。', () => {
    const bare = { model: 'm', answers: { c: { type: 'noul', noul: 0.2 } } };
    assert.deepEqual(stripPromptTemplates(bare), bare);
  });
});
