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

function gating(route: GatingDetail['route']): GatingDetail {
  return { route, confidence: 0.5, is_ood: route === 'fallback', reason: '' };
}

function choiceAnswer(
  choice: string,
  route?: GatingDetail['route'],
): ChoiceAnswer {
  return {
    type: 'choice',
    choice,
    probabilities: { technical: 0.5, billing: 0.3, sales: 0.2 },
    confidence: 0.5,
    ...(route === undefined ? {} : { gating: gating(route) }),
  };
}

function scoreAnswer(score: number): ScoreAnswer {
  return {
    type: 'score',
    score,
    legend: {},
    probabilities: {},
    confidence: 0.5,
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

  test('回答の種類が想定と食い違うときに、判定しないことを確認。', () => {
    const view = evaluateExpectation(
      { kind: 'choice', acceptable: ['technical'] },
      scoreAnswer(1),
    );
    assert.equal(view.verdict, 'unknown');
    assert.equal(view.verdictLabel, undefined);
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
      '想定: 当てはまる候補なし (経路はフォールバックになること)',
    );
    assert.equal(view.verdict, 'match');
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
      '想定: 段階 1〜2',
    );
    assert.equal(
      evaluateExpectation({ kind: 'score', min: 2, max: 2 }, scoreAnswer(2))
        .text,
      '想定: 段階 2',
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
