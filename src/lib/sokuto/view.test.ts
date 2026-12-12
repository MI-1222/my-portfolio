/**
 * 画面に出す値の作り方 (`view.ts`) のテスト。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeWasmProgress,
  formatBytes,
  formatPercent,
  formatPhaseTiming,
  formatTiming,
  LIVE_STATE_INFO,
  probabilityRows,
  ROUTE_INFO,
  summarizeAnswer,
} from './view';
import type {
  ChoiceAnswer,
  ChoiceQuestion,
  NoulAnswer,
  ScoreAnswer,
  ScoreQuestion,
} from './types';

const choiceQuestion: ChoiceQuestion = {
  type: 'choice',
  instructions: '部門',
  criteria: { a: '説明 A', b: '説明 B', c: '説明 C' },
};

const scoreQuestion: ScoreQuestion = {
  type: 'score',
  instructions: '緊急度',
  criteria: ['低', '中', '高'],
};

describe('formatPercent', () => {
  /** 確率、期待する文字列。 */
  const cases: readonly (readonly [number, string])[] = [
    [0, '0.0%'],
    [1, '100.0%'],
    [0.5, '50.0%'],
    [0.7410810309944432, '74.1%'],
    [0.0004, '0.0%'],
    [0.9996, '100.0%'],
    [0.12345, '12.3%'],
  ];
  for (const [probability, expected] of cases) {
    test(`${probability} は ${expected}。`, () => {
      assert.equal(formatPercent(probability), expected);
    });
  }
});

describe('probabilityRows', () => {
  test('Choice は、確率の高い順に並べ、最大の行だけに isTop を付ける。', () => {
    const answer: ChoiceAnswer = {
      type: 'choice',
      choice: 'b',
      probabilities: { a: 0.2, b: 0.7, c: 0.1 },
      confidence: 0.5,
    };
    assert.deepEqual(probabilityRows(choiceQuestion, answer), [
      { key: 'b', caption: '説明 B', probability: 0.7, isTop: true },
      { key: 'a', caption: '説明 A', probability: 0.2, isTop: false },
      { key: 'c', caption: '説明 C', probability: 0.1, isTop: false },
    ]);
  });

  test('Choice の同率は、候補の元の並びを保ち、先の行だけを isTop にする。', () => {
    const answer: ChoiceAnswer = {
      type: 'choice',
      choice: 'a',
      probabilities: { a: 0.4, b: 0.4, c: 0.2 },
      confidence: 0.1,
    };
    const rows = probabilityRows(choiceQuestion, answer);
    assert.deepEqual(
      rows.map((row) => [row.key, row.isTop]),
      [
        ['a', true],
        ['b', false],
        ['c', false],
      ],
    );
  });

  test('Score は、段階の順に並べ、最大の行に isTop を付ける。', () => {
    const answer: ScoreAnswer = {
      type: 'score',
      score: 1.6,
      legend: { '0': '低', '1': '中', '2': '高' },
      probabilities: { '2': 0.5, '0': 0.2, '1': 0.3 },
      confidence: 0.4,
    };
    assert.deepEqual(probabilityRows(scoreQuestion, answer), [
      { key: '0', caption: '低', probability: 0.2, isTop: false },
      { key: '1', caption: '中', probability: 0.3, isTop: false },
      { key: '2', caption: '高', probability: 0.5, isTop: true },
    ]);
  });

  test('段階が 10 個あっても、添字を数として昇順に並べる。', () => {
    const levels = Array.from({ length: 10 }, (_, index) => `段階${index}`);
    const probabilities: Record<string, number> = {};
    levels.forEach((_, index) => (probabilities[String(index)] = 0.1));
    const rows = probabilityRows(
      { type: 'score', instructions: '評価', criteria: levels },
      {
        type: 'score',
        score: 4.5,
        legend: Object.fromEntries(
          levels.map((level, index) => [String(index), level]),
        ),
        probabilities,
        confidence: 0,
      },
    );
    assert.deepEqual(
      rows.map((row) => row.key),
      ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    );
  });

  test('Noul は、行を持たない。', () => {
    const answer: NoulAnswer = { type: 'noul', noul: 0.3 };
    assert.deepEqual(
      probabilityRows({ type: 'noul', instructions: '返金' }, answer),
      [],
    );
  });
});

describe('summarizeAnswer', () => {
  test('Choice は、採択した候補を示す。', () => {
    const answer: ChoiceAnswer = {
      type: 'choice',
      choice: 'b',
      probabilities: { a: 0.2, b: 0.7, c: 0.1 },
      confidence: 0.5,
    };
    assert.equal(summarizeAnswer(choiceQuestion, answer), '採択: b');
  });

  test('Score は、期待値を小数第 2 位まで、段階の範囲と共に示す。', () => {
    const answer: ScoreAnswer = {
      type: 'score',
      score: 1.2864,
      legend: { '0': '低', '1': '中', '2': '高' },
      probabilities: { '0': 0.3, '1': 0.4, '2': 0.3 },
      confidence: 0.3,
    };
    assert.equal(summarizeAnswer(scoreQuestion, answer), '期待値1.29(0〜2)');
  });

  test('Noul は、真である確率を百分率で示す。', () => {
    assert.equal(
      summarizeAnswer(
        { type: 'noul', instructions: '返金' },
        { type: 'noul', noul: 0.01723 },
      ),
      '真である確率1.7%',
    );
  });
});

describe('formatTiming', () => {
  test('HTTP の時間と推論の時間を示す。', () => {
    assert.equal(
      formatTiming({ httpMs: 37.213, inferenceMs: 37.112, runs: 5 }),
      'HTTP 37.2 ms (うち推論37.1 ms)',
    );
  });

  test('測っていなければ、未計測。', () => {
    assert.equal(formatTiming(null), '未計測');
  });
});

describe('formatBytes', () => {
  const cases: readonly [number, string][] = [
    [0, '0 B'],
    [999, '999 B'],
    [1024, '1.0 KiB'],
    [1536, '1.5 KiB'],
    [1024 * 1024 - 1, '1.0 MiB'],
    [1024 * 1024 - 52, '1023.9 KiB'],
    [1024 * 1024, '1.0 MiB'],
    [537_027_077, '512.1 MiB'],
    [1024 ** 3 - 1, '1.00 GiB'],
    [1024 ** 3, '1.00 GiB'],
  ];
  for (const [bytes, expected] of cases) {
    test(`${bytes} B が、${expected} に変換されることを確認。`, () => {
      assert.equal(formatBytes(bytes), expected);
    });
  }
});

describe('describeWasmProgress', () => {
  test('通知が無いときの、準備を始める文の取得に成功。', () => {
    const view = describeWasmProgress(undefined);
    assert.match(view.label, /準備/);
    assert.equal(view.ratio, undefined);
    assert.equal(view.detail, undefined);
  });

  test('ダウンロードの割合と、受け取った量の取得に成功。', () => {
    const view = describeWasmProgress({
      phase: 'download',
      fileName: 'model.onnx',
      loadedBytes: 1024 * 1024,
      totalBytes: 4 * 1024 * 1024,
    });
    assert.match(view.label, /取得/);
    assert.equal(view.ratio, 0.25);
    assert.equal(view.detail, '1.0 MiB / 4.0 MiB');
  });

  test('検証の割合の取得に成功。', () => {
    const view = describeWasmProgress({
      phase: 'verify',
      loadedBytes: 50,
      totalBytes: 100,
    });
    assert.match(view.label, /検証/);
    assert.equal(view.ratio, 0.5);
  });

  test('割合が 0 から 1 に収まることを確認。', () => {
    const over = describeWasmProgress({
      phase: 'download',
      loadedBytes: 200,
      totalBytes: 100,
    });
    assert.equal(over.ratio, 1);
    const zeroTotal = describeWasmProgress({
      phase: 'download',
      loadedBytes: 0,
      totalBytes: 0,
    });
    assert.equal(zeroTotal.ratio, undefined);
  });

  test('バイト数が欠けた、負の、または有限でない通知で、割合を持たないことを確認。', () => {
    const inputs = [
      { phase: 'download' as const },
      { phase: 'download' as const, loadedBytes: 5 },
      { phase: 'download' as const, totalBytes: 5 },
      { phase: 'download' as const, loadedBytes: Number.NaN, totalBytes: 5 },
      {
        phase: 'download' as const,
        loadedBytes: 1,
        totalBytes: Number.POSITIVE_INFINITY,
      },
    ];
    for (const input of inputs) {
      const view = describeWasmProgress(input);
      assert.equal(view.ratio, undefined);
      assert.equal(view.detail, undefined);
    }
  });

  test('負の受信量が、割合 0 に収まることを確認。', () => {
    const view = describeWasmProgress({
      phase: 'download',
      loadedBytes: -5,
      totalBytes: 100,
    });
    assert.equal(view.ratio, 0);
  });

  const stages: readonly ['manifest' | 'libraries' | 'session', RegExp][] = [
    ['manifest', /マニフェスト/],
    ['libraries', /ライブラリ/],
    ['session', /セッション/],
  ];
  for (const [phase, pattern] of stages) {
    test(`${phase} の段階の文の取得に成功。割合は持たない。`, () => {
      const view = describeWasmProgress({ phase });
      assert.match(view.label, pattern);
      assert.equal(view.ratio, undefined);
    });
  }
});

describe('formatPhaseTiming', () => {
  test('3 つの段階の時間の整形に成功。', () => {
    assert.equal(
      formatPhaseTiming({ prepareMs: 12.34, forwardMs: 456.78, finishMs: 1.2 }),
      '前処理 12.3 ms / 推論 456.8 ms / 後処理 1.2 ms',
    );
  });

  test('測っていなければ、未計測になることを確認。', () => {
    assert.equal(formatPhaseTiming(undefined), '未計測');
  });
});

describe('ROUTE_INFO', () => {
  test('3 つの経路すべてに、表示名と説明がある。', () => {
    for (const route of [
      'auto_execute',
      'confirm_or_escalate',
      'fallback',
    ] as const) {
      assert.ok(ROUTE_INFO[route].label.length > 0);
      assert.ok(ROUTE_INFO[route].description.length > 0);
    }
  });
});

describe('LIVE_STATE_INFO', () => {
  test('6 つの状態に、画面に出す名前がある。', () => {
    assert.deepEqual(
      Object.entries(LIVE_STATE_INFO).map(([state, info]) => [
        state,
        info.label,
      ]),
      [
        ['stopped', '停止中'],
        ['starting', '起動中'],
        ['ready', '準備完了'],
        ['restarting', '再起動中'],
        ['limit', '上限に達した'],
        ['paused', '一時停止中'],
      ],
    );
  });

  test('説明は、句点で終わる。', () => {
    for (const info of Object.values(LIVE_STATE_INFO)) {
      assert.match(info.description, /。$/u);
    }
  });
});
