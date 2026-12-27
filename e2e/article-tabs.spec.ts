/**
 * 記事の中の切り替えタブ (`InteractiveTabs.astro`) の E2E テスト。
 *
 * バッジを持つタブがある記事で、選択の状態と見た目、キーボードの操作を確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, gotoHydrated, test } from './fixtures';

/** タブを持つ記事のパス。 */
const ARTICLE_PATHS = ['/projects/sokuto/', '/projects/fidelogic-vault/'];

/**
 * 記事の最初のタブの一式。
 *
 * @param page 対象のページ。
 * @returns タブと、対応するパネル。
 */
async function firstTabs(
  page: Page,
): Promise<{ tabs: Locator[]; panels: Locator[] }> {
  const container = page.locator('.interactive-tabs-container').first();
  const tabs = await container.getByRole('tab').all();
  // タブが 1 つ以下では、切り替えを確かめられない。
  expect(tabs.length).toBeGreaterThan(1);
  const panels = await Promise.all(
    tabs.map(async (tab) =>
      page.locator(`#${await tab.getAttribute('aria-controls')}`),
    ),
  );
  return { tabs, panels };
}

/**
 * 指定した位置のタブだけが選択中で、そのパネルだけが出ていることを確かめる。
 *
 * @param set タブとパネル。
 * @param set.tabs タブ。
 * @param set.panels タブと同じ順のパネル。
 * @param selected 選択中のはずの位置。
 */
async function expectSelectedTab(
  { tabs, panels }: { tabs: Locator[]; panels: Locator[] },
  selected: number,
): Promise<void> {
  for (const [index, tab] of tabs.entries()) {
    const isSelected = index === selected;
    await expect(tab).toHaveAttribute('aria-selected', String(isSelected));
    await expect(tab).toHaveAttribute('tabindex', isSelected ? '0' : '-1');
    await expect(panels[index]!).toBeVisible({ visible: isSelected });
  }
}

/**
 * タブとバッジの色と太さ。色の遷移の完了を待ってから読む。
 *
 * @param tab 対象のタブ。
 * @returns タブの文字、背景、枠線の色、枠線の幅、文字の太さ、影と、バッジの文字と背景の色。
 */
function appearance(tab: Locator): Promise<string[]> {
  return tab.evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished),
    );
    const style = getComputedStyle(element);
    const badge = getComputedStyle(element.querySelector('span:nth-child(2)')!);
    return [
      style.color,
      style.backgroundColor,
      style.borderTopColor,
      style.borderTopWidth,
      style.fontWeight,
      style.boxShadow,
      badge.color,
      badge.backgroundColor,
    ];
  });
}

for (const path of ARTICLE_PATHS) {
  test.describe(`記事のタブ (${path})`, () => {
    test('タブを押すと、そのタブのパネルだけが出る。', async ({ page }) => {
      await gotoHydrated(page, path);
      const set = await firstTabs(page);
      await expectSelectedTab(set, 0);

      await set.tabs[1]!.click();
      await expectSelectedTab(set, 1);

      await set.tabs[0]!.click();
      await expectSelectedTab(set, 0);
    });

    test('選択中の配色は、バッジを含めて、選んだタブに移る。', async ({
      page,
    }) => {
      await gotoHydrated(page, path);
      const { tabs } = await firstTabs(page);
      const [first, second] = [tabs[0]!, tabs[1]!];
      const selected = await appearance(first);
      const unselected = await appearance(second);
      // 文字、背景、枠線の幅、太さ、影、バッジの色が違う。
      for (const index of [0, 1, 3, 4, 5, 6, 7]) {
        expect(selected[index]).not.toBe(unselected[index]);
      }
      // 枠線は、文字の色ではなく専用の色である。
      expect(selected[2]).not.toBe(selected[0]);

      await second.click();
      await page.mouse.move(0, 0);
      expect(await appearance(second)).toEqual(selected);
      expect(await appearance(first)).toEqual(unselected);

      // 選択中のタブは、ホバーしても変わらない。
      await second.hover();
      expect(await appearance(second)).toEqual(selected);
      // 選択が外れたタブは、ホバーでタブの文字と背景、バッジの文字の色が変わる。
      await first.hover();
      const hovered = await appearance(first);
      for (const index of [0, 1, 6]) {
        expect(hovered[index]).not.toBe(unselected[index]);
      }
    });

    test('左右の矢印キーで、選択とフォーカスが移り、端では反対の端に回る。', async ({
      page,
    }) => {
      await gotoHydrated(page, path);
      const set = await firstTabs(page);
      const last = set.tabs.length - 1;
      await set.tabs[0]!.focus();

      await page.keyboard.press('ArrowLeft');
      await expectSelectedTab(set, last);
      await expect(set.tabs[last]!).toBeFocused();

      await page.keyboard.press('ArrowRight');
      await expectSelectedTab(set, 0);
      await expect(set.tabs[0]!).toBeFocused();

      await page.keyboard.press('ArrowRight');
      await expectSelectedTab(set, 1);
      await expect(set.tabs[1]!).toBeFocused();
    });

    test('Home で最初のタブ、End で最後のタブに、選択とフォーカスが移る。', async ({
      page,
    }) => {
      await gotoHydrated(page, path);
      const set = await firstTabs(page);
      const last = set.tabs.length - 1;
      await set.tabs[0]!.focus();

      // 端でもう一度押しても動かない (隣へ移る矢印キーとは違う)。
      for (const [key, selected] of [
        ['End', last],
        ['End', last],
        ['Home', 0],
        ['Home', 0],
      ] as const) {
        await page.keyboard.press(key);
        await expectSelectedTab(set, selected);
        await expect(set.tabs[selected]!).toBeFocused();
      }
    });

    test('修飾キーを伴う矢印キーと Home / End は、ブラウザに任せる。', async ({
      page,
    }) => {
      await gotoHydrated(page, path);
      const set = await firstTabs(page);

      // 取り消されなかったキーは、ブラウザの「戻る」やページの先頭への移動に使われる。
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      /** キーを 1 回ずつ送り、取り消された (ブラウザに渡らない) キーを返す。 */
      const preventedKeys = (modifier: string | null): Promise<string[]> =>
        set.tabs[0]!.evaluate(
          (element, { keys, modifier }) =>
            keys.filter(
              (key) =>
                !element.dispatchEvent(
                  new KeyboardEvent('keydown', {
                    key,
                    ...(modifier && { [modifier]: true }),
                    bubbles: true,
                    cancelable: true,
                  }),
                ),
            ),
          { keys, modifier },
        );

      for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
        expect(await preventedKeys(modifier)).toEqual([]);
      }
      await expectSelectedTab(set, 0);
      // 修飾キーが無ければ、ページがスクロールしないように取り消す。
      expect(await preventedKeys(null)).toEqual(keys);
    });
  });
}
