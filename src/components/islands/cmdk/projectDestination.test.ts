/**
 * コマンドパレットの制作物の遷移先 (`projectDestination.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { projects } from '../../../data/projects';
import { resolveProjectDestination } from './projectDestination';

/** トップの制作物一覧の節の、ページ内リンクの移動先。 */
const WORKS_SECTION_URL = '/#works';

describe('resolveProjectDestination', () => {
  const cases = [
    {
      name: '記事と GitHub の両方があれば、記事へ移る。',
      project: {
        link: '/projects/sample',
        githubUrl: 'https://github.com/MI-1222/sample',
      },
      expected: { kind: 'internal', url: '/projects/sample' },
    },
    {
      name: '記事だけがあれば、記事へ移る。',
      project: { link: '/projects/sample' },
      expected: { kind: 'internal', url: '/projects/sample' },
    },
    {
      name: 'GitHub だけがあれば、外部リンクとして開く。',
      project: { githubUrl: 'https://github.com/MI-1222/sample' },
      expected: { kind: 'external', url: 'https://github.com/MI-1222/sample' },
    },
    {
      name: 'どちらも無ければ、制作物一覧の節へ移る。',
      project: {},
      expected: { kind: 'internal', url: WORKS_SECTION_URL },
    },
    {
      name: '空文字の link と githubUrl は、無いものとして扱う。',
      project: { link: '', githubUrl: '' },
      expected: { kind: 'internal', url: WORKS_SECTION_URL },
    },
  ] as const;

  for (const { name, project, expected } of cases) {
    it(name, () => {
      assert.deepEqual(resolveProjectDestination(project), expected);
    });
  }

  it('実データのリンクの無い制作物は、いずれも制作物一覧の節へ移る。', () => {
    const unlinked = projects.filter(
      (project) => !project.link && !project.githubUrl,
    );
    assert.ok(unlinked.length > 0, 'リンクの無い制作物が実データに無い。');
    for (const project of unlinked) {
      assert.deepEqual(
        resolveProjectDestination(project),
        { kind: 'internal', url: WORKS_SECTION_URL },
        project.id,
      );
    }
  });
});

describe('制作物一覧の節の移動先', () => {
  it('トップの制作物一覧の部品が、id="works" の section を持つ。', () => {
    const source = readFileSync(
      new URL('../../home/WorksGrid.astro', import.meta.url),
      'utf8',
    );
    assert.match(source, /<section\b[^>]*\sid="works"[\s>]/);
  });

  it('トップページが、制作物一覧の部品を描画する。', () => {
    const source = readFileSync(
      new URL('../../../pages/index.astro', import.meta.url),
      'utf8',
    );
    assert.match(source, /<WorksGrid\b/);
  });
});
