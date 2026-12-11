/**
 * llms.txt の本文 (`llmsTxt.ts`) のテスト。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ProjectItem } from '../../data/projects';
import { buildLlmsTxt, selectRepositoryLinks } from './llmsTxt';

describe('buildLlmsTxt', () => {
  test('H1、要約の引用、補足、H2 の節の順に出力する。', () => {
    assert.equal(
      buildLlmsTxt({
        siteName: 'site',
        summary: '要約',
        details: ['補足'],
        sections: [
          {
            title: 'Articles',
            links: [
              {
                title: '記事',
                url: 'https://example.com/projects/a/',
                description: '説明',
              },
              { title: 'リンクだけ', url: 'https://example.com/b/' },
            ],
          },
        ],
      }),
      [
        '# site',
        '',
        '> 要約',
        '',
        '補足',
        '',
        '## Articles',
        '',
        '- [記事](https://example.com/projects/a/): 説明',
        '- [リンクだけ](https://example.com/b/)',
        '',
      ].join('\n'),
    );
  });

  test('項目の無い節は出力しない。', () => {
    const text = buildLlmsTxt({
      siteName: 'site',
      summary: '要約',
      sections: [{ title: 'Empty', links: [] }],
    });
    assert.equal(text.includes('## Empty'), false);
  });

  test('改行を含む値を 1 行にまとめる。', () => {
    const text = buildLlmsTxt({
      siteName: 'site',
      summary: '1 行目\n2 行目',
      sections: [
        {
          title: 'S',
          links: [
            {
              title: 'a',
              url: 'https://example.com/',
              description: '説明の\n  続き',
            },
          ],
        },
      ],
    });
    assert.ok(text.includes('> 1 行目 2 行目\n'));
    assert.ok(text.includes('- [a](https://example.com/): 説明の 続き\n'));
  });

  test('表示名の角括弧と、URL の空白と丸括弧をエスケープする。', () => {
    const text = buildLlmsTxt({
      siteName: 'site',
      summary: '要約',
      sections: [
        {
          title: 'S',
          links: [{ title: 'a [b]', url: 'https://example.com/a b/(c)' }],
        },
      ],
    });
    assert.ok(
      text.includes('- [a \\[b\\]](https://example.com/a%20b/%28c%29)'),
    );
  });
});

describe('selectRepositoryLinks', () => {
  /**
   * テスト用の制作物を作る。判定に使わない項目は固定の値にする。
   *
   * @param overrides 上書きする項目。
   * @returns 制作物。
   */
  function project(
    overrides: Pick<ProjectItem, 'id' | 'isPublic'> & Partial<ProjectItem>,
  ): ProjectItem {
    return {
      title: overrides.id,
      subtitle: `${overrides.id} の副題`,
      category: 'systems',
      categoryLabel: 'Systems',
      tags: [],
      summary: '',
      status: 'OSS',
      accent: 'cyan',
      featured: false,
      ...overrides,
    };
  }

  test('記事が無く、公開リポジトリのある制作物だけを載せる。', () => {
    const links = selectRepositoryLinks(
      [
        project({
          id: 'with-article',
          isPublic: true,
          githubUrl: 'https://github.com/x/with-article',
        }),
        project({
          id: 'private',
          isPublic: false,
          githubUrl: 'https://github.com/x/private',
        }),
        project({ id: 'no-repository', isPublic: true }),
        project({
          id: 'public',
          isPublic: true,
          githubUrl: 'https://github.com/x/public',
        }),
      ],
      new Set(['with-article']),
    );
    assert.deepEqual(links, [
      {
        title: 'public',
        url: 'https://github.com/x/public',
        description: 'public の副題',
      },
    ]);
  });
});
