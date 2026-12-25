/**
 * ターミナルとコマンドパレット (⌘K) の操作の E2E テスト。
 *
 * キーの判定とコマンドの出力は `node:test` の単体テストが検査する。
 * ここでは、部品の配線 (開閉、フォーカスの移動と復帰、IME の変換中の Enter、処理の後のフォーカスの復帰、
 * 記事のボタンからの実行、パレットの検索と遷移、2 つのオーバーレイの排他) を実ブラウザで検査する。
 */
import type { Locator, Page } from '@playwright/test';
import { playgroundPath } from '../src/data/playgrounds';
import { TERMINAL_INPUT_ID } from '../src/components/islands/terminal/terminalKeys';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';
import { MIN_TARGET_SIZE } from './targetSizes';

/** ターミナルのダイアログ。 */
function terminal(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Interactive Terminal' });
}

/** ターミナルの入力欄。 */
function terminalInput(page: Page): Locator {
  return page.locator(`#${TERMINAL_INPUT_ID}`);
}

/** ターミナルの出力の領域。 */
function terminalLog(page: Page): Locator {
  return terminal(page).getByRole('log');
}

/** コマンドパレットのダイアログ。 */
function palette(page: Page): Locator {
  return page.getByRole('dialog', { name: 'コマンドパレット' });
}

/** コマンドパレットの検索欄。 */
function paletteInput(page: Page): Locator {
  return palette(page).getByRole('combobox');
}

/** ヘッダーのターミナルを開くボタン。 */
function terminalTrigger(page: Page): Locator {
  return page.getByRole('banner').getByRole('button', {
    name: 'ターミナルを開く',
  });
}

/**
 * ターミナルの出力の領域に、文と完全に一致する出力の行があることを確かめる。
 * 入力の行 (プロンプトと打ったコマンド) は文全体が一致しないため、出力だけに一致する。
 */
async function expectOutputLine(page: Page, text: string): Promise<void> {
  await expect(
    terminalLog(page).getByText(text, { exact: true }),
  ).toBeVisible();
}

/**
 * 最後の入力の行 (読み上げから外した、プロンプトと打ったコマンドの行) の後に、出力の行が続くことを確かめる。
 * 入力の行もコマンドの文字列を含むため、文の一致では、コマンドが何も出力しない場合と区別できない。
 */
async function expectOutputAfterLastCommand(page: Page): Promise<void> {
  await expect
    .poll(() =>
      terminalLog(page).evaluate((log) => {
        const children = Array.from(log.children);
        const index = children.findLastIndex(
          (child) => child.getAttribute('aria-hidden') === 'true',
        );
        return index === -1 ? 0 : children.length - index - 1;
      }),
    )
    .toBeGreaterThan(0);
}

/** ターミナルの処理が終わり、入力を受け付ける状態になるまで待つ。 */
async function waitForTerminalIdle(page: Page): Promise<void> {
  await expect(terminalInput(page)).not.toHaveAttribute('readonly');
  await expect(terminalInput(page)).toBeFocused();
}

/**
 * コマンドを実行し、処理が終わるまで待つ。
 *
 * @param page 対象のページ。
 * @param command 実行するコマンド。
 */
async function run(page: Page, command: string): Promise<void> {
  // 開いた直後のフォーカスの移動 (タイマー) が終わる前に打つと、移動が入力を奪う。ダイアログの中にフォーカスが移るまで待つ。
  await expect
    .poll(() =>
      terminal(page).evaluate((el) => el.contains(document.activeElement)),
    )
    .toBe(true);
  await terminalInput(page).fill(command);
  await terminalInput(page).press('Enter');
  await expectOutputAfterLastCommand(page);
  await waitForTerminalIdle(page);
}

/**
 * 要素の大きさを、表示の拡大 (開く動きの `scale`) の影響を除いて返す。
 *
 * @param target 測る要素。
 * @returns 幅と高さ (px)。
 */
async function layoutSize(
  target: Locator,
): Promise<{ width: number; height: number }> {
  return target.evaluate((element: HTMLElement) => ({
    width: element.offsetWidth,
    height: element.offsetHeight,
  }));
}

test.describe('ターミナル', () => {
  test('ヘッダーのボタンで開いてコマンドを実行でき、Esc で閉じるとボタンにフォーカスが戻る。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');

    await terminalTrigger(page).click();
    await expect(terminal(page)).toBeVisible();
    await expect(terminalInput(page)).toBeFocused();

    await terminalInput(page).fill('echo e2e-terminal-marker');
    await terminalInput(page).press('Enter');
    await expectOutputLine(page, 'e2e-terminal-marker');
    await waitForTerminalIdle(page);
    await expect(terminalInput(page)).toHaveValue('');

    await page.keyboard.press('Escape');
    await expect(terminal(page)).toBeHidden();
    await expect(terminalTrigger(page)).toBeFocused();
  });

  test('`` ` `` で開き、Ctrl+` で閉じる。', async ({ page }) => {
    await gotoHydrated(page, '/');

    await page.keyboard.press('Backquote');
    await expect(terminal(page)).toBeVisible();
    await expect(terminalInput(page)).toBeFocused();

    await page.keyboard.press('Control+Backquote');
    await expect(terminal(page)).toBeHidden();
  });

  test('↑ で新しい順にコマンドを呼び戻せる。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();

    for (const marker of ['e2e-history-first', 'e2e-history-second']) {
      await terminalInput(page).fill(`echo ${marker}`);
      await terminalInput(page).press('Enter');
      await expectOutputLine(page, marker);
      await waitForTerminalIdle(page);
    }
    await expect(terminalInput(page)).toHaveValue('');

    await terminalInput(page).press('ArrowUp');
    await expect(terminalInput(page)).toHaveValue('echo e2e-history-second');
    await terminalInput(page).press('ArrowUp');
    await expect(terminalInput(page)).toHaveValue('echo e2e-history-first');
  });

  test('IME の変換中の Enter ではコマンドを実行しない。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();
    await terminalInput(page).fill('echo e2e-ime-marker');

    // 変換を確定する Enter と同じく、isComposing が真の keydown を送る。
    await terminalInput(page).evaluate((input) => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          isComposing: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect(terminalInput(page)).toHaveValue('echo e2e-ime-marker');
    await expect(
      terminalLog(page).getByText('e2e-ime-marker', { exact: true }),
    ).toHaveCount(0);

    // 変換を終えた後の Enter では実行する。
    await terminalInput(page).press('Enter');
    await expectOutputLine(page, 'e2e-ime-marker');
  });

  test('クイックチップで実行した後、入力欄にフォーカスが戻る。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();

    await terminal(page)
      .getByRole('button', { name: 'whoami', exact: true })
      .click();

    await waitForTerminalIdle(page);
    await expectOutputAfterLastCommand(page);
  });

  test('記事の実行ボタンで開き、ボタンのコマンドを実行する。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/projects/fidelogic-vault');
    const runner = page.locator('.terminal-runner-btn').first();
    const command = await runner.getAttribute('data-command');
    expect(command).toBeTruthy();

    await runner.click();

    await expect(terminal(page)).toBeVisible();
    // 入力の行 (読み上げから外した、プロンプトと打ったコマンドの行) が出た後に、処理の終わりを待つ。
    // 入力欄へのフォーカスはコマンドの実行の直前に移るため、先に終わりを待つと、実行の前の状態を読む。
    const commandLine = terminalLog(page)
      .locator(':scope > [aria-hidden="true"]')
      .filter({ hasText: command as string });
    await expect(commandLine).toHaveCount(1);
    await waitForTerminalIdle(page);
    await expectOutputAfterLastCommand(page);
  });

  test('ソフト遷移の後のページでも開ける。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await markDocument(page);
    await page
      .getByRole('banner')
      .getByRole('link', { name: 'History' })
      .click();
    await expect(page).toHaveURL(/\/history\/?$/);
    expect(await hasDocumentMark(page)).toBe(true);

    // 遷移で引き継いだ Island のキーの購読で開く。ヘッダーのボタンは、遷移の後に付け直されるため使わない。
    await page.keyboard.press('Backquote');
    await expect(terminalInput(page)).toBeFocused();
    await terminalInput(page).fill('echo e2e-after-navigation');
    await terminalInput(page).press('Enter');
    await expectOutputLine(page, 'e2e-after-navigation');
  });
});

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
    // 利用者が操作できる状態 (検索欄にフォーカスが移った後) で、次のキーを押す。
    // ターミナルのキーの購読は描画の後に登録し直されるため、閉じた直後の同じフレームのキーは、閉じる前の状態で判定される。
    await expect(paletteInput(page)).toBeFocused();

    await page.keyboard.press('Control+Backquote');
    await expect(terminal(page)).toBeVisible();
    await expect(palette(page)).toBeHidden();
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
      'nav-playground',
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
    await closeButton(page).click();

    await expect(palette(page)).toBeHidden();
  });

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

      await page.setViewportSize({ width: 640, height: 800 });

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

test.describe('幅 390px のターミナルの横ずれ', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  /**
   * ターミナルのスクロール領域が、横にずれない (内容が幅に収まる) ことを確かめる。
   *
   * @param page 対象のページ。
   */
  async function expectNoHorizontalShift(page: Page): Promise<void> {
    const overflow = await terminalLog(page).evaluate((log) => {
      const area = log.parentElement!;
      return {
        // 検査する要素が、縦にスクロールするターミナルの領域である。
        scrolls: getComputedStyle(area).overflowY === 'auto',
        shift: area.scrollWidth - area.clientWidth,
      };
    });
    expect(overflow.scrolls).toBe(true);
    expect(overflow.shift).toBeLessThanOrEqual(0);
  }

  test('長い 1 語の入力のエコーとエラーの行が、折り返されて横にずれない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();

    await run(page, 'a'.repeat(70));

    await expectNoHorizontalShift(page);
  });

  test('長い 1 語の出力 (echo) が、折り返されて横にずれない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();

    await run(page, `echo ${'b'.repeat(70)}`);

    await expectNoHorizontalShift(page);
  });

  test('node で出力するエラー (fv) の長い 1 語も、折り返されて横にずれない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();

    await run(page, `fv ${'c'.repeat(70)}`);

    await expectNoHorizontalShift(page);
  });

  test('neofetch の出力は、枠の中で横にスクロールでき、ターミナル全体は横にずれない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();

    await run(page, 'neofetch');

    await expectNoHorizontalShift(page);
    // 枠の中で横にスクロールできる (内容が枠より広く、枠が横のスクロールを許す)。
    const frame = terminalLog(page).getByText(
      'OS: Static site on Cloudflare Workers',
    );
    const metrics = await frame.evaluate((element) => ({
      overflowX: getComputedStyle(element).overflowX,
      scrollable: element.scrollWidth - element.clientWidth,
    }));
    expect(metrics.overflowX).toBe('auto');
    expect(metrics.scrollable).toBeGreaterThan(0);
  });
});

test.describe('ターミナルのタップ対象', () => {
  /** Quick の帯のチップすべて。 */
  function quickChips(page: Page): Locator {
    return terminal(page)
      .getByText('Quick:')
      .locator('xpath=..')
      .getByRole('button');
  }

  /** ヘッダーの ✕ ボタン。 */
  function terminalCloseButton(page: Page): Locator {
    return terminal(page).getByRole('button', { name: '閉じる', exact: true });
  }

  /**
   * ✕ と Quick のチップのすべてが、44px 以上であることを確かめる。
   *
   * @param page 対象のページ。
   * @param expectedCount 表示している Quick のボタンの数。タッチ端末は、チップ 10 個に Tab、↑、↓ が加わる。
   */
  async function expectTouchSized(
    page: Page,
    expectedCount: number,
  ): Promise<void> {
    await expect(terminal(page)).toBeVisible();
    // Quick のボタンと、✕。
    await expect(quickChips(page)).toHaveCount(expectedCount);
    const targets = [
      ...(await quickChips(page).all()),
      terminalCloseButton(page),
    ];
    for (const target of targets) {
      const { width, height } = await layoutSize(target);
      const name = (await target.textContent())?.trim();
      expect(width, `「${name}」の幅`).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
      expect(height, `「${name}」の高さ`).toBeGreaterThanOrEqual(
        MIN_TARGET_SIZE,
      );
    }
  }

  /**
   * ✕ とチップが従来の大きさで、赤と黄の丸いボタンを表示していることを確かめる。
   *
   * @param page 対象のページ。
   */
  async function expectConventionalSize(page: Page): Promise<void> {
    expect((await layoutSize(terminalCloseButton(page))).width).toBeLessThan(
      30,
    );
    for (const chip of await quickChips(page).all()) {
      const name = (await chip.textContent())?.trim();
      expect((await layoutSize(chip)).height, `「${name}」の高さ`).toBe(22);
    }
    // 幅の最小 (44px) が漏れていない。最も短い fv は 44px に届かない。
    expect(
      (
        await layoutSize(
          terminal(page).getByRole('button', { name: 'fv', exact: true }),
        )
      ).width,
    ).toBeLessThan(MIN_TARGET_SIZE);
    await expect(
      terminal(page).getByRole('button', { name: 'ターミナルを閉じる' }),
    ).toBeVisible();
    await expect(
      terminal(page).getByRole('button', { name: '画面を消去する' }),
    ).toBeVisible();
  }

  test.describe('幅 390px のタッチ端末', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('✕ と Quick のチップが 44px 以上で、赤と黄の丸いボタンは表示しない。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();

      await expectTouchSized(page, 13);
      // チップの間隔は 8px (従来は 6px)。
      const [first, second] = await quickChips(page).all();
      const firstBox = (await first!.boundingBox())!;
      const secondBox = (await second!.boundingBox())!;
      expect(secondBox.x - (firstBox.x + firstBox.width)).toBeCloseTo(8, 0);
      await expect(
        terminal(page).getByRole('button', { name: 'ターミナルを閉じる' }),
      ).toBeHidden();
      await expect(
        terminal(page).getByRole('button', { name: '画面を消去する' }),
      ).toBeHidden();
    });

    test('✕ を押すと閉じ、Quick の clear で画面を消去できる。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await run(page, 'echo e2e-clear-marker');
      await expectOutputLine(page, 'e2e-clear-marker');

      await terminal(page)
        .getByRole('button', { name: 'clear', exact: true })
        .tap();
      await expect(terminalLog(page).getByText('e2e-clear-marker')).toHaveCount(
        0,
      );

      await terminal(page).getByRole('button', { name: '閉じる' }).tap();
      await expect(terminal(page)).toBeHidden();
    });
  });

  test.describe('幅 1024px のタッチ端末 (iPad の横向きなど)', () => {
    test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

    test('幅が広くても、✕ と Quick のチップが 44px 以上である。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();

      await expectTouchSized(page, 13);
    });
  });

  test.describe('幅 639px と 640px のマウス操作', () => {
    test('639px では 44px 以上で、640px では従来の大きさに戻る。', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 639, height: 800 });
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expectTouchSized(page, 10);

      await page.setViewportSize({ width: 640, height: 800 });

      await expectConventionalSize(page);
    });
  });

  test.describe('幅 1280px のマウス操作', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('従来の大きさのままで、赤と黄の丸いボタンを表示する。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();

      await expectConventionalSize(page);
    });
  });
});

test.describe('Quick の帯の、続きを示す薄れ', () => {
  /**
   * Quick の帯の、続きがあることを示す属性を読む。
   *
   * @param page 対象のページ。
   * @returns 左右の端の、続きの有無。
   */
  async function quickEdges(
    page: Page,
  ): Promise<{ start: string | null; end: string | null }> {
    const bar = terminal(page).getByText('Quick:').locator('xpath=..');
    return {
      start: await bar.getAttribute('data-fade-start'),
      end: await bar.getAttribute('data-fade-end'),
    };
  }

  /**
   * Quick の帯に適用されている、端の薄れ (マスク) の計算後の値を返す。
   *
   * @param bar Quick の帯。
   * @returns マスクの値。
   */
  async function maskOf(bar: Locator): Promise<string> {
    return bar.evaluate((element) => {
      const style = getComputedStyle(element);
      return style.maskImage || style.webkitMaskImage;
    });
  }

  test('幅 390px のタッチ端末で、開いた直後は右に続きがあり、末尾までスクロールすると左にだけ続きがある。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();
    const bar = terminal(page).getByText('Quick:').locator('xpath=..');

    await expect
      .poll(() => quickEdges(page))
      .toEqual({ start: 'false', end: 'true' });
    // 右の端だけが薄れる (幅 24px)。
    const initialMask = await maskOf(bar);
    expect(initialMask).toContain('calc(100% - 24px)');

    await bar.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    await expect
      .poll(() => quickEdges(page))
      .toEqual({ start: 'true', end: 'false' });
    // 左の端だけが薄れる。
    const scrolledMask = await maskOf(bar);
    expect(scrolledMask).not.toBe(initialMask);
    expect(scrolledMask).not.toContain('calc(100% - 24px)');
    expect(scrolledMask).toContain('24px');
  });

  test('帯が幅に収まるようになると、どちらの端も薄れさせない (幅の変化に追随する)。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();
    const bar = terminal(page).getByText('Quick:').locator('xpath=..');
    await expect
      .poll(() => quickEdges(page))
      .toEqual({ start: 'false', end: 'true' });

    await page.setViewportSize({ width: 1280, height: 800 });

    await expect
      .poll(() => quickEdges(page))
      .toEqual({ start: 'false', end: 'false' });
    // 帯が実際に幅に収まっていて、薄れも掛からない。
    expect(
      await bar.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    expect(await maskOf(bar)).not.toContain('24px');
  });
});

test.describe('ターミナルのタッチ端末向けの補完と履歴', () => {
  /** Quick の帯の、画面のキー (Tab、↑、↓)。 */
  function screenKey(page: Page, name: RegExp): Locator {
    return terminal(page).getByRole('button', { name });
  }

  test.describe('幅 390px のタッチ端末', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('画面のキーを押し込んでも、入力欄からフォーカスが外れない (mousedown を打ち消す)。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      // タッチ端末では開いても入力欄にフォーカスしないため、タップして画面キーボードを出した状態にする。
      await expect(terminal(page)).toBeFocused();
      await terminalInput(page).tap();
      await expect(terminalInput(page)).toBeFocused();

      for (const name of [/^Tab/, /^↑/, /^↓/]) {
        const notCancelled = await screenKey(page, name).evaluate((el) =>
          el.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
          ),
        );
        expect(notCancelled).toBe(false);
      }
    });

    test('Tab で入力を補完し、補完の後も入力欄にフォーカスが残る。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await terminalInput(page).fill('neofe');

      await screenKey(page, /^Tab/).tap();

      await expect(terminalInput(page)).toHaveValue('neofetch ');
      await expect(terminalInput(page)).toBeFocused();
    });

    test('Tab で候補が複数あるときは、補完候補の一覧を出す。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await terminalInput(page).fill('s');

      await screenKey(page, /^Tab/).tap();

      await expect(terminalLog(page).getByText(/^補完候補: /u)).toBeVisible();
    });

    test('↑ で 1 つ前のコマンドを呼び出し、押すたびに古い方へ進む。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      for (const marker of ['e2e-touch-first', 'e2e-touch-second']) {
        await run(page, `echo ${marker}`);
      }

      await screenKey(page, /^↑/).tap();
      await expect(terminalInput(page)).toHaveValue('echo e2e-touch-second');
      await screenKey(page, /^↑/).tap();
      await expect(terminalInput(page)).toHaveValue('echo e2e-touch-first');
      await expect(terminalInput(page)).toBeFocused();

      // ↓ で新しい方へ戻り、最後に呼び出す前の入力 (空) に戻る。
      await screenKey(page, /^↓/).tap();
      await expect(terminalInput(page)).toHaveValue('echo e2e-touch-second');
      await screenKey(page, /^↓/).tap();
      await expect(terminalInput(page)).toHaveValue('');
    });

    test('help の案内は、キーではなく、Quick のボタンでの操作を示す。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();

      await run(page, 'help');

      await expect(
        terminalLog(page).getByText(/下の Quick の「Tab」/u),
      ).toBeVisible();
      await expect(
        terminalLog(page).getByText(/Tabキーでコマンド補完/u),
      ).toBeHidden();
    });

    test('Quick に ls があり、押すと仮想ファイルの一覧を出す。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();

      await terminal(page)
        .getByRole('button', { name: 'ls', exact: true })
        .tap();

      await expect(terminalLog(page).getByText('about.md')).toBeVisible();
    });
  });

  test.describe('幅 1280px のマウス操作', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('Tab キーで補完し、↑ と ↓ キーで履歴を呼び出す (従来の操作)。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();

      await terminalInput(page).fill('neofe');
      await terminalInput(page).press('Tab');
      await expect(terminalInput(page)).toHaveValue('neofetch ');

      await terminalInput(page).fill('echo e2e-key-history');
      await terminalInput(page).press('Enter');
      await expectOutputLine(page, 'e2e-key-history');
      await waitForTerminalIdle(page);
      await terminalInput(page).press('ArrowUp');
      await expect(terminalInput(page)).toHaveValue('echo e2e-key-history');
      await terminalInput(page).press('ArrowDown');
      await expect(terminalInput(page)).toHaveValue('');
    });

    test('Tab と ↑ のボタンは表示せず、help はキーでの操作を案内する。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();

      await expect(screenKey(page, /^Tab/)).toBeHidden();
      await expect(screenKey(page, /^↑/)).toBeHidden();
      await expect(screenKey(page, /^↓/)).toBeHidden();
      await run(page, 'help');
      await expect(terminal(page)).toBeVisible();
      await expect(
        terminalLog(page).getByText(/Tabキーでコマンド補完/u),
      ).toBeVisible();
      await expect(
        terminalLog(page).getByText(/下の Quick の「Tab」/u),
      ).toBeHidden();
    });
  });
});

test.describe('画面キーボードが出たときの、ターミナルの収まり', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  /** 差し替えた `visualViewport` を操作するために、ページへ置く関数と値。 */
  interface FakeVisualViewportApi {
    __setVisualViewport: (
      height: number,
      offsetTop: number,
      scale: number,
      eventType: 'resize' | 'scroll',
    ) => void;
    /** 購読中のイベントの種類と数 (`resize:1` の形)。 */
    __visualViewportListeners: () => string[];
  }

  /**
   * 画面キーボードを持たない Chromium で、見える範囲 (`visualViewport`) の変化を再現する。
   * `window.visualViewport` を差し替え、`__setVisualViewport` で高さ・上端の位置・拡大率を変えてイベントを送る。
   */
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const target = new EventTarget();
      const listeners: {
        type: string;
        listener: EventListenerOrEventListenerObject;
      }[] = [];
      const fake = Object.assign(target, {
        height: window.innerHeight,
        width: window.innerWidth,
        offsetTop: 0,
        offsetLeft: 0,
        pageTop: 0,
        pageLeft: 0,
        scale: 1,
      });
      const originalAdd = target.addEventListener.bind(target);
      const originalRemove = target.removeEventListener.bind(target);
      fake.addEventListener = (type, listener, options) => {
        if (listener) {
          listeners.push({ type, listener });
        }
        originalAdd(type, listener, options);
      };
      fake.removeEventListener = (type, listener, options) => {
        const index = listeners.findIndex(
          (entry) => entry.type === type && entry.listener === listener,
        );
        if (index >= 0) {
          listeners.splice(index, 1);
        }
        originalRemove(type, listener, options);
      };
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: fake,
      });
      const api = window as unknown as FakeVisualViewportApi;
      api.__setVisualViewport = (height, offsetTop, scale, eventType) => {
        fake.height = height;
        fake.offsetTop = offsetTop;
        fake.scale = scale;
        target.dispatchEvent(new Event(eventType));
      };
      api.__visualViewportListeners = () =>
        listeners.map((entry) => entry.type).sort();
    });
  });

  async function setVisualViewport(
    page: Page,
    height: number,
    options: {
      offsetTop?: number;
      scale?: number;
      eventType?: 'resize' | 'scroll';
    } = {},
  ): Promise<void> {
    const { offsetTop = 0, scale = 1, eventType = 'resize' } = options;
    await page.evaluate(
      ([h, top, s, type]) =>
        (window as unknown as FakeVisualViewportApi).__setVisualViewport(
          h,
          top,
          s,
          type,
        ),
      [height, offsetTop, scale, eventType] as const,
    );
  }

  /** ダイアログ (背景) の、画面上の上端と下端。背景は拡大の演出を持たないため、そのまま測れる。 */
  async function dialogEdges(
    page: Page,
  ): Promise<{ top: number; bottom: number }> {
    return terminal(page).evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    });
  }

  /** 開く演出が終わるまで待つ (演出の途中は、大きさの測定がずれる)。 */
  async function waitForOpenAnimation(page: Page): Promise<void> {
    await terminal(page).evaluate((el) =>
      Promise.all(
        (el.firstElementChild?.getAnimations() ?? []).map(
          (animation) => animation.finished,
        ),
      ),
    );
  }

  /** ターミナルを開き、演出が終わるまで待つ。 */
  async function openTerminal(page: Page): Promise<void> {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();
    await waitForOpenAnimation(page);
  }

  /** 入力行が、見える範囲 (上端 0 から `visibleBottom`) に、上下とも収まっているか。 */
  async function expectInputRowVisible(
    page: Page,
    visibleTop: number,
    visibleBottom: number,
  ): Promise<void> {
    // 祖先の overflow で切れていないこと。
    await expect(terminalInput(page)).toBeInViewport({ ratio: 0.95 });
    // 最下部への追従がスクロールの途中でも、収まるまで待つ。
    await expect
      .poll(async () => {
        const box = (await terminalInput(page).boundingBox())!;
        return box.y >= visibleTop && box.y + box.height <= visibleBottom;
      })
      .toBe(true);
  }

  test('キーボードで見える範囲が縮むと、ダイアログも縮み、Quick の帯が見える範囲に収まる。', async ({
    page,
  }) => {
    await openTerminal(page);
    expect(await dialogEdges(page)).toEqual({ top: 0, bottom: 844 });

    await setVisualViewport(page, 508);

    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 508 });
    const chipBox = (await page
      .getByRole('button', { name: 'help', exact: true })
      .boundingBox())!;
    expect(chipBox.y + chipBox.height).toBeLessThanOrEqual(508);
    const panel = await layoutSize(terminal(page).locator('> div'));
    expect(panel.height).toBeLessThanOrEqual(508);
  });

  test('出力が長いときも、キーボードで縮んだ後に、入力行が見える範囲に収まる。', async ({
    page,
  }) => {
    await openTerminal(page);
    for (let i = 0; i < 12; i += 1) {
      await run(page, `echo e2e-long-${i}`);
    }
    await expectInputRowVisible(page, 0, 844);

    await setVisualViewport(page, 508);

    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 508 });
    await expectInputRowVisible(page, 0, 508);
  });

  test('iOS のように、画面が上へずれて下の余白が 0 のままでも、入力行が見える範囲に収まる。', async ({
    page,
  }) => {
    await openTerminal(page);
    for (let i = 0; i < 12; i += 1) {
      await run(page, `echo e2e-ios-${i}`);
    }

    // 見える範囲の高さ 500、上端が 344 (= 844 - 500): 下の余白は 0。
    await setVisualViewport(page, 500, {
      offsetTop: 344,
      eventType: 'scroll',
    });

    await expect
      .poll(() => dialogEdges(page))
      .toEqual({ top: 344, bottom: 844 });
    await expectInputRowVisible(page, 344, 844);
  });

  /** ログのスクロール領域 (`role="log"` の親。入力行も含む)。 */
  function logScroller(page: Page): Locator {
    return terminal(page).locator('[role="log"]').locator('xpath=..');
  }

  /** 最下部への追従 (滑らかなスクロール) が終わり、最下部に着くまで待つ。 */
  async function waitForLogAtBottom(page: Page): Promise<void> {
    await expect
      .poll(() =>
        logScroller(page).evaluate(
          (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
        ),
      )
      .toBeLessThanOrEqual(2);
  }

  /** ログの領域のスクロール位置を、先頭へ戻す。 */
  async function scrollLogToTop(page: Page): Promise<void> {
    // 領域は scroll-smooth のため、即時に動かさないと、値の測定が移動の途中になる。
    await logScroller(page).evaluate((el) => {
      el.scrollTo({ top: 0, behavior: 'instant' });
    });
    // 小数の丸めで 1px 残ることがあるため、先頭付近であることを見る。
    await expect.poll(() => logScrollTop(page)).toBeLessThanOrEqual(2);
  }

  async function logScrollTop(page: Page): Promise<number> {
    return logScroller(page).evaluate((el) => el.scrollTop);
  }

  test('覆う高さが 1px 増えただけ (丸めの揺れ) では、読んでいる位置を最下部へ戻さない。', async ({
    page,
  }) => {
    await openTerminal(page);
    for (let i = 0; i < 12; i += 1) {
      await run(page, `echo e2e-jitter-${i}`);
    }
    await setVisualViewport(page, 508);
    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 508 });
    await expectInputRowVisible(page, 0, 508);
    await waitForLogAtBottom(page);
    await scrollLogToTop(page);

    await setVisualViewport(page, 507);
    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 507 });

    // 追従があれば、ここで位置が動く。
    await page.waitForTimeout(300);
    expect(await logScrollTop(page)).toBeLessThanOrEqual(2);
  });

  test('覆う高さが数 px (しきい値を超える量) 増えたときは、最下部へ追従する。', async ({
    page,
  }) => {
    await openTerminal(page);
    for (let i = 0; i < 12; i += 1) {
      await run(page, `echo e2e-follow-${i}`);
    }
    await setVisualViewport(page, 508);
    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 508 });
    await expectInputRowVisible(page, 0, 508);
    await waitForLogAtBottom(page);
    await scrollLogToTop(page);

    await setVisualViewport(page, 504);

    await expectInputRowVisible(page, 0, 504);
  });

  test('覆う高さが減るとき (キーボードを閉じる) は、読んでいる位置を動かさない。', async ({
    page,
  }) => {
    await openTerminal(page);
    for (let i = 0; i < 12; i += 1) {
      await run(page, `echo e2e-close-${i}`);
    }
    await setVisualViewport(page, 508);
    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 508 });
    await expectInputRowVisible(page, 0, 508);
    await waitForLogAtBottom(page);
    await scrollLogToTop(page);

    await setVisualViewport(page, 700);
    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 700 });

    await page.waitForTimeout(300);
    expect(await logScrollTop(page)).toBeLessThanOrEqual(2);
  });

  test('キーボードが閉じて見える範囲が戻ると、ダイアログも元の大きさに戻る。', async ({
    page,
  }) => {
    await openTerminal(page);

    await setVisualViewport(page, 508);
    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 508 });
    await setVisualViewport(page, 844);

    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 844 });
  });

  test('画面が上へずれたとき (iOS) は、scroll のイベントでも、見える範囲の位置にダイアログを合わせる。', async ({
    page,
  }) => {
    await openTerminal(page);

    await setVisualViewport(page, 500, { offsetTop: 100, eventType: 'scroll' });

    await expect
      .poll(() => dialogEdges(page))
      .toEqual({ top: 100, bottom: 600 });
  });

  test('キーボードが出た状態でターミナルを開いても、最初から見える範囲に収まる。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await setVisualViewport(page, 508);

    await terminalTrigger(page).click();

    await expect.poll(() => dialogEdges(page)).toEqual({ top: 0, bottom: 508 });
  });

  test('ピンチで拡大しているときは、キーボードと区別できないため、ダイアログを縮めない。', async ({
    page,
  }) => {
    await openTerminal(page);

    await setVisualViewport(page, 422, { scale: 2 });

    // 反映の時間を置いても、変わらない。
    await page.waitForTimeout(200);
    expect(await dialogEdges(page)).toEqual({ top: 0, bottom: 844 });
  });

  test('見える範囲の変化の購読は、ターミナルを開いている間だけ行う。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    const listeners = () =>
      page.evaluate(() =>
        (
          window as unknown as FakeVisualViewportApi
        ).__visualViewportListeners(),
      );
    await expect.poll(listeners).toEqual([]);

    await terminalTrigger(page).click();
    await waitForOpenAnimation(page);
    await expect.poll(listeners).toEqual(['resize', 'scroll']);

    await page.keyboard.press('Escape');
    await expect(terminal(page)).toBeHidden();
    await expect.poll(listeners).toEqual([]);
  });
});

test.describe('タッチ端末でのターミナルのフォーカス', () => {
  test.describe('タッチ端末', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('開いても入力欄にはフォーカスせず、ダイアログへ移す (画面キーボードを出さない)。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expect(terminal(page)).toBeFocused();

      // 開いた直後のフォーカスの移動 (50ms 後) が終わるのを待っても、入力欄へは移らない。
      await page.waitForTimeout(300);
      await expect(terminalInput(page)).not.toBeFocused();
      await expect(terminal(page)).toBeFocused();
    });

    test('入力欄をタップすれば、入力欄にフォーカスが移る。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expect(terminal(page)).toBeFocused();

      await terminalInput(page).tap();

      await expect(terminalInput(page)).toBeFocused();
    });

    test('Quick のチップでコマンドを実行しても、終わったときに入力欄へフォーカスを移さない。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expect(terminal(page)).toBeFocused();

      await terminal(page)
        .getByRole('button', { name: 'whoami', exact: true })
        .tap();
      await expectOutputAfterLastCommand(page);
      await expect(terminalInput(page)).not.toHaveAttribute('readonly');

      await page.waitForTimeout(300);
      await expect(terminalInput(page)).not.toBeFocused();
    });

    test('出力の中のボタンをタップしても、入力欄へフォーカスを移さない。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expect(terminal(page)).toBeFocused();
      await terminalInput(page).tap();
      await terminalInput(page).fill('projects');
      await terminalInput(page).press('Enter');
      await expectOutputAfterLastCommand(page);
      await expect(terminalInput(page)).not.toHaveAttribute('readonly');
      // 入力欄から外し、画面キーボードが出ていない状態にする。
      await terminal(page).focus();
      await expect(terminalInput(page)).not.toBeFocused();

      await terminalLog(page).getByRole('button').first().tap();
      await expectOutputAfterLastCommand(page);
      await expect(terminalInput(page)).not.toHaveAttribute('readonly');

      await page.waitForTimeout(300);
      await expect(terminalInput(page)).not.toBeFocused();
    });

    test('出力の余白をタップすれば、入力欄にフォーカスが移る (従来の操作)。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expect(terminal(page)).toBeFocused();

      await terminalLog(page)
        .locator('xpath=..')
        .tap({
          position: { x: 5, y: 5 },
        });

      await expect(terminalInput(page)).toBeFocused();
    });

    test('Esc で閉じられ、開く前の要素へフォーカスが戻る。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expect(terminal(page)).toBeFocused();

      await page.keyboard.press('Escape');

      await expect(terminal(page)).toBeHidden();
      await expect(terminalTrigger(page)).toBeFocused();
    });
  });

  test.describe('幅 1024px のタッチ端末', () => {
    test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

    test('幅によらず、開いても入力欄にはフォーカスしない。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expect(terminal(page)).toBeFocused();

      await page.waitForTimeout(300);
      await expect(terminalInput(page)).not.toBeFocused();
    });

    test('記事などのボタンからコマンド付きで開いても、入力欄にはフォーカスせず、コマンドは実行する。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await page.evaluate(() =>
        window.dispatchEvent(
          new CustomEvent('open-terminal', { detail: { command: 'whoami' } }),
        ),
      );
      await expect(terminal(page)).toBeVisible();
      await expectOutputAfterLastCommand(page);
      await expect(terminalInput(page)).not.toHaveAttribute('readonly');

      await page.waitForTimeout(300);
      await expect(terminalInput(page)).not.toBeFocused();
    });

    test('ショートカットキーで開いたときは、物理キーボードを使っているため、入力欄にフォーカスする。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await page.locator('body').click({ position: { x: 5, y: 300 } });

      await page.keyboard.press('`');

      await expect(terminalInput(page)).toBeFocused();
    });
  });

  test.describe('マウスとキーボードの環境', () => {
    test.use({ viewport: { width: 1024, height: 768 } });

    test('出力の中のボタンをクリックしたあとは、これまでどおり入力欄にフォーカスする。', async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await run(page, 'projects');

      await terminalLog(page).getByRole('button').first().click();
      await expectOutputAfterLastCommand(page);

      await expect(terminalInput(page)).toBeFocused();
    });

    test('開くと、これまでどおり入力欄にフォーカスする。', async ({ page }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();

      await expect(terminalInput(page)).toBeFocused();
    });
  });
});
