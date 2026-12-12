/**
 * 判定の要求の組み立てと、比較・検査 (`request.ts`) のテスト。
 *
 * 期待値は仕様から手で決める。実装の出力を貼り付けない。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  availableGatingModes,
  buildRequest,
  checkInputLimits,
  findRelativeDateWords,
  gatingFor,
  isSameRequest,
  requestKey,
  SOKUTO_INPUT_LIMITS,
  toWireBody,
  TUNED_ENERGY_THRESHOLD,
} from './request';
import type {
  ChoiceQuestion,
  JudgeRequest,
  SokutoQuestions,
  SokutoSample,
} from './types';

/** 3 候補の Choice の質問。 */
const choiceQuestion: ChoiceQuestion = {
  type: 'choice',
  instructions: '担当部門を判定してください。',
  criteria: { technical: '技術的な問い合わせ', billing: '請求の問い合わせ' },
};

/** 検査用の例文の本文。 */
const sampleBody: Pick<SokutoSample, 'state' | 'questions'> = {
  state: 'ログインできません。',
  questions: { department: choiceQuestion },
};

/** 検査用の要求。 */
const baseRequest: JudgeRequest = { tier: 'tier1', ...sampleBody };

/** 同じ文字を、コードポイントで数えて n 個並べる。 */
const repeat = (char: string, count: number): string => char.repeat(count);

/** n 個の候補を持つ Choice の質問。候補の説明は 1 文字。 */
function choiceWithCandidates(count: number): ChoiceQuestion {
  const criteria: Record<string, string> = {};
  for (let index = 0; index < count; index += 1) {
    criteria[`c${index}`] = 'あ';
  }
  return { type: 'choice', instructions: 'い', criteria };
}

describe('availableGatingModes', () => {
  /** 階層、期待する設定の一覧。 */
  const cases = [
    ['tier1', ['default', 'tuned']],
    ['tier2', ['default']],
  ] as const;
  for (const [tier, expected] of cases) {
    test(`${tier} の設定の一覧は、既定値を先頭にして ${expected.join('、')}。`, () => {
      assert.deepEqual(availableGatingModes(tier), expected);
    });
  }
});

describe('gatingFor', () => {
  test('Tier 1 の既定値は、サーバーに任せる (undefined)。', () => {
    assert.equal(gatingFor('tier1', 'default'), undefined);
  });

  test('Tier 1 の調整後は、energy_threshold だけを置き換える。', () => {
    assert.deepEqual(gatingFor('tier1', 'tuned'), {
      energy_threshold: TUNED_ENERGY_THRESHOLD,
    });
  });

  test('Tier 2 の既定値は、サーバーに任せる (undefined)。', () => {
    assert.equal(gatingFor('tier2', 'default'), undefined);
  });

  test('Tier 2 の調整後は、設定が無いため RangeError。', () => {
    assert.throws(() => gatingFor('tier2', 'tuned'), RangeError);
  });

  test('調整後の閾値は、2.5。', () => {
    assert.equal(TUNED_ENERGY_THRESHOLD, 2.5);
  });
});

describe('buildRequest', () => {
  test('既定値の要求は、gating の項目を持たない。', () => {
    const request = buildRequest(sampleBody, 'tier1', 'default');
    assert.equal(request.tier, 'tier1');
    assert.equal(request.state, sampleBody.state);
    assert.deepEqual(request.questions, sampleBody.questions);
    assert.equal('gating' in request, false);
  });

  test('調整後の要求は、gating に energy_threshold を持つ。', () => {
    const request = buildRequest(sampleBody, 'tier1', 'tuned');
    assert.deepEqual(request.gating, { energy_threshold: 2.5 });
  });

  test('Tier 2 の既定値の要求は、階層を tier2 にする。', () => {
    const request = buildRequest(sampleBody, 'tier2', 'default');
    assert.equal(request.tier, 'tier2');
    assert.equal('gating' in request, false);
  });

  test('Tier 2 の調整後は、RangeError。', () => {
    assert.throws(() => buildRequest(sampleBody, 'tier2', 'tuned'), RangeError);
  });
});

describe('toWireBody', () => {
  test('階層を含めず、state と questions だけを返す。', () => {
    const body = toWireBody(baseRequest);
    assert.deepEqual(Object.keys(body).sort(), ['questions', 'state']);
  });

  test('gating があれば、そのまま含める。', () => {
    const body = toWireBody({
      ...baseRequest,
      gating: { energy_threshold: 2.5 },
    });
    assert.deepEqual(body.gating, { energy_threshold: 2.5 });
  });
});

describe('requestKey / isSameRequest', () => {
  test('同じ内容の要求は、同じ。', () => {
    assert.equal(
      isSameRequest(baseRequest, structuredClone(baseRequest)),
      true,
    );
  });

  test('質問の項目の並びが違っても、同じ。', () => {
    const reordered: JudgeRequest = {
      ...baseRequest,
      questions: {
        department: {
          criteria: choiceQuestion.criteria,
          instructions: choiceQuestion.instructions,
          type: 'choice',
        },
      },
    };
    assert.equal(isSameRequest(baseRequest, reordered), true);
  });

  test('gating の項目の並びが違っても、同じ。', () => {
    const left: JudgeRequest = {
      ...baseRequest,
      gating: { energy_threshold: 2.5, ood_enabled: true },
    };
    const right: JudgeRequest = {
      ...baseRequest,
      gating: { ood_enabled: true, energy_threshold: 2.5 },
    };
    assert.equal(isSameRequest(left, right), true);
  });

  test('空の gating は、省略と同じ。', () => {
    assert.equal(
      isSameRequest(baseRequest, { ...baseRequest, gating: {} }),
      true,
    );
  });

  test('質問の ID の並びが違っても、同じ。', () => {
    const left: JudgeRequest = {
      ...baseRequest,
      questions: {
        first: { type: 'noul', instructions: '一つ目。' },
        second: { type: 'noul', instructions: '二つ目。' },
      },
    };
    const right: JudgeRequest = {
      ...baseRequest,
      questions: {
        second: { type: 'noul', instructions: '二つ目。' },
        first: { type: 'noul', instructions: '一つ目。' },
      },
    };
    assert.equal(isSameRequest(left, right), true);
  });

  test('候補の並びが違う要求は、別の要求。', () => {
    const reversed: JudgeRequest = {
      ...baseRequest,
      questions: {
        department: {
          type: 'choice',
          instructions: choiceQuestion.instructions,
          criteria: {
            billing: '請求の問い合わせ',
            technical: '技術的な問い合わせ',
          },
        },
      },
    };
    assert.equal(isSameRequest(baseRequest, reversed), false);
  });

  /** 1 点だけ違う要求と、その名前。 */
  const differing: readonly (readonly [string, JudgeRequest])[] = [
    ['階層', { ...baseRequest, tier: 'tier2' }],
    ['State', { ...baseRequest, state: 'ログインできません' }],
    [
      '指示文',
      {
        ...baseRequest,
        questions: {
          department: { ...choiceQuestion, instructions: '部門を判定せよ。' },
        },
      },
    ],
    ['質問の ID', { ...baseRequest, questions: { dept: choiceQuestion } }],
    [
      '質問の種類',
      {
        ...baseRequest,
        questions: {
          department: {
            type: 'noul',
            instructions: choiceQuestion.instructions,
          },
        },
      },
    ],
    ['gating の値', { ...baseRequest, gating: { energy_threshold: 2.0 } }],
    ['gating の有無', { ...baseRequest, gating: { energy_threshold: 2.5 } }],
  ];
  for (const [name, other] of differing) {
    test(`${name}だけが違う要求は、別の要求。`, () => {
      assert.equal(isSameRequest(baseRequest, other), false);
    });
  }

  test('文字列 "1" と数 1 を取り違えない。', () => {
    const asNumber: JudgeRequest = {
      ...baseRequest,
      gating: { energy_threshold: 1 },
    };
    const asText = {
      ...baseRequest,
      gating: { energy_threshold: '1' },
    } as unknown as JudgeRequest;
    assert.equal(isSameRequest(asNumber, asText), false);
  });

  test('gating に有限でない数がある場合は、TypeError。', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () =>
          requestKey({ ...baseRequest, gating: { energy_threshold: value } }),
        TypeError,
        `値 ${value}`,
      );
    }
  });

  test('日本語と絵文字を含む State でも、鍵が衝突しない。', () => {
    const left: JudgeRequest = { ...baseRequest, state: '雨😀' };
    const right: JudgeRequest = { ...baseRequest, state: '雨😁' };
    assert.notEqual(requestKey(left), requestKey(right));
  });

  test('Score と Noul の質問も鍵にできる。', () => {
    const questions: SokutoQuestions = {
      urgency: {
        type: 'score',
        instructions: '緊急度',
        criteria: ['低', '高'],
      },
      refund: { type: 'noul', instructions: '返金を求めている。' },
    };
    const request: JudgeRequest = { ...baseRequest, questions };
    assert.equal(isSameRequest(request, structuredClone(request)), true);
    const reorderedLevels: JudgeRequest = {
      ...request,
      questions: {
        ...questions,
        urgency: {
          type: 'score',
          instructions: '緊急度',
          criteria: ['高', '低'],
        },
      },
    };
    assert.equal(isSameRequest(request, reorderedLevels), false);
  });
});

describe('checkInputLimits', () => {
  test('上限の内側の入力は、問題なし。', () => {
    assert.deepEqual(
      checkInputLimits('ログインできません。', sampleBody.questions),
      [],
    );
  });

  test('State がちょうど 1000 文字なら、問題なし。', () => {
    const state = repeat('あ', 1000);
    assert.deepEqual(
      checkInputLimits(state, { q: { type: 'noul', instructions: 'あ' } }),
      [],
    );
  });

  test('State が 1001 文字なら、違反を 1 件返す。', () => {
    const result = checkInputLimits(repeat('あ', 1001), {
      q: { type: 'noul', instructions: 'あ' },
    });
    assert.equal(result.length, 1);
    assert.match(result[0] ?? '', /State/);
  });

  test('絵文字は 1 文字として数える (1000 個で問題なし)。', () => {
    assert.deepEqual(
      checkInputLimits(repeat('😀', 1000), {
        q: { type: 'noul', instructions: 'あ' },
      }),
      [],
    );
  });

  test('結合文字は、コードポイントの数で数える (1001 個で違反)。', () => {
    const result = checkInputLimits(repeat('é', 501), {
      q: { type: 'noul', instructions: 'あ' },
    });
    assert.equal(result.length, 1);
  });

  test('質問が 0 個なら、違反。', () => {
    const result = checkInputLimits('あ', {});
    assert.equal(result.length, 1);
    assert.match(result[0] ?? '', /質問/);
  });

  test('質問が 3 個なら問題なし、4 個なら違反。', () => {
    const make = (count: number): SokutoQuestions =>
      Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          `q${index}`,
          { type: 'noul', instructions: 'あ' } as const,
        ]),
      );
    assert.deepEqual(checkInputLimits('あ', make(3)), []);
    const result = checkInputLimits('あ', make(4));
    assert.equal(result.length, 1);
    assert.match(result[0] ?? '', /質問/);
  });

  test('候補が 16 個なら問題なし、17 個なら違反。', () => {
    assert.deepEqual(
      checkInputLimits('あ', { q: choiceWithCandidates(16) }),
      [],
    );
    const result = checkInputLimits('あ', { q: choiceWithCandidates(17) });
    assert.equal(result.length, 1);
    assert.match(result[0] ?? '', /候補/);
  });

  test('合計がちょうど 2500 文字なら問題なし、2501 文字なら違反。', () => {
    // State 1 文字 + 指示文 1 文字 + 候補の説明 (2500 - 2 文字)。
    const withDescription = (length: number): SokutoQuestions => ({
      q: {
        type: 'choice',
        instructions: 'い',
        criteria: { a: repeat('あ', length), b: '' },
      },
    });
    assert.deepEqual(checkInputLimits('あ', withDescription(2498)), []);
    const result = checkInputLimits('あ', withDescription(2499));
    assert.equal(result.length, 1);
    assert.match(result[0] ?? '', /合計/);
  });

  test('Score の段階の説明も、合計に数える。', () => {
    const result = checkInputLimits('あ', {
      q: {
        type: 'score',
        instructions: 'い',
        criteria: [repeat('あ', 1300), repeat('あ', 1300)],
      },
    });
    assert.equal(result.length, 1);
    assert.match(result[0] ?? '', /合計/);
  });

  test('複数の違反は、すべて返す。', () => {
    const result = checkInputLimits(repeat('あ', 1001), {});
    assert.equal(result.length, 2);
  });

  test('上限の定数は、決めた値のとおり。', () => {
    assert.deepEqual(SOKUTO_INPUT_LIMITS, {
      stateChars: 1000,
      minQuestions: 1,
      maxQuestions: 3,
      maxCandidates: 16,
      totalChars: 2500,
    });
  });
});

describe('findRelativeDateWords', () => {
  /** 文、期待する語。 */
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ['昨日購入しました。', ['昨日']],
    // 「一昨日」は「昨日」を部分に含むため、両方が見つかる。
    ['一昨日と明日の予定。', ['昨日', '一昨日', '明日']],
    ['先週と先週です。', ['先週']],
    ['来月の旅行と来年の計画。', ['来月', '来年']],
    ['金曜日に予約したい。', ['曜日']],
    // sokuto が解決する、ひらがなと英語の表記と、N 日前・N 日後。
    ['きのう届き、あしたまでに返信がほしい。', ['きのう', 'あした']],
    ['3日前に購入しました。', ['3日前']],
    ['納品の 10 日後に支払う。', ['10 日後']],
    [
      'Delivered yesterday, today and tomorrow.',
      ['yesterday', 'today', 'tomorrow'],
    ],
    ['It arrived 2 days ago.', ['2 days ago']],
    ['3日前に買い、3日前に届いた。', ['3日前']],
    ['2026 年 12 月 11 日に購入しました。', []],
    ['', []],
  ];
  for (const [text, expected] of cases) {
    test(`${JSON.stringify(text)} は ${JSON.stringify(expected)}。`, () => {
      assert.deepEqual(findRelativeDateWords(text), expected);
    });
  }
});
