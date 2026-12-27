/**
 * sokuto のライブ推論で、判定の完了後に画面を結果へ移す動きの E2E テスト。
 */
import type { Page } from '@playwright/test';
import { precomputed } from '../src/data/sokuto/precomputedData';
import { samples } from '../src/data/sokuto/samples';
import { STICKY_HEADER_HEIGHT } from '../src/lib/stickyHeader';
import { expect, gotoHydrated, test } from './fixtures';
import {
  SOKUTO_PATH,
  results,
  startsWith,
  pick,
  routeLiveReady,
  PHONE_VIEWPORT,
} from './sokutoSteps';

test.describe('sokuto のライブ推論の判定の完了後の画面の移動', () => {
  const sample = samples[0]!;
  const entry = precomputed.results.find(
    (item) =>
      item.sampleId === sample.id &&
      item.request.tier === 'tier1' &&
      item.gatingMode === 'default',
  )!;

  /**
   * 判定の応答を差し替え、ライブ推論を開く。
   *
   * @param page 対象のページ。
   * @param failure 判定を失敗させる場合の、応答の状態と code。省略すると成功する。
   */
  async function openLive(
    page: Page,
    failure?: { status: number; code: string },
  ): Promise<void> {
    await routeLiveReady(page);
    await page.route('**/api/sokuto/judge', (route) =>
      route.fulfill(
        failure === undefined
          ? {
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(entry.response),
            }
          : {
              status: failure.status,
              contentType: 'application/json',
              body: JSON.stringify({
                error: { code: failure.code, message: '失敗。' },
              }),
            },
      ),
    );
    await gotoHydrated(page, SOKUTO_PATH);
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    // フォントの読み込みによる、行の折り返しの変化 (位置のずれ) を待つ。
    await page.evaluate(() => document.fonts.ready);
  }

  /** 結果の見出しの上端の、画面の上端からの位置。 */
  async function headingTop(page: Page): Promise<number> {
    return results(page)
      .getByRole('heading', { name: '判定結果' })
      .evaluate((element) => element.getBoundingClientRect().top);
  }

  /**
   * 走っている CSS の遷移が、すべて終わるまで待つ。
   *
   * 動きを減らす設定の CSS は、全要素の遷移の時間を 0.01ms にする。
   * 遷移の対象の既定は全プロパティのため、行の追加で変わる余白も、後のフレームで反映される。
   * 待たずに位置を測ると、直後に数 px 動く。
   * 動いている間のクリックは、Playwright が画面を移してやり直すことがあり、見出しの位置が大きく変わる。
   */
  async function waitForTransitions(page: Page): Promise<void> {
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every((animation) => !(animation instanceof CSSTransition)),
    );
  }

  /**
   * 結果の見出しの上端が、画面の上端から `top` の位置に来るよう、画面を移す。
   * スクロール量は整数に丸まりうるため、1px までのずれは許す。
   *
   * @param page 対象のページ。
   * @param top 見出しの上端の位置 (px)。
   */
  async function placeResultsHeading(page: Page, top: number): Promise<void> {
    await waitForTransitions(page);
    const current = await headingTop(page);
    await page.evaluate((delta) => window.scrollBy(0, delta), current - top);
    expect(Math.abs((await headingTop(page)) - top)).toBeLessThanOrEqual(1);
  }

  /** 描画の後の処理が終わるまで待つ (2 フレーム)。 */
  async function settle(page: Page): Promise<void> {
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
  }

  test.describe('スマートフォンの幅', () => {
    test.use({ viewport: PHONE_VIEWPORT });

    // 結果の見出しが、この位置より下 (画面の高さから 120px を引いた位置より下) にあれば、移す。
    const REVEAL_LIMIT = PHONE_VIEWPORT.height - 120;

    test('判定が完了したとき、結果の見出しが画面の外にあれば、画面の中に入る。', async ({
      page,
    }) => {
      // 動きを止める設定では、即座に移る。移動の途中の位置を測らずに済む。
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openLive(page);
      // 結果の見出しが、画面の下端の外にある。
      await placeResultsHeading(page, PHONE_VIEWPORT.height + 40);
      await page.getByRole('button', { name: '判定する' }).click();
      await expect(results(page).getByRole('article').first()).toBeAttached();
      await expect
        .poll(async () => {
          const top = await headingTop(page);
          return top >= STICKY_HEADER_HEIGHT && top <= REVEAL_LIMIT;
        })
        .toBe(true);
    });

    test('判定が失敗したとき、エラーの表示が画面の外にあれば、画面の中の読める位置に入る。', async ({
      page,
      browserIssues,
    }) => {
      browserIssues.ignore(/\/api\/sokuto\/judge/u);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      // 3 行になる、最も長いエラー文。
      await openLive(page, { status: 429, code: 'session_limit' });
      await placeResultsHeading(page, PHONE_VIEWPORT.height + 40);
      await page.getByRole('button', { name: '判定する' }).click();
      const alert = results(page).getByRole('alert');
      await expect(alert).toBeVisible();
      await expect(alert).toBeInViewport({ ratio: 1 });
      // 固定ヘッダー (65px) に隠れない。
      expect(
        await alert.evaluate((element) => element.getBoundingClientRect().top),
      ).toBeGreaterThanOrEqual(STICKY_HEADER_HEIGHT);
    });

    test('結果の見出しが画面の中の読める位置にあるときは、画面を移さない。', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openLive(page);
      await placeResultsHeading(page, 300);
      await page.getByRole('button', { name: '判定する' }).click();
      await expect(results(page).getByRole('article').first()).toBeAttached();
      await settle(page);
      // 見出しが、画面の中の同じ位置に残る。数 px のずれは許す。移したのであれば、見出しは画面の上端近くへ動く。
      expect(Math.abs((await headingTop(page)) - 300)).toBeLessThan(16);
    });

    test('2 回目の判定でも、結果の見出しが画面の外にあれば移す。', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openLive(page);
      await page.getByRole('button', { name: '判定する' }).click();
      await expect(results(page).getByRole('article').first()).toBeAttached();
      await settle(page);
      await placeResultsHeading(page, PHONE_VIEWPORT.height + 40);
      await page.getByRole('button', { name: '判定する' }).click();
      await expect
        .poll(async () => {
          const top = await headingTop(page);
          return top >= STICKY_HEADER_HEIGHT && top <= REVEAL_LIMIT;
        })
        .toBe(true);
    });
  });
});
