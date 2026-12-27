/**
 * 制作物のカードの行き先の判定 (`cardDestinations.ts`) のテスト。
 *
 * 公開中のデータでは記事と Playground のある制作物が一致するため、片方だけの場合はここで確かめる。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCardDestinations } from './cardDestinations';
import type { PlaygroundItem } from './playgrounds';

const demo: PlaygroundItem = {
  id: 'demo-page',
  projectId: 'with-demo',
  title: 'Demo',
  summary: '要約',
  releaseLabel: 'stable',
  tags: [],
  accent: 'green',
  paletteLabel: 'Demo',
  paletteSummary: '要約',
  searchKeywords: [],
};

const articleIds: ReadonlySet<string> = new Set(['written']);

describe('resolveCardDestinations', () => {
  test('記事だけがある場合は、記事を示し、Playground を示さない。', () => {
    assert.deepEqual(
      resolveCardDestinations(
        { id: 'written', link: '/projects/written' },
        articleIds,
        [demo],
      ),
      { hasArticle: true, isWipArticle: false, playground: undefined },
    );
  });

  test('Playground だけがある場合は、Playground を示し、記事を示さない。', () => {
    assert.deepEqual(
      resolveCardDestinations({ id: 'with-demo' }, articleIds, [demo]),
      { hasArticle: false, isWipArticle: false, playground: demo },
    );
  });

  test('link が指す記事が未公開なら、準備中として扱う。', () => {
    assert.deepEqual(
      resolveCardDestinations(
        { id: 'unwritten', link: '/projects/unwritten' },
        articleIds,
        [demo],
      ),
      { hasArticle: false, isWipArticle: true, playground: undefined },
    );
  });

  test('記事のページではない link は、記事とも準備中ともしない。', () => {
    assert.deepEqual(
      resolveCardDestinations(
        { id: 'external', link: 'https://example.com/written' },
        articleIds,
        [demo],
      ),
      { hasArticle: false, isWipArticle: false, playground: undefined },
    );
  });
});
