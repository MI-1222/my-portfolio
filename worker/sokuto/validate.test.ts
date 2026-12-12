/**
 * 判定の要求の本文の検査と、サーバーへ送る本文の組み立てのテスト。
 *
 * 期待値は、入力の上限 (State 1,000 文字、質問 1〜3 個、候補 16 個まで、合計 2,500 文字)、
 * 型の制約 (文字列だけ)、送らない項目 (`gating` ほか) から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { samples } from '../../src/data/sokuto/samples';
import { buildRequest, toWireBody } from '../../src/lib/sokuto/request';
import {
  buildUpstreamBody,
  MAX_BODY_BYTES,
  parseJudgeRequest,
} from './validate';

/** 最小の有効な本文。 */
function validBody(): Record<string, unknown> {
  return {
    state: 'ログインできません。',
    questions: {
      severity: {
        type: 'choice',
        instructions: '重大度を選んでください。',
        criteria: { high: '重大', low: '軽微' },
      },
    },
  };
}

/** 結果が成功であることを確かめ、値を返す。 */
function expectOk(raw: unknown) {
  const result = parseJudgeRequest(raw);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) {
    throw new Error('unreachable');
  }
  return result.value;
}

/** 結果が失敗であることを確かめ、失敗の内容を返す。 */
function expectFail(raw: unknown) {
  const result = parseJudgeRequest(raw);
  assert.equal(result.ok, false, '失敗するはずの入力が通った。');
  if (result.ok) {
    throw new Error('unreachable');
  }
  return result;
}

describe('parseJudgeRequest: 正常系', () => {
  test('Choice の質問を受け付け、既定では調整後のゲーティングにする。', () => {
    const value = expectOk(validBody());
    assert.equal(value.state, 'ログインできません。');
    assert.equal(value.gatingMode, 'tuned');
    assert.deepEqual(value.questions, validBody().questions);
  });

  test('Score と Noul の質問を受け付ける。Noul の criteria は捨てる。', () => {
    const value = expectOk({
      state: 's',
      questions: {
        urgency: {
          type: 'score',
          instructions: '緊急度。',
          criteria: ['低い', '高い'],
        },
        page: {
          type: 'noul',
          instructions: '呼び出すべきか。',
          criteria: { true: '呼ぶ', false: '呼ばない' },
        },
      },
    });
    assert.deepEqual(value.questions, {
      urgency: {
        type: 'score',
        instructions: '緊急度。',
        criteria: ['低い', '高い'],
      },
      page: { type: 'noul', instructions: '呼び出すべきか。' },
    });
  });

  test('gatingMode は default と tuned を受け付ける。', () => {
    assert.equal(
      expectOk({ ...validBody(), gatingMode: 'default' }).gatingMode,
      'default',
    );
    assert.equal(
      expectOk({ ...validBody(), gatingMode: 'tuned' }).gatingMode,
      'tuned',
    );
  });

  test('知らない項目は捨てる (トップレベルと質問の中の両方)。', () => {
    const body = validBody();
    const questions = body.questions as Record<string, Record<string, unknown>>;
    questions.severity.extra = 'x';
    const value = expectOk({
      ...body,
      gating: { energy_threshold: 100 },
      tier: 'tier2',
      model: 'other',
      include_logits: true,
      auto_hierarchical: true,
      state_hash: 'abc',
      unknown: 1,
    });
    assert.deepEqual(Object.keys(value).sort(), [
      'gatingMode',
      'questions',
      'state',
    ]);
    assert.deepEqual(Object.keys(value.questions.severity).sort(), [
      'criteria',
      'instructions',
      'type',
    ]);
  });

  test('__proto__ という名前の質問と候補を、通常のキーとして扱い、プロトタイプを汚さない。', () => {
    const raw = JSON.parse(
      '{"state":"s","questions":{"__proto__":{"type":"choice","instructions":"i","criteria":{"__proto__":"a","b":"c"}}}}',
    );
    const value = expectOk(raw);
    assert.equal(Object.getPrototypeOf(value.questions), Object.prototype);
    assert.deepEqual(Object.keys(value.questions), ['__proto__']);
    const question = Object.getOwnPropertyDescriptor(
      value.questions,
      '__proto__',
    )?.value;
    assert.equal(Object.getPrototypeOf(question.criteria), Object.prototype);
    assert.deepEqual(Object.keys(question.criteria), ['__proto__', 'b']);
  });
});

describe('parseJudgeRequest: 境界値', () => {
  test('State がちょうど 1,000 文字なら通り、1,001 文字なら 413。', () => {
    expectOk({ ...validBody(), state: 'あ'.repeat(1000) });
    const result = expectFail({ ...validBody(), state: 'あ'.repeat(1001) });
    assert.equal(result.status, 413);
    assert.equal(result.code, 'input_too_large');
  });

  test('文字数はコードポイントで数える (絵文字 1,000 個は通り、1,001 個は 413)。', () => {
    expectOk({ ...validBody(), state: '😀'.repeat(1000) });
    assert.equal(
      expectFail({ ...validBody(), state: '😀'.repeat(1001) }).status,
      413,
    );
  });

  test('質問は 3 個まで。4 個は 413。', () => {
    const question = { type: 'noul', instructions: 'i' };
    expectOk({
      state: 's',
      questions: { a: question, b: question, c: question },
    });
    const result = expectFail({
      state: 's',
      questions: { a: question, b: question, c: question, d: question },
    });
    assert.equal(result.status, 413);
  });

  test('Choice の候補は 16 個まで。17 個は 413。', () => {
    const make = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`c${i}`, 'x']),
      );
    const body = (count: number) => ({
      state: 's',
      questions: {
        q: { type: 'choice', instructions: 'i', criteria: make(count) },
      },
    });
    expectOk(body(16));
    assert.equal(expectFail(body(17)).status, 413);
  });

  test('State、指示文、説明文の合計は 2,500 文字まで。', () => {
    // State 1000 + 指示文 500 + 候補の説明 2 つで 1000 = 2500。
    const body = (extra: number) => ({
      state: 'a'.repeat(1000),
      questions: {
        q: {
          type: 'choice',
          instructions: 'b'.repeat(500),
          criteria: { x: 'c'.repeat(500), y: 'd'.repeat(500 + extra) },
        },
      },
    });
    expectOk(body(0));
    assert.equal(expectFail(body(1)).status, 413);
  });

  test('Score の段階は 2〜10 個。1 個と 11 個は 400。', () => {
    const body = (count: number) => ({
      state: 's',
      questions: {
        q: {
          type: 'score',
          instructions: 'i',
          criteria: Array.from({ length: count }, () => 'x'),
        },
      },
    });
    expectOk(body(2));
    expectOk(body(10));
    assert.equal(expectFail(body(1)).status, 400);
    assert.equal(expectFail(body(11)).status, 400);
  });

  test('質問の ID は 1〜32 文字。候補の識別子は 1〜64 文字。', () => {
    const q = (id: string, key: string) => ({
      state: 's',
      questions: {
        [id]: { type: 'choice', instructions: 'i', criteria: { [key]: 'x' } },
      },
    });
    expectOk(q('a'.repeat(32), 'k'.repeat(64)));
    assert.equal(expectFail(q('a'.repeat(33), 'k')).status, 400);
    assert.equal(expectFail(q('', 'k')).status, 400);
    assert.equal(expectFail(q('a', 'k'.repeat(65))).status, 400);
    assert.equal(expectFail(q('a', '')).status, 400);
  });
});

describe('parseJudgeRequest: 異常系', () => {
  const body = validBody;
  const withQuestion = (question: unknown) => ({
    state: 's',
    questions: { q: question },
  });
  const cases: { name: string; raw: unknown }[] = [
    { name: '本文が null', raw: null },
    { name: '本文が配列', raw: [] },
    { name: '本文が文字列', raw: 'x' },
    { name: 'State が無い', raw: { questions: body().questions } },
    { name: 'State が数値', raw: { ...body(), state: 1 } },
    { name: 'State が空', raw: { ...body(), state: '' } },
    { name: 'State が空白だけ', raw: { ...body(), state: ' \n\t' } },
    { name: 'questions が無い', raw: { state: 's' } },
    { name: 'questions が配列', raw: { state: 's', questions: [] } },
    { name: 'questions が null', raw: { state: 's', questions: null } },
    { name: 'questions が空', raw: { state: 's', questions: {} } },
    { name: '質問が null', raw: withQuestion(null) },
    { name: '質問が文字列', raw: withQuestion('x') },
    { name: '質問の種類が無い', raw: withQuestion({ instructions: 'i' }) },
    {
      name: '質問の種類が未知',
      raw: withQuestion({ type: 'rank', instructions: 'i' }),
    },
    { name: '指示文が無い', raw: withQuestion({ type: 'noul' }) },
    {
      name: '指示文が数値',
      raw: withQuestion({ type: 'noul', instructions: 1 }),
    },
    {
      name: '指示文が空',
      raw: withQuestion({ type: 'noul', instructions: '' }),
    },
    {
      name: 'Choice の criteria が無い',
      raw: withQuestion({ type: 'choice', instructions: 'i' }),
    },
    {
      name: 'Choice の criteria が配列',
      raw: withQuestion({ type: 'choice', instructions: 'i', criteria: ['a'] }),
    },
    {
      name: 'Choice の criteria が空',
      raw: withQuestion({ type: 'choice', instructions: 'i', criteria: {} }),
    },
    {
      name: 'Choice の説明が文字列でない',
      raw: withQuestion({
        type: 'choice',
        instructions: 'i',
        criteria: { a: 1 },
      }),
    },
    {
      name: 'Choice の説明が null',
      raw: withQuestion({
        type: 'choice',
        instructions: 'i',
        criteria: { a: null },
      }),
    },
    {
      name: '候補の識別子に改行',
      raw: withQuestion({
        type: 'choice',
        instructions: 'i',
        criteria: { 'a\nb': 'x' },
      }),
    },
    {
      name: 'Score の criteria がオブジェクト',
      raw: withQuestion({
        type: 'score',
        instructions: 'i',
        criteria: { a: 'x' },
      }),
    },
    {
      name: 'Score の段階が文字列でない',
      raw: withQuestion({
        type: 'score',
        instructions: 'i',
        criteria: ['a', 1],
      }),
    },
    {
      name: '質問の ID に空白',
      raw: {
        state: 's',
        questions: { 'a b': { type: 'noul', instructions: 'i' } },
      },
    },
    { name: 'gatingMode が未知', raw: { ...body(), gatingMode: 'strict' } },
    { name: 'gatingMode が数値', raw: { ...body(), gatingMode: 1 } },
  ];
  for (const { name, raw } of cases) {
    test(`${name}は 400 の invalid_body。`, () => {
      const result = expectFail(raw);
      assert.equal(result.status, 400);
      assert.equal(result.code, 'invalid_body');
    });
  }

  test('候補の識別子の前後に空白があれば 400 (sokuto が拒否する形)。', () => {
    for (const key of [
      ' ',
      ' a',
      'a ',
      'a\u3000',
      '\u0085',
      'a\u0085',
      'a\u009f',
    ]) {
      const result = expectFail({
        state: 's',
        questions: {
          q: { type: 'choice', instructions: 'i', criteria: { [key]: 'x' } },
        },
      });
      assert.equal(result.status, 400, JSON.stringify(key));
    }
  });

  test('候補の順序は、検査の前後で保たれる。', () => {
    const keys = ['z', 'a', 'm', 'b'];
    const value = expectOk({
      state: 's',
      questions: {
        q: {
          type: 'choice',
          instructions: 'i',
          criteria: Object.fromEntries(keys.map((key) => [key, 'x'])),
        },
      },
    });
    const question = value.questions.q;
    assert.equal(question.type, 'choice');
    assert.deepEqual(Object.keys(question.criteria), keys);
  });

  test('gatingMode が default なら、利用者の gating を送らず、上限の超過は 413 になる。', () => {
    const sent = buildUpstreamBody(
      expectOk({
        ...validBody(),
        gatingMode: 'default',
        gating: { energy_threshold: 99 },
      }),
    );
    assert.equal('gating' in sent, false);
    const over = expectFail({ ...validBody(), state: 'あ'.repeat(1001) });
    assert.equal(over.status, 413);
  });

  test('上限の超過の文に、質問の ID を含めない。', () => {
    const secret = '秘密の質問ID';
    const criteria = Object.fromEntries(
      Array.from({ length: 17 }, (_, i) => [`c${i}`, 'x']),
    );
    const result = expectFail({
      state: 's',
      questions: { [secret]: { type: 'choice', instructions: 'i', criteria } },
    });
    assert.ok(!result.message.includes(secret));
  });

  test('エラーの文に、利用者の入力を含めない。', () => {
    const secret = '秘密の入力文字列';
    const results = [
      expectFail({ state: 1, questions: { [secret]: {} } }),
      expectFail({ state: secret.repeat(300), questions: body().questions }),
      expectFail({ ...body(), gatingMode: secret }),
    ];
    for (const result of results) {
      assert.ok(!result.message.includes(secret), result.message);
    }
  });
});

describe('buildUpstreamBody', () => {
  test('調整後は、Worker が決めた閾値の gating を付ける。', () => {
    const value = expectOk(validBody());
    assert.deepEqual(buildUpstreamBody(value), {
      state: value.state,
      questions: value.questions,
      gating: { energy_threshold: 2.5 },
    });
  });

  test('既定値は gating を付けない。', () => {
    const value = expectOk({ ...validBody(), gatingMode: 'default' });
    assert.deepEqual(Object.keys(buildUpstreamBody(value)).sort(), [
      'questions',
      'state',
    ]);
  });

  test('利用者が gating を送っても、無視して固定の値にする。', () => {
    const value = expectOk({
      ...validBody(),
      gating: { energy_threshold: 999, ood_enabled: false },
    });
    assert.deepEqual(buildUpstreamBody(value).gating, {
      energy_threshold: 2.5,
    });
  });

  test('送るのは state、questions、gating だけ。', () => {
    const value = expectOk({
      ...validBody(),
      include_logits: true,
      model: 'm',
      state_hash: 'h',
      auto_hierarchical: true,
    });
    const sent = Object.keys(buildUpstreamBody(value));
    for (const forbidden of [
      'include_logits',
      'auto_hierarchical',
      'state_hash',
      'model',
      'tier',
      'gatingMode',
    ]) {
      assert.ok(!sent.includes(forbidden), forbidden);
    }
  });
});

describe('本文の上限と、例文との対応', () => {
  test('本文の上限は 16 KiB。', () => {
    assert.equal(MAX_BODY_BYTES, 16 * 1024);
  });

  test('すべての例文が検査を通り、送る本文は画面の組み立てと一致する。', () => {
    for (const sample of samples) {
      for (const mode of ['default', 'tuned'] as const) {
        const value = expectOk({
          state: sample.state,
          questions: sample.questions,
          gatingMode: mode,
        });
        assert.deepEqual(
          buildUpstreamBody(value),
          toWireBody(buildRequest(sample, 'tier1', mode)),
          `${sample.id} (${mode})`,
        );
      }
    }
  });
});
