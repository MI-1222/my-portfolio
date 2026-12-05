/**
 * `projects.ts` の純粋ヘルパー関数に関する単体テスト。
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractProjectSlug } from './projects.ts';

describe('extractProjectSlug', () => {
  it('`/projects/<slug>` 形式のリンクからスラッグを抽出する。', () => {
    assert.equal(extractProjectSlug('/projects/lean4-skills'), 'lean4-skills');
    assert.equal(extractProjectSlug('/projects/patto-md'), 'patto-md');
  });

  it('末尾スラッシュ・クエリ文字列・ハッシュを除去してスラッグを返す。', () => {
    assert.equal(extractProjectSlug('/projects/patto-md/'), 'patto-md');
    assert.equal(extractProjectSlug('/projects/patto-md?tab=arch'), 'patto-md');
    assert.equal(extractProjectSlug('/projects/patto-md/#install'), 'patto-md');
  });

  it('`/projects/` 以外のリンクや未指定、空スラッグには null を返す。', () => {
    assert.equal(extractProjectSlug(undefined), null);
    assert.equal(extractProjectSlug(''), null);
    assert.equal(extractProjectSlug('/projects/'), null);
    assert.equal(extractProjectSlug('/projects/?foo=bar'), null);
    assert.equal(extractProjectSlug('/playground/fidelogic-vault'), null);
    assert.equal(extractProjectSlug('https://github.com/MI-1222/sokuto'), null);
  });
});
