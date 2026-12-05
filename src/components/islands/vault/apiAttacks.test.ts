/**
 * `apiAttacks.ts` の純粋関数のテスト。
 *
 * 期待値は、各関数の doc の約束から手で決める。
 * SDK を通した攻撃の筋書きは `apiScenarios.sdk.test.ts` にある。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SUCCEEDED,
  TIMER_RESOLUTION_MS,
  TIME_DIFFERENCE_RATIO,
  classifyFailure,
  judgeProbe,
  judgeTimeDifference,
  judgeUniformity,
  summarizeSamples,
  type FailedAttempt,
  type FailureKind,
  type ProbeStep,
} from './apiAttacks';

/** 偽物の SDK のエラーの土台。SDK と同じく `code` を持つ。 */
class FakeSdkError extends Error {
  readonly code: string;

  constructor(code: string, message = `${code} の文`) {
    super(message);
    this.code = code;
  }
}
// SDK の 3 つのエラーは、互いに継承しない。
class FakeVaultError extends FakeSdkError {}
class FakeSessionWorkerError extends FakeSdkError {}
class FakeVaultLoadError extends FakeSdkError {}

const fakeSdk = {
  VaultError: FakeVaultError,
  SessionWorkerError: FakeSessionWorkerError,
  VaultLoadError: FakeVaultLoadError,
} as unknown as Parameters<typeof classifyFailure>[0];

describe('classifyFailure', () => {
  const cases: ReadonlyArray<{
    name: string;
    error: unknown;
    expected: { code: string; message: string; source: string };
  }> = [
    {
      name: 'VaultError は Wasm が拒否したとみなす',
      error: new FakeVaultError('invalidState', '状態の誤り'),
      expected: {
        code: 'invalidState',
        message: '状態の誤り',
        source: 'wasm',
      },
    },
    {
      name: 'VaultError の authenticationFailed も Wasm が拒否したとみなす',
      error: new FakeVaultError('authenticationFailed', '解錠の失敗'),
      expected: {
        code: 'authenticationFailed',
        message: '解錠の失敗',
        source: 'wasm',
      },
    },
    {
      name: 'VaultError の internalError は SDK の JS が拒否したとみなす',
      error: new FakeVaultError('internalError', '内部の不整合'),
      expected: {
        code: 'internalError',
        message: '内部の不整合',
        source: 'sdk',
      },
    },
    {
      name: 'SessionWorkerError は SDK の JS が拒否したとみなす',
      error: new FakeSessionWorkerError('closed', '終了済み'),
      expected: { code: 'closed', message: '終了済み', source: 'sdk' },
    },
    {
      name: 'VaultLoadError は SDK の JS が拒否したとみなす',
      error: new FakeVaultLoadError('invalidModule', '読み込めない'),
      expected: {
        code: 'invalidModule',
        message: '読み込めない',
        source: 'sdk',
      },
    },
    {
      name: '想定外の Error は other で、識別子は unexpected',
      error: new TypeError('型の誤り'),
      expected: { code: 'unexpected', message: '型の誤り', source: 'other' },
    },
    {
      name: 'Error でない値は other で、固定の文にする',
      error: 'ただの文字列',
      expected: {
        code: 'unexpected',
        message: '予期しない失敗が起きました。',
        source: 'other',
      },
    },
    {
      name: 'null も other として扱う',
      error: null,
      expected: {
        code: 'unexpected',
        message: '予期しない失敗が起きました。',
        source: 'other',
      },
    },
  ];
  for (const { name, error, expected } of cases) {
    test(`${name}。`, () => {
      assert.deepEqual({ ...classifyFailure(fakeSdk, error) }, expected);
    });
  }
});

describe('summarizeSamples', () => {
  test('空の標本は undefined を返す。', () => {
    assert.equal(summarizeSamples([]), undefined);
  });

  test('標本が 1 つなら、最小値、中央値、最大値がその値になる。', () => {
    assert.deepEqual(summarizeSamples([4.5]), {
      count: 1,
      min: 4.5,
      median: 4.5,
      max: 4.5,
    });
  });

  test('標本が奇数個なら、並べ替えた中央の値が中央値になる。', () => {
    assert.deepEqual(summarizeSamples([9, 1, 5]), {
      count: 3,
      min: 1,
      median: 5,
      max: 9,
    });
  });

  test('標本が偶数個なら、中央の 2 つの平均が中央値になる。', () => {
    assert.deepEqual(summarizeSamples([8, 2, 4, 6]), {
      count: 4,
      min: 2,
      median: 5,
      max: 8,
    });
  });

  test('外れ値は中央値に影響しない。', () => {
    assert.equal(summarizeSamples([1, 1, 1, 1000, 1])?.median, 1);
  });

  test('引数の並びを変えない。', () => {
    const samples = [3, 1, 2];
    summarizeSamples(samples);
    assert.deepEqual(samples, [3, 1, 2]);
  });

  test('0 を含む標本の最小値は 0 になる。', () => {
    assert.equal(summarizeSamples([0, 3, 2])?.min, 0);
  });
});

/** 失敗した試行を作る。 */
function failed(
  elapsedMs: number,
  code = 'authenticationFailed',
  message = '解錠に失敗',
): FailedAttempt {
  return { code, message, elapsedMs };
}

/** 失敗の種類を作る。 */
function kind(id: string, attempts: readonly FailedAttempt[]): FailureKind {
  return { id, label: `${id} の表示名`, attempts };
}

describe('judgeUniformity', () => {
  test('全種類が同じ識別子と同じ文なら、一様と判定する。', () => {
    const judgement = judgeUniformity([
      kind('a', [failed(1), failed(2)]),
      kind('b', [failed(3)]),
    ]);
    assert.equal(judgement.uniform, true);
    assert.deepEqual(judgement.codes, ['authenticationFailed']);
    assert.deepEqual(judgement.messages, ['解錠に失敗']);
  });

  test('1 試行だけ識別子が違うなら、一様ではない。', () => {
    const judgement = judgeUniformity([
      kind('a', [failed(1), failed(2, 'invalidParameter')]),
      kind('b', [failed(3)]),
    ]);
    assert.equal(judgement.uniform, false);
    assert.deepEqual(judgement.codes, [
      'authenticationFailed',
      'invalidParameter',
    ]);
  });

  test('識別子が同じでも文が違えば、一様ではない。', () => {
    const judgement = judgeUniformity([
      kind('a', [failed(1)]),
      kind('b', [failed(2, 'authenticationFailed', '別の文')]),
    ]);
    assert.equal(judgement.uniform, false);
    assert.deepEqual(judgement.messages, ['別の文', '解錠に失敗']);
  });

  test('種類が無いなら、一様ではない。', () => {
    const judgement = judgeUniformity([]);
    assert.equal(judgement.uniform, false);
    assert.deepEqual(judgement.codes, []);
    assert.deepEqual(judgement.messages, []);
  });

  test('試行が無い種類があるなら、一様ではない。', () => {
    assert.equal(
      judgeUniformity([kind('a', [failed(1)]), kind('b', [])]).uniform,
      false,
    );
  });

  test('成功した試行があるなら、一様ではない。', () => {
    const judgement = judgeUniformity([
      kind('a', [failed(1, SUCCEEDED, '')]),
      kind('b', [failed(1, SUCCEEDED, '')]),
    ]);
    assert.equal(judgement.uniform, false);
    assert.deepEqual(judgement.codes, [SUCCEEDED]);
  });

  test('全試行が同じ別の識別子 (closed) なら、一様と判定する。識別子が認証の失敗かは、呼び出し側が確かめる。', () => {
    const judgement = judgeUniformity([
      kind('a', [failed(1, 'closed', '終了済み')]),
      kind('b', [failed(2, 'closed', '終了済み')]),
    ]);
    assert.equal(judgement.uniform, true);
    assert.deepEqual(judgement.codes, ['closed']);
  });

  test('識別子と文は、重複を除いて辞書順に並べる。', () => {
    const judgement = judgeUniformity([
      kind('a', [failed(1, 'zeta'), failed(1, 'alpha'), failed(1, 'zeta')]),
    ]);
    assert.deepEqual(judgement.codes, ['alpha', 'zeta']);
  });
});

/** 所要時間だけが違う、同じ失敗の種類を作る。 */
function timed(id: string, elapsed: readonly number[]): FailureKind {
  return kind(
    id,
    elapsed.map((value) => failed(value)),
  );
}

describe('judgeTimeDifference', () => {
  test('既定の閾値は 2 倍である。', () => {
    assert.equal(TIME_DIFFERENCE_RATIO, 2);
  });

  test('最も遅い中央値が最も速い中央値の 2 倍以上なら、時間差を観測したと判定する。', () => {
    const result = judgeTimeDifference([
      timed('slow', [20, 22, 21]),
      timed('fast', [0.1, 0.2, 0.1]),
    ]);
    assert.equal(result.verdict, 'differs');
    assert.equal(result.fastest?.id, 'fast');
    assert.equal(result.fastest?.medianMs, 0.1);
    assert.equal(result.slowest?.id, 'slow');
    assert.equal(result.slowest?.medianMs, 21);
    assert.ok(Math.abs((result.ratio ?? 0) - 210) < 1e-9);
  });

  test('比がちょうど閾値なら、時間差を観測したと判定する。', () => {
    const result = judgeTimeDifference([timed('a', [4]), timed('b', [2])]);
    assert.equal(result.ratio, 2);
    assert.equal(result.verdict, 'differs');
  });

  test('比が閾値を下回るなら、判定できないとする。', () => {
    const result = judgeTimeDifference([timed('a', [3]), timed('b', [2])]);
    assert.equal(result.verdict, 'undetermined');
    assert.equal(result.ratio, 1.5);
  });

  test('中央値が同じなら、比は 1 で、判定できないとする。', () => {
    const result = judgeTimeDifference([timed('a', [5]), timed('b', [5])]);
    assert.equal(result.verdict, 'undetermined');
    assert.equal(result.ratio, 1);
    assert.equal(result.fastest?.id, 'a');
    assert.equal(result.slowest?.id, 'a');
  });

  test('閾値を引数で変えられる。', () => {
    const kinds = [timed('a', [3]), timed('b', [2])];
    assert.equal(judgeTimeDifference(kinds, 1.5).verdict, 'differs');
    assert.equal(judgeTimeDifference(kinds, 1.6).verdict, 'undetermined');
  });

  test('比べられる種類が 1 つなら、判定できないとし、比は無い。', () => {
    const result = judgeTimeDifference([timed('a', [5])]);
    assert.equal(result.verdict, 'undetermined');
    assert.equal(result.ratio, undefined);
    assert.equal(result.fastest?.id, 'a');
    assert.equal(result.slowest?.id, 'a');
  });

  test('種類が無いなら、判定できないとし、最も速い種類も遅い種類も無い。', () => {
    const result = judgeTimeDifference([]);
    assert.equal(result.verdict, 'undetermined');
    assert.equal(result.fastest, undefined);
    assert.equal(result.slowest, undefined);
    assert.equal(result.ratio, undefined);
  });

  test('試行が無い種類は、比べない。', () => {
    const result = judgeTimeDifference([timed('a', [5]), timed('b', [])]);
    assert.equal(result.verdict, 'undetermined');
    assert.equal(result.ratio, undefined);
  });

  test('最も速い中央値が計測の下限を下回るときは、下限で割る。', () => {
    const result = judgeTimeDifference([timed('a', [0]), timed('b', [1])]);
    assert.equal(result.ratio, 1 / TIMER_RESOLUTION_MS);
    assert.equal(result.verdict, 'differs');
  });

  test('中央値が計測の下限より小さい 2 つの種類は、比が 1 で、判定できないとする。', () => {
    const result = judgeTimeDifference([timed('a', [0]), timed('b', [0.004])]);
    assert.equal(result.ratio, 1);
    assert.equal(result.verdict, 'undetermined');
  });

  test('種類の順序を入れ替えても、判定は変わらない。', () => {
    const kinds = [
      timed('slow', [20]),
      timed('fast', [0.1]),
      timed('mid', [5]),
    ];
    const forward = judgeTimeDifference(kinds);
    const reversed = judgeTimeDifference([...kinds].reverse());
    assert.equal(forward.verdict, reversed.verdict);
    assert.equal(forward.ratio, reversed.ratio);
    assert.equal(forward.fastest?.id, reversed.fastest?.id);
    assert.equal(forward.slowest?.id, reversed.slowest?.id);
  });
});

/** 手順を作る。 */
function step(
  expect: ProbeStep['expect'],
  code: string,
  source: ProbeStep['source'],
): ProbeStep {
  return {
    stage: '区分',
    operation: '呼び出し',
    expect,
    code,
    source,
  };
}

describe('judgeProbe', () => {
  test('拒否されるべき呼び出しがすべて拒否され、層が 1 つなら、止めたと判定する。', () => {
    const result = judgeProbe([
      step('rejected', 'invalidState', 'wasm'),
      step('rejected', 'invalidState', 'wasm'),
    ]);
    assert.equal(result.verdict, 'blocked');
    assert.deepEqual(result.layers, ['wasm']);
  });

  test('拒否した層が複数なら、現れた順に重複なく並べる。', () => {
    const result = judgeProbe([
      step('rejected', 'closed', 'sdk'),
      step('rejected', 'invalidState', 'wasm'),
      step('rejected', 'closed', 'sdk'),
    ]);
    assert.equal(result.verdict, 'blocked');
    assert.deepEqual(result.layers, ['sdk', 'wasm']);
  });

  test('成功するべき呼び出しが成功していても、止めたと判定できる。', () => {
    const result = judgeProbe([
      step('accepted', SUCCEEDED, undefined),
      step('rejected', 'closed', 'sdk'),
    ]);
    assert.equal(result.verdict, 'blocked');
    assert.deepEqual(result.layers, ['sdk']);
  });

  test('拒否されるべき呼び出しが 1 つでも成功したら、止めていないと判定する。', () => {
    const result = judgeProbe([
      step('rejected', 'invalidState', 'wasm'),
      step('rejected', SUCCEEDED, undefined),
    ]);
    assert.equal(result.verdict, 'notBlocked');
  });

  test('止めていない手順があれば、成功するべき呼び出しの失敗があっても止めていないと判定する。', () => {
    const result = judgeProbe([
      step('accepted', 'closed', 'sdk'),
      step('rejected', SUCCEEDED, undefined),
    ]);
    assert.equal(result.verdict, 'notBlocked');
  });

  test('成功するべき呼び出しが失敗したら、判定できないとする。', () => {
    const result = judgeProbe([
      step('accepted', 'closed', 'sdk'),
      step('rejected', 'closed', 'sdk'),
    ]);
    assert.equal(result.verdict, 'undetermined');
  });

  test('拒否が SDK のエラーでない失敗なら、判定できないとする。', () => {
    const result = judgeProbe([
      step('rejected', 'unexpected', 'other'),
      step('rejected', 'invalidState', 'wasm'),
    ]);
    assert.equal(result.verdict, 'undetermined');
  });

  test('手順が空なら、判定できないとし、層も無い。', () => {
    const result = judgeProbe([]);
    assert.equal(result.verdict, 'undetermined');
    assert.deepEqual(result.layers, []);
  });

  test('拒否されるべき呼び出しが 1 つも無いなら、判定できないとする。', () => {
    const result = judgeProbe([step('accepted', SUCCEEDED, undefined)]);
    assert.equal(result.verdict, 'undetermined');
  });
});
