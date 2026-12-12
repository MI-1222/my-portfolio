/**
 * 入力欄の下書きから、判定の要求の本文を作る処理のテスト。
 *
 * 期待値は、入力欄の書き方 (候補は 1 行に 1 つの `識別子: 説明`、段階は 1 行に 1 つの説明、
 * 低い段階から高い段階の順) と、入力の上限、サーバーと同じ形の規則から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { samples } from '../../data/sokuto/samples';
import {
  draftFromSample,
  draftToSample,
  nextQuestionId,
  parseCriteriaLines,
  type Draft,
} from './draft';
import { checkInputLimits } from './request';
import { parseJudgeRequest } from '../../../worker/sokuto/validate';
import type { QuestionType } from './types';

/** テストで書き換えられるように、読み取り専用を外した下書き。 */
interface MutableDraft {
  state: string;
  questions: {
    id: string;
    type: QuestionType;
    instructions: string;
    criteriaText: string;
  }[];
}

function baseDraft(): MutableDraft {
  return {
    state: 'ログインできません。',
    questions: [
      {
        id: 'severity',
        type: 'choice',
        instructions: '重大度を選んでください。',
        criteriaText: 'high: 重大\nlow: 軽微',
      },
    ],
  };
}

function expectOk(draft: Draft) {
  const result = draftToSample(draft);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) {
    throw new Error('unreachable');
  }
  return result.value;
}

function expectErrors(draft: Draft): string[] {
  const result = draftToSample(draft);
  assert.equal(result.ok, false, '失敗するはずの下書きが通った。');
  if (result.ok) {
    throw new Error('unreachable');
  }
  return result.errors;
}

describe('parseCriteriaLines', () => {
  test('空行と前後の空白を除いた行を返す。', () => {
    assert.deepEqual(parseCriteriaLines('  a: x \n\n b: y\r\n'), [
      'a: x',
      'b: y',
    ]);
  });
  test('空の文字列は空の配列。', () => {
    assert.deepEqual(parseCriteriaLines(' \n \n'), []);
  });
});

describe('draftToSample', () => {
  test('Choice は、行ごとの識別子と説明を、書いた順のマップにする。', () => {
    const value = expectOk(baseDraft());
    assert.equal(value.state, 'ログインできません。');
    const question = value.questions.severity;
    assert.equal(question.type, 'choice');
    assert.deepEqual(Object.entries(question.criteria), [
      ['high', '重大'],
      ['low', '軽微'],
    ]);
  });

  test('識別子と説明の区切りは、最初の ASCII のコロンか全角のコロン。説明にコロンを含められる。', () => {
    const draft = baseDraft();
    draft.questions[0].criteriaText = 'a：全角\nb: 時刻は 10:30';
    const question = expectOk(draft).questions.severity;
    assert.equal(question.type, 'choice');
    assert.deepEqual(question.criteria, { a: '全角', b: '時刻は 10:30' });
  });

  test('Score は、行を低い段階から高い段階の順の配列にする。', () => {
    const draft = baseDraft();
    draft.questions = [
      {
        id: 'urgency',
        type: 'score',
        instructions: '緊急度。',
        criteriaText: '低い\n中\n高い',
      },
    ];
    assert.deepEqual(expectOk(draft).questions.urgency, {
      type: 'score',
      instructions: '緊急度。',
      criteria: ['低い', '中', '高い'],
    });
  });

  test('Noul は、候補の欄を無視する。', () => {
    const draft = baseDraft();
    draft.questions = [
      {
        id: 'claim',
        type: 'noul',
        instructions: '言明は真か。',
        criteriaText: '無視される。',
      },
    ];
    assert.deepEqual(expectOk(draft).questions.claim, {
      type: 'noul',
      instructions: '言明は真か。',
    });
  });

  test('例文から作った下書きは、元の例文と同じ内容に戻る。', () => {
    for (const sample of samples) {
      const value = expectOk(draftFromSample(sample));
      assert.deepEqual(value.state, sample.state, sample.id);
      assert.deepEqual(
        JSON.stringify(value.questions),
        JSON.stringify(sample.questions),
        sample.id,
      );
    }
  });

  const failures: { name: string; edit: (draft: MutableDraft) => void }[] = [
    {
      name: 'State が空白だけ',
      edit: (d) => {
        d.state = '  \n';
      },
    },
    {
      name: '質問が 0 個',
      edit: (d) => {
        d.questions = [];
      },
    },
    {
      name: '質問の ID が空',
      edit: (d) => {
        d.questions[0].id = '';
      },
    },
    {
      name: '質問の ID に空白を含む',
      edit: (d) => {
        d.questions[0].id = 'a b';
      },
    },
    {
      name: '質問の ID が 33 文字',
      edit: (d) => {
        d.questions[0].id = 'a'.repeat(33);
      },
    },
    {
      name: '質問の ID の重複',
      edit: (d) => {
        d.questions.push({ ...d.questions[0] });
      },
    },
    {
      name: '指示文が空',
      edit: (d) => {
        d.questions[0].instructions = ' ';
      },
    },
    {
      name: 'Choice の候補が 0 個',
      edit: (d) => {
        d.questions[0].criteriaText = '';
      },
    },
    {
      name: 'Choice の行にコロンが無い',
      edit: (d) => {
        d.questions[0].criteriaText = 'high 重大';
      },
    },
    {
      name: 'Choice の識別子が空',
      edit: (d) => {
        d.questions[0].criteriaText = ': 説明';
      },
    },
    {
      name: 'Choice の説明が空',
      edit: (d) => {
        d.questions[0].criteriaText = 'high:';
      },
    },
    {
      name: 'Choice の識別子の重複',
      edit: (d) => {
        d.questions[0].criteriaText = 'a: x\na: y';
      },
    },
    {
      name: 'Choice の識別子が 65 文字',
      edit: (d) => {
        d.questions[0].criteriaText = `${'a'.repeat(65)}: x`;
      },
    },
    {
      name: 'Score の段階が 1 つ',
      edit: (d) => {
        d.questions[0].type = 'score';
        d.questions[0].criteriaText = '低い';
      },
    },
    {
      name: 'Score の段階が 11 個',
      edit: (d) => {
        d.questions[0].type = 'score';
        d.questions[0].criteriaText = Array.from(
          { length: 11 },
          (_, i) => `段階${i}`,
        ).join('\n');
      },
    },
  ];
  for (const { name, edit } of failures) {
    test(`${name}なら、エラーの文を返す。`, () => {
      const draft = baseDraft();
      edit(draft);
      const errors = expectErrors(draft);
      assert.ok(errors.length > 0);
      for (const message of errors) {
        assert.match(message, /[。.]$/u);
      }
    });
  }

  test('入力の上限の超過は、共有の検査の文をそのまま返す。', () => {
    const draft = baseDraft();
    draft.state = 'あ'.repeat(1001);
    const errors = expectErrors(draft);
    const expected = checkInputLimits(draft.state, {
      severity: {
        type: 'choice',
        instructions: '重大度を選んでください。',
        criteria: { high: '重大', low: '軽微' },
      },
    });
    assert.deepEqual(errors, expected);
  });

  test('エラーの文に、入力した本文を含めない。', () => {
    const draft = baseDraft();
    draft.questions[0].criteriaText = '秘密の行';
    for (const message of expectErrors(draft)) {
      assert.ok(!message.includes('秘密の行'));
    }
  });
});

describe('識別子の扱いと、本文の大きさ', () => {
  test('__proto__ も通常の識別子として残す (候補と質問の ID)。', () => {
    const draft = baseDraft();
    draft.questions[0].id = '__proto__';
    draft.questions[0].criteriaText = '__proto__: 特別な名前\nother: 別の候補';
    const value = expectOk(draft);
    const question = Object.getOwnPropertyDescriptor(
      value.questions,
      '__proto__',
    )?.value;
    assert.equal(question.type, 'choice');
    assert.deepEqual(Object.keys(question.criteria), ['__proto__', 'other']);
  });

  test('数字だけの識別子は、書いた順を保てないため、エラーにする。', () => {
    const draft = baseDraft();
    draft.questions[0].criteriaText = '10: 十\n2: 二';
    const errors = expectErrors(draft);
    assert.ok(errors.some((message) => message.includes('数字だけ')));
  });

  test('数字を含んでいても、数字だけでなければ書いた順を保つ。', () => {
    const draft = baseDraft();
    draft.questions[0].criteriaText = 'a10: x\na2: y\n01: z\n-1: w';
    const question = expectOk(draft).questions.severity;
    assert.equal(question.type, 'choice');
    assert.deepEqual(Object.keys(question.criteria), ['a10', 'a2', '01', '-1']);
  });

  test('文字数の上限の中でも、本文が 16 KiB を超えるなら、エラーにする。', () => {
    const key = (i: number) =>
      `${'あ'.repeat(60)}${i.toString().padStart(4, '0')}`;
    const choice = (id: string): MutableDraft['questions'][number] => ({
      id,
      type: 'choice',
      instructions: 'x',
      criteriaText: Array.from(
        { length: 16 },
        (_, i) => `${key(i)}: ${'あ'.repeat(31)}`,
      ).join('\n'),
    });
    const draft: MutableDraft = {
      state: 'あ'.repeat(1000),
      questions: [choice('a'), choice('b'), choice('c')],
    };
    const errors = expectErrors(draft);
    assert.deepEqual(errors, [
      '入力の大きさが、送れる上限を超えています。候補の識別子の長さも数えるため、短くしてください。',
    ]);
  });

  test('受理側の境界: 質問の ID が 32 文字、候補の識別子が 64 文字、候補が 16 個、段階が 2 個と 10 個は通る。', () => {
    const draft = baseDraft();
    draft.questions = [
      {
        id: 'a'.repeat(32),
        type: 'choice',
        instructions: 'i',
        criteriaText: Array.from(
          { length: 16 },
          (_, i) => `${'k'.repeat(60)}${i.toString().padStart(4, '0')}: d`,
        ).join('\n'),
      },
      { id: 's2', type: 'score', instructions: 'i', criteriaText: 'a\nb' },
      {
        id: 's10',
        type: 'score',
        instructions: 'i',
        criteriaText: Array.from({ length: 10 }, (_, i) => `s${i}`).join('\n'),
      },
    ];
    expectOk(draft);
  });

  test('各規則の違反は、その規則の文で知らせる (候補 17 個、制御文字、質問の ID の記号)。', () => {
    const tooMany = baseDraft();
    tooMany.questions[0].criteriaText = Array.from(
      { length: 17 },
      (_, i) => `c${i}: d`,
    ).join('\n');
    assert.ok(expectErrors(tooMany).some((m) => m.includes('候補が 17 個')));

    const control = baseDraft();
    control.questions[0].criteriaText = 'a\u0085b: d';
    assert.ok(
      expectErrors(control).some((m) => m.includes('識別子が使えません')),
    );

    const badId = baseDraft();
    badId.questions[0].id = 'a/b';
    assert.ok(expectErrors(badId).some((m) => m.includes('ID が使えません')));
  });

  test('エラーの文に、入力した本文 (識別子、説明、ID) を含めない。', () => {
    const draft = baseDraft();
    draft.questions[0].id = '秘密/ID';
    draft.questions[0].criteriaText = '秘密 識別子: 秘密の説明\n: 空';
    for (const message of expectErrors(draft)) {
      assert.ok(!message.includes('秘密'), message);
    }
  });
});

describe('Worker の検査との整合と、境界', () => {
  test('例文から作った本文は、Worker の検査を通り、同じ内容になる。', () => {
    for (const sample of samples) {
      const value = expectOk(draftFromSample(sample));
      const parsed = parseJudgeRequest({
        state: value.state,
        questions: value.questions,
        gatingMode: 'default',
      });
      assert.equal(parsed.ok, true, sample.id);
      if (parsed.ok) {
        assert.equal(
          JSON.stringify(parsed.value.questions),
          JSON.stringify(value.questions),
          sample.id,
        );
      }
    }
  });

  test('数字だけの質問の ID は、書いた順を保てないため、エラーにする。', () => {
    const draft = baseDraft();
    draft.questions[0].id = '2';
    assert.ok(expectErrors(draft).some((m) => m.includes('数字だけ')));
  });

  test('候補の上限の超過の文は、質問の番号で示し、ID を含めない。', () => {
    const draft = baseDraft();
    draft.questions[0].id = '秘密の質問';
    draft.questions[0].criteriaText = Array.from(
      { length: 17 },
      (_, i) => `c${i}: d`,
    ).join('\n');
    const errors = expectErrors(draft);
    assert.ok(errors.length > 0);
    for (const message of errors) {
      assert.ok(!message.includes('秘密'), message);
    }
  });
});

describe('nextQuestionId', () => {
  test('空のとき、q1 を返す。', () => {
    assert.equal(nextQuestionId([]), 'q1');
  });

  test('連番が詰まっているとき、次の番号を返す。', () => {
    assert.equal(nextQuestionId(['q1', 'q2']), 'q3');
  });

  test('途中の質問を削除した後も、既存の ID と重複しない。', () => {
    assert.equal(nextQuestionId(['q2', 'q3']), 'q1');
    assert.equal(nextQuestionId(['q1', 'q3']), 'q2');
  });

  test('手で付けた ID が連番と衝突しても、避ける。', () => {
    assert.equal(nextQuestionId(['q1', 'q2', 'q3']), 'q4');
    assert.equal(nextQuestionId(['x', 'q1']), 'q2');
  });
});
