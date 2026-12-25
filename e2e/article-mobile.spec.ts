/**
 * 幅の狭い画面での記事ページ (目次と、先頭へ戻る導線) の E2E テスト。
 *
 * 横に並べる目次は `lg` (1024px) 以上でだけ出る。それ未満では、本文の前の折りたたみ式の目次で代える。
 */
import type { Page } from '@playwright/test';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';
import { MIN_TARGET_SIZE } from './targetSizes';
import { MOBILE_VIEWPORT } from './pageCases';
import { findOverflowingElements } from './reflow';

/** 検査する記事のパス。見出しが多く、長い。 */
const ARTICLE_PATH = '/projects/sokuto/';

/** 折りたたみ式の目次と、横に並べる目次が切り替わる幅 (px)。Tailwind の `lg`。 */
const DESKTOP_MIN_WIDTH = 1024;

/**
 * スクロールの位置が、連続する数フレームで変わらなくなるまで待つ。
 * 滑らかなスクロールの途中で位置を測るのを防ぐ。
 *
 * @param page 対象のページ。
 */
async function waitForScrollSettled(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        /** 位置が変わらなかった連続のフレーム数。 */
        let stableFrames = 0;
        let lastY = window.scrollY;
        const check = (): void => {
          if (window.scrollY === lastY) {
            stableFrames += 1;
          } else {
            stableFrames = 0;
            lastY = window.scrollY;
          }
          if (stableFrames >= 5) {
            resolve();
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
}

/**
 * 記事を開き、Mermaid の図の描画が終わるまで待つ。
 * 図は読み込みの後に非同期でコードの表示から SVG に差し替わり、記事の高さが変わる。
 * 待たずに見出しへ移動すると、移動の後に高さが変わって、見出しが画面の外へずれる。
 *
 * @param page 対象のページ。
 */
async function gotoRenderedArticle(page: Page): Promise<void> {
  await page.goto(ARTICLE_PATH);
  await page.waitForFunction(() => {
    const blocks = document.querySelectorAll('article.prose .mermaid-block');
    return (
      blocks.length > 0 &&
      Array.from(blocks).every((block) => block.querySelector('svg') !== null)
    );
  });
}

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
      await gotoRenderedArticle(page);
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
      // 滑らかなスクロールが止まるまで待ってから測る。
      await waitForScrollSettled(page);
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
      expect(summaryBox?.height ?? 0).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);

      await toc.locator('summary').click();
      const heights = await toc
        .locator('a')
        .evaluateAll((links) =>
          links.map((link) => link.getBoundingClientRect().height),
        );
      expect(heights.length).toBeGreaterThan(0);
      for (const height of heights) {
        expect(height).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
      }
    });
  });
});

/** 先頭へ戻るボタンの、アクセシブルな名前。 */
const BUTTON_NAME = '記事の先頭へ戻る';

/**
 * 滑らかなスクロールを使わず、一度に指定の位置へ移動する。
 * `<html>` は滑らかなスクロールの指定を持つため、指定を外さないと移動が非同期になり、直後の検査が移動の前に通る。
 *
 * @param page 対象のページ。
 * @param offset 画面の高さに対する比率と、そこからの加減 (px)。画面の高さ x `ratio` + `delta` の位置へ移動する。
 */
async function jumpTo(
  page: Page,
  offset: { ratio: number; delta?: number },
): Promise<void> {
  await page.evaluate(({ ratio, delta = 0 }) => {
    window.scrollTo({
      top: window.innerHeight * ratio + delta,
      behavior: 'instant',
    });
  }, offset);
  // スクロールのイベントの処理と、それに続く描画を待つ。
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

test.describe('記事の先頭へ戻るボタン', () => {
  test.describe('幅の狭い画面', () => {
    test.use({ viewport: MOBILE_VIEWPORT });

    test('画面 1 つ分の手前では出ず、それを超えると出る。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const button = page.getByRole('button', { name: BUTTON_NAME });
      await expect(button).toBeHidden();

      await jumpTo(page, { ratio: 1, delta: -10 });
      await expect(button).toBeHidden();

      await jumpTo(page, { ratio: 1, delta: 10 });
      await expect(button).toBeVisible();

      await jumpTo(page, { ratio: 0 });
      await expect(button).toBeHidden();
    });

    test('向きを変えて画面の高さが変わると、出し分けが改まる。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const button = page.getByRole('button', { name: BUTTON_NAME });
      await jumpTo(page, { ratio: 1, delta: 10 });
      await expect(button).toBeVisible();

      // 画面を高くすると、同じスクロール量が 1 画面分に届かなくなる。
      await page.setViewportSize({
        width: MOBILE_VIEWPORT.width,
        height: MOBILE_VIEWPORT.height * 2,
      });
      await expect(button).toBeHidden();
    });

    test('画面の右下に、44px 以上の大きさで収まる。', async ({ page }) => {
      await page.goto(ARTICLE_PATH);
      await jumpTo(page, { ratio: 2 });
      const button = page.getByRole('button', { name: BUTTON_NAME });
      await expect(button).toBeVisible();

      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      if (box === null) {
        return;
      }
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(
        MIN_TARGET_SIZE,
      );
      expect(box.x + box.width).toBeLessThanOrEqual(MOBILE_VIEWPORT.width);
      expect(box.y + box.height).toBeLessThanOrEqual(MOBILE_VIEWPORT.height);
      // 右下の隅にある。
      expect(box.x).toBeGreaterThan(MOBILE_VIEWPORT.width / 2);
      expect(box.y).toBeGreaterThan(MOBILE_VIEWPORT.height / 2);
    });

    test('押すと先頭へ戻り、ボタンが消えて、本文の入口にフォーカスが移る。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      await jumpTo(page, { ratio: 3 });
      const button = page.getByRole('button', { name: BUTTON_NAME });
      await button.click();

      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await expect(button).toBeHidden();
      await expect(page.locator('#main')).toBeFocused();
    });

    test('動きを減らす設定では、一度に先頭へ移動する。', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(ARTICLE_PATH);
      await jumpTo(page, { ratio: 3 });
      await page.getByRole('button', { name: BUTTON_NAME }).click();

      // 滑らかなスクロールなら、次のフレームでは途中の位置にいる。
      const scrollYAfterFrame = await page.evaluate(
        () =>
          new Promise<number>((resolve) =>
            requestAnimationFrame(() => resolve(window.scrollY)),
          ),
      );
      expect(scrollYAfterFrame).toBe(0);
    });

    test('ターミナルを開くと、ボタンはその背面に回り、操作できなくなる。', async ({
      page,
    }) => {
      await gotoHydrated(page, ARTICLE_PATH);
      await jumpTo(page, { ratio: 2 });
      const button = page.getByRole('button', { name: BUTTON_NAME });
      await expect(button).toBeVisible();

      await page.keyboard.press('Backquote');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      // 背面は `inert` になり、重なりの検査 (`elementFromPoint`) の対象から外れる。そのため、重なり順の値と `inert` を別々に確かめる。
      const { buttonZIndex, overlayZIndex } = await page.evaluate(() => {
        const overlay = document.querySelector('[role="dialog"]');
        const target = document.getElementById('back-to-top');
        return {
          buttonZIndex: Number(
            target ? getComputedStyle(target).zIndex : Number.NaN,
          ),
          overlayZIndex: Number(
            overlay ? getComputedStyle(overlay).zIndex : Number.NaN,
          ),
        };
      });
      expect(buttonZIndex).toBeLessThan(overlayZIndex);
      await expect(page.locator('main')).toHaveAttribute('inert', '');
    });

    test('クライアントルーターの遷移で、記事へ移った後も、記事から戻って再び入った後も、出し分けが働く。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      // 文書を読み込み直すと消える印を付け、以後の遷移が再読み込みでないことを確かめる。
      await markDocument(page);
      const button = page.getByRole('button', { name: BUTTON_NAME });

      // 初めて記事へ移る。
      await page.locator('a[href^="/projects/sokuto"]').first().click();
      await page.waitForURL(/\/projects\/sokuto\/?$/u);
      expect(await hasDocumentMark(page)).toBe(true);
      await expect(button).toBeHidden();
      await jumpTo(page, { ratio: 2 });
      await expect(button).toBeVisible();

      // 記事から一覧へ戻り、もう一度記事へ入る。スクリプトは再実行されず、遷移の通知だけで再設定される。
      await page
        .getByRole('link', { name: '← Back to Index of Works' })
        .click();
      await page.waitForURL(/\/#works$/u);
      await page.locator('a[href^="/projects/sokuto"]').first().click();
      await page.waitForURL(/\/projects\/sokuto\/?$/u);
      expect(await hasDocumentMark(page)).toBe(true);
      await expect(button).toBeHidden();
      await jumpTo(page, { ratio: 2 });
      await expect(button).toBeVisible();
    });
  });

  test('幅 1023px では出て、幅 1024px 以上では、スクロールしても出ない。', async ({
    page,
  }) => {
    await page.setViewportSize({
      width: DESKTOP_MIN_WIDTH - 1,
      height: MOBILE_VIEWPORT.height,
    });
    await page.goto(ARTICLE_PATH);
    await jumpTo(page, { ratio: 2 });
    await expect(page.getByRole('button', { name: BUTTON_NAME })).toBeVisible();

    await page.setViewportSize({
      width: DESKTOP_MIN_WIDTH,
      height: MOBILE_VIEWPORT.height,
    });
    await jumpTo(page, { ratio: 2 });
    await expect(page.getByRole('button', { name: BUTTON_NAME })).toBeHidden();
  });
});
