/**
 * 例文ごとの想定の比較 (`expected.ts`) のテスト。
 *
 * 期待値は、仕様 (想定の範囲に入れば一致、フォールバックなら一致、など) から手で決める。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateExpectation, findExpectations } from './expected';
import type {
  ChoiceAnswer,
  ChoiceQuestion,
  ExpectedAnswer,
  GatingDetail,
  JudgeRequest,
  NoulAnswer,
  ScoreAnswer,
  SokutoSample,
} from './types';

const choiceQuestion: ChoiceQuestion = {
  type: 'choice',
  instructions: '部門',
  criteria: { technical: '技術', billing: '請求', sales: '営業' },
};

function gating(
  route: GatingDetail['route'],
  isOod: boolean = route === 'fallback',
): GatingDetail {
  return { route, confidence: 0.5, is_ood: isOod, reason: '' };
}

function choiceAnswer(
  choice: string,
  route?: GatingDetail['route'],
  isOod?: boolean,
): ChoiceAnswer {
  return {
    type: 'choice',
    choice,
    probabilities: { technical: 0.5, billing: 0.3, sales: 0.2 },
    confidence: 0.5,
    ...(route === undefined ? {} : { gating: gating(route, isOod) }),
  };
}

function scoreAnswer(
  score: number,
  route?: GatingDetail['route'],
): ScoreAnswer {
  return {
    type: 'score',
    score,
    legend: {},
    probabilities: {},
    confidence: 0.5,
    ...(route === undefined ? {} : { gating: gating(route) }),
  };
}

const noulAnswer: NoulAnswer = { type: 'noul', noul: 0.9, confidence: 0.9 };

describe('evaluateExpectation: Choice', () => {
  test('想定の候補を選んだときの、一致の判定に成功。', () => {
    const expected: ExpectedAnswer = {
      kind: 'choice',
      acceptable: ['technical'],
      best: 'technical',
    };
    const view = evaluateExpectation(expected, choiceAnswer('technical'));
    assert.equal(view.text, '想定: technical');
    assert.equal(view.verdict, 'match');
    assert.equal(view.verdictLabel, '想定どおり');
  });

  test('想定にない候補を選んだときの、不一致の判定に成功。', () => {
    const view = evaluateExpectation(
      { kind: 'choice', acceptable: ['technical'], best: 'technical' },
      choiceAnswer('billing'),
    );
    assert.equal(view.verdict, 'mismatch');
    assert.equal(view.verdictLabel, '想定と異なる');
  });

  test('最も妥当な候補のほかに妥当な候補があるときの、文と一致の判定に成功。', () => {
    const expected: ExpectedAnswer = {
      kind: 'choice',
      acceptable: ['technical', 'billing'],
      best: 'technical',
    };
    const view = evaluateExpectation(expected, choiceAnswer('billing'));
    assert.equal(view.text, '想定: technical (billing も妥当)');
    assert.equal(view.verdict, 'match');
  });

  test('最も妥当な候補が無く、複数の候補が妥当なときの、文の整形に成功。', () => {
    const view = evaluateExpectation(
      { kind: 'choice', acceptable: ['billing', 'technical'] },
      choiceAnswer('sales'),
    );
    assert.equal(view.text, '想定: billing または technical');
    assert.equal(view.verdict, 'mismatch');
  });

  test('想定の候補を選んでも、経路がフォールバックなら、保留として示すことを確認。', () => {
    const view = evaluateExpectation(
      { kind: 'choice', acceptable: ['technical'], best: 'technical' },
      choiceAnswer('technical', 'fallback'),
    );
    assert.equal(view.verdict, 'held');
    assert.equal(view.verdictLabel, '候補は想定内、判定は保留');
  });

  test('想定の候補を選び、経路がフォールバック以外なら、一致とすることを確認。', () => {
    for (const route of ['auto_execute', 'confirm_or_escalate'] as const) {
      const view = evaluateExpectation(
        { kind: 'choice', acceptable: ['technical'] },
        choiceAnswer('technical', route),
      );
      assert.equal(view.verdict, 'match', route);
    }
  });

  test('想定にない候補を選び、経路がフォールバックのときは、不一致のままであることを確認。', () => {
    const view = evaluateExpectation(
      { kind: 'choice', acceptable: ['technical'] },
      choiceAnswer('billing', 'fallback'),
    );
    assert.equal(view.verdict, 'mismatch');
  });

  test('回答の種類が想定と食い違うときに、判定しないことを確認。', () => {
    const view = evaluateExpectation(
      { kind: 'choice', acceptable: ['technical'] },
      scoreAnswer(1),
    );
    assert.equal(view.verdict, 'unknown');
    assert.equal(view.verdictLabel, undefined);
  });
});

describe('evaluateExpectation: 迷うべき入力', () => {
  const expected: ExpectedAnswer = {
    kind: 'choice',
    acceptable: ['billing', 'technical'],
    hedge: true,
  };

  test('想定の文に、迷うべき入力であることを含めることを確認。', () => {
    const view = evaluateExpectation(expected, choiceAnswer('technical'));
    assert.equal(
      view.text,
      '想定: 高確信にならないこと (迷うべき入力。妥当な候補: billing または technical)',
    );
  });

  test('高確信 (auto_execute) で答えたときは、答えが想定内でも不一致とすることを確認。', () => {
    const view = evaluateExpectation(
      expected,
      choiceAnswer('technical', 'auto_execute'),
    );
    assert.equal(view.verdict, 'mismatch');
    assert.equal(view.verdictLabel, '迷うべき入力に、高確信で答えた');
  });

  test('確認に回し、答えが想定内のときは、一致とすることを確認。', () => {
    const view = evaluateExpectation(
      expected,
      choiceAnswer('technical', 'confirm_or_escalate'),
    );
    assert.equal(view.verdict, 'match');
    assert.equal(view.verdictLabel, '想定どおり (高確信にならなかった)');
  });

  test('確認に回しても、答えが想定外のときは、不一致とすることを確認。', () => {
    const view = evaluateExpectation(
      expected,
      choiceAnswer('sales', 'confirm_or_escalate'),
    );
    assert.equal(view.verdict, 'mismatch');
    assert.equal(view.verdictLabel, '想定と異なる');
  });

  test('保留 (fallback) に回したときは、答えを問わず、一致とすることを確認。', () => {
    for (const choice of ['technical', 'sales']) {
      const view = evaluateExpectation(
        expected,
        choiceAnswer(choice, 'fallback'),
      );
      assert.equal(view.verdict, 'match', choice);
      assert.equal(view.verdictLabel, '想定どおり (高確信にならなかった)');
    }
  });

  test('最も妥当な候補が決まっている迷うべき入力でも、文は高確信にならないことを先に書くことを確認。', () => {
    const view = evaluateExpectation(
      {
        kind: 'choice',
        acceptable: ['tracking'],
        best: 'tracking',
        hedge: true,
      },
      choiceAnswer('tracking', 'confirm_or_escalate'),
    );
    assert.equal(
      view.text,
      '想定: 高確信にならないこと (迷うべき入力。妥当な候補: tracking)',
    );
  });

  test('経路の情報が無いときに、判定しないことを確認。', () => {
    const view = evaluateExpectation(expected, choiceAnswer('technical'));
    assert.equal(view.verdict, 'unknown');
    assert.equal(view.verdictLabel, undefined);
  });

  test('回答の種類が食い違うときに、判定しないことを確認。', () => {
    assert.equal(
      evaluateExpectation(expected, scoreAnswer(1, 'auto_execute')).verdict,
      'unknown',
    );
  });
});

describe('evaluateExpectation: 当てはまる候補なし', () => {
  const expected: ExpectedAnswer = { kind: 'no-fit' };

  test('経路がフォールバックのときの、一致の判定に成功。', () => {
    const view = evaluateExpectation(
      expected,
      choiceAnswer('technical', 'fallback'),
    );
    assert.equal(
      view.text,
      '想定: 当てはまる候補なし (OOD として、経路がフォールバックになること)',
    );
    assert.equal(view.verdict, 'match');
  });

  test('フォールバックでも OOD でないときは、保留として示すことを確認。', () => {
    const view = evaluateExpectation(
      expected,
      choiceAnswer('technical', 'fallback', false),
    );
    assert.equal(view.verdict, 'held');
    assert.equal(view.verdictLabel, '保留だが、OOD ではない');
  });

  test('経路がフォールバックでないときの、不一致の判定に成功。', () => {
    for (const route of ['auto_execute', 'confirm_or_escalate'] as const) {
      const view = evaluateExpectation(
        expected,
        choiceAnswer('technical', route),
      );
      assert.equal(view.verdict, 'mismatch', route);
    }
  });

  test('ゲーティングの情報が無いときに、判定しないことを確認。', () => {
    const view = evaluateExpectation(expected, choiceAnswer('technical'));
    assert.equal(view.verdict, 'unknown');
  });
});

describe('evaluateExpectation: Score', () => {
  const expected: ExpectedAnswer = { kind: 'score', min: 1, max: 2 };

  test('範囲の文の整形に成功。', () => {
    assert.equal(
      evaluateExpectation(expected, scoreAnswer(1.5)).text,
      '想定: 段階 1〜2 (前後 0.5 まで許容)',
    );
    assert.equal(
      evaluateExpectation({ kind: 'score', min: 2, max: 2 }, scoreAnswer(2))
        .text,
      '想定: 段階 2 (前後 0.5 まで許容)',
    );
  });

  test('尺度の端の想定でも、尺度の外の値を許容の範囲として書かないことを確認。', () => {
    const text = evaluateExpectation(
      { kind: 'score', min: 0, max: 1 },
      scoreAnswer(0.5),
    ).text;
    assert.equal(text, '想定: 段階 0〜1 (前後 0.5 まで許容)');
    assert.doesNotMatch(text, /-0\.5/u);
  });

  test('範囲に入っていても、経路がフォールバックなら、保留として示すことを確認。', () => {
    const view = evaluateExpectation(expected, scoreAnswer(1.5, 'fallback'));
    assert.equal(view.verdict, 'held');
    assert.equal(view.verdictLabel, '段階は想定内、判定は保留');
    assert.equal(
      evaluateExpectation(expected, scoreAnswer(3, 'fallback')).verdict,
      'mismatch',
    );
    assert.equal(
      evaluateExpectation(expected, scoreAnswer(1.5, 'confirm_or_escalate'))
        .verdict,
      'match',
    );
  });

  const cases: readonly [number, 'match' | 'mismatch'][] = [
    [0.5, 'match'],
    [1, 'match'],
    [2.5, 'match'],
    [0.49, 'mismatch'],
    [2.51, 'mismatch'],
    [3, 'mismatch'],
  ];
  for (const [score, verdict] of cases) {
    test(`期待値 ${score} の判定が ${verdict} になることを確認 (両端から 0.5 の幅を許す)。`, () => {
      assert.equal(
        evaluateExpectation(expected, scoreAnswer(score)).verdict,
        verdict,
      );
    });
  }

  test('回答の種類が食い違うときに、判定しないことを確認。', () => {
    assert.equal(evaluateExpectation(expected, noulAnswer).verdict, 'unknown');
  });
});

describe('evaluateExpectation: 決められない', () => {
  test('理由の表示と、判定しないことを確認。', () => {
    const view = evaluateExpectation(
      { kind: 'undetermined', reason: 'State に根拠が無い。' },
      choiceAnswer('technical', 'fallback'),
    );
    assert.equal(view.text, '想定: 決められない (State に根拠が無い。)');
    assert.equal(view.verdict, 'unknown');
    assert.equal(view.verdictLabel, undefined);
  });
});

describe('findExpectations', () => {
  const expected: Record<string, ExpectedAnswer> = {
    department: { kind: 'choice', acceptable: ['technical'] },
  };
  const sample: SokutoSample = {
    id: 'a',
    kind: 'in-scope',
    title: 'a',
    note: 'a',
    state: '状態。',
    questions: { department: choiceQuestion },
    expected,
  };
  const other: SokutoSample = {
    ...sample,
    id: 'b',
    state: '別の状態。',
    expected: undefined,
  };
  const request = (overrides: Partial<JudgeRequest>): JudgeRequest => ({
    tier: 'tier1',
    state: sample.state,
    questions: sample.questions,
    ...overrides,
  });

  test('例文と同じ State と質問の要求から、想定の取得に成功。', () => {
    assert.equal(findExpectations(request({}), [other, sample]), expected);
  });

  test('階層とゲーティングが違っても、想定の取得に成功。', () => {
    assert.equal(
      findExpectations(
        request({ tier: 'tier2', gating: { energy_threshold: 2.5 } }),
        [sample],
      ),
      expected,
    );
  });

  test('State を編集した要求に、想定を返さないことを確認。', () => {
    assert.equal(
      findExpectations(request({ state: '状態を直した。' }), [sample]),
      undefined,
    );
  });

  test('質問を編集した要求に、想定を返さないことを確認。', () => {
    assert.equal(
      findExpectations(
        request({
          questions: {
            department: { ...choiceQuestion, instructions: '別の指示' },
          },
        }),
        [sample],
      ),
      undefined,
    );
  });

  test('候補の並びを変えた要求に、想定を返さないことを確認。', () => {
    assert.equal(
      findExpectations(
        request({
          questions: {
            department: {
              ...choiceQuestion,
              criteria: { billing: '請求', technical: '技術', sales: '営業' },
            },
          },
        }),
        [sample],
      ),
      undefined,
    );
  });

  test('想定を持たない例文に一致したときに、undefined を返すことを確認。', () => {
    assert.equal(
      findExpectations(request({ state: other.state }), [other]),
      undefined,
    );
  });
});
