/**
 * サイト共通のヘッダーの E2E テスト。
 *
 * 幅 640px 未満では、Works、History、Playground のリンクを `Menu` の中にまとめる。
 * 640px 以上では、リンクをヘッダーに並べ、`Menu` は出さない。
 * 本文の左端がヘッダーのロゴとそろうことも、ここで確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import {
  PLAYGROUND_INDEX_PATH,
  playgroundPath,
  playgrounds,
} from '../src/data/playgrounds';
import { expect, gotoHydrated, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';
import { setRootFontScale } from './reflow';

/** ヘッダーのナビゲーションの項目の、表示する文字。 */
const NAV_ITEMS = [
  { name: 'Works' },
  { name: 'History' },
  { name: 'Playground' },
];

/** ヘッダー。 */
function header(page: Page): Locator {
  return page.getByRole('banner');
}

/** 幅の狭い画面で、ナビゲーションのリンクをまとめるメニューの開閉ボタン。 */
function menuSummary(page: Page): Locator {
  return header(page).locator('summary', { hasText: 'Menu' });
}

test.describe('幅の狭い画面のヘッダー', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test('ナビゲーションのリンクは隠れ、Menu が表示される。', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(menuSummary(page)).toBeVisible();
    for (const { name } of NAV_ITEMS) {
      await expect(
        header(page).getByRole('link', { name, exact: true }),
      ).toBeHidden();
    }
  });

  test('文字を拡大して幅を詰めても、ブランド名が 1 行に収まる。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: MOBILE_VIEWPORT.height });
    await page.goto('/');
    await setRootFontScale(page, 125);

    // flex の項目は、折り返しても矩形が 1 つになる。高さを、1 行の高さと比べる。
    const lines = await header(page)
      .getByText('MI-1222', { exact: true })
      .evaluate(
        (element) =>
          element.getBoundingClientRect().height /
          parseFloat(getComputedStyle(element).lineHeight),
      );
    expect(lines).toBeLessThan(1.5);
  });

  test('Menu を開くと、3 つのリンクが表示される。', async ({ page }) => {
    await page.goto('/');

    await menuSummary(page).click();

    for (const { name } of NAV_ITEMS) {
      await expect(
        header(page).getByRole('link', { name, exact: true }),
      ).toBeVisible();
    }
  });

  test('Esc で閉じ、フォーカスが Menu に戻る。', async ({ page }) => {
    await page.goto('/');
    await menuSummary(page).click();
    await header(page).getByRole('link', { name: 'Works' }).focus();

    await page.keyboard.press('Escape');

    await expect(
      header(page).getByRole('link', { name: 'Works', exact: true }),
    ).toBeHidden();
    await expect(menuSummary(page)).toBeFocused();
  });

  test('メニューの外を押すと閉じる。', async ({ page }) => {
    await page.goto('/');
    await menuSummary(page).click();
    const works = header(page).getByRole('link', {
      name: 'Works',
      exact: true,
    });
    await expect(works).toBeVisible();

    await page.mouse.click(10, MOBILE_VIEWPORT.height - 10);

    await expect(works).toBeHidden();
  });

  test('フォーカスがどこにも無くても、Esc で閉じる。', async ({ page }) => {
    await page.goto('/');
    await menuSummary(page).click();
    const works = header(page).getByRole('link', {
      name: 'Works',
      exact: true,
    });
    await expect(works).toBeVisible();
    // Safari は、クリックで開閉ボタンにフォーカスを移さない。その状態を、フォーカスを外して再現する。
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });

    await page.keyboard.press('Escape');

    await expect(works).toBeHidden();
  });

  test('同じページの Works を押すと、メニューが閉じる。', async ({ page }) => {
    await page.goto('/');
    await menuSummary(page).click();

    await header(page)
      .getByRole('link', { name: 'Works', exact: true })
      .click();

    await expect(page).toHaveURL(/\/#works$/);
    await expect(
      header(page).getByRole('link', { name: 'Works', exact: true }),
    ).toBeHidden();
  });

  test('別のページへのリンクを押すと、そのページへ移り、メニューは閉じている。', async ({
    page,
  }) => {
    await page.goto('/');
    await menuSummary(page).click();

    await header(page)
      .getByRole('link', { name: 'History', exact: true })
      .click();

    await expect(page).toHaveURL(/\/history\/?$/);
    await expect(
      header(page).getByRole('link', { name: 'History', exact: true }),
    ).toBeHidden();
  });

  test('メニューの Search から、コマンドパレットを開ける。閉じると、フォーカスは Menu に戻る。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await menuSummary(page).click();

    await header(page)
      .getByRole('button', { name: /Search/ })
      .click();

    const palette = page.getByRole('dialog', { name: 'コマンドパレット' });
    await expect(palette).toBeVisible();
    await expect(palette.getByRole('combobox')).toBeFocused();
    await expect(
      header(page).getByRole('link', { name: 'Works', exact: true }),
    ).toBeHidden();

    await page.keyboard.press('Escape');

    await expect(palette).toBeHidden();
    await expect(menuSummary(page)).toBeFocused();
  });

  test('メニューの余白を押しても、閉じない。', async ({ page }) => {
    await page.goto('/');
    await menuSummary(page).click();

    await header(page)
      .locator('details ul')
      .click({ position: { x: 2, y: 2 } });

    await expect(
      header(page).getByRole('link', { name: 'Works', exact: true }),
    ).toBeVisible();
  });

  test('Tab でメニューの外へフォーカスが移ると、閉じる。', async ({ page }) => {
    await page.goto('/');
    await menuSummary(page).click();
    // メニューの最後の要素 (Search) から Tab を押す。
    await header(page)
      .getByRole('button', { name: /Search/ })
      .focus();

    await page.keyboard.press('Tab');

    await expect(
      header(page).getByRole('link', { name: 'Works', exact: true }),
    ).toBeHidden();
  });

  test('開いたまま Ctrl+K でパレットを開くと、メニューが閉じ、Esc でパレットが閉じる。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await menuSummary(page).click();

    await page.keyboard.press('Control+k');

    const palette = page.getByRole('dialog', { name: 'コマンドパレット' });
    await expect(palette).toBeVisible();
    await expect(
      header(page).getByRole('link', { name: 'Works', exact: true }),
    ).toBeHidden();

    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
  });

  test('Playground のリンクは、目次では現在のページを示し、通常の読み込みを指定する。', async ({
    page,
  }) => {
    await page.goto(PLAYGROUND_INDEX_PATH);
    await menuSummary(page).click();

    const link = header(page).getByRole('link', {
      name: 'Playground',
      exact: true,
    });
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(link).toHaveAttribute('data-astro-reload', '');
  });

  test('現在のページのリンクは、現在のページを示す。', async ({ page }) => {
    await page.goto('/history');
    await menuSummary(page).click();

    await expect(
      header(page).getByRole('link', { name: 'History', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
  });
});

test.describe('広い画面のヘッダー', () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test('ナビゲーションのリンクが並び、Menu は表示されない。', async ({
    page,
  }) => {
    await page.goto('/');

    for (const { name } of NAV_ITEMS) {
      await expect(
        header(page).getByRole('link', { name, exact: true }),
      ).toBeVisible();
    }
    await expect(menuSummary(page)).toBeHidden();
  });

  test('History のリンクで、移動できる。', async ({ page }) => {
    await page.goto('/');

    await header(page)
      .getByRole('link', { name: 'History', exact: true })
      .click();

    await expect(page).toHaveURL(/\/history\/?$/);
  });
});

test.describe('Menu に切り替わる幅の境目 (640px)', () => {
  test('639px では Menu が表示され、640px ではリンクが並ぶ。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 800 });
    await page.goto('/');
    await expect(menuSummary(page)).toBeVisible();

    await page.setViewportSize({ width: 640, height: 800 });

    await expect(menuSummary(page)).toBeHidden();
    await expect(
      header(page).getByRole('link', { name: 'Works', exact: true }),
    ).toBeVisible();
  });
});

test.describe('本文の左端', () => {
  // 画面の幅より狭い `max-width` が効く幅で確かめる。
  test.use({ viewport: { width: 1440, height: 900 } });

  // Playground のページの幅をほかのページと比べる。中央寄せの見出しを持つページは含めない。
  const paths = [
    '/',
    '/history',
    PLAYGROUND_INDEX_PATH,
    ...playgrounds.map((item) => playgroundPath(item.id)),
  ];

  for (const path of paths) {
    test(`${path} の見出しの左端が、ヘッダーのロゴと同じ位置である。`, async ({
      page,
    }) => {
      await page.goto(path);
      const brand = await page
        .getByRole('banner')
        .getByRole('link', { name: 'MI-1222' })
        .boundingBox();
      const heading = await page
        .getByRole('heading', { level: 1 })
        .boundingBox();
      if (brand === null || heading === null) {
        throw new Error('ロゴか見出しが描画されていない。');
      }
      expect(Math.abs(heading.x - brand.x)).toBeLessThanOrEqual(1);
    });
  }
});
