/**
 * 記事の横の目次 (`TableOfContents.astro`) の、現在の章の印の E2E テスト。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, gotoHydrated, test } from './fixtures';

/** 目次を持つ、章の長い記事のパス。 */
const ARTICLE_PATH = '/projects/sokuto/';

/** 見出しを置く位置 (px)。目次が現在の章とみなす範囲 (上端の 80px の下から) の中である。 */
const HEADING_TOP = 100;

/**
 * 横の目次のリンク。
 *
 * @param page 対象のページ。
 * @returns リンクの一覧。
 */
function tocLinks(page: Page): Locator {
  return page.locator('#project-toc [data-toc-link]');
}

/**
 * 指定したリンクだけが、現在の章として読み上げにも伝わることを確かめる。
 *
 * @param page 対象のページ。
 * @param current 現在の章のはずのリンクの位置。
 */
async function expectCurrent(page: Page, current: number): Promise<void> {
  const count = await tocLinks(page).count();
  expect(count).toBeGreaterThan(current);
  await expect(page.locator('#project-toc [aria-current]')).toHaveCount(1);
  await expect(tocLinks(page).nth(current)).toHaveAttribute(
    'aria-current',
    'location',
  );
}

/**
 * 次の章の見出しが離れていて、その章だけを範囲に置ける、後ろの章の位置。
 *
 * @param page 対象のページ。
 * @returns 目次の中の位置。
 */
function findLongSection(page: Page): Promise<number> {
  return page.evaluate((top) => {
    const tops = [
      ...document.querySelectorAll<HTMLElement>('#project-toc [data-toc-link]'),
    ].map(
      (link) =>
        document
          .getElementById(link.dataset['tocLink']!)!
          .getBoundingClientRect().top,
    );
    return tops.findIndex(
      (value, index) =>
        index > 1 && (tops[index + 1] ?? 0) - value > window.innerHeight - top,
    );
  }, HEADING_TOP);
}

/**
 * 目次のリンクが指す見出しを、現在の章とみなす範囲まで送る。
 *
 * @param page 対象のページ。
 * @param index 目次の中の位置。
 */
async function scrollToSection(page: Page, index: number): Promise<void> {
  await tocLinks(page)
    .nth(index)
    .evaluate((link, top) => {
      const heading = document.getElementById(
        (link as HTMLElement).dataset['tocLink']!,
      )!;
      window.scrollTo({
        top: window.scrollY + heading.getBoundingClientRect().top - top,
        behavior: 'instant',
      });
    }, HEADING_TOP);
}

/**
 * リンクの文字の色と太さ、左の線の色。色の遷移の完了を待ってから読む。
 *
 * @param link 対象のリンク。
 * @returns 計算済みの値。
 */
function appearance(link: Locator): Promise<string[]> {
  return link.evaluate(async (element) => {
    await Promise.all(
      element.getAnimations().map((animation) => animation.finished),
    );
    const style = getComputedStyle(element);
    return [style.color, style.fontWeight, style.borderLeftColor];
  });
}

/**
 * 色のトークンの、計算済みの値。
 *
 * @param page 対象のページ。
 * @param token CSS 変数の名前。
 * @returns `color` に指定したときの計算済みの値。
 */
function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);
}

test.describe('記事の横の目次', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('開いた直後は、最初の章が現在の章である。', async ({ page }) => {
    await gotoHydrated(page, ARTICLE_PATH);

    await expectCurrent(page, 0);
  });

  test('章を送ると、現在の章の印と見た目が移る。', async ({ page }) => {
    await gotoHydrated(page, ARTICLE_PATH);
    await expectCurrent(page, 0);
    const target = await findLongSection(page);
    expect(target).toBeGreaterThan(1);
    const first = tocLinks(page).first();
    const next = tocLinks(page).nth(target);
    const current = await appearance(first);
    const other = await appearance(next);
    const accent = await tokenColor(page, '--color-accent-cyan');
    expect(current).toEqual([accent, '600', accent]);
    for (const [index, value] of current.entries()) {
      expect(value).not.toBe(other[index]);
    }

    await scrollToSection(page, target);

    await expectCurrent(page, target);
    expect(await appearance(next)).toEqual(current);
    expect(await appearance(first)).toEqual(other);
  });

  test('現在の章のリンクも、ホバーで文字の色が変わる。', async ({ page }) => {
    await gotoHydrated(page, ARTICLE_PATH);
    await expectCurrent(page, 0);
    const first = tocLinks(page).first();
    const current = await appearance(first);

    await first.hover();
    const hovered = await appearance(first);
    // ホバーの色は、現在の章でないリンクと同じである。
    const next = tocLinks(page).nth(1);
    await next.hover();
    const otherHovered = await appearance(next);

    expect(hovered[0]).toBe(await tokenColor(page, '--color-text-primary'));
    expect(hovered[0]).toBe(otherHovered[0]);
    expect(hovered.slice(1)).toEqual(current.slice(1));
  });
});
