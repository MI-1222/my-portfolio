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
