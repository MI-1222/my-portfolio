/**
 * 記事の Mermaid の図と、その拡大モーダルを、幅の狭い画面で確かめる E2E テスト。
 *
 * 図は、幅を問わず枠の幅に収まり、ページ全体は横にはみ出さない。
 * 拡大モーダルは、幅を問わず画面に収まる全体表示で開き、ボタンで原寸と往復できる。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { SOKUTO_DIAGRAM_COUNT, waitForMermaidRendered } from './mermaid';
import { MOBILE_VIEWPORT } from './pageCases';

/** 検査する記事のパス。 */
const ARTICLE_PATH = '/projects/sokuto/';

/**
 * 記事を開き、すべての図が描かれるまで待つ。
 *
 * @param page 対象のページ。
 */
async function gotoRenderedArticle(page: Page): Promise<void> {
  await page.goto(ARTICLE_PATH);
  await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);
}

/**
 * 図の枠の一覧を返す。
 *
 * @param page 対象のページ。
 * @returns 描画された図の枠 (`.mermaid-rendered`)。
 */
function renderedAreas(page: Page): Locator {
  return page.locator('article.prose .mermaid-rendered');
}

/** 図の枠の中の、余白を除いた幅と、図の表示の幅。 */
interface FitMetrics {
  /** 枠の内側の幅 (余白を除く)。 */
  readonly contentWidth: number;
  /** SVG の表示の幅。 */
  readonly renderedWidth: number;
  /** SVG の原寸の幅 (`viewBox` の幅)。 */
  readonly naturalWidth: number;
  /** 枠の内容全体の幅。 */
  readonly scrollWidth: number;
  /** 枠の見えている幅。 */
  readonly clientWidth: number;
}

/**
 * 図が枠の幅に収まっているかを測る。
 *
 * @param area 図の枠。
 * @returns 測定結果。
 */
async function measureFit(area: Locator): Promise<FitMetrics> {
  return area.evaluate((element) => {
    const svg = element.querySelector('svg');
    if (svg === null) {
      throw new Error('SVG が見つからない。');
    }
    const style = getComputedStyle(element);
    return {
      contentWidth:
        element.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight),
      renderedWidth: svg.getBoundingClientRect().width,
      naturalWidth: svg.viewBox.baseVal.width,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    };
  });
}

/**
 * ページ全体の横方向のはみ出しが無いことを確かめる。
 *
 * @param page 対象のページ。
 */
async function expectNoPageOverflow(page: Page): Promise<void> {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBe(innerWidth);
}

for (const width of [390, 640, 1280]) {
  test(`幅 ${width}px では、図が枠の幅に収まり、横にスクロールしない。`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await gotoRenderedArticle(page);
    const areas = renderedAreas(page);

    for (let index = 0; index < SOKUTO_DIAGRAM_COUNT; index += 1) {
      const metrics = await measureFit(areas.nth(index));
      expect(
        metrics.renderedWidth,
        `${index + 1} 番目の図`,
      ).toBeLessThanOrEqual(metrics.contentWidth + 1);
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
      // 枠より広い図は、枠の内側の幅まで縮み、それより小さくならない。
      if (metrics.naturalWidth > metrics.contentWidth) {
        expect(metrics.renderedWidth).toBeGreaterThanOrEqual(
          metrics.contentWidth - 2,
        );
      }
      // 横にスクロールしない枠は、キーボードの停止位置にならない。
      await expect(areas.nth(index)).not.toHaveAttribute('tabindex');
    }
    await expectNoPageOverflow(page);
  });
}

test('枠より狭い図は、枠の中央に寄る。', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoRenderedArticle(page);
  const area = renderedAreas(page).first();
  // 図を枠より狭くして、中央寄せを見る。
  await area.evaluate((element) => {
    const svg = element.querySelector('svg');
    if (svg !== null) {
      svg.style.maxWidth = '300px';
    }
  });

  const gaps = await area.evaluate((element) => {
    const svg = element.querySelector('svg');
    if (svg === null) {
      throw new Error('SVG が見つからない。');
    }
    const areaRect = element.getBoundingClientRect();
    const svgRect = svg.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      left: svgRect.left - areaRect.left - Number.parseFloat(style.paddingLeft),
      right:
        areaRect.right - svgRect.right - Number.parseFloat(style.paddingRight),
    };
  });
  expect(gaps.left).toBeGreaterThan(20);
  expect(Math.abs(gaps.left - gaps.right)).toBeLessThan(2);
});

test('fidelogic-vault の記事でも、図が枠の幅に収まり、ページ全体は横にはみ出さない。', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE_VIEWPORT);
  await page.goto('/projects/fidelogic-vault/');
  // fidelogic-vault の記事の図は 1 つ。
  await waitForMermaidRendered(page, 1);

  const areas = renderedAreas(page);
  const count = await areas.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const metrics = await measureFit(areas.nth(index));
    expect(metrics.renderedWidth).toBeLessThanOrEqual(metrics.contentWidth + 1);
  }
  await expectNoPageOverflow(page);
});

/** 拡大モーダルの表示状態の測定結果。 */
interface ModalMetrics {
  /** 切り替えボタンの文言。 */
  readonly buttonText: string;
  /** モーダル内の SVG の表示の幅。 */
  readonly svgWidth: number;
  /** SVG の原寸の幅 (`viewBox` の幅)。 */
  readonly naturalWidth: number;
  /** スクロール領域の見えている幅。 */
  readonly areaClientWidth: number;
  /** スクロール領域の内容全体の幅。 */
  readonly areaScrollWidth: number;
  /** 図の包みに付いているクラスの一覧。 */
  readonly wrapperClasses: readonly string[];
}

/**
 * 記事の最初の図の拡大モーダルを開き、図が表示されるまで待つ。
 *
 * @param page 対象のページ。
 */
async function openFirstModal(page: Page): Promise<void> {
  await gotoRenderedArticle(page);
  await page
    .locator('article.prose .mermaid-block')
    .first()
    .getByRole('button', { name: '拡大' })
    .click();
  await expect(page.locator('#mermaid-modal-svg-wrapper svg')).toBeVisible();
}

/**
 * 開いている拡大モーダルの表示状態を測る。
 *
 * @param page 対象のページ。
 * @returns モーダルの測定結果。
 */
async function measureModal(page: Page): Promise<ModalMetrics> {
  return page.evaluate(() => {
    const svg = document.querySelector<SVGSVGElement>(
      '#mermaid-modal-svg-wrapper svg',
    );
    const area = document.querySelector<HTMLElement>(
      '#mermaid-modal-scroll-area',
    );
    const button = document.querySelector<HTMLElement>(
      '#mermaid-modal-fit-btn',
    );
    const wrapper = document.querySelector<HTMLElement>(
      '#mermaid-modal-svg-wrapper',
    );
    if (svg === null || area === null || button === null || wrapper === null) {
      throw new Error('拡大モーダルの要素が見つからない。');
    }
    return {
      buttonText: button.textContent?.trim() ?? '',
      svgWidth: svg.getBoundingClientRect().width,
      naturalWidth: svg.viewBox.baseVal.width,
      areaClientWidth: area.clientWidth,
      areaScrollWidth: area.scrollWidth,
      wrapperClasses: [...wrapper.classList],
    };
  });
}

/** 全体表示と原寸表示の、どちらでも付くクラス。 */
const SHARED_CLASS = '[&>svg]:h-auto';
/** 全体表示のときだけ付くクラス。 */
const FIT_ONLY_CLASS = '[&>svg]:max-w-full';
/** 原寸表示のときだけ付くクラス。 */
const ACTUAL_ONLY_CLASS = '[&>svg]:max-w-none';

/**
 * 図の包みのクラスが、表示方法に合っていることを検査する。
 *
 * @param metrics モーダルの測定結果。
 * @param mode 期待する表示方法。
 */
function expectWrapperClasses(
  metrics: ModalMetrics,
  mode: 'actual' | 'fit',
): void {
  const [expected, unexpected] =
    mode === 'actual'
      ? [ACTUAL_ONLY_CLASS, FIT_ONLY_CLASS]
      : [FIT_ONLY_CLASS, ACTUAL_ONLY_CLASS];
  expect(metrics.wrapperClasses).toContain(expected);
  expect(metrics.wrapperClasses).not.toContain(unexpected);
  expect(metrics.wrapperClasses).toContain(SHARED_CLASS);
}

test.describe('Mermaid の拡大モーダルの既定の倍率', () => {
  for (const width of [390, 639, 640, 1280]) {
    test(`幅 ${width}px では、画面に収まる全体表示で開く。`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openFirstModal(page);

      const metrics = await measureModal(page);
      expect(metrics.buttonText).toBe('原寸表示');
      expectWrapperClasses(metrics, 'fit');
      expect(metrics.svgWidth).toBeLessThanOrEqual(metrics.areaClientWidth);
      expect(metrics.areaScrollWidth).toBeLessThanOrEqual(
        metrics.areaClientWidth + 1,
      );
    });
  }

  test('幅 390px で「原寸表示」を押すと原寸になり、もう一度押すと収まる。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await openFirstModal(page);
    const toggle = page.locator('#mermaid-modal-fit-btn');

    await toggle.click();
    const actual = await measureModal(page);
    expect(actual.buttonText).toBe('全体表示');
    expectWrapperClasses(actual, 'actual');
    expect(Math.abs(actual.svgWidth - actual.naturalWidth)).toBeLessThan(2);
    expect(actual.areaScrollWidth).toBeGreaterThan(actual.areaClientWidth);

    await toggle.click();
    const fitted = await measureModal(page);
    expect(fitted.buttonText).toBe('原寸表示');
    expectWrapperClasses(fitted, 'fit');
    expect(fitted.svgWidth).toBeLessThanOrEqual(fitted.areaClientWidth);
  });
});

test.describe('Mermaid の拡大モーダルのキーボード操作', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test('原寸表示では、図の領域に Tab で届き、矢印キーでスクロールできる。', async ({
    page,
  }) => {
    await openFirstModal(page);
    const area = page.locator('#mermaid-modal-scroll-area');
    // 全体表示は画面に収まるため、フォーカスの停止位置にしない。
    await expect(area).not.toHaveAttribute('tabindex');

    await page.locator('#mermaid-modal-fit-btn').click();
    await expect(area).toHaveAttribute('tabindex', '0');
    await expect(area).toHaveRole('region');
    await expect(area).toHaveAccessibleName('Mermaid の図');

    await page.locator('#mermaid-modal-close-btn').focus();
    await page.keyboard.press('Tab');
    await expect(area).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(() => area.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);

    await page.locator('#mermaid-modal-fit-btn').click();
    await expect(area).not.toHaveAttribute('tabindex');
  });
});

test('縦にだけはみ出す原寸表示でも、図の領域に Tab で届き、矢印キーでスクロールできる。', async ({
  page,
}) => {
  // 経歴のレーダーチャートは、低い画面の原寸表示で、縦にだけはみ出す。
  await page.setViewportSize({ width: 1280, height: 360 });
  await page.goto('/history');
  await page
    .locator('[data-mermaid-frame]')
    .first()
    .getByRole('button', { name: '拡大' })
    .click();
  await page.locator('#mermaid-modal-fit-btn').click();

  const area = page.locator('#mermaid-modal-scroll-area');
  await expect(area).toHaveAttribute('tabindex', '0');
  expect(
    await area.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.locator('#mermaid-modal-close-btn').focus();
  await page.keyboard.press('Tab');
  await expect(area).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect
    .poll(() => area.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
});

test('コードの表示の枠は、矢印キーでスクロールでき、図に戻すと停止位置でなくなる。', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE_VIEWPORT);
  await gotoRenderedArticle(page);
  const block = page.locator('article.prose .mermaid-block').first();
  const frame = page
    .locator('article.prose .mermaid-block > div:has(> pre)')
    .first();
  await expect(frame).not.toHaveAttribute('tabindex');

  await block.getByRole('button', { name: '図とコードを切り替える' }).click();
  await expect(frame).toHaveAttribute('tabindex', '0');
  await frame.focus();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => frame.evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);

  await block.getByRole('button', { name: '図に切り替え' }).click();
  await expect(frame).not.toHaveAttribute('tabindex');
});
