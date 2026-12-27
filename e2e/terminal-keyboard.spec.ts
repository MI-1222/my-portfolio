/**
 * 画面キーボードに関わる、ターミナルの E2E テスト。
 *
 * 画面キーボードが出たときのダイアログの収まりと、タッチ端末でのフォーカスの移り方を検査する。
 * 対照として、マウスとキーボードの端末でのフォーカスの移り方も検査する。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, gotoHydrated, test } from './fixtures';
import {
  terminal,
  terminalInput,
  terminalLog,
  terminalTrigger,
  expectOutputAfterLastCommand,
  run,
  layoutSize,
} from './terminalSteps';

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

test.describe('物理キーの案内', () => {
  /** ターミナルを開き、`help` の一覧を出す。 */
  async function openHelp(page: Page): Promise<void> {
    await gotoHydrated(page, '/');
    await terminalTrigger(page).click();
    await page
      .getByRole('dialog', { name: 'Interactive Terminal' })
      .getByRole('button', { name: 'help', exact: true })
      .click();
    await expect(terminalLog(page)).toContainText('利用可能なコマンド一覧');
  }

  test.describe('マウスとキーボードの環境', () => {
    test.use({ viewport: { width: 1024, height: 768 } });

    test('ヘッダーと help の一覧で、キーを案内する。', async ({ page }) => {
      await openHelp(page);

      await expect(terminal(page).getByText('Esc to exit')).toBeVisible();
      for (const hint of ['(Ctrl+L)', '(Esc)']) {
        await expect(terminalLog(page)).toContainText(hint, {
          useInnerText: true,
        });
      }
    });
  });

  test.describe('幅 1024px のタッチ端末', () => {
    test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

    test('ヘッダーと help の一覧で、物理キーを案内しない。', async ({
      page,
    }) => {
      await openHelp(page);

      await expect(terminal(page).getByText('Esc to exit')).toBeHidden();
      for (const hint of ['(Ctrl+L)', '(Esc)']) {
        await expect(terminalLog(page)).not.toContainText(hint, {
          useInnerText: true,
        });
      }
      await expect(terminalLog(page)).toContainText('画面ログの消去');
    });
  });
});
