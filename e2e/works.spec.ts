/**
 * トップの制作物の一覧の、カテゴリによる絞り込みの E2E テスト。
 *
 * 表示される制作物の期待値は、制作物のデータ (`src/data/projects.ts`) から求める。
 */
import type { Locator, Page } from '@playwright/test';
import { categories, projects } from '../src/data/projects';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';

/** 絞り込みのボタンの群。 */
function filters(page: Page): Locator {
  return page.getByRole('group', { name: '制作物の技術領域フィルタ' });
}

/** 制作物のカテゴリ。 */
type Category = (typeof categories)[number];

/** グリッドの直下の要素。 */
const GRID_ITEMS_SELECTOR = '#works-grid-container > *';

/**
 * カテゴリのボタン。
 *
 * @param page 対象のページ。
 * @param category 対象のカテゴリ。
 * @returns ボタン。
 */
function filterButton(page: Page, category: Category): Locator {
  return filters(page).getByRole('button', {
    name: category.label,
    exact: true,
  });
}

/**
 * カテゴリで絞り込んだときに、表示されるはずの制作物の名前を返す。
 *
 * @param id カテゴリの id。`all` は絞り込み無し。
 * @returns 名前の一覧 (データの並び順)。
 */
function titlesOf(id: Category['id']): string[] {
  return projects
    .filter((project) => id === 'all' || project.category === id)
    .map((project) => project.title);
}

/**
 * 指定したカテゴリが選択中で、その制作物だけが出ていることを確かめる。
 * 隠れたカードが場所を残さないことは、グリッドの表示中の子の数で確かめる。
 *
 * @param page 対象のページ。
 * @param selected 選択中のはずのカテゴリ。
 */
async function expectSelected(page: Page, selected: Category): Promise<void> {
  for (const category of categories) {
    await expect(filterButton(page, category)).toHaveAttribute(
      'aria-pressed',
      String(category.id === selected.id),
    );
  }
  const titles = titlesOf(selected.id);
  // 何も表示されない期待値では、絞り込みの不具合を見逃す。
  expect(titles.length).toBeGreaterThan(0);
  await expect(page.locator('#works h3').filter({ visible: true })).toHaveText(
    titles,
  );
  // 見えないだけで場所を残す隠し方は不具合のため、`display` で数える。
  await expect
    .poll(() =>
      page
        .locator(GRID_ITEMS_SELECTOR)
        .evaluateAll(
          (items) =>
            items.filter((item) => getComputedStyle(item).display !== 'none')
              .length,
        ),
    )
    .toBe(titles.length);
}

/**
 * ヘッダーのリンクでページを移り、移った先の `astro:page-load` まで待つ。
 * DOM の差し替えの直後は、絞り込みの初期化が済んでいないことがある。
 *
 * @param page 対象のページ。
 * @param name リンクの名前。
 */
async function followBannerLink(page: Page, name: string): Promise<void> {
  await page.evaluate(() => {
    const record = window as unknown as { pageLoaded: boolean };
    record.pageLoaded = false;
    document.addEventListener(
      'astro:page-load',
      () => {
        record.pageLoaded = true;
      },
      { once: true },
    );
  });
  await page.getByRole('banner').getByRole('link', { name }).click();
  await page.waitForFunction(
    () => (window as unknown as { pageLoaded: boolean }).pageLoaded,
  );
}

test.describe('制作物の絞り込み', () => {
  // 絞り込みだけを確かめるため、画面に入ったカードを動かす演出を止める。
  test.use({ reducedMotion: 'reduce' });

  const all = categories[0];
  const second = categories[1];

  test(`開いた直後は、「${all.label}」が選択中で、すべての制作物が出る。`, async ({
    page,
  }) => {
    await gotoHydrated(page, '/');

    await expect(filters(page).getByRole('button')).toHaveText(
      categories.map((category) => category.label),
    );
    await expectSelected(page, all);
  });

  test(`カテゴリを選ぶと、そのカテゴリの制作物だけが出て、「${all.label}」で元に戻る。`, async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    // 演出のモジュールに位置の再計算を促す `layout-change` は、表示を切り替えた後に発行する。
    // 発行の時点の表示件数を記録する。
    await page.evaluate((selector) => {
      window.addEventListener('layout-change', () => {
        const shown = [...document.querySelectorAll(selector)].filter(
          (item) => getComputedStyle(item).display !== 'none',
        ).length;
        const { dataset } = document.body;
        dataset['layoutChanges'] = `${dataset['layoutChanges'] ?? ''}${shown},`;
      });
    }, GRID_ITEMS_SELECTOR);

    for (const category of [...categories.slice(1), all]) {
      const button = filterButton(page, category);
      await page.evaluate(() => {
        delete document.body.dataset['layoutChanges'];
      });
      await button.click();

      await expectSelected(page, category);
      await expect(page.locator('body')).toHaveAttribute(
        'data-layout-changes',
        `${titlesOf(category.id).length},`,
      );

      // 選択中のボタンをもう一度押しても、選択は変わらない。
      await button.click();
      await expectSelected(page, category);
    }
  });

  test('選択中のボタンは、ほかのボタンと見た目が違う。', async ({ page }) => {
    await gotoHydrated(page, '/');
    /** ボタンの文字、背景、枠線の色と、文字の太さ。 */
    const appearance = (category: Category): Promise<string[]> =>
      filterButton(page, category).evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.color,
          style.backgroundColor,
          style.borderTopColor,
          style.fontWeight,
        ];
      });
    const selected = await appearance(all);
    const unselected = await appearance(second);
    for (const [index, value] of selected.entries()) {
      expect(value).not.toBe(unselected[index]);
    }

    await filterButton(page, second).click();
    // ポインタを外し、ホバーの色を避ける。色の遷移の後の値を読む。
    await page.mouse.move(0, 0);

    await expect.poll(() => appearance(second)).toEqual(selected);
    await expect.poll(() => appearance(all)).toEqual(unselected);
  });

  test('ほかのページから移って入っても絞り込め、離れて戻ると選択が初期化される。', async ({
    page,
    browserIssues,
  }) => {
    // クライアントのページ遷移で inline の module スクリプトを持つページに初めて移ると、Astro が差し込む data: のスクリプトが CSP に拒まれる。
    // 絞り込みの不具合ではないため、この 2 件は確認の対象から外す。
    browserIssues.ignore(
      /Loading the script 'data:application\/javascript,' violates/,
    );
    browserIssues.ignore(/^csp: script-src-elem が data を拒否/);
    await gotoHydrated(page, '/history');
    await markDocument(page);

    await followBannerLink(page, 'Works');
    await filterButton(page, second).click();
    await expectSelected(page, second);

    await followBannerLink(page, 'History');
    await followBannerLink(page, 'Works');
    await expectSelected(page, all);
    await filterButton(page, second).click();
    await expectSelected(page, second);

    // 文書の読み込み直しではなく、クライアントのページ遷移で移ったことを確かめる。
    expect(await hasDocumentMark(page)).toBe(true);
  });
});
