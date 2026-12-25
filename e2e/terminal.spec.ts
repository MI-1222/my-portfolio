/**
 * ターミナルの操作の E2E テスト。
 *
 * コマンドの出力は `node:test` の単体テストが検査する。
 * ここでは、部品の配線 (開閉、フォーカスの移動と復帰、IME の変換中の Enter、処理の後のフォーカスの復帰、
 * 記事のボタンからの実行、補完と履歴) と、幅の狭い画面とタッチ端末での見え方を実ブラウザで検査する。
 */
import type { Locator, Page } from '@playwright/test';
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
  terminalLog,
  terminalTrigger,
  expectOutputLine,
  expectOutputAfterLastCommand,
  waitForTerminalIdle,
  run,
  layoutSize,
} from './terminalSteps';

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
