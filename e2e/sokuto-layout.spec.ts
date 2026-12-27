/**
 * sokuto の Playground の、画面の幅ごとの並びの E2E テスト。
 *
 * 事前計算、ライブ推論、WASM の各モードの縦積みと、2 列への切り替わりを検査する。
 * 結果の取得の方法の選択肢の並びと説明も、ここで確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import { samples } from '../src/data/sokuto/samples';
import { TIER_LABELS } from '../src/lib/sokuto/view';
import { expect, gotoHydrated, test } from './fixtures';
import { MIN_TARGET_SIZE } from './targetSizes';
import {
  SOKUTO_PATH,
  MODE_LABELS,
  startsWith,
  pick,
  PHONE_VIEWPORT,
} from './sokutoSteps';

/**
 * 要素の上端の、文書の上端からの位置を返す。
 *
 * @param target 測る要素。
 * @returns 位置 (px)。
 */
async function documentTop(target: Locator): Promise<number> {
  return target.evaluate(
    (element) => element.getBoundingClientRect().top + window.scrollY,
  );
}

/**
 * 上下に並ぶ 2 つの枠の間隔を返す。
 *
 * 状態の枠は、配布物などの確認が終わると高さが変わる。
 * 2 つの位置を別々に測ると、その間の変化が差に混ざるため、1 回の評価でまとめて読む。
 * 評価は要素を待たないため、両方の見出しが描画された後に呼ぶ。
 *
 * @param page 対象のページ。
 * @param upperHeading 上の枠の見出しのセレクタ。
 * @param lowerHeading 下の枠の見出しのセレクタ。
 * @returns 上の枠の下端から、下の枠の上端までの距離 (px)。
 */
async function gapBetweenSections(
  page: Page,
  upperHeading: string,
  lowerHeading: string,
): Promise<number> {
  return page.evaluate(
    ([upper, lower]) => {
      const sectionRect = (selector: string): DOMRect =>
        document
          .querySelector(selector)!
          .closest('section')!
          .getBoundingClientRect();
      return sectionRect(lower).top - sectionRect(upper).bottom;
    },
    [upperHeading, lowerHeading] as const,
  );
}

test.describe('sokuto の Playground の事前計算モードの縦積み', () => {
  test.describe('スマートフォンの幅', () => {
    test.use({ viewport: PHONE_VIEWPORT });

    test.beforeEach(async ({ page }) => {
      await gotoHydrated(page, SOKUTO_PATH);
      await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
    });

    test('例文、判定の条件、判定結果、入力の順に並ぶ。', async ({ page }) => {
      const tops = [
        await documentTop(page.locator('#sokuto-samples-heading')),
        await documentTop(page.locator('#sokuto-conditions-heading')),
        await documentTop(page.locator('#sokuto-results-heading')),
        await documentTop(page.locator('#sokuto-input-heading')),
      ];
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
      expect(new Set(tops).size).toBe(4);
    });

    test('判定の条件は畳まれていて、現在の条件が見え、開くと選べる。', async ({
      page,
    }) => {
      const toggle = page.getByRole('button', { name: '条件を変える' });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('conditions-summary')).toHaveText(
        `現在: ${TIER_LABELS.tier1} / ${MODE_LABELS.default}`,
      );
      await expect(
        page.getByRole('radio', { name: startsWith('調整後') }),
      ).toBeHidden();

      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await pick(page, startsWith('調整後'));
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('conditions-summary')).toHaveText(
        `現在: ${TIER_LABELS.tier1} / ${MODE_LABELS.tuned}`,
      );

      // Tier 2 には「調整後」が無いため、いまの設定は「既定値」として示す。
      await toggle.click();
      await pick(page, startsWith(TIER_LABELS.tier2));
      await expect(page.getByTestId('conditions-summary')).toHaveText(
        `現在: ${TIER_LABELS.tier2} / ${MODE_LABELS.default}`,
      );
    });

    test('どの例文からも、最初の質問の結果まで、画面の高さの 1.4 倍以内である。', async ({
      page,
    }) => {
      for (const sample of samples) {
        const label = page.locator('label').filter({
          has: page.getByRole('radio', { name: sample.title, exact: true }),
        });
        await label.click();
        // 結果の位置は、選んだ例文の結果の長さで変わるため、選ぶたびに測る。
        const answerTop = await documentTop(
          page
            .getByRole('region', { name: '判定結果' })
            .getByRole('article')
            .first(),
        );
        const distance = answerTop - (await documentTop(label));
        expect(distance, `${sample.title} から結果まで`).toBeLessThanOrEqual(
          PHONE_VIEWPORT.height * 1.4,
        );
      }
    });
  });

  test('判定の条件の開閉ボタンは、幅 1023px まで出て、1024px で消える。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1023, height: 800 });
    await gotoHydrated(page, SOKUTO_PATH);
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
    const toggle = page.getByRole('button', { name: '条件を変える' });
    await expect(toggle).toBeVisible();
    // タップ対象は、幅 640px 未満で 44px 以上にする。
    await page.setViewportSize({ width: 639, height: 800 });
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(
      MIN_TARGET_SIZE,
    );
    await page.setViewportSize({ width: 1024, height: 800 });
    await expect(toggle).toBeHidden();
    await expect(
      page.getByRole('radio', { name: startsWith('調整後') }),
    ).toBeVisible();
  });

  test.describe('広い画面', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('左に例文と入力、右に判定の条件と結果が並び、条件は畳まれない。', async ({
      page,
    }) => {
      await gotoHydrated(page, SOKUTO_PATH);
      await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
      await expect(
        page.getByRole('button', { name: '条件を変える' }),
      ).toBeHidden();
      await expect(
        page.getByRole('radio', { name: startsWith('調整後') }),
      ).toBeVisible();
      await pick(page, startsWith('調整後'));
      const picker = page.locator('#sokuto-samples-heading');
      const detail = page.locator('#sokuto-input-heading');
      const conditions = page.locator('#sokuto-conditions-heading');
      const resultsHeading = page.locator('#sokuto-results-heading');
      const left = (await picker.boundingBox())!.x;
      const right = (await conditions.boundingBox())!.x;
      expect(right).toBeGreaterThan(left + 200);
      expect((await detail.boundingBox())!.x).toBeCloseTo(left, 0);
      expect((await resultsHeading.boundingBox())!.x).toBeCloseTo(right, 0);
      expect(await documentTop(detail)).toBeGreaterThan(
        await documentTop(picker),
      );
      expect(await documentTop(resultsHeading)).toBeGreaterThan(
        await documentTop(conditions),
      );
    });
  });
});

test.describe('sokuto の Playground のライブ推論と WASM の縦積み', () => {
  /** モードごとの、状態、判定の条件、結果の見出しの ID。入力の見出しは共通である。 */
  const MODES = [
    {
      name: 'ライブ推論',
      radio: 'ライブ推論',
      status: '#sokuto-live-status-heading',
      conditions: '#sokuto-live-conditions-heading',
      results: '#sokuto-live-results-heading',
    },
    {
      name: 'WASM',
      radio: 'WASM',
      status: '#sokuto-wasm-status-heading',
      conditions: '#sokuto-wasm-conditions-heading',
      results: '#sokuto-wasm-results-heading',
    },
  ] as const;

  for (const mode of MODES) {
    test.describe(`${mode.name}`, () => {
      test.describe('スマートフォンの幅', () => {
        test.use({ viewport: PHONE_VIEWPORT });

        test('状態、判定の条件、入力、判定する、結果の順に並ぶ。', async ({
          page,
          browserIssues,
        }) => {
          browserIssues.ignore(/\/api\/sokuto\/status/u);
          await gotoHydrated(page, SOKUTO_PATH);
          await pick(page, startsWith(mode.radio));
          const tops = [
            await documentTop(page.locator(mode.status)),
            await documentTop(page.locator(mode.conditions)),
            await documentTop(page.locator('#sokuto-live-input-heading')),
            await documentTop(page.getByRole('button', { name: /^判定/u })),
            await documentTop(page.locator(mode.results)),
          ];
          expect(tops).toEqual([...tops].sort((a, b) => a - b));
          expect(new Set(tops).size).toBe(5);
        });
      });

      test('2 列になるのは、幅 1024px 以上である。', async ({
        page,
        browserIssues,
      }) => {
        browserIssues.ignore(/\/api\/sokuto\/status/u);
        await page.setViewportSize({ width: 1023, height: 800 });
        await gotoHydrated(page, SOKUTO_PATH);
        await pick(page, startsWith(mode.radio));
        const xOf = async (selector: string): Promise<number> =>
          (await page.locator(selector).boundingBox())!.x;
        expect(await xOf(mode.conditions)).toBeCloseTo(
          await xOf(mode.status),
          0,
        );
        await page.setViewportSize({ width: 1024, height: 800 });
        expect(await xOf(mode.conditions)).toBeGreaterThan(
          (await xOf(mode.status)) + 200,
        );
      });

      test.describe('広い画面', () => {
        test.use({ viewport: { width: 1280, height: 800 } });

        test('左に状態と入力、右に判定の条件と結果が並ぶ。', async ({
          page,
          browserIssues,
        }) => {
          browserIssues.ignore(/\/api\/sokuto\/status/u);
          await gotoHydrated(page, SOKUTO_PATH);
          await pick(page, startsWith(mode.radio));
          const status = (await page.locator(mode.status).boundingBox())!;
          const input = (await page
            .locator('#sokuto-live-input-heading')
            .boundingBox())!;
          const conditions = (await page
            .locator(mode.conditions)
            .boundingBox())!;
          const results = (await page.locator(mode.results).boundingBox())!;
          expect(conditions.x).toBeGreaterThan(status.x + 200);
          expect(input.x).toBeCloseTo(status.x, 0);
          expect(results.x).toBeCloseTo(conditions.x, 0);

          // 各列の中は、枠の間隔 (24px) で続く。2 列を 1 つの格子に流すと、行の高さがそろい、余白が空く。
          const GAP = 24;
          expect(
            await gapBetweenSections(
              page,
              mode.status,
              '#sokuto-live-input-heading',
            ),
            '入力の枠は、状態の枠の 24px 下',
          ).toBeCloseTo(GAP, 0);
          expect(
            await gapBetweenSections(page, mode.conditions, mode.results),
            '結果の枠は、条件の枠の 24px 下',
          ).toBeCloseTo(GAP, 0);
        });
      });
    });
  }
});

test.describe('結果の取得の方法の並び', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('幅 1280px では、3 つの方式が 1 行に並ぶ。', async ({ page }) => {
    await gotoHydrated(page, SOKUTO_PATH);
    const cards = page
      .getByRole('group', { name: '結果の取得の方法' })
      .locator('label');
    await expect(cards).toHaveCount(3);
    // 方式を選ぶ前に、何が送信され、いつ取得が始まるかを読める。
    await expect(cards.nth(0)).toContainText('何も送信しない');
    await expect(cards.nth(1)).toContainText('文を送信する');
    await expect(cards.nth(2)).toContainText(
      '「準備する」を押すまで始まらない',
    );
    const tops = await cards.evaluateAll((labels) =>
      labels.map((label) => Math.round(label.getBoundingClientRect().top)),
    );
    expect(new Set(tops).size).toBe(1);
  });
});
