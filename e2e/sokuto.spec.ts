/**
 * sokuto の Playground の E2E テスト。
 *
 * 事前計算の結果を引く画面を、Worker が付ける CSP と COOP / COEP のもとで実際に操作する。
 * 期待する値は、結果の JSON と例文のデータから求める。結果を作り直しても、テストの値を手で直さずに済む。
 * CSP の違反とコンソールのエラーが無いことは、fixture がテストごとに確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import { precomputed } from '../src/data/sokuto/precomputedData';
import { SAMPLE_KINDS, samples } from '../src/data/sokuto/samples';
import { playgroundPath } from '../src/data/playgrounds';
import { availableGatingModes } from '../src/lib/sokuto/request';
import type { GatingMode, SokutoSample, Tier } from '../src/lib/sokuto/types';
import {
  probabilityRows,
  ROUTE_INFO,
  summarizeAnswer,
  TIER_LABELS,
} from '../src/lib/sokuto/view';
import { expect, gotoHydrated, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';

/** sokuto の Playground のパス。 */
const SOKUTO_PATH = playgroundPath('sokuto');

/** ゲーティングの設定の、画面での名前。 */
const MODE_LABELS: Readonly<Record<GatingMode, string>> = {
  default: '既定値',
  tuned: '調整後',
};

/** 結果の領域。 */
function results(page: Page): Locator {
  return page.getByRole('region', { name: '判定結果' });
}

/**
 * 先頭が一致する名前の正規表現を作る。名前の中の記号は、文字として一致させる。
 *
 * @param text 名前の先頭の文字列。
 * @returns 正規表現。
 */
function startsWith(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u');
}

/**
 * ラジオボタンを、囲むラベルの押下で選ぶ。
 * 入力は見えない要素 (`sr-only`) で、見えるカードが重なるため、入力そのものは押せない。
 * 利用者が押すのは、見えるカードの側である。
 *
 * @param page 対象のページ。
 * @param name ラジオボタンの名前。
 */
async function pick(page: Page, name: string | RegExp): Promise<void> {
  const radio = page.getByRole('radio', {
    name,
    exact: typeof name === 'string',
  });
  await page.locator('label').filter({ has: radio }).click();
  await expect(radio).toBeChecked();
}

/**
 * 例文、階層、設定を選ぶ。選択肢はラジオボタンで、見える文字が名前になる。
 *
 * @param page 対象のページ。
 * @param sample 例文。
 * @param tier 階層。
 * @param mode ゲーティングの設定。
 */
async function choose(
  page: Page,
  sample: SokutoSample,
  tier: Tier,
  mode: GatingMode,
): Promise<void> {
  await pick(page, sample.title);
  await pick(page, startsWith(TIER_LABELS[tier]));
  await pick(page, startsWith(MODE_LABELS[mode]));
}

test.describe('sokuto の Playground', () => {
  test.beforeEach(async ({ page }) => {
    await gotoHydrated(page, SOKUTO_PATH);
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
  });

  test('COOP / COEP で分離された文書として開く。', async ({ page }) => {
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  });

  test('例文は、分類ごとに並び、すべて選べる。', async ({ page }) => {
    for (const { label } of SAMPLE_KINDS) {
      await expect(
        page.getByRole('group', { name: startsWith(label) }),
      ).toBeVisible();
    }
    for (const sample of samples) {
      await expect(
        page.getByRole('radio', { name: sample.title, exact: true }),
      ).toBeEnabled();
    }
    await expect(
      page.getByRole('radio', { name: samples[0]!.title }),
    ).toBeChecked();
  });

  test('例文、階層、設定のすべての組で、保存した結果の要点が表示される。', async ({
    page,
  }) => {
    for (const sample of samples) {
      for (const tier of ['tier1', 'tier2'] as const) {
        for (const mode of availableGatingModes(tier)) {
          await choose(page, sample, tier, mode);
          const entry = precomputed.results.find(
            (item) =>
              item.sampleId === sample.id &&
              item.request.tier === tier &&
              item.gatingMode === mode,
          );
          expect(entry, `${sample.id} / ${tier} / ${mode}`).toBeDefined();
          for (const [id, question] of Object.entries(sample.questions)) {
            const answer = entry!.response.answers[id]!;
            const article = results(page).getByRole('article', {
              name: new RegExp(`^${id}`, 'u'),
            });
            const label = `${sample.id} / ${tier} / ${mode} / ${id}`;
            await expect(
              article.getByText(summarizeAnswer(question, answer), {
                exact: true,
              }),
              label,
            ).toBeVisible();

            // 確率の棒グラフ (先頭の行は確率が最大) と、ゲーティングの経路、OOD、エネルギー。
            const top = probabilityRows(question, answer)[0];
            if (top !== undefined) {
              const style = await article
                .locator('li')
                .first()
                .locator('[style*="width"]')
                .getAttribute('style');
              // ブラウザが幅の小数を丸めるため、許容誤差を持たせて比べる。
              expect(
                Number.parseFloat(
                  /width:\s*([\d.]+)%/u.exec(style ?? '')?.[1] ?? '',
                ),
                `${label} の棒`,
              ).toBeCloseTo(top.probability * 100, 2);
            }
            const gating = answer.gating;
            expect(gating, label).toBeDefined();
            await expect(
              article.locator('li[aria-current="step"]'),
              `${label} の経路`,
            ).toContainText(ROUTE_INFO[gating!.route].label);
            if (answer.type === 'choice') {
              await expect(
                article.locator('p', { hasText: 'OOD:' }),
                `${label} の OOD`,
              ).toContainText(gating!.is_ood ? '該当 (' : '該当せず');
              await expect(
                article.getByText(gating!.energy!.toFixed(3), { exact: true }),
                `${label} のエネルギー`,
              ).toBeVisible();
            }
          }
        }
      }
    }
  });

  test('例文を選ぶと、State と質問が入れ替わる。', async ({ page }) => {
    const second = samples[1]!;
    await pick(page, second.title);
    await expect(
      page.getByRole('heading', { name: `入力: ${second.title}` }),
    ).toBeVisible();
    await expect(page.getByText(second.state, { exact: true })).toBeVisible();
    await expect(
      page.getByText(samples[0]!.state, { exact: true }),
    ).toHaveCount(0);
  });

  test('Tier 2 には「調整後」の設定が無く、選べない。', async ({ page }) => {
    await pick(page, /^調整後/u);

    await pick(page, startsWith('Tier 2'));
    await expect(page.getByRole('radio', { name: /^調整後/u })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^既定値/u })).toBeChecked();
    await expect(page.getByText('Tier 2 には用意していない')).toBeVisible();

    await pick(page, startsWith('Tier 1'));
    await expect(page.getByRole('radio', { name: /^調整後/u })).toBeEnabled();
  });

  test('結果に、確率の棒グラフとゲーティングの経路、実行環境の注記が出る。', async ({
    page,
  }) => {
    const panel = results(page);
    await expect(panel.getByText('ゲーティングの経路').first()).toBeVisible();
    await expect(panel.getByText('サーバー内の時間')).toBeVisible();
    await expect(panel.getByText(/^HTTP \d/u)).toBeVisible();

    const notes = page.getByRole('region', { name: '結果の読み方' });
    await expect(
      notes.getByText('Apple M4 Pro', { exact: false }),
    ).toBeVisible();
    await expect(
      notes.getByText(precomputed.meta.referenceTime, { exact: false }),
    ).toBeVisible();
    await expect(notes.getByText(/130M-FP32、310M-FP32/u)).toBeVisible();
    await expect(
      notes.getByRole('link', { name: '精度と確率較正の文書' }),
    ).toHaveAttribute(
      'href',
      'https://github.com/MI-1222/sokuto/blob/main/docs/benchmarks/accuracy-calibration.md',
    );
  });

  test('スマートフォンの幅で、すべての例文を両方の階層で開いても、横にはみ出さない。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    for (const sample of samples) {
      for (const tier of ['tier1', 'tier2'] as const) {
        await choose(page, sample, tier, 'default');
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `${sample.id} / ${tier}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('調整後を選んだまま Tier 2 を経由しても、Tier 1 に戻すと調整後に戻る。', async ({
    page,
  }) => {
    await pick(page, startsWith('調整後'));
    await pick(page, startsWith('Tier 2'));
    await expect(page.getByRole('radio', { name: /^既定値/u })).toBeChecked();
    await pick(page, startsWith('Tier 1'));
    await expect(page.getByRole('radio', { name: /^調整後/u })).toBeChecked();
  });

  test('キーボードの矢印で、同じ群の選択が移る。', async ({ page }) => {
    const first = page.getByRole('radio', {
      name: samples[0]!.title,
      exact: true,
    });
    await first.focus();
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('radio', { name: samples[1]!.title, exact: true }),
    ).toBeChecked();
  });
});
