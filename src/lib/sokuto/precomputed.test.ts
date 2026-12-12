/**
 * 事前計算の結果の検証 (`precomputed.ts`) のテスト。
 *
 * 小さな正常なデータを作り、1 か所ずつ壊して、検証が違反を見つけることを確かめる。
 * 期待値は仕様から手で決める。実データの検証は `src/data/sokuto/precomputedData.test.ts` にある。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCorrespondence,
  findEntry,
  PrecomputedDataError,
  validatePrecomputed,
} from './precomputed';
import { availableGatingModes, buildRequest } from './request';
import type {
  GatingMode,
  PrecomputedData,
  PrecomputedEntry,
  SokutoSample,
  SystemOneResponse,
  Tier,
} from './types';

/** 検査用の例文。3 種類の質問を持つ。 */
const sample: SokutoSample = {
  id: 'fixture',
  kind: 'in-scope',
  title: '検査用',
  note: '検査用の例文。',
  state: 'ログインできません。',
  questions: {
    department: {
      type: 'choice',
      instructions: '担当部門を判定してください。',
      criteria: {
        technical: '技術的な問い合わせ',
        billing: '請求の問い合わせ',
        general: 'その他の問い合わせ',
      },
    },
    urgency: {
      type: 'score',
      instructions: '緊急度を評価してください。',
      criteria: ['低', '中', '高'],
    },
    refund: { type: 'noul', instructions: '返金を求めている。' },
  },
};

/** 検査用の応答。各回答のゲーティングが、集計と矛盾しない。 */
function makeResponse(): SystemOneResponse {
  return {
    model: 'sokuto-fixture',
    answers: {
      department: {
        type: 'choice',
        choice: 'technical',
        probabilities: { technical: 0.7, billing: 0.2, general: 0.1 },
        confidence: 0.4,
        gating: {
          route: 'confirm_or_escalate',
          confidence: 0.4,
          entropy: 0.5,
          margin: 0.5,
          energy: 0.3,
          is_ood: false,
          reason: '確認が必要です。',
        },
      },
      urgency: {
        type: 'score',
        score: 1.3,
        legend: { '0': '低', '1': '中', '2': '高' },
        probabilities: { '0': 0.2, '1': 0.3, '2': 0.5 },
        confidence: 0.1,
        gating: {
          route: 'fallback',
          confidence: 0.1,
          is_ood: false,
          reason: '確信度が低い。',
        },
      },
      refund: {
        type: 'noul',
        noul: 0.25,
        gating: {
          route: 'auto_execute',
          confidence: 0.9,
          is_ood: false,
          reason: '確信度が高い。',
        },
      },
    },
    usage: { input_tokens: 40, output_tokens: 0 },
    routing: {
      aggregate_route: 'fallback',
      auto_execute_count: 1,
      confirm_count: 1,
      fallback_count: 1,
      escalation_needed: true,
    },
  };
}

/** 検査用の結果 1 件。 */
function makeEntry(tier: Tier, gatingMode: GatingMode): PrecomputedEntry {
  return {
    sampleId: sample.id,
    gatingMode,
    request: buildRequest(sample, tier, gatingMode),
    response: makeResponse(),
    timing: { httpMs: 30, inferenceMs: 28, runs: 5 },
  };
}

/** 検査用の正常なデータ。毎回、新しいオブジェクトを返す。 */
function makeData(): PrecomputedData {
  const results: PrecomputedEntry[] = [];
  for (const tier of ['tier1', 'tier2'] as const) {
    for (const mode of availableGatingModes(tier)) {
      results.push(makeEntry(tier, mode));
    }
  }
  return {
    schemaVersion: 1,
    meta: {
      sokuto: { version: '0.4.0-beta.1', commit: '2186ccc' },
      referenceTime: '2026-12-12T00:00:00Z',
      machine: { chip: 'Apple M4 Pro', os: 'macOS', arch: 'arm64' },
      server: { poolSize: 1, intraThreads: 4, interThreads: 1 },
      models: {
        tier1: { name: '130M', precision: 'FP32', sha256: 'a'.repeat(64) },
        tier2: { name: '310M', precision: 'FP32', sha256: 'b'.repeat(64) },
      },
    },
    results,
  };
}

/**
 * 書き換えられる形のデータ。壊す操作で使う。
 * 型に反する値 (文字列の `gating`、欠けた項目など) を意図して入れるため、`any` で受ける。
 */
type Mutable = {
  schemaVersion: unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  meta: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  results: any[];
};

/** 壊し方の名前、壊す操作、エラーの説明に含まれるべき語。 */
const breakages: readonly (readonly [
  string,
  (data: Mutable) => void,
  string,
])[] = [
  ['schemaVersion が 2', (d) => (d.schemaVersion = 2), 'schemaVersion'],
  [
    'sokuto の版が空',
    (d) => (d.meta.sokuto.version = ''),
    'meta.sokuto.version',
  ],
  [
    'コミットが 16 進数でない',
    (d) => (d.meta.sokuto.commit = 'xyz'),
    'meta.sokuto.commit',
  ],
  [
    '基準時刻が UTC の形でない',
    (d) => (d.meta.referenceTime = '2026-12-12 00:00:00'),
    'meta.referenceTime',
  ],
  [
    '基準時刻が存在しない日付',
    (d) => (d.meta.referenceTime = '2026-02-30T00:00:00Z'),
    'meta.referenceTime',
  ],
  ['機械のチップが空', (d) => (d.meta.machine.chip = ''), 'meta.machine.chip'],
  ['プール数が 0', (d) => (d.meta.server.poolSize = 0), 'meta.server.poolSize'],
  [
    'スレッド数が小数',
    (d) => (d.meta.server.intraThreads = 1.5),
    'meta.server.intraThreads',
  ],
  [
    'SHA-256 が 64 文字でない',
    (d) => (d.meta.models.tier1.sha256 = 'abc'),
    'meta.models.tier1.sha256',
  ],
  [
    'SHA-256 に大文字がある',
    (d) => (d.meta.models.tier1.sha256 = 'A'.repeat(64)),
    'meta.models.tier1.sha256',
  ],
  [
    '精度が FP32 でない',
    (d) => (d.meta.models.tier2.precision = 'INT8'),
    'meta.models.tier2.precision',
  ],
  [
    '2 つの階層の SHA-256 が同じ',
    (d) => (d.meta.models.tier2.sha256 = d.meta.models.tier1.sha256),
    'sha256',
  ],
  ['結果が空', (d) => (d.results = []), 'results'],
  ['結果が重複', (d) => d.results.push(structuredClone(d.results[0])), '重複'],
  [
    'Tier 2 に調整後の設定',
    (d) => (d.results[2].gatingMode = 'tuned'),
    'gatingMode',
  ],
  [
    '調整後なのに gating が無い',
    (d) => delete d.results[1].request.gating,
    'request',
  ],
  [
    '既定値なのに gating がある',
    (d) => (d.results[0].request.gating = { energy_threshold: 2.5 }),
    'request',
  ],
  [
    '調整後の閾値が違う',
    (d) => (d.results[1].request.gating = { energy_threshold: 9 }),
    'request',
  ],
  [
    '回答が欠けている',
    (d) => delete d.results[0].response.answers.refund,
    'answers',
  ],
  [
    '質問に無い回答がある',
    (d) =>
      (d.results[0].response.answers.extra =
        d.results[0].response.answers.refund),
    'answers',
  ],
  [
    '回答の種類が質問と違う',
    (d) =>
      (d.results[0].response.answers.department =
        d.results[0].response.answers.refund),
    'department',
  ],
  [
    'Choice の確率の合計が 1 でない',
    (d) =>
      (d.results[0].response.answers.department.probabilities.general = 0.5),
    '合計',
  ],
  [
    '確率が 1 を超える',
    (d) => {
      const probabilities =
        d.results[0].response.answers.department.probabilities;
      probabilities.technical = 1.2;
      probabilities.billing = -0.2;
      probabilities.general = 0;
    },
    '範囲',
  ],
  [
    'Choice の採択が最大の確率の候補でない',
    (d) => (d.results[0].response.answers.department.choice = 'billing'),
    '最大',
  ],
  [
    'Choice の採択が候補に無い',
    (d) => (d.results[0].response.answers.department.choice = 'unknown'),
    'department.choice',
  ],
  [
    '確率の鍵が候補と違う',
    (d) => {
      const answer = d.results[0].response.answers.department;
      answer.probabilities = { technical: 0.7, billing: 0.2, other: 0.1 };
    },
    'department.probabilities',
  ],
  [
    'Score が確率の加重平均と違う',
    (d) => (d.results[0].response.answers.urgency.score = 2),
    'urgency.score',
  ],
  [
    'Score の凡例が段階と違う',
    (d) => (d.results[0].response.answers.urgency.legend['1'] = '別'),
    'urgency.legend',
  ],
  [
    'Score の確率の数が段階と違う',
    (d) => delete d.results[0].response.answers.urgency.probabilities['2'],
    'urgency.probabilities',
  ],
  [
    'Noul が 1 を超える',
    (d) => (d.results[0].response.answers.refund.noul = 1.5),
    'refund.noul',
  ],
  [
    '確信度が有限でない',
    (d) => (d.results[0].response.answers.department.confidence = Number.NaN),
    'department.confidence',
  ],
  [
    '経路が列挙にない',
    (d) => (d.results[0].response.answers.refund.gating.route = 'skip'),
    'refund.gating.route',
  ],
  [
    'OOD なのに fallback でない',
    (d) => (d.results[0].response.answers.department.gating.is_ood = true),
    'is_ood',
  ],
  [
    'ゲーティングの理由が空',
    (d) => (d.results[0].response.answers.refund.gating.reason = ''),
    'refund.gating.reason',
  ],
  [
    '集計の件数が回答と合わない',
    (d) => (d.results[0].response.routing.fallback_count = 0),
    'routing',
  ],
  [
    '回答のゲーティングが欠けている',
    (d) => delete d.results[0].response.answers.refund.gating,
    'refund.gating',
  ],
  [
    '全体の経路が、件数から決まる最悪の経路と違う',
    (d) => (d.results[0].response.routing.aggregate_route = 'auto_execute'),
    'aggregate_route',
  ],
  [
    'escalation_needed が、全体の経路と矛盾する',
    (d) => (d.results[0].response.routing.escalation_needed = false),
    'escalation_needed',
  ],
  [
    'トークン数が 0',
    (d) => (d.results[0].response.usage.input_tokens = 0),
    'input_tokens',
  ],
  [
    '出力のトークンが 0 でない',
    (d) => (d.results[0].response.usage.output_tokens = 3),
    'output_tokens',
  ],
  [
    'サーバー内の時間が負',
    (d) => (d.results[0].timing.httpMs = -1),
    'timing.httpMs',
  ],
  [
    '推論の時間が HTTP の時間を超える',
    (d) => (d.results[0].timing.inferenceMs = 99),
    'timing.inferenceMs',
  ],
  ['測定の回数が 0', (d) => (d.results[0].timing.runs = 0), 'timing.runs'],
];

describe('validatePrecomputed', () => {
  test('正常なデータは、そのまま通る。', () => {
    const data = makeData();
    assert.deepEqual(validatePrecomputed(structuredClone(data)), data);
  });

  for (const [name, breakIt, expected] of breakages) {
    test(`${name}場合は、「${expected}」を挙げて失敗する。`, () => {
      const data = structuredClone(makeData()) as unknown as Mutable;
      breakIt(data);
      assert.throws(
        () => validatePrecomputed(data),
        (error: unknown) => {
          assert.ok(error instanceof PrecomputedDataError);
          assert.ok(
            error.problems.some((problem) => problem.includes(expected)),
            `違反の一覧に「${expected}」が無い: ${error.problems.join(' / ')}`,
          );
          return true;
        },
      );
    });
  }

  for (const [name, value] of [
    ['null', null],
    ['文字列', 'x'],
    ['配列', []],
    ['数', 1],
  ] as const) {
    test(`${name}は、オブジェクトでないため失敗する。`, () => {
      assert.throws(() => validatePrecomputed(value), PrecomputedDataError);
    });
  }

  test('複数の違反は、すべて 1 つの例外にまとめる。', () => {
    const data = structuredClone(makeData()) as unknown as Mutable;
    data.meta.sokuto.version = '';
    data.results[0].timing.runs = 0;
    assert.throws(
      () => validatePrecomputed(data),
      (error: unknown) => {
        assert.ok(error instanceof PrecomputedDataError);
        assert.equal(error.problems.length, 2);
        return true;
      },
    );
  });

  test('Score の確率の誤差が 1e-9 なら、合計 1 とみなす。', () => {
    const data = structuredClone(makeData()) as unknown as Mutable;
    data.results[0].response.answers.urgency.probabilities['2'] = 0.5 + 1e-9;
    assert.doesNotThrow(() => validatePrecomputed(data));
  });
});

describe('checkCorrespondence', () => {
  test('例文と結果が対応していれば、違反なし。', () => {
    assert.deepEqual(checkCorrespondence(makeData(), [sample]), []);
  });

  test('例文の State を直したのに結果が古ければ、例文の ID を挙げる。', () => {
    const changed: SokutoSample = { ...sample, state: 'ログインできません！' };
    const problems = checkCorrespondence(makeData(), [changed]);
    assert.equal(problems.length, 3);
    for (const problem of problems) {
      assert.ok(problem.includes('fixture'), problem);
    }
  });

  test('候補の並びを変えた例文は、結果と対応しない。', () => {
    const changed: SokutoSample = {
      ...sample,
      questions: {
        ...sample.questions,
        department: {
          type: 'choice',
          instructions: '担当部門を判定してください。',
          criteria: {
            billing: '請求の問い合わせ',
            technical: '技術的な問い合わせ',
            general: 'その他の問い合わせ',
          },
        },
      },
    };
    assert.equal(checkCorrespondence(makeData(), [changed]).length, 3);
  });

  test('階層と設定の組の結果が欠けていれば、その組を挙げる。', () => {
    const data = makeData();
    const withoutTier2: PrecomputedData = {
      ...data,
      results: data.results.filter((entry) => entry.request.tier !== 'tier2'),
    };
    const problems = checkCorrespondence(withoutTier2, [sample]);
    assert.equal(problems.length, 1);
    assert.ok(problems[0]?.includes('tier2'), problems[0]);
  });

  test('例文に無い結果は、違反とする。', () => {
    const data = makeData();
    const orphan: PrecomputedEntry = {
      ...data.results[0]!,
      sampleId: 'removed',
    };
    const problems = checkCorrespondence(
      { ...data, results: [...data.results, orphan] },
      [sample],
    );
    assert.equal(problems.length, 1);
    assert.ok(problems[0]?.includes('removed'), problems[0]);
  });

  test('例文が空で結果がある場合は、結果の数だけ違反を返す。', () => {
    assert.equal(checkCorrespondence(makeData(), []).length, 3);
  });

  test('例文を足したのに結果が無ければ、その例文の全組を挙げる。', () => {
    const added: SokutoSample = { ...sample, id: 'added' };
    const problems = checkCorrespondence(makeData(), [sample, added]);
    assert.equal(problems.length, 3);
    for (const problem of problems) {
      assert.ok(problem.includes('added'), problem);
    }
  });
});

describe('findEntry', () => {
  const data = makeData();

  test('要求に一致する結果を返す。', () => {
    const request = buildRequest(sample, 'tier1', 'tuned');
    const found = findEntry(data, request);
    assert.equal(found?.gatingMode, 'tuned');
    assert.equal(found?.request.tier, 'tier1');
  });

  test('Tier 1 の既定値と調整後を取り違えない。', () => {
    const byDefault = findEntry(data, buildRequest(sample, 'tier1', 'default'));
    const tuned = findEntry(data, buildRequest(sample, 'tier1', 'tuned'));
    assert.equal(byDefault?.gatingMode, 'default');
    assert.equal(tuned?.gatingMode, 'tuned');
  });

  test('階層が違えば、別の結果を返す。', () => {
    const found = findEntry(data, buildRequest(sample, 'tier2', 'default'));
    assert.equal(found?.request.tier, 'tier2');
  });

  test('State が 1 文字でも違えば、undefined。', () => {
    const request = {
      ...buildRequest(sample, 'tier1', 'default'),
      state: 'ログインできません',
    };
    assert.equal(findEntry(data, request), undefined);
  });

  test('結果が空のデータでは、undefined。', () => {
    assert.equal(
      findEntry(
        { ...data, results: [] },
        buildRequest(sample, 'tier1', 'default'),
      ),
      undefined,
    );
  });
});
