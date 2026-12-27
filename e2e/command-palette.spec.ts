/**
 * コマンドパレット (⌘K) の操作の E2E テスト。
 *
 * キーの判定は `node:test` の単体テストが検査する。
 * ここでは、部品の配線 (開閉、フォーカスの移動と復帰、検索と遷移、ターミナルとの排他、低い画面での収まり) と、
 * モバイルのキーボードに関わる入力欄の属性を実ブラウザで検査する。
 */
import type { Locator, Page } from '@playwright/test';
import { playgroundPath, playgrounds } from '../src/data/playgrounds';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';
import { MIN_TARGET_SIZE } from './targetSizes';
import {
  terminal,
  terminalInput,
  terminalTrigger,
  layoutSize,
} from './terminalSteps';

/** コマンドパレットのダイアログ。 */
function palette(page: Page): Locator {
  return page.getByRole('dialog', { name: 'コマンドパレット' });
}

/** コマンドパレットの検索欄。 */
function paletteInput(page: Page): Locator {
  return palette(page).getByRole('combobox');
}

test.describe('コマンドパレット', () => {
  for (const shortcut of ['Control+k', 'Meta+k']) {
    test(`${shortcut} で開いて検索欄にフォーカスし、Esc で閉じると元の要素にフォーカスが戻る。`, async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      const historyLink = page
        .getByRole('banner')
        .getByRole('link', { name: 'History' });
      await historyLink.focus();

      await page.keyboard.press(shortcut);
      await expect(palette(page)).toBeVisible();
      await expect(paletteInput(page)).toBeFocused();

      await page.keyboard.press('Escape');
      await expect(palette(page)).toBeHidden();
      await expect(historyLink).toBeFocused();
    });
  }

  test('開いている間に Ctrl+K を押すと閉じる。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await page.keyboard.press('Control+k');
    await expect(paletteInput(page)).toBeFocused();

    await page.keyboard.press('Control+k');

    await expect(palette(page)).toBeHidden();
  });

  test('Ctrl+K で閉じて開き直すと、検索語と選択の位置が初期状態に戻る。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await page.keyboard.press('Control+k');
    await expect(paletteInput(page)).toBeFocused();
    await paletteInput(page).fill('a');
    await paletteInput(page).press('ArrowDown');
    // 選択が、初期状態の先頭の候補から動いたことを確かめる。
    await expect(paletteInput(page)).not.toHaveAttribute(
      'aria-activedescendant',
      'nav-home',
    );

    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeHidden();
    await page.keyboard.press('Control+k');

    await expect(paletteInput(page)).toHaveValue('');
    await expect(paletteInput(page)).toHaveAttribute(
      'aria-activedescendant',
      'nav-home',
    );
  });

  test('ヘッダーのボタンで開ける。', async ({ page }) => {
    await gotoHydrated(page, '/');

    await page
      .getByRole('banner')
      .getByRole('button', { name: 'コマンドパレットを開く' })
      .click();

    await expect(palette(page)).toBeVisible();
    await expect(paletteInput(page)).toBeFocused();
  });

  test('検索で絞り込み、Enter で選んだページへ移る。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await page.keyboard.press('Control+k');

    await paletteInput(page).fill('開発履歴');
    await expect(paletteInput(page)).toHaveAttribute(
      'aria-activedescendant',
      'nav-history',
    );
    await paletteInput(page).press('Enter');

    await expect(page).toHaveURL(/\/history\/?$/);
    await expect(palette(page)).toBeHidden();
  });

  test('Playgroundの一覧は、語の間の空白の有無によらず検索で選べる。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await page.keyboard.press('Control+k');

    for (const query of ['Playground一覧', 'Playground 一覧']) {
      // 前の検索の選択が残った状態で合格しないように、いったん空にする。
      await paletteInput(page).fill('');
      await expect(paletteInput(page)).toHaveAttribute(
        'aria-activedescendant',
        'nav-home',
      );
      await paletteInput(page).fill(query);
      await expect(paletteInput(page)).toHaveAttribute(
        'aria-activedescendant',
        'nav-playground-index',
      );
    }
  });

  for (const playground of playgrounds) {
    test(`${playground.title} は、検索語と題名で見つかり、開ける。`, async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await page.keyboard.press('Control+k');

      for (const keyword of playground.searchKeywords) {
        await paletteInput(page).fill(keyword);
        await expect(
          palette(page).locator(`[id="nav-playground-${playground.id}"]`),
        ).toBeVisible();
      }

      await paletteInput(page).fill(playground.title);
      await expect(paletteInput(page)).toHaveAttribute(
        'aria-activedescendant',
        `nav-playground-${playground.id}`,
      );
      await expect(
        palette(page).getByText(playground.paletteSummary),
      ).toBeVisible();
      await paletteInput(page).press('Enter');

      await expect(page).toHaveURL(
        new RegExp(`${playgroundPath(playground.id)}$`),
      );
    });
  }

  test('↓ で選択が次の候補へ移る。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await page.keyboard.press('Control+k');
    const options = palette(page).getByRole('option');
    await expect(options.nth(1)).toBeVisible();
    const secondId = await options.nth(1).getAttribute('id');

    await paletteInput(page).press('ArrowDown');

    await expect(paletteInput(page)).toHaveAttribute(
      'aria-activedescendant',
      secondId as string,
    );
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'false');
  });

  test('一致する候補が無いと、その旨を表示する。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await page.keyboard.press('Control+k');

    await paletteInput(page).fill('e2e-no-such-item-zzzz');

    await expect(palette(page).getByRole('option')).toHaveCount(0);
    await expect(palette(page)).toContainText('NO_MATCH_FOUND');
  });

  test('ターミナルとパレットは、片方を開くともう片方が閉じる。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();
    await expect(terminalInput(page)).toBeFocused();

    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeVisible();
    await expect(terminal(page)).toBeHidden();

    // 閉じた直後のキーも、今の開閉の状態で判定する。待ちを入れずに次のキーを押す。
    await page.keyboard.press('Control+Backquote');
    await expect(terminal(page)).toBeVisible();
    await expect(palette(page)).toBeHidden();
  });

  test('ヘッダーなどからパレットを開くイベントでも、ターミナルが閉じる。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();
    await expect(terminalInput(page)).toBeFocused();

    // ターミナルを開いている間はヘッダーを押せないため、ボタンと同じイベントを直接発行する。
    await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));

    await expect(palette(page)).toBeVisible();
    await expect(terminal(page)).toBeHidden();
  });

  test('開閉した直後の、待ちを入れないキーも取りこぼさない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');

    // 再描画は済み、`useEffect` はまだ走っていない時点で次のキーを発行する。マイクロタスクを 1 つ挟むだけで待たない。
    const opened = await page.evaluate(async () => {
      const results: string[] = [];
      const press = async (key: string, code: string) => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key, code, ctrlKey: true }),
        );
        await Promise.resolve();
        const dialogs = document.querySelectorAll('[role="dialog"]');
        results.push(
          Array.from(dialogs, (dialog) =>
            dialog.getAttribute('aria-label'),
          ).join(),
        );
      };
      await press('k', 'KeyK');
      await press('k', 'KeyK');
      await press('k', 'KeyK');
      await press('`', 'Backquote');
      await press('`', 'Backquote');
      await press('`', 'Backquote');
      return results;
    });

    // 1 回ごとに、直前の状態を反転する (パレットとターミナルは、同時には開かない)。
    expect(opened).toEqual([
      'コマンドパレット',
      '',
      'コマンドパレット',
      'Interactive Terminal',
      '',
      'Interactive Terminal',
    ]);
  });

  test('Playground へ移ると、文書を読み込み直してオリジンが分離される。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await markDocument(page);
    await page.keyboard.press('Control+k');

    await paletteInput(page).fill('fidelogic-vault Playground');
    await expect(paletteInput(page)).toHaveAttribute(
      'aria-activedescendant',
      'nav-playground-fidelogic-vault',
    );
    await paletteInput(page).press('Enter');

    await expect(page).toHaveURL(
      new RegExp(`${playgroundPath('fidelogic-vault')}$`),
    );
    // 狭い画面の状態の帯にも同じ文が出るため、表示されている最初の 1 つを見る。
    await expect(
      page
        .getByText('SDK の読み込みに成功。')
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    expect(await hasDocumentMark(page)).toBe(false);
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  });
});

test.describe('モバイルのキーボードに関わる入力欄の属性', () => {
  test('ターミナルの入力欄は、Enter キーの種類を go にし、自動の補正を無効にしている。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();

    const input = terminalInput(page);
    await expect(input).toHaveAttribute('enterkeyhint', 'go');
    await expect(input).toHaveAttribute('autocapitalize', 'off');
    await expect(input).toHaveAttribute('autocorrect', 'off');
    await expect(input).toHaveAttribute('spellcheck', 'false');
  });

  test('パレットの検索欄は、自動の補正を無効にしている。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));

    const input = paletteInput(page);
    await expect(input).toHaveAttribute('enterkeyhint', 'search');
    await expect(input).toHaveAttribute('autocapitalize', 'off');
    await expect(input).toHaveAttribute('autocorrect', 'off');
    await expect(input).toHaveAttribute('spellcheck', 'false');
  });

  test.describe('幅 320px のタッチ端末', () => {
    test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

    test('パレットの案内 (placeholder) は、要点の「検索」を先頭に置き、検索欄の幅に収まる。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));

      const input = paletteInput(page);
      await expect(input).toHaveAttribute('placeholder', /^検索 /u);
      const { textWidth, fieldWidth } = await input.evaluate(
        (element: HTMLInputElement) => {
          const style = getComputedStyle(element);
          const context = document.createElement('canvas').getContext('2d')!;
          context.font = style.font;
          const padding =
            Number.parseFloat(style.paddingLeft) +
            Number.parseFloat(style.paddingRight);
          return {
            textWidth: context.measureText(element.placeholder).width,
            fieldWidth: element.clientWidth - padding,
          };
        },
      );
      // 案内が切れて読めなくなる (末尾が省略される) ことがない。
      expect(textWidth).toBeLessThanOrEqual(fieldWidth);
    });

    test('パレットの検索欄は、文字を入力しても、右の操作ボタンを枠の外へ押し出さない。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));
      await paletteInput(page).fill('playground');
      await expect(
        palette(page).getByRole('button', { name: 'Clear' }),
      ).toBeVisible();

      const row = paletteInput(page).locator('xpath=..');
      const overflow = await row.evaluate((element) => {
        const rowRight = element.getBoundingClientRect().right;
        return {
          scrollOverflow: element.scrollWidth - element.clientWidth,
          // 行の中の要素の右端が、行の右端を超えた量の最大値。
          childOverflow: Math.max(
            ...Array.from(element.children).map(
              (child) => child.getBoundingClientRect().right - rowRight,
            ),
          ),
        };
      });
      expect(overflow.scrollOverflow).toBeLessThanOrEqual(0);
      expect(overflow.childOverflow).toBeLessThanOrEqual(0.5);
    });
  });
});

test.describe('パレットを閉じる操作', () => {
  /** パレットの閉じるボタン。 */
  function closeButton(page: Page): Locator {
    return palette(page).getByRole('button', { name: '閉じる' });
  }

  /** パレットを開く。 */
  async function openPalette(page: Page): Promise<void> {
    await gotoHydrated(page, '/');
    await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));
    await expect(palette(page)).toBeVisible();
  }

  test('閉じるボタンを押すと、閉じる。キーの案内は、ホバーできる環境のフッターに出る。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openPalette(page);

    await expect(
      palette(page).getByText('閉じる', { exact: false }),
    ).toBeVisible();
    await expect(
      palette(page).locator('kbd', { hasText: 'ESC' }),
    ).toBeVisible();
    await expect(palette(page).getByText('Press ↵ to execute')).toBeVisible();
    await closeButton(page).click();

    await expect(palette(page)).toBeHidden();
  });

  /** 検索語を消すボタンが 44px 以上で、押すと消えることを確かめる。 */
  async function expectClearButton(page: Page): Promise<void> {
    await paletteInput(page).fill('a');
    const clearButton = palette(page).getByRole('button', { name: 'Clear' });
    const box = await layoutSize(clearButton);
    expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
    expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
    await clearButton.click();
    await expect(paletteInput(page)).toHaveValue('');
  }

  test.describe('幅 390px のタッチ端末', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('閉じるボタンが 44px 以上で、押すと閉じる。物理キーの案内は出ない。', async ({
      page,
    }) => {
      await openPalette(page);

      const box = await layoutSize(closeButton(page));
      expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
      expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
      await expect(palette(page).locator('kbd:visible')).toHaveCount(0);
      await expect(palette(page).getByText('COUNT:')).toBeVisible();

      await closeButton(page).tap();

      await expect(palette(page)).toBeHidden();
    });

    test('検索語を消すボタンも 44px 以上。', async ({ page }) => {
      await openPalette(page);
      await expectClearButton(page);
    });
  });

  test.describe('幅 1024px のタッチ端末 (iPad の横向きなど)', () => {
    test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

    test('幅が広くても、閉じるボタンは 44px 以上で、物理キーの案内は出ない。', async ({
      page,
    }) => {
      await openPalette(page);

      const box = await layoutSize(closeButton(page));
      expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
      expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
      await expect(palette(page).locator('kbd:visible')).toHaveCount(0);
    });

    test('検索語を消すボタンは 44px 以上で、Enter キーの案内は出ない。', async ({
      page,
    }) => {
      await openPalette(page);
      // 詳細の欄が出る幅でも、物理キーが無い端末では Enter キーを案内しない。
      await expect(palette(page).getByText('Press ↵ to execute')).toHaveCount(
        1,
      );
      await expect(palette(page).getByText('Press ↵ to execute')).toBeHidden();
      await expectClearButton(page);
    });
  });

  test.describe('幅 640px の境界 (マウス操作)', () => {
    test('639px では 44px 以上、640px では従来の大きさに戻る。', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 639, height: 800 });
      await openPalette(page);
      const narrow = await layoutSize(closeButton(page));
      expect(Math.min(narrow.width, narrow.height)).toBeGreaterThanOrEqual(
        MIN_TARGET_SIZE,
      );
      await paletteInput(page).fill('a');
      const clearButton = palette(page).getByRole('button', { name: 'Clear' });
      const narrowClear = await layoutSize(clearButton);
      expect(narrowClear.height).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);

      await page.setViewportSize({ width: 640, height: 800 });
      const wideClear = await layoutSize(clearButton);
      expect(wideClear.height).toBeLessThan(MIN_TARGET_SIZE);

      expect(await layoutSize(closeButton(page))).toEqual({
        width: 28,
        height: 28,
      });
    });
  });
});

test.describe('低い画面でのパレットの収まり', () => {
  /** 検査する画面。キーボードの表示を模した低い縦向きと、横向き、通常の縦向き。 */
  const SCREENS = [
    {
      name: '幅 390x340 (キーボードの表示を模した画面)',
      width: 390,
      height: 340,
    },
    { name: '幅 844x390 (横向き)', width: 844, height: 390 },
    // 最小の高さ (320px) を置く境界 (34rem = 544px) の前後。置く側でも、ヘッダーとフッターを足して収まる。
    {
      name: '幅 844x543 (最小の高さを置く境界の直前)',
      width: 844,
      height: 543,
    },
    {
      name: '幅 844x544 (最小の高さを置く境界)',
      width: 844,
      height: 544,
    },
    { name: '幅 390x664 (通常の縦向き)', width: 390, height: 664 },
  ] as const;

  for (const screen of SCREENS) {
    test.describe(screen.name, () => {
      test.use({
        viewport: { width: screen.width, height: screen.height },
        hasTouch: true,
      });

      test('パネルが画面の下端に収まり、リストを中でスクロールして最後の項目に届く。', async ({
        page,
      }) => {
        await gotoHydrated(page, '/');
        await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));
        await expect(palette(page)).toBeVisible();
        // 開く動き (拡大) が終わってから、位置を測る。
        await page.waitForFunction(() =>
          document
            .querySelector('[role="dialog"][aria-label="コマンドパレット"]')!
            .getAnimations({ subtree: true })
            .every((animation) => animation.playState !== 'running'),
        );

        // 「COUNT:」の 2 つ上の要素が、パネル全体 (枠と下の余白を含む)。
        const footer = palette(page).getByText('COUNT:');
        const panel = footer.locator('xpath=../..');
        const panelBox = (await panel.boundingBox())!;
        expect(panelBox.y).toBeGreaterThanOrEqual(0);
        expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(screen.height);
        // パネルの枠は画面に収まっても、中身が親の `overflow: hidden` で切られていれば、フッターは見えない。
        await expect(footer).toBeInViewport({ ratio: 1 });

        // リストは利用者がスクロールでき (`overflow-y: auto`)、末尾の項目に届く。
        const list = palette(page).getByRole('listbox');
        expect(
          await list.evaluate((element) => getComputedStyle(element).overflowY),
        ).toBe('auto');
        expect(
          await list.evaluate(
            (element) => element.scrollHeight - element.clientHeight,
          ),
        ).toBeGreaterThan(0);
        await list.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        // 小数の丸めによる 1% 未満の欠けは許す。
        await expect(palette(page).getByRole('option').last()).toBeInViewport({
          ratio: 0.95,
        });
      });
    });
  }

  test('画面に余裕があるときは、件数が少なくても、リストの高さが 320px を下回らない。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoHydrated(page, '/');
    await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));
    await paletteInput(page).fill('fidelogic-vault Playground');
    await expect(palette(page).getByRole('option')).toHaveCount(1);

    const height = await palette(page)
      .getByRole('listbox')
      .evaluate((element) => element.parentElement!.offsetHeight);

    expect(height).toBe(320);
  });
});
