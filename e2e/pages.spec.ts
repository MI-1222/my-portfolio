/**
 * 主要ページの表示の E2E テスト。
 *
 * Worker の配信を通して各ページを開き、応答の状態、見出し、オリジンの分離の状態、
 * コンソールのエラーと CSP の違反が無いこと (fixture が確かめる)、狭い画面で横にはみ出さないことを検査する。
 */
import { THEMES } from '../src/scripts/theme';
import { expect, test, useStoredTheme } from './fixtures';
import {
  PAGES,
  MOBILE_VIEWPORT,
  articleIds,
  linkedProjects,
  openPage,
} from './pageCases';

test('詳細ページの一覧に、記事のあるページと準備中のページの両方が含まれる。', () => {
  const withArticle = linkedProjects.filter(({ slug }) => articleIds.has(slug));
  const workInProgress = linkedProjects.filter(
    ({ slug }) => !articleIds.has(slug),
  );

  expect(withArticle.length).toBeGreaterThan(0);
  expect(workInProgress.length).toBeGreaterThan(0);
});

for (const theme of THEMES) {
  test.describe(`${theme} テーマ`, () => {
    test.beforeEach(async ({ context }) => {
      await useStoredTheme(context, theme);
    });

    for (const pageCase of PAGES) {
      test(`${pageCase.path} を表示できる。`, async ({
        page,
        browserIssues,
      }) => {
        await openPage(page, pageCase, browserIssues);

        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('h1').first()).toBeVisible();
        await expect(page).toHaveTitle(/\S/);
        expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(
          pageCase.isolated,
        );
        if (pageCase.noindex === true) {
          await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
            'content',
            /noindex/,
          );
        } else if (pageCase.status === 200) {
          await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
        }
      });
    }
  });
}

test.describe('狭い画面', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  for (const pageCase of PAGES) {
    test(`${pageCase.path} が横にはみ出さない。`, async ({
      page,
      browserIssues,
    }) => {
      await openPage(page, pageCase, browserIssues);

      // 縦のスクロールバーの幅を含まない、表示領域の幅と比べる。
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
