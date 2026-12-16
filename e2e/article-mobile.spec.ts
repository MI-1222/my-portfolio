/**
 * 幅の狭い画面での記事ページ (目次と、先頭へ戻る導線) の E2E テスト。
 *
 * 横に並べる目次は `lg` (1024px) 以上でだけ出る。それ未満では、本文の前の折りたたみ式の目次で代える。
 */
import { expect, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';
import { findOverflowingElements } from './reflow';

/** 検査する記事のパス。見出しが多く、長い。 */
const ARTICLE_PATH = '/projects/sokuto/';

/** 折りたたみ式の目次と、横に並べる目次が切り替わる幅 (px)。Tailwind の `lg`。 */
const DESKTOP_MIN_WIDTH = 1024;

test.describe('記事の目次', () => {
  for (const width of [
    320,
    MOBILE_VIEWPORT.width,
    768,
    DESKTOP_MIN_WIDTH - 1,
  ]) {
    test(`幅 ${width}px では、折りたたみ式の目次が出て、横に並べる目次は出ない。`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: MOBILE_VIEWPORT.height });
      await page.goto(ARTICLE_PATH);

      await expect(page.locator('details.mobile-toc')).toBeVisible();
      await expect(page.locator('#project-toc')).toBeHidden();
    });
  }

  test(`幅 ${DESKTOP_MIN_WIDTH}px では、横に並べる目次が出て、折りたたみ式の目次は出ない。`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: DESKTOP_MIN_WIDTH,
      height: MOBILE_VIEWPORT.height,
    });
    await page.goto(ARTICLE_PATH);

    await expect(page.locator('#project-toc')).toBeVisible();
    await expect(page.locator('details.mobile-toc')).toBeHidden();
  });

  test.describe('幅の狭い画面での操作', () => {
    test.use({ viewport: MOBILE_VIEWPORT });

    test('目次は初期状態で閉じており、開くと本文の見出しと同じ数のリンクが並ぶ。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const toc = page.locator('details.mobile-toc');
      await expect(toc).not.toHaveAttribute('open', '');

      await toc.locator('summary').click();
      await expect(toc).toHaveAttribute('open', '');

      const linkCount = await toc.locator('a').count();
      const headingCount = await page
        .locator('article.prose h2[id], article.prose h3[id]')
        .count();
      expect(linkCount).toBeGreaterThan(0);
      expect(linkCount).toBe(headingCount);
    });

    test('目次のリンクを選ぶと、目次が閉じ、見出しが画面内に移動する。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const toc = page.locator('details.mobile-toc');
      await toc.locator('summary').click();

      const links = toc.locator('a');
      const target = links.nth((await links.count()) - 1);
      const slug = (await target.getAttribute('href'))?.slice(1) ?? '';
      expect(slug).not.toBe('');
      await target.click();

      await expect(toc).not.toHaveAttribute('open', '');
      const heading = page.locator(`[id="${slug}"]`);
      await expect(heading).toBeInViewport();
      // 固定のヘッダーの下に潜らず、ヘッダーの下端より下に見出しが出る。
      const headerBottom = await page
        .getByRole('banner')
        .evaluate((element) => element.getBoundingClientRect().bottom);
      const headingTop = await heading.evaluate(
        (element) => element.getBoundingClientRect().top,
      );
      expect(headingTop).toBeGreaterThanOrEqual(headerBottom);
    });

    test('幅 320px で目次を開いても、横にはみ出さない。', async ({ page }) => {
      await page.setViewportSize({
        width: 320,
        height: MOBILE_VIEWPORT.height,
      });
      await page.goto(ARTICLE_PATH);
      await page.locator('details.mobile-toc summary').click();
      await expect(page.locator('details.mobile-toc')).toHaveAttribute(
        'open',
        '',
      );

      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth).toBe(innerWidth);
      expect(
        await findOverflowingElements(page, { within: 'details.mobile-toc' }),
      ).toEqual([]);
    });

    test('目次の開閉の操作部と、リンクが 44px 以上である。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const toc = page.locator('details.mobile-toc');
      const summaryBox = await toc.locator('summary').boundingBox();
      expect(summaryBox?.height ?? 0).toBeGreaterThanOrEqual(44);

      await toc.locator('summary').click();
      const heights = await toc
        .locator('a')
        .evaluateAll((links) =>
          links.map((link) => link.getBoundingClientRect().height),
        );
      expect(heights.length).toBeGreaterThan(0);
      for (const height of heights) {
        expect(height).toBeGreaterThanOrEqual(44);
      }
    });
  });
});
