/**
 * 経歴の描画の補助 (`historyHelper.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCommentAuthor } from './historyHelper';

/** テスト用のサイトの持ち主のハンドル名。 */
const OWNER = 'MI-1222';

describe('resolveCommentAuthor', () => {
  const cases: {
    name: string;
    comment: { author?: string; badge?: string };
    author: string;
    badge: string | undefined;
  }[] = [
    {
      name: '書き手を省略すると、持ち主として Author を付ける',
      comment: {},
      author: OWNER,
      badge: 'Author',
    },
    {
      name: '書き手が空の文字列なら、持ち主として Author を付ける',
      comment: { author: '' },
      author: OWNER,
      badge: 'Author',
    },
    {
      name: '書き手が持ち主のハンドル名なら、Author を付ける',
      comment: { author: OWNER },
      author: OWNER,
      badge: 'Author',
    },
    {
      name: '持ち主以外の書き手には、バッジを付けない',
      comment: { author: '先代部長' },
      author: '先代部長',
      badge: undefined,
    },
    {
      name: '大文字と小文字が違う名前は、持ち主とみなさない',
      comment: { author: 'mi-1222' },
      author: 'mi-1222',
      badge: undefined,
    },
    {
      name: '持ち主以外でも、書かれたバッジは使う',
      comment: { author: '先代部長', badge: 'Collaborator' },
      author: '先代部長',
      badge: 'Collaborator',
    },
    {
      name: '持ち主でも、書かれたバッジを優先する',
      comment: { badge: 'Owner' },
      author: OWNER,
      badge: 'Owner',
    },
    {
      name: 'バッジが空の文字列なら、書かれていないものとして扱う',
      comment: { author: '先代部長', badge: '' },
      author: '先代部長',
      badge: undefined,
    },
  ];

  for (const { name, comment, author, badge } of cases) {
    it(`${name}。`, () => {
      assert.deepEqual(resolveCommentAuthor(comment, OWNER), { author, badge });
    });
  }

  it('持ち主の判定は、引数のハンドル名に従う。', () => {
    assert.deepEqual(resolveCommentAuthor({ author: 'other' }, 'other'), {
      author: 'other',
      badge: 'Author',
    });
    assert.deepEqual(resolveCommentAuthor({ author: OWNER }, 'other'), {
      author: OWNER,
      badge: undefined,
    });
  });
});
