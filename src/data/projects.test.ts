/**
 * `projects.ts` の純粋ヘルパー関数に関する単体テスト。
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractProjectSlug,
  requireProjectById,
  type ProjectItem,
} from './projects.ts';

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

describe('requireProjectById', () => {
  /** 検索対象として渡す最小限の制作物一覧。 */
  const items: ProjectItem[] = [
    {
      id: 'alpha',
      title: 'Alpha',
      subtitle: '',
      category: 'systems',
      categoryLabel: 'Systems',
      tags: [],
      summary: '',
      status: 'OSS',
      accent: 'cyan',
      featured: false,
      isPublic: true,
    },
  ];

  it('id に一致する制作物を返す。', () => {
    assert.equal(requireProjectById('alpha', items).title, 'Alpha');
  });

  it('一致する制作物が無い場合は id を含む例外を投げる。', () => {
    assert.throws(() => requireProjectById('missing', items), /'missing'/);
  });

  it('既定では projects.ts の制作物一覧から検索する。', () => {
    assert.equal(requireProjectById('sokuto').id, 'sokuto');
  });
});
