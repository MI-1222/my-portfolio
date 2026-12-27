/**
 * タップ対象の大きさと、固定ヘッダーの見え方の E2E テスト。
 *
 * 幅の狭い画面 (タッチ操作) では、リンクとボタンの大きさを 44px 以上にする。
 * WCAG 2.5.8 の最小は 24px で、44px は WCAG 2.5.5 と各 OS の指針の目安である。
 */
import type { Locator, Page } from '@playwright/test';
import { samples } from '../src/data/sokuto/samples';
import { expect, gotoHydrated, test } from './fixtures';
import { SOKUTO_DIAGRAM_COUNT, waitForMermaidRendered } from './mermaid';
import { MOBILE_VIEWPORT } from './pageCases';
import { MIN_TARGET_SIZE, expectTargetSizes } from './targetSizes';

/**
 * 要素の高さを返す。
 *
 * @param target 測る要素。
 * @returns 高さ (px)。
 */
async function heightOf(target: Locator): Promise<number> {
  return target.evaluate((element) => element.getBoundingClientRect().height);
}

/**
 * 記事の冒頭と末尾にある、制作物の GitHub と Playground のボタン (`ProjectLinks.astro`)。
 *
 * @param page 対象のページ。
 * @returns 本文の外のボタン。
 */
function projectLinks(page: Page): Locator {
  return page
    .getByRole('main')
    .locator('header, nav[aria-label="この制作物へのリンク"]')
    .getByRole('link', { name: /^(View on GitHub|Playground)/ });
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

test.describe('sokuto の Playground のタップ対象', () => {
  /** スマートフォンの User-Agent。WASM モードの注意書きを出す。 */
  const IPHONE_USER_AGENT =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

  /** 初期の下書きは、先頭の例文の質問を持つ。質問が 2 つ以上あれば、削除のボタンが出る。 */
  const questionCount = Object.keys(samples[0]!.questions).length;

  /**
   * モードを切り替える。選択肢のカードは、囲むラベルを押して選ぶ。
   *
   * @param page 対象のページ。
   * @param name モードの名前の先頭の文字列。
   */
  async function switchMode(page: Page, name: string): Promise<void> {
    const radio = page.getByRole('radio', {
      name: new RegExp(`^${name}`, 'u'),
    });
    await page.locator('label').filter({ has: radio }).click();
    await expect(radio).toBeChecked();
  }

  /**
   * ライブ推論の画面を開く。
   * 停止スイッチが閉じた環境では、状態の取得が 503 になり、ブラウザがその失敗をコンソールに出すため、監視から外す。
   *
   * @param page 対象のページ。
   * @param browserIssues コンソールのエラーの監視。
   * @returns ライブ推論の操作部のボタン、選択欄、質問の ID 欄。
   */
  async function openLive(
    page: Page,
    browserIssues: { ignore: (pattern: RegExp) => void },
  ): Promise<{ buttons: Locator; selects: Locator; idFields: Locator }> {
    browserIssues.ignore(/\/api\/sokuto\/status/u);
    await gotoHydrated(page, '/playground/sokuto/');
    await switchMode(page, 'ライブ推論');
    expect(questionCount, '先頭の例文の質問の数').toBeGreaterThan(1);
    const main = page.getByRole('main');
    return {
      buttons: main.getByRole('button', {
        name: /^(判定する|実行の準備|質問を追加|この質問を削除)/u,
      }),
      selects: main.locator('select'),
      idFields: main.getByLabel('質問のID'),
    };
  }

  /** 実行の準備、質問を追加、質問ごとの削除、判定する。 */
  const LIVE_BUTTON_COUNT = 3 + questionCount;

  /** 例文と、質問ごとの種類。 */
  const LIVE_SELECT_COUNT = 1 + questionCount;

  test.describe('幅の狭い画面', () => {
    test.use({ viewport: MOBILE_VIEWPORT });

    test('ライブ推論のボタン、選択欄、質問の ID 欄が、44px 以上である。', async ({
      page,
      browserIssues,
    }) => {
      const { buttons, selects, idFields } = await openLive(
        page,
        browserIssues,
      );
      await expectTargetSizes(buttons, 'ライブ推論のボタン', LIVE_BUTTON_COUNT);
      await expectTargetSizes(selects, 'ライブ推論の選択欄', LIVE_SELECT_COUNT);
      await expectTargetSizes(idFields, '質問の ID 欄', questionCount);
    });

    test.describe('スマートフォンの端末', () => {
      test.use({ userAgent: IPHONE_USER_AGENT });

      test('WASM モードの同意の欄とボタンが、44px 以上である。', async ({
        page,
      }) => {
        await gotoHydrated(page, '/playground/sokuto/');
        await switchMode(page, 'WASM');
        const warning = page.getByTestId('wasm-mobile-warning');
        await expect(warning).toBeVisible();

        await expectTargetSizes(warning.locator('label'), '同意の欄', 1);
        // チェックボックスそのものは、ラベルの全体を押せるため、見た目の大きさだけを確かめる。
        const checkbox = await warning
          .getByRole('checkbox')
          .evaluate((element) => {
            const { width, height } = element.getBoundingClientRect();
            return Math.min(width, height);
          });
        expect(
          checkbox,
          '同意のチェックボックスの大きさ',
        ).toBeGreaterThanOrEqual(20);
        await expectTargetSizes(
          page.getByRole('button', { name: /^(同意して)?準備する/u }),
          'WASM のボタン',
          1,
        );
      });
    });
  });

  test.describe('タッチ端末', () => {
    test.use({ viewport: { width: 800, height: 900 }, hasTouch: true });

    test('幅 640px 以上でも、ライブ推論のボタン、選択欄、質問の ID 欄が、44px 以上である。', async ({
      page,
      browserIssues,
    }) => {
      const { buttons, selects, idFields } = await openLive(
        page,
        browserIssues,
      );
      await expectTargetSizes(buttons, 'ライブ推論のボタン', LIVE_BUTTON_COUNT);
      await expectTargetSizes(selects, 'ライブ推論の選択欄', LIVE_SELECT_COUNT);
      await expectTargetSizes(idFields, '質問の ID 欄', questionCount);
    });
  });

  test('マウス操作では、幅 639px で 44px 以上になり、640px で従来の大きさに戻る。', async ({
    page,
    browserIssues,
  }) => {
    const { buttons, selects, idFields } = await openLive(page, browserIssues);

    /** 対象の高さの一覧を返す。 */
    async function heightsOf(targets: Locator): Promise<number[]> {
      return targets.evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().height),
      );
    }
    const groups = [
      ['ボタン', buttons, LIVE_BUTTON_COUNT],
      ['選択欄', selects, LIVE_SELECT_COUNT],
      ['質問の ID 欄', idFields, questionCount],
    ] as const;

    await page.setViewportSize({ width: 639, height: 900 });
    for (const [label, targets, count] of groups) {
      const heights = await heightsOf(targets);
      expect(heights.length, `幅 639px の${label}の数`).toBe(count);
      expect(
        Math.min(...heights),
        `幅 639px の${label}の最小の高さ`,
      ).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
    }

    await page.setViewportSize({ width: 640, height: 900 });
    for (const [label, targets, count] of groups) {
      const heights = await heightsOf(targets);
      expect(heights.length, `幅 640px の${label}の数`).toBe(count);
      expect(
        Math.max(...heights),
        `幅 640px の${label}の最大の高さ`,
      ).toBeLessThan(MIN_TARGET_SIZE);
    }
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

  test('Archify の図の「Open」が、44px 以上である。', async ({ page }) => {
    await page.goto('/projects/sokuto/');

    await expectTargetSizes(
      page.locator('.archify-diagram-container a[target="_blank"]'),
      'Archify の操作',
      // 2 つの図の Open。静止画を出すため、「Expand」は無い。
      2,
    );
  });

  test('Mermaid の図の「コピー」「図とコードを切り替える」「拡大」が、44px 以上である。', async ({
    page,
  }) => {
    await page.goto('/projects/sokuto/');
    await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);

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
    await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);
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

  test('記事の冒頭と末尾の GitHub と Playground のボタンが、44px 以上である。', async ({
    page,
  }) => {
    await page.goto('/projects/sokuto/');

    await expectTargetSizes(
      projectLinks(page),
      '制作物へのリンク',
      // 冒頭と末尾の 2 か所に、2 つずつ。
      4,
    );
  });
});

test.describe('記事の制作物へのリンクは、幅 640px 以上の表示で大きさが端末に従う', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test('マウス操作では、幅 639px で 44px 以上、640px で 44px より小さい。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 800 });
    await page.goto('/projects/sokuto/');
    await expectTargetSizes(projectLinks(page), '制作物へのリンク', 4);

    await page.setViewportSize({ width: 640, height: 800 });

    const links = await projectLinks(page).all();
    expect(links).toHaveLength(4);
    for (const link of links) {
      expect(await heightOf(link)).toBeLessThan(MIN_TARGET_SIZE);
    }
  });

  test.describe('タッチ端末', () => {
    test.use({ hasTouch: true });

    test('44px 以上である。', async ({ page }) => {
      await page.goto('/projects/sokuto/');

      await expectTargetSizes(projectLinks(page), '制作物へのリンク', 4);
    });
  });
});

test.describe('記事内の操作部は、タッチ端末では幅 640px 以上でも 44px 以上である', () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

  test('Archify の操作、Mermaid の操作、拡大モーダルの操作、タブ。', async ({
    page,
  }) => {
    await page.goto('/projects/sokuto/');
    await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);

    await expectTargetSizes(
      page.locator('article.prose .mermaid-block button'),
      'Mermaid の操作',
      9,
    );
    await expectTargetSizes(page.locator('.tab-trigger'), 'タブ', 2);
    await expectTargetSizes(
      page.locator('.archify-diagram-container a[target="_blank"]'),
      'Archify の操作',
      2,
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
    await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);
    const block = page.locator('article.prose .mermaid-block').first();
    const inlineTargets = [
      page.locator('.archify-diagram-container a[target="_blank"]').first(),
      block.getByRole('button', { name: 'コピー' }),
      block.getByRole('button', { name: '図とコードを切り替える' }),
      block.getByRole('button', { name: '拡大' }),
      page.locator('.tab-trigger').first(),
    ];
    for (const target of inlineTargets) {
      expect(await heightOf(target)).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
    }
    await block.getByRole('button', { name: '拡大' }).click();
    const modalTargets = [
      page.locator('#mermaid-modal-fit-btn'),
      page.locator('#mermaid-modal-close-btn'),
    ];
    for (const target of modalTargets) {
      expect(await heightOf(target)).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
    }

    await page.setViewportSize({ width: 640, height: 800 });

    // 従来の大きさ (高さ 22〜32px) に戻る。44px 未満というだけでなく、広がりすぎてもいない。
    // 640px からは図の iframe を出すため、「Expand」も出る。
    const expand = page.locator('.archify-fullscreen-btn').first();
    // 表示の切り替えは script が行うため、出るのを待ってから測る。
    await expect(expand).toBeVisible();
    for (const target of [...inlineTargets, expand, ...modalTargets]) {
      const height = await heightOf(target);
      expect(height).toBeGreaterThanOrEqual(20);
      expect(height).toBeLessThanOrEqual(34);
    }
    // 幅も広げる操作部は、幅も元に戻る。記号だけの「閉じる」で確かめる。
    const closeWidth = await page
      .locator('#mermaid-modal-close-btn')
      .evaluate((element) => element.getBoundingClientRect().width);
    expect(closeWidth).toBeLessThan(MIN_TARGET_SIZE);
  });
});
