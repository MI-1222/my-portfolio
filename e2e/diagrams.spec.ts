/**
 * Archify の図 (`/diagrams/`) を単独のページとして開いたときの E2E テスト。
 *
 * 図は記事から iframe で埋め込むほか、単独でも開ける。
 * 単独で開いたときのタブのアイコンと、エクスポートの動作を、Worker が付ける CSP のもとで確かめる。
 * 記事に埋め込んだときの、閲覧環境の注記の出し分けも確かめる。
 * CSP の違反とコンソールのエラーが無いことは、fixture がテストごとに確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';

/** 単独のページとして開く図のパス。 */
const DIAGRAM_PATHS: readonly string[] = [
  '/diagrams/sokuto/architecture-wasm-boundary',
  '/diagrams/sokuto/composite-routing-and-dag',
  '/diagrams/fidelogic-vault/trust-layers',
];

/** 図を埋め込んだ記事のパス。 */
const ARTICLE_PATH = '/projects/sokuto/';

/** エクスポートの形式と、保存されるファイルの拡張子。 */
const EXPORT_FORMATS: readonly (readonly [string, RegExp])[] = [
  ['png', /\.png$/u],
  ['jpeg', /\.jpe?g$/u],
  ['webp', /\.webp$/u],
  ['svg', /\.svg$/u],
];

test.describe('Archify の図', () => {
  for (const path of DIAGRAM_PATHS) {
    test(`${path}: サイトのアイコンを明示している。`, async ({ page }) => {
      await page.goto(path);
      const icons = await page
        .locator('head link[rel~="icon"]')
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute('href') ?? ''),
        );
      expect(icons).toContain('/favicon.svg');
      expect(icons).toContain('/favicon.ico');
    });
  }

  for (const [format, extension] of EXPORT_FORMATS) {
    test(`単独のページで ${format} のエクスポートに成功。`, async ({
      page,
    }) => {
      await page.goto(DIAGRAM_PATHS[0]);
      await page.locator('#btn-export').click();
      const downloadPromise = page.waitForEvent('download');
      await page
        .locator(`#export-menu button[data-format="${format}"]`)
        .click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(extension);
    });
  }

  test('幅の狭い画面の記事では、PC での閲覧を推奨する注記が出る。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto(ARTICLE_PATH);
    const notices = page.locator('.archify-mobile-notice');
    expect(await notices.count()).toBeGreaterThan(0);
    await expect(notices.first()).toBeVisible();
    await expect(notices.first()).toContainText('PCでの閲覧を推奨');
  });

  test('幅の広い画面の記事では、PC での閲覧を推奨する注記が出ない。', async ({
    page,
  }) => {
    await page.goto(ARTICLE_PATH);
    const notices = page.locator('.archify-mobile-notice');
    expect(await notices.count()).toBeGreaterThan(0);
    await expect(notices.first()).toBeHidden();
  });
});

/** 全画面表示を検査する画面の大きさ。向きや幅で、タイトルバーとキャプションの折り返しが変わる。 */
const FULLSCREEN_VIEWPORTS: readonly { width: number; height: number }[] = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  // 横向き。
  { width: 844, height: 390 },
  { width: 667, height: 375 },
  { width: 568, height: 320 },
  { width: 1280, height: 720 },
];

test.describe('記事に埋め込んだ Archify の図の全画面表示', () => {
  // タッチ端末では操作ボタンが 44px になり、タイトルバーが高くなる。
  for (const hasTouch of [false, true]) {
    test.describe(hasTouch ? 'タッチ端末' : 'マウス', () => {
      test.use({ hasTouch });

      for (const { width, height } of FULLSCREEN_VIEWPORTS) {
        test(`${width}x${height}: 下端まで画面の内に収まり、図の枠が残りの高さを占める。`, async ({
          page,
        }) => {
          await page.setViewportSize({ width, height });
          await page.goto(ARTICLE_PATH);
          const container = page.locator('.archify-diagram-container').first();
          await container.locator('.archify-fullscreen-btn').click();
          await expect(container).toHaveClass(/is-fullscreen/);
          // コンテナの `transition-all` による余白などの変化が終わってから測る。
          await expect
            .poll(() =>
              container.evaluate((element) => element.getAnimations().length),
            )
            .toBe(0);

          const layout = await container.evaluate((element) => {
            const frame = element.querySelector('.archify-frame-wrapper');
            const iframe = element.querySelector('iframe');
            if (frame === null || iframe === null) {
              throw new Error('図の枠か iframe が見つからない。');
            }
            const rect = (target: Element) => {
              const {
                top,
                bottom,
                height: boxHeight,
              } = target.getBoundingClientRect();
              return { top, bottom, height: boxHeight };
            };
            return {
              viewportHeight: window.innerHeight,
              border: element.clientTop,
              container: rect(element),
              children: Array.from(element.children).map(rect),
              frame: rect(frame),
              iframe: rect(iframe),
              viewportWidth: window.innerWidth,
              actions: Array.from(
                element.querySelectorAll(
                  'a[target="_blank"], .archify-fullscreen-btn',
                ),
              ).map((action) => {
                const { left, right } = action.getBoundingClientRect();
                return { left, right };
              }),
            };
          });

          // コンテナは、画面の上端から下端までを占める。
          expect(layout.container.top).toBe(0);
          expect(layout.container.bottom).toBe(layout.viewportHeight);
          // タイトルバー、図の枠、キャプションのすべてが画面の内にあり、隙間も重なりも無く積まれる。
          // コンテナは罫線を持つため、先頭の上端と末尾の下端は、その幅の分だけ内側になる。
          expect(layout.children).toHaveLength(3);
          for (let index = 1; index < layout.children.length; index += 1) {
            expect(layout.children[index].top).toBeCloseTo(
              layout.children[index - 1].bottom,
              1,
            );
          }
          expect(layout.children[0].top).toBeGreaterThanOrEqual(0);
          expect(layout.children[0].top).toBeLessThanOrEqual(layout.border);
          const lastBottom = layout.children[layout.children.length - 1].bottom;
          expect(lastBottom).toBeLessThanOrEqual(layout.viewportHeight);
          expect(lastBottom).toBeGreaterThanOrEqual(
            layout.viewportHeight - layout.border,
          );
          // 別タブで開くリンクと全画面の切り替えは、画面の左右の内にある。
          expect(layout.actions).toHaveLength(2);
          for (const action of layout.actions) {
            expect(action.left).toBeGreaterThanOrEqual(0);
            expect(action.right).toBeLessThanOrEqual(layout.viewportWidth);
          }
          // 図が見られる高さが残り、iframe は枠いっぱいに広がる。
          expect(layout.frame.height).toBeGreaterThanOrEqual(150);
          expect(layout.iframe.height).toBeCloseTo(layout.frame.height, 0);
        });
      }
    });
  }

  test('幅の狭い画面では、全画面でも PC での閲覧を推奨する注記が画面の内に見える。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto(ARTICLE_PATH);
    const container = page.locator('.archify-diagram-container').first();
    await container.locator('.archify-fullscreen-btn').click();
    await expect(container).toHaveClass(/is-fullscreen/);

    const notice = container.locator('.archify-mobile-notice');
    await expect(notice).toBeInViewport({ ratio: 1 });
  });
});

test.describe('記事に埋め込んだ Archify の図のタイトルバー (マウス操作)', () => {
  /**
   * 図のタイトルバーの、タイトルと副題が省略されている幅 (px) を測る。
   *
   * @param page 対象のページ。
   * @returns タイトルと副題の、はみ出して省略されている幅。0 以下なら省略されていない。
   */
  async function measureTruncation(
    page: Page,
  ): Promise<{ title: number; subtitle: number }> {
    return page
      .locator('.archify-diagram-container')
      .first()
      .evaluate((element) => {
        const title = element.querySelector('h4');
        const subtitle = element.querySelector('h4 + p');
        if (title === null || subtitle === null) {
          throw new Error('タイトルか副題が見つからない。');
        }
        return {
          title: title.scrollWidth - title.clientWidth,
          subtitle: subtitle.scrollWidth - subtitle.clientWidth,
        };
      });
  }

  for (const width of [568, 640, 768, 1024, 1280]) {
    test(`幅 ${width}px では、タイトルが省略されない。`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(ARTICLE_PATH);

      expect((await measureTruncation(page)).title).toBeLessThanOrEqual(0);
    });
  }

  // 副題は幅 640px と 1024px では以前から省略されるため、省略されない幅だけを守る。
  for (const width of [768, 1280]) {
    test(`幅 ${width}px では、副題も省略されない。`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(ARTICLE_PATH);

      expect((await measureTruncation(page)).subtitle).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('記事に埋め込んだ Archify の図の、閲覧環境ごとの案内', () => {
  /**
   * 「Open」の文字が、見えるように置かれているか。
   * 見えない補足 (`sr-only`) は 1x1px の要素になるが、`toBeVisible` は通る。そのため、文字の幅を測る。
   *
   * @param open 別タブで開くリンク。
   */
  async function expectOpenLabelShown(open: Locator): Promise<void> {
    const label = open.getByText('Open', { exact: true });
    await expect(label).toBeVisible();
    const box = await label.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(10);
  }

  /** 最初の図の、PC 向けのキャプションと、タッチ向けの注記と、別タブで開くリンク。 */
  function parts(page: Page) {
    const container = page.locator('.archify-diagram-container').first();
    return {
      caption: container.locator('.archify-caption'),
      notice: container.locator('.archify-mobile-notice'),
      open: container.locator('.archify-open-link'),
      expand: container.locator('.archify-fullscreen-btn'),
    };
  }

  test.describe('幅の狭い画面 (マウス)', () => {
    test.use({ viewport: MOBILE_VIEWPORT });

    test('マウス操作の説明を隠し、別タブで開く案内を出す。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const { caption, notice } = parts(page);

      await expect(caption).toBeHidden();
      await expect(notice).toBeVisible();
      await expect(notice).toContainText('拡大縮小');
      await expect(notice).toContainText(
        '「Open」で別タブに開くと、拡大縮小のボタンが使えます',
      );
      await expect(notice).toContainText('PCでの閲覧を推奨');
    });

    test('「Open」に文字が出て、「Expand」より目立つ。', async ({ page }) => {
      await page.goto(ARTICLE_PATH);
      const { open, expand } = parts(page);

      await expectOpenLabelShown(open);
      const background = (locator: Locator) =>
        locator.evaluate(
          (element) => getComputedStyle(element).backgroundColor,
        );
      const openBackground = await background(open);
      const expandBackground = await background(expand);
      expect(openBackground).not.toBe(expandBackground);
      // 強調は、背景の色と、太字による。
      const weight = (locator: Locator) =>
        locator.evaluate((element) =>
          Number(getComputedStyle(element).fontWeight),
        );
      expect(await weight(open)).toBeGreaterThanOrEqual(600);
      expect(await weight(expand)).toBeLessThan(600);
    });
  });

  test.describe('幅の広い画面のタッチ端末', () => {
    test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

    test('マウス操作の説明を隠し、別タブで開く案内を出す。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const { caption, notice, open } = parts(page);

      await expect(caption).toBeHidden();
      await expect(notice).toBeVisible();
      await expect(notice).toContainText('「Open」で別タブに開く');
      await expectOpenLabelShown(open);
      // 幅が広くても、タッチ端末では「Open」を強調する。
      const weight = await open.evaluate((element) =>
        Number(getComputedStyle(element).fontWeight),
      );
      expect(weight).toBeGreaterThanOrEqual(600);
    });
  });

  test.describe('幅の広い画面のマウス', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('従来どおり、操作の説明を出し、別タブで開く案内は出さない。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const { caption, notice, open, expand } = parts(page);

      await expect(caption).toBeVisible();
      await expect(caption).toContainText('ドラッグによるパン移動');
      await expect(notice).toBeHidden();
      await expectOpenLabelShown(open);
      // 強調しない。「Open」と「Expand」は同じ背景で、太字でもない。
      const background = (locator: Locator) =>
        locator.evaluate(
          (element) => getComputedStyle(element).backgroundColor,
        );
      expect(await background(open)).toBe(await background(expand));
      const weight = await open.evaluate((element) =>
        Number(getComputedStyle(element).fontWeight),
      );
      expect(weight).toBeLessThan(600);
    });
  });

  test.describe('639px と 640px の境界 (マウス)', () => {
    for (const [width, narrow] of [
      [639, true],
      [640, false],
    ] as const) {
      test(`幅 ${width}px では、${narrow ? 'タッチ向けの注記' : 'PC 向けのキャプション'}を出す。`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(ARTICLE_PATH);
        const { caption, notice } = parts(page);

        await expect(narrow ? notice : caption).toBeVisible();
        await expect(narrow ? caption : notice).toBeHidden();
      });
    }
  });
});
