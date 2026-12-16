/**
 * タップ対象の大きさと、固定ヘッダーの見え方の E2E テスト。
 *
 * 幅の狭い画面 (タッチ操作) では、リンクとボタンの大きさを 44px 以上にする。
 * WCAG 2.5.8 の最小は 24px で、44px は WCAG 2.5.5 と各 OS の指針の目安である。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';

/** 幅の狭い画面で、タップ対象に求める最小の大きさ (px)。 */
const MIN_TARGET_SIZE = 44;

/**
 * 対象の要素の、表示されているものすべての大きさが基準以上であることを確かめる。
 *
 * @param targets 検査する要素。
 * @param label 失敗時の説明に使う、対象のまとまりの名前。
 * @param expectedCount 表示されているはずの要素の数。要素が減っても、何も検査せずに成功するのを防ぐ。
 */
async function expectTargetSizes(
  targets: Locator,
  label: string,
  expectedCount: number,
): Promise<void> {
  const boxes = await targets.evaluateAll((elements) =>
    elements
      // 閉じた `<details>` の中身は、矩形を持っても表示されていない。
      .filter((element) => element.checkVisibility())
      .map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return {
          name: (element.textContent ?? '').trim().slice(0, 20),
          width,
          height,
        };
      })
      .filter(({ width, height }) => width > 0 && height > 0),
  );
  expect(boxes.length, `${label}の対象の数`).toBe(expectedCount);
  for (const { name, width, height } of boxes) {
    expect(
      Math.min(width, height),
      `${label}の「${name}」の大きさ (${Math.round(width)}x${Math.round(height)})`,
    ).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
  }
}

test.describe('幅の狭い画面のタップ対象', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test('ヘッダーのリンクとボタンが、44px 以上である。', async ({ page }) => {
    await page.goto('/');

    await expectTargetSizes(
      page.getByRole('banner').locator('a, button, summary'),
      'ヘッダー',
      // ブランド、ターミナル、テーマ、Menu。
      4,
    );
  });

  test('開いたメニューのリンクとボタンが、44px 以上である。', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('banner').locator('summary').click();
    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Works' }),
    ).toBeVisible();

    await expectTargetSizes(
      page.getByRole('banner').locator('details a, details button'),
      'メニュー',
      // Works、History、Playground、Search。
      4,
    );
  });

  test('フッターのリンクが、44px 以上である。', async ({ page }) => {
    await page.goto('/');

    // GitHub、History / Log、[^ TOP]。
    await expectTargetSizes(page.locator('footer a'), 'フッター', 3);
  });

  test('経歴の「Back to Home」が、44px 以上である。', async ({ page }) => {
    await page.goto('/history');

    await expectTargetSizes(
      page.getByRole('link', { name: 'Back to Home' }),
      '戻るリンク',
      1,
    );
  });
});

test.describe('固定ヘッダーの背景', () => {
  /**
   * ヘッダーの背景色の不透明度を返す。
   *
   * @param header ヘッダー。
   * @returns 背景色のアルファ値 (0 から 1)。
   */
  async function backgroundAlpha(header: Locator): Promise<number> {
    return header.evaluate((element) => {
      const color = getComputedStyle(element).backgroundColor;
      // `rgb(r, g, b)` は不透明。`rgba(r, g, b, a)` と `color(srgb r g b / a)` などは、末尾のアルファ値を取り出す。
      if (color.startsWith('rgb(')) {
        return 1;
      }
      const match = /\/\s*([\d.]+)\s*\)$|,\s*([\d.]+)\s*\)$/.exec(color);
      const alpha = match?.[1] ?? match?.[2];
      return alpha === undefined ? 1 : Number(alpha);
    });
  }

  test('幅の狭い画面では、下の文字が透けないよう、ほぼ不透明である。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto('/');

    expect(
      await backgroundAlpha(page.getByRole('banner')),
    ).toBeGreaterThanOrEqual(0.95);
  });

  test('広い画面では、従来どおり半透明である。', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    const alpha = await backgroundAlpha(page.getByRole('banner'));
    expect(alpha).toBeLessThan(0.9);
    // 背景が完全に透明になっていない。
    expect(alpha).toBeGreaterThan(0.5);
  });
});

test.describe('幅 640px 以上は、従来の大きさのままである', () => {
  /**
   * 要素の高さを返す。
   *
   * @param target 測る要素。
   * @returns 高さ (px)。
   */
  async function heightOf(target: Locator): Promise<number> {
    return target.evaluate((element) => element.getBoundingClientRect().height);
  }

  test('639px では 44px 以上、640px では従来の大きさになる (ヘッダー、フッター)。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 800 });
    await page.goto('/');
    const header = page.getByRole('banner');
    const theme = header.getByRole('button', { name: /テーマ/ });
    const terminal = header.getByRole('button', { name: 'ターミナルを開く' });
    const brand = header.getByRole('link', { name: /MI-1222/ });
    const footerLinks = await page.locator('footer a').all();
    expect(footerLinks).toHaveLength(3);
    for (const target of [theme, terminal, brand, ...footerLinks]) {
      expect(await heightOf(target)).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
    }

    await page.setViewportSize({ width: 640, height: 800 });

    expect(await heightOf(theme)).toBe(36);
    expect(await heightOf(terminal)).toBe(36);
    expect(await heightOf(brand)).toBeLessThan(MIN_TARGET_SIZE);
    for (const link of footerLinks) {
      expect(await heightOf(link)).toBeLessThan(24);
    }
  });

  test('経歴の「Back to Home」も、640px で従来の大きさになる。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 800 });
    await page.goto('/history');
    const back = page.getByRole('link', { name: 'Back to Home' });
    expect(await heightOf(back)).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);

    await page.setViewportSize({ width: 640, height: 800 });

    expect(await heightOf(back)).toBeLessThan(24);
  });
});

test.describe('記事内の操作部のタップ対象', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test('Archify の図の「Open」と「Expand」が、44px 以上である。', async ({
    page,
  }) => {
    await page.goto('/projects/sokuto/');

    await expectTargetSizes(
      page.locator(
        '.archify-diagram-container a[target="_blank"], .archify-fullscreen-btn',
      ),
      'Archify の操作',
      // 2 つの図の、Open と Expand。
      4,
    );
  });

  test('Mermaid の図の「コピー」「図とコードを切り替える」「拡大」が、44px 以上である。', async ({
    page,
  }) => {
    await page.goto('/projects/sokuto/');
    await waitForMermaidRendered(page);

    await expectTargetSizes(
      page.locator('article.prose .mermaid-block button'),
      'Mermaid の操作',
      // 3 つの図の、コピー、切り替え、拡大。
      9,
    );
  });

  test('Mermaid の拡大モーダルの「表示方法の切り替え」と「閉じる」が、44px 以上である。', async ({
    page,
  }) => {
    await page.goto('/projects/sokuto/');
    await waitForMermaidRendered(page);
    await page
      .locator('article.prose .mermaid-block')
      .first()
      .getByRole('button', { name: '拡大' })
      .click();

    await expectTargetSizes(
      page.locator('#mermaid-zoom-modal button'),
      '拡大モーダルの操作',
      // 表示方法の切り替えと閉じる。
      2,
    );
  });

  test('記事のタブが、44px 以上である (sokuto と fidelogic-vault)。', async ({
    page,
  }) => {
    for (const slug of ['sokuto', 'fidelogic-vault']) {
      await page.goto(`/projects/${slug}/`);
      await expectTargetSizes(
        page.locator('.tab-trigger'),
        `${slug} のタブ`,
        // どちらの記事も、タブは 2 つ。
        2,
      );
    }
  });
});

/**
 * 要素の高さを返す。
 *
 * @param target 測る要素。
 * @returns 高さ (px)。
 */
async function heightOfElement(target: Locator): Promise<number> {
  return target.evaluate((element) => element.getBoundingClientRect().height);
}

/**
 * Mermaid の図がすべて描かれるまで待つ。
 *
 * @param page 対象のページ。
 */
async function waitForMermaidRendered(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document.querySelectorAll('article.prose .mermaid-block svg').length ===
      3,
  );
}

test.describe('記事内の操作部は、タッチ端末では幅 640px 以上でも 44px 以上である', () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

  test('Archify の操作、Mermaid の操作、拡大モーダルの操作、タブ。', async ({
    page,
  }) => {
    await page.goto('/projects/sokuto/');
    await waitForMermaidRendered(page);

    await expectTargetSizes(
      page.locator('article.prose .mermaid-block button'),
      'Mermaid の操作',
      9,
    );
    await expectTargetSizes(page.locator('.tab-trigger'), 'タブ', 2);
    await expectTargetSizes(
      page.locator(
        '.archify-diagram-container a[target="_blank"], .archify-fullscreen-btn',
      ),
      'Archify の操作',
      4,
    );

    await page
      .locator('article.prose .mermaid-block')
      .first()
      .getByRole('button', { name: '拡大' })
      .click();
    await expectTargetSizes(
      page.locator('#mermaid-zoom-modal button'),
      '拡大モーダルの操作',
      2,
    );
  });
});

test.describe('記事内の操作部は、幅 640px 以上のマウス操作では従来の大きさのままである', () => {
  test('639px では 44px 以上、640px では従来の大きさになる (Archify、Mermaid、拡大モーダル、タブ)。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 800 });
    await page.goto('/projects/sokuto/');
    await waitForMermaidRendered(page);
    const block = page.locator('article.prose .mermaid-block').first();
    const inlineTargets = [
      page.locator('.archify-diagram-container a[target="_blank"]').first(),
      page.locator('.archify-fullscreen-btn').first(),
      block.getByRole('button', { name: 'コピー' }),
      block.getByRole('button', { name: '図とコードを切り替える' }),
      block.getByRole('button', { name: '拡大' }),
      page.locator('.tab-trigger').first(),
    ];
    for (const target of inlineTargets) {
      expect(await heightOfElement(target)).toBeGreaterThanOrEqual(
        MIN_TARGET_SIZE,
      );
    }
    await block.getByRole('button', { name: '拡大' }).click();
    const modalTargets = [
      page.locator('#mermaid-modal-fit-btn'),
      page.locator('#mermaid-modal-close-btn'),
    ];
    for (const target of modalTargets) {
      expect(await heightOfElement(target)).toBeGreaterThanOrEqual(
        MIN_TARGET_SIZE,
      );
    }

    await page.setViewportSize({ width: 640, height: 800 });

    // 従来の大きさ (高さ 22〜32px) に戻る。44px 未満というだけでなく、広がりすぎてもいない。
    for (const target of [...inlineTargets, ...modalTargets]) {
      const height = await heightOfElement(target);
      expect(height).toBeGreaterThanOrEqual(20);
      expect(height).toBeLessThanOrEqual(34);
    }
  });
});
