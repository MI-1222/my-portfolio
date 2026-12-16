/**
 * 経歴 (`/history`) の Mermaid の図 (レーダーチャート) を、幅の狭い画面で読めることの E2E テスト。
 *
 * 図は原寸の 0.75 倍より小さくならず、枠の中で横にスクロールする。
 * 続きがあることは枠の端の薄れで示し、キーボードでも枠に届く。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';

/** 図の枠の測定結果。 */
interface FrameMetrics {
  /** SVG の原寸の幅 (`viewBox` の幅)。 */
  readonly naturalWidth: number;
  /** SVG の表示の幅。 */
  readonly renderedWidth: number;
  /** 枠の見えている幅。 */
  readonly clientWidth: number;
  /** 枠の内容全体の幅。 */
  readonly scrollWidth: number;
  /** 薄れの属性 (`data-fade-start`、`data-fade-end`)。 */
  readonly fadeStart: string | undefined;
  readonly fadeEnd: string | undefined;
  /** 枠に掛かっている端の薄れの幅 (`--scroll-fade-end`) と、`mask-image` の有無。 */
  readonly fadeEndSize: string;
  readonly hasMask: boolean;
  /** リージョンの属性 (`role`、`aria-label`、`tabindex`)。 */
  readonly role: string | null;
  readonly label: string | null;
  readonly tabIndex: string | null;
}

/**
 * 経歴を開き、レーダーチャートを含む行を開いて、描画が終わるまで待つ。
 *
 * @param page 対象のページ。
 * @returns 図のスクロールする枠。
 */
async function openRenderedFrame(page: Page): Promise<Locator> {
  await page.goto('/history');
  const row = page.locator('details', {
    has: page.locator('[data-mermaid-scroll]'),
  });
  await row.locator('summary').first().scrollIntoViewIfNeeded();
  const isOpen = await row
    .first()
    .evaluate((element) => (element as HTMLDetailsElement).open);
  if (!isOpen) {
    await row.locator('summary').first().click();
  }
  const frame = page.locator('[data-mermaid-scroll]').first();
  await expect(frame.locator('svg').first()).toBeVisible();
  return frame;
}

/**
 * 枠の寸法と属性を測る。
 *
 * @param frame 図のスクロールする枠。
 * @returns 測定結果。
 */
async function measure(frame: Locator): Promise<FrameMetrics> {
  return frame.evaluate((element) => {
    const svg = element.querySelector('svg');
    if (svg === null) {
      throw new Error('SVG が見つからない。');
    }
    return {
      naturalWidth: svg.viewBox.baseVal.width,
      renderedWidth: svg.getBoundingClientRect().width,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      fadeStart: (element as HTMLElement).dataset.fadeStart,
      fadeEnd: (element as HTMLElement).dataset.fadeEnd,
      fadeEndSize: getComputedStyle(element)
        .getPropertyValue('--scroll-fade-end')
        .trim(),
      hasMask: getComputedStyle(element).maskImage !== 'none',
      role: element.getAttribute('role'),
      label: element.getAttribute('aria-label'),
      tabIndex: element.getAttribute('tabindex'),
    };
  });
}

test.describe('幅の狭い画面の経歴の図', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test('原寸の 0.75 倍で止まり、それより小さくならない。', async ({ page }) => {
    const frame = await openRenderedFrame(page);
    const metrics = await measure(frame);
    const scale = metrics.renderedWidth / metrics.naturalWidth;
    expect(scale).toBeGreaterThanOrEqual(0.74);
    // 390px では枠より広くなるため、下限の 0.75 倍で止まる。
    expect(scale).toBeLessThanOrEqual(0.77);
    // 枠より広い図は、左端から始まり、左側が切れない。
    const leftGap = await frame.evaluate(
      (element) =>
        (element.querySelector('svg')?.getBoundingClientRect().left ?? 0) -
        element.getBoundingClientRect().left,
    );
    expect(leftGap).toBeGreaterThanOrEqual(0);
  });

  test('枠より広い図は、枠の中でスクロールでき、続きの端が実際に薄れる。', async ({
    page,
  }) => {
    const frame = await openRenderedFrame(page);
    const metrics = await measure(frame);

    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
    expect(metrics.fadeStart).toBe('false');
    expect(metrics.fadeEnd).toBe('true');
    expect(metrics.hasMask).toBe(true);
    expect(metrics.fadeEndSize).not.toBe('0px');
    expect(metrics.role).toBe('region');
    expect(metrics.label).toBe('Mermaid の図');
    expect(metrics.tabIndex).toBe('0');

    await frame.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    await expect(frame).toHaveAttribute('data-fade-start', 'true');
    await expect(frame).toHaveAttribute('data-fade-end', 'false');
    expect((await measure(frame)).fadeEndSize).toBe('0px');
  });

  test('Tab で枠に届き、矢印キーでスクロールでき、フォーカスの輪郭線が外枠に描かれる。', async ({
    page,
  }) => {
    const frame = await openRenderedFrame(page);
    const outerFrame = page.locator('[data-mermaid-frame]').first();

    await outerFrame.getByRole('button', { name: '拡大' }).focus();
    await page.keyboard.press('Tab');
    await expect(frame).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect
      .poll(() => frame.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);

    // 枠の中の輪郭線は薄れで切れるため、薄れの掛からない外枠にも描かれる。
    const outline = await outerFrame.evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(outline).toEqual({ style: 'solid', width: '2px' });
  });

  test('画面の幅が広がると、薄れは外れるが、リージョンの属性は残る。', async ({
    page,
  }) => {
    const frame = await openRenderedFrame(page);
    await expect(frame).toHaveAttribute('data-fade-end', 'true');

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(frame).toHaveAttribute('data-fade-end', 'false');
    await expect(frame).toHaveAttribute('role', 'region');
    await expect(frame).toHaveAttribute('tabindex', '0');
  });
});

test.describe('幅の広い画面の経歴の図', () => {
  test('枠に収まり、スクロールも薄れも無いが、フォーカスの停止位置は常にある。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const frame = await openRenderedFrame(page);
    const metrics = await measure(frame);

    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
    expect(metrics.fadeEnd).toBe('false');
    expect(metrics.fadeEndSize).toBe('0px');
    expect(metrics.role).toBe('region');
    expect(metrics.label).toBe('Mermaid の図');
    expect(metrics.tabIndex).toBe('0');
  });
});
