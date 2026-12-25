/**
 * 記事の冒頭の要点の枠の E2E テスト。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { expect, gotoHydrated, test } from './fixtures';
import { articleIds, linkedProjects } from './pageCases';

const CONTENT_DIR = new URL('../src/content/projects/', import.meta.url);

/** frontmatter に要点 (`lead`) を持つ記事の id と、3 つの項目の文。 */
const leads = readdirSync(CONTENT_DIR).flatMap((fileName) => {
  const [, frontmatter = ''] = readFileSync(
    new URL(fileName, CONTENT_DIR),
    'utf8',
  ).split(/^---$/m);
  if (!/^lead:$/m.test(frontmatter)) {
    return [];
  }
  const texts = ['motivation', 'decision', 'current'].map(
    (key) => new RegExp(`^  ${key}: '(.+)'$`, 'm').exec(frontmatter)?.[1] ?? '',
  );
  return [{ id: fileName.replace(/\.mdx?$/, ''), texts }];
});

/** 要点の枠を出さない、準備中のページ。 */
const wipPaths = linkedProjects
  .filter(({ slug }) => !articleIds.has(slug))
  .map(({ path }) => path);

test.describe('記事の冒頭の要点', () => {
  test('要点を持つ記事と、準備中のページがある。', () => {
    expect(leads.map((lead) => lead.id)).toEqual(
      expect.arrayContaining(['sokuto', 'fidelogic-vault']),
    );
    expect(wipPaths.length).toBeGreaterThan(0);
  });

  for (const { id, texts } of leads) {
    test(`${id}: 指標と GitHub の下、本文の上に、3 つの項目が出る。`, async ({
      page,
    }) => {
      await gotoHydrated(page, `/projects/${id}`);
      const lead = page.getByRole('region', { name: 'この記事の要点' });
      await expect(lead.locator('dt')).toHaveText([
        'なぜ作ったか',
        '主な判断',
        '現状',
      ]);
      await expect(lead.locator('dd')).toHaveText(texts);

      const boxes = [];
      for (const target of [
        page.locator('main header'),
        lead,
        page.locator('article.prose'),
      ]) {
        const box = await target.boundingBox();
        if (box === null) {
          throw new Error('記事の要素が描画されていない。');
        }
        boxes.push(box);
      }
      // 上端の順だけでは、枠がヘッダーの中に移っても成功するため、前の要素の下端と比べる。
      for (const [index, box] of boxes.slice(1).entries()) {
        const previous = boxes[index]!;
        expect(box.y).toBeGreaterThanOrEqual(previous.y + previous.height);
      }
    });
  }

  for (const path of wipPaths) {
    test(`${path}: 準備中のページには出ない。`, async ({ page }) => {
      await gotoHydrated(page, path);
      await expect(
        page.getByRole('region', { name: 'この記事の要点' }),
      ).toHaveCount(0);
    });
  }
});
