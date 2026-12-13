/**
 * 例文 (`samples.ts`) の検査。
 *
 * ライブ推論と同じ入力の上限に収まること、相対日時を使わないこと、
 * 候補の識別子が並びを変えうる形でないことを確かめる。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkInputLimits,
  findRelativeDateWords,
} from '../../lib/sokuto/request';
import type { SokutoSample } from '../../lib/sokuto/types';
import { findSampleById, SAMPLE_KINDS, samples } from './samples';

/** 例文の中の、モデルに渡る文 (State、指示文、候補・段階の説明) をすべて集める。 */
function textsOf(sample: SokutoSample): string[] {
  const texts = [sample.state];
  for (const question of Object.values(sample.questions)) {
    texts.push(question.instructions);
    if (question.type === 'choice') {
      texts.push(...Object.values(question.criteria));
    } else if (question.type === 'score') {
      texts.push(...question.criteria);
    }
  }
  return texts;
}

describe('samples', () => {
  test('例文が 1 件以上ある。', () => {
    assert.ok(samples.length > 0);
  });

  test('ID は、小文字の英数字とハイフンで、重複しない。', () => {
    const ids = samples.map((sample) => sample.id);
    for (const id of ids) {
      assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `ID ${id}`);
    }
    assert.equal(new Set(ids).size, ids.length);
  });

  test('3 つの分類のそれぞれに、例文が 1 件以上ある。', () => {
    for (const { kind } of SAMPLE_KINDS) {
      assert.ok(
        samples.some((sample) => sample.kind === kind),
        `分類 ${kind}`,
      );
    }
  });

  test('すべての例文の分類が、分類の一覧にある。', () => {
    const kinds = new Set(SAMPLE_KINDS.map(({ kind }) => kind));
    for (const sample of samples) {
      assert.ok(kinds.has(sample.kind), `例文 ${sample.id}`);
    }
  });

  test('すべての例文に、想定する答えがある。', () => {
    for (const sample of samples) {
      assert.ok(sample.expected, `例文 ${sample.id}`);
    }
  });

  test('迷うべき入力として想定する質問は、境界の例文にだけある。', () => {
    const hedged = samples.filter((sample) =>
      Object.values(sample.expected ?? {}).some(
        (expected) => expected.kind === 'choice' && expected.hedge === true,
      ),
    );
    assert.deepEqual(hedged.map((sample) => sample.id).sort(), [
      'mixed-review',
      'too-short',
      'two-topics',
    ]);
    for (const sample of hedged) {
      assert.equal(sample.kind, 'boundary', sample.id);
    }
  });

  test('題と注記が空でない。', () => {
    for (const sample of samples) {
      assert.ok(sample.title.trim().length > 0, `題 ${sample.id}`);
      assert.ok(sample.note.trim().length > 0, `注記 ${sample.id}`);
    }
  });

  for (const sample of samples) {
    describe(sample.id, () => {
      test('入力の上限に収まる。', () => {
        assert.deepEqual(checkInputLimits(sample.state, sample.questions), []);
      });

      test('相対日時を表す語を含まない。', () => {
        for (const text of textsOf(sample)) {
          assert.deepEqual(findRelativeDateWords(text), [], `文 ${text}`);
        }
      });

      test('State が空でない。', () => {
        assert.ok(sample.state.trim().length > 0);
      });

      test('Choice の候補は 2 つ以上で、識別子が整数に見える文字列でない。', () => {
        // 整数に見える鍵は、JavaScript のオブジェクトで昇順に並べ替わり、候補の並びが保てない。
        for (const question of Object.values(sample.questions)) {
          if (question.type !== 'choice') {
            continue;
          }
          const keys = Object.keys(question.criteria);
          assert.ok(keys.length >= 2, '候補が 2 つ未満');
          for (const key of keys) {
            assert.doesNotMatch(key, /^\d+$/, `識別子 ${key}`);
          }
        }
      });

      test('Score の段階は 2〜10 個で、説明が空でない。', () => {
        for (const question of Object.values(sample.questions)) {
          if (question.type !== 'score') {
            continue;
          }
          assert.ok(
            question.criteria.length >= 2 && question.criteria.length <= 10,
            `段階が ${question.criteria.length} 個`,
          );
          for (const level of question.criteria) {
            assert.ok(level.trim().length > 0);
          }
        }
      });

      test('想定する答えが、質問の ID と種類、候補、段階の範囲に合っている。', () => {
        for (const [id, expected] of Object.entries(sample.expected ?? {})) {
          const question = sample.questions[id];
          assert.ok(question, `質問 ${id} が無い`);
          switch (expected.kind) {
            case 'choice': {
              assert.equal(question.type, 'choice', `質問 ${id} の種類`);
              if (question.type !== 'choice') {
                break;
              }
              assert.ok(expected.acceptable.length > 0, `質問 ${id} の候補`);
              for (const key of expected.acceptable) {
                assert.ok(key in question.criteria, `質問 ${id} の候補 ${key}`);
              }
              if (expected.best !== undefined) {
                assert.ok(
                  expected.acceptable.includes(expected.best),
                  `質問 ${id} の最有力 ${expected.best} が妥当な候補に無い`,
                );
              }
              break;
            }
            case 'no-fit':
              assert.equal(question.type, 'choice', `質問 ${id} の種類`);
              break;
            case 'score': {
              assert.equal(question.type, 'score', `質問 ${id} の種類`);
              if (question.type !== 'score') {
                break;
              }
              assert.ok(
                Number.isInteger(expected.min) &&
                  Number.isInteger(expected.max) &&
                  expected.min >= 0 &&
                  expected.min <= expected.max &&
                  expected.max < question.criteria.length,
                `質問 ${id} の段階の範囲`,
              );
              break;
            }
            case 'undetermined':
              assert.ok(expected.reason.trim().length > 0, `質問 ${id} の理由`);
              break;
          }
        }
      });

      test('想定する答えを持つ例文は、すべての質問に想定がある。', () => {
        if (sample.expected === undefined) {
          return;
        }
        assert.deepEqual(
          Object.keys(sample.expected).sort(),
          Object.keys(sample.questions).sort(),
        );
      });

      test('指示文と候補の説明が空でない。', () => {
        for (const question of Object.values(sample.questions)) {
          assert.ok(question.instructions.trim().length > 0);
          if (question.type === 'choice') {
            for (const description of Object.values(question.criteria)) {
              assert.ok(description.trim().length > 0);
            }
          }
        }
      });
    });
  }
});

describe('findSampleById', () => {
  test('ID が一致する例文を返す。', () => {
    const first = samples[0];
    assert.ok(first);
    assert.equal(findSampleById(first.id), first);
  });

  test('一致しなければ undefined。', () => {
    assert.equal(findSampleById('no-such-sample'), undefined);
    assert.equal(findSampleById(''), undefined);
  });
});
