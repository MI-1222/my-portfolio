/**
 * 記事の Mermaid の図を、幅の狭い画面で読める大きさに保つことの E2E テスト。
 *
 * 幅の狭い画面 (640px 未満) では、図を原寸の 0.75 倍より小さくせず、枠の中で横にスクロールさせる。
 * 続きがあることは、枠の端の薄れで示す。幅 640px 以上では、従来どおり枠の幅まで縮める。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';

/** 検査する記事のパス。Mermaid の図が 3 つある。 */
const ARTICLE_PATH = '/projects/sokuto/';

/** 図の記事内の数。 */
const DIAGRAM_COUNT = 3;

/** 幅の狭い画面で、原寸に対する縮小の下限。`global.css` の指定と同じ。 */
const MIN_SCALE = 0.75;

/** 図の寸法の測定結果。 */
interface DiagramMetrics {
  /** SVG の原寸の幅 (`viewBox` の幅)。 */
  readonly naturalWidth: number;
  /** SVG の原寸の高さ (`viewBox` の高さ)。 */
  readonly naturalHeight: number;
  /** SVG の表示の幅。 */
  readonly renderedWidth: number;
  /** SVG の表示の高さ。 */
  readonly renderedHeight: number;
  /** 枠の見えている幅。 */
  readonly clientWidth: number;
  /** 枠の内容全体の幅。 */
  readonly scrollWidth: number;
  /** 枠の左端から SVG の左端までの距離。 */
  readonly leftGap: number;
  /** 薄れの属性 (`data-fade-start`、`data-fade-end`)。 */
  readonly fadeStart: string | undefined;
  readonly fadeEnd: string | undefined;
}

/**
 * 記事を開き、すべての図が描かれるまで待つ。
 *
 * @param page 対象のページ。
 */
async function gotoRenderedArticle(page: Page): Promise<void> {
  await page.goto(ARTICLE_PATH);
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll('article.prose .mermaid-rendered svg')
        .length === count,
    DIAGRAM_COUNT,
  );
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

/**
 * 図の寸法を測る。
 *
 * @param area 図の枠。
 * @returns 寸法の測定結果。
 */
async function measure(area: Locator): Promise<DiagramMetrics> {
  return area.evaluate((element) => {
    const svg = element.querySelector('svg');
    if (svg === null) {
      throw new Error('SVG が見つからない。');
    }
    return {
      naturalWidth: svg.viewBox.baseVal.width,
      naturalHeight: svg.viewBox.baseVal.height,
      renderedWidth: svg.getBoundingClientRect().width,
      renderedHeight: svg.getBoundingClientRect().height,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      leftGap:
        svg.getBoundingClientRect().left - element.getBoundingClientRect().left,
      fadeStart: (element as HTMLElement).dataset.fadeStart,
      fadeEnd: (element as HTMLElement).dataset.fadeEnd,
    };
  });
}

test.describe('幅の狭い画面の Mermaid の図', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test('原寸の 0.75 倍より小さくならない。', async ({ page }) => {
    await gotoRenderedArticle(page);
    const areas = renderedAreas(page);

    for (let index = 0; index < DIAGRAM_COUNT; index += 1) {
      const metrics = await measure(areas.nth(index));
      expect(
        metrics.renderedWidth / metrics.naturalWidth,
        `${index + 1} 番目の図の縮尺`,
      ).toBeGreaterThanOrEqual(MIN_SCALE - 0.01);
      // 390px では、3 つの図とも枠より広くなるため、下限の 0.75 倍で止まる。
      expect(
        metrics.renderedWidth / metrics.naturalWidth,
        `${index + 1} 番目の図の縮尺の上限`,
      ).toBeLessThanOrEqual(MIN_SCALE + 0.02);
      // 高さも同じ縮尺で追従し、図が歪まない。
      expect(
        metrics.renderedHeight / metrics.naturalHeight,
        `${index + 1} 番目の図の縦の縮尺`,
      ).toBeCloseTo(metrics.renderedWidth / metrics.naturalWidth, 1);
    }
  });

  test('枠より広い図は、枠の中で横にスクロールでき、続きの端が薄れる。', async ({
    page,
  }) => {
    await gotoRenderedArticle(page);
    const areas = renderedAreas(page);

    let scrollableCount = 0;
    for (let index = 0; index < DIAGRAM_COUNT; index += 1) {
      const area = areas.nth(index);
      const initial = await measure(area);
      if (initial.scrollWidth <= initial.clientWidth + 1) {
        // 枠に収まる図は、薄れない。
        expect(initial.fadeStart).toBe('false');
        expect(initial.fadeEnd).toBe('false');
        continue;
      }
      scrollableCount += 1;
      // 左端から始まり、右に続きがある。左端の内容が、枠の左へはみ出していない。
      expect(initial.fadeStart).toBe('false');
      expect(initial.fadeEnd).toBe('true');
      expect(initial.leftGap).toBeGreaterThanOrEqual(0);
      // 属性だけでなく、薄れが実際に掛かっている (右端の薄れの幅が 0 でなく、マスクがある)。
      const fade = await area.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          mask: style.maskImage || style.webkitMaskImage,
          end: style.getPropertyValue('--scroll-fade-end').trim(),
          start: style.getPropertyValue('--scroll-fade-start').trim(),
        };
      });
      expect(fade.mask).toContain('linear-gradient');
      expect(fade.end).not.toBe('0px');
      expect(fade.start).toBe('0px');

      // スクロールできる枠は、キーボードで届き、名前を持つ。
      await expect(area).toHaveAttribute('tabindex', '0');
      await expect(area).toHaveAttribute('role', 'region');
      await expect(area).toHaveAttribute(
        'aria-label',
        /横にスクロールできます/u,
      );
      await area.focus();
      await expect(area).toBeFocused();

      await area.evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
      });
      await expect(area).toHaveAttribute('data-fade-start', 'true');
      await expect(area).toHaveAttribute('data-fade-end', 'false');
    }
    expect(scrollableCount).toBeGreaterThan(0);
  });

  test('スクロールできる枠は、矢印キーでスクロールでき、フォーカスの輪郭線が枠の内側に描かれる。', async ({
    page,
  }) => {
    await gotoRenderedArticle(page);
    // 枠に収まらない図 (2 番目) を使う。
    const area = renderedAreas(page).nth(1);
    expect((await measure(area)).scrollWidth).toBeGreaterThan(
      (await measure(area)).clientWidth + 1,
    );

    await area.focus();
    await page.keyboard.press('ArrowRight');

    await expect
      .poll(() => area.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);
    // 外側に描くと、端の薄れと親の `overflow: hidden` に切り取られる。
    const outline = await area.evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, offset: style.outlineOffset };
    });
    expect(outline.style).toBe('solid');
    expect(Number.parseFloat(outline.offset)).toBeLessThan(0);
    // 枠の輪郭線は端の薄れで消えるため、薄れの掛からない図の外枠にも輪郭線が出る。
    const blockOutline = await area.evaluate((element) => {
      const block = element.closest('.mermaid-block');
      if (block === null) {
        throw new Error('図の外枠が見つからない。');
      }
      const style = getComputedStyle(block);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(blockOutline.style).toBe('solid');
    expect(Number.parseFloat(blockOutline.width)).toBeGreaterThanOrEqual(2);
  });

  test('画面の幅が変わると、スクロールできる枠の属性と薄れが追従する。', async ({
    page,
  }) => {
    await gotoRenderedArticle(page);
    const area = renderedAreas(page).nth(1);
    await expect(area).toHaveAttribute('tabindex', '0');
    await expect(area).toHaveAttribute('data-fade-end', 'true');

    await page.setViewportSize({ width: 1280, height: MOBILE_VIEWPORT.height });
    await expect(area).not.toHaveAttribute('tabindex');
    await expect(area).not.toHaveAttribute('role');
    await expect(area).not.toHaveAttribute('aria-label');
    await expect(area).toHaveAttribute('data-fade-end', 'false');

    await page.setViewportSize(MOBILE_VIEWPORT);
    await expect(area).toHaveAttribute('tabindex', '0');
    await expect(area).toHaveAttribute('data-fade-end', 'true');
  });

  test('同じ記事の複数の図のリージョンは、別々の名前を持つ。', async ({
    page,
  }) => {
    await gotoRenderedArticle(page);

    const labels = await renderedAreas(page).evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('aria-label')),
    );
    expect(labels).toHaveLength(DIAGRAM_COUNT);
    expect(new Set(labels).size).toBe(DIAGRAM_COUNT);
  });

  test('図とコードを切り替えて戻しても、スクロールの属性と薄れが戻る。', async ({
    page,
  }) => {
    await gotoRenderedArticle(page);
    const area = renderedAreas(page).nth(1);
    const toggle = page
      .locator('article.prose .mermaid-block')
      .nth(1)
      .getByRole('button', { name: '図とコードを切り替える' });

    await toggle.click();
    await expect(area).toBeHidden();
    // 隠している間は、スクロールできる枠ではない。
    await expect(area).not.toHaveAttribute('tabindex');
    await page
      .locator('article.prose .mermaid-block')
      .nth(1)
      .getByRole('button', { name: '図に切り替え' })
      .click();

    await expect(area).toBeVisible();
    await expect(area).toHaveAttribute('tabindex', '0');
    await expect(area).toHaveAttribute('data-fade-end', 'true');
  });

  test('ページ全体は、横にはみ出さない。', async ({ page }) => {
    await gotoRenderedArticle(page);

    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBe(innerWidth);
  });
});

test.describe('幅 640px 以上の Mermaid の図', () => {
  for (const width of [640, 1280]) {
    test(`幅 ${width}px では、従来どおり枠の幅まで縮み、横にスクロールしない。`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoRenderedArticle(page);
      const areas = renderedAreas(page);

      for (let index = 0; index < DIAGRAM_COUNT; index += 1) {
        const metrics = await measure(areas.nth(index));
        expect(metrics.scrollWidth).toBeLessThanOrEqual(
          metrics.clientWidth + 1,
        );
        expect(metrics.fadeEnd).toBe('false');
        // 枠より広い図は、枠の内側の幅 (余白を除く) まで縮み、それより小さくならない。
        const contentWidth = await areas.nth(index).evaluate((element) => {
          const style = getComputedStyle(element);
          return (
            element.clientWidth -
            Number.parseFloat(style.paddingLeft) -
            Number.parseFloat(style.paddingRight)
          );
        });
        if (metrics.naturalWidth > contentWidth) {
          expect(metrics.renderedWidth).toBeGreaterThanOrEqual(
            contentWidth - 2,
          );
          expect(metrics.renderedWidth).toBeLessThanOrEqual(contentWidth + 1);
        }
        // スクロールしない枠は、キーボードの停止位置にならない。
        await expect(areas.nth(index)).not.toHaveAttribute('tabindex');
        await expect(areas.nth(index)).not.toHaveAttribute('role');
      }
    });
  }

  test('幅 639px では下限が効き、幅 640px では効かない。', async ({ page }) => {
    await page.setViewportSize({ width: 639, height: 900 });
    await gotoRenderedArticle(page);
    const narrow = await measure(renderedAreas(page).nth(1));
    expect(narrow.renderedWidth / narrow.naturalWidth).toBeGreaterThanOrEqual(
      MIN_SCALE - 0.01,
    );

    await page.setViewportSize({ width: 640, height: 900 });
    const wide = await measure(renderedAreas(page).nth(1));
    expect(wide.renderedWidth / wide.naturalWidth).toBeLessThan(MIN_SCALE);
  });
});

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

test.describe('fidelogic-vault の記事の Mermaid の図 (幅の狭い画面)', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test('原寸の 0.75 倍より小さくならず、ページ全体は横にはみ出さない。', async ({
    page,
  }) => {
    await page.goto('/projects/fidelogic-vault/');
    await page.waitForFunction(() => {
      const blocks = document.querySelectorAll('article.prose .mermaid-block');
      return (
        blocks.length > 0 &&
        Array.from(blocks).every((block) => block.querySelector('svg') !== null)
      );
    });

    const metrics = await renderedAreas(page).evaluateAll((elements) =>
      elements.map((element) => {
        const svg = element.querySelector('svg');
        return {
          naturalWidth: svg?.viewBox.baseVal.width ?? 0,
          renderedWidth: svg?.getBoundingClientRect().width ?? 0,
        };
      }),
    );
    expect(metrics.length).toBeGreaterThan(0);
    for (const { naturalWidth, renderedWidth } of metrics) {
      expect(naturalWidth).toBeGreaterThan(0);
      expect(renderedWidth / naturalWidth).toBeGreaterThanOrEqual(
        MIN_SCALE - 0.01,
      );
    }
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBe(innerWidth);
  });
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
  test('幅 390px では、原寸で開き、横にスクロールできる。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await openFirstModal(page);

    const metrics = await measureModal(page);
    expect(metrics.buttonText).toBe('全体表示');
    expectWrapperClasses(metrics, 'actual');
    expect(Math.abs(metrics.svgWidth - metrics.naturalWidth)).toBeLessThan(2);
    expect(metrics.areaScrollWidth).toBeGreaterThan(metrics.areaClientWidth);
  });

  test('幅 390px で「全体表示」を押すと収まり、もう一度押すと原寸に戻る。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await openFirstModal(page);
    const toggle = page.locator('#mermaid-modal-fit-btn');

    await toggle.click();
    const fitted = await measureModal(page);
    expect(fitted.buttonText).toBe('原寸表示');
    expectWrapperClasses(fitted, 'fit');
    expect(fitted.svgWidth).toBeLessThanOrEqual(fitted.areaClientWidth);
    expect(fitted.areaScrollWidth).toBeLessThanOrEqual(
      fitted.areaClientWidth + 1,
    );

    await toggle.click();
    const actual = await measureModal(page);
    expect(actual.buttonText).toBe('全体表示');
    expectWrapperClasses(actual, 'actual');
    expect(Math.abs(actual.svgWidth - actual.naturalWidth)).toBeLessThan(2);
  });

  for (const width of [639, 640, 1280]) {
    test(`幅 ${width}px での既定は、${width < 640 ? '原寸' : '全体表示 (画面に収める)'} である。`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openFirstModal(page);

      const metrics = await measureModal(page);
      if (width < 640) {
        expect(metrics.buttonText).toBe('全体表示');
        expectWrapperClasses(metrics, 'actual');
        expect(Math.abs(metrics.svgWidth - metrics.naturalWidth)).toBeLessThan(
          2,
        );
      } else {
        expect(metrics.buttonText).toBe('原寸表示');
        expectWrapperClasses(metrics, 'fit');
        expect(metrics.svgWidth).toBeLessThanOrEqual(metrics.areaClientWidth);
      }
    });
  }
});
