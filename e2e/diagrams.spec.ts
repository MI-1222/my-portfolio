/**
 * Archify の図 (`/diagrams/`) を単独のページとして開いたときの E2E テスト。
 *
 * 図は記事から iframe で埋め込むほか、単独でも開ける。
 * 単独で開いたときのタブのアイコンと、エクスポートの動作を、Worker が付ける CSP のもとで確かめる。
 * 記事に埋め込んだときの、閲覧環境ごとの表示 (iframe と静止画) と注記の出し分けも確かめる。
 * CSP の違反とコンソールのエラーが無いことは、fixture がテストごとに確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
  useStoredTheme,
} from './fixtures';
import { SOKUTO_DIAGRAM_COUNT, waitForMermaidRendered } from './mermaid';
import { MOBILE_VIEWPORT } from './pageCases';
import {
  THEME_ATTRIBUTE,
  THEME_CHANGE_EVENT,
  THEMES,
} from '../src/scripts/theme';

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

/**
 * 全画面表示を検査する画面の大きさ。幅や高さで、タイトルバーとキャプションの折り返しが変わる。
 * 全画面の切り替えは、iframe を出す大きさ (幅 640px 以上のマウス操作) にだけある。
 */
const FULLSCREEN_VIEWPORTS: readonly { width: number; height: number }[] = [
  { width: 640, height: 800 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  // 横向き。
  { width: 844, height: 390 },
  { width: 667, height: 375 },
  { width: 1280, height: 720 },
];

test.describe('記事に埋め込んだ Archify の図の全画面表示', () => {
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

test.describe('記事に埋め込んだ Archify の図の中で押した Esc', () => {
  /**
   * 開いている記事の最初の図を全画面にして、キーボードのフォーカスを図の中へ移す。
   *
   * @param page 対象のページ。
   * @returns 図のコンテナと、図の中の文書。
   */
  async function openFullscreen(page: Page) {
    const container = page.locator('.archify-diagram-container').first();
    const expand = container.locator('.archify-fullscreen-btn');
    await expand.scrollIntoViewIfNeeded();
    const diagram = container.frameLocator('iframe');
    // Esc の受け口は図の読み込みの完了時に登録されるため、完了を待つ。
    await expect
      .poll(() =>
        container.locator('iframe').evaluate((element) => {
          const frame = element as HTMLIFrameElement;
          const doc = frame.contentDocument;
          return doc?.URL.includes('/diagrams/') ? doc.readyState : '';
        }),
      )
      .toBe('complete');
    await expand.click();
    await expect(container).toHaveClass(/is-fullscreen/);
    // キーが親のページに届かないことを再現するため、Tab で図の中へ入る。
    await page.keyboard.press('Tab');
    await expect(container.locator('iframe')).toBeFocused();
    return { container, expand, diagram };
  }

  test('図の中にフォーカスがあっても、全画面表示を終え、開いたボタンへ戻る。', async ({
    page,
  }) => {
    await page.goto(ARTICLE_PATH);
    const { container, expand } = await openFullscreen(page);
    await page.keyboard.press('Escape');

    await expect(container).not.toHaveClass(/is-fullscreen/);
    await expect(expand).toBeFocused();
  });

  test('親のページにフォーカスがある場合も、全画面表示を終える。', async ({
    page,
  }) => {
    await page.goto(ARTICLE_PATH);
    const { container, expand } = await openFullscreen(page);
    await expand.focus();
    await page.keyboard.press('Escape');

    await expect(container).not.toHaveClass(/is-fullscreen/);
  });

  test('ソフト遷移で開いた別の記事の図でも、全画面表示を終える。', async ({
    page,
    browserIssues,
  }) => {
    // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
    browserIssues.ignore(
      /data:application\/javascript|script-src(-elem)? が data を拒否/u,
    );
    await gotoHydrated(page, ARTICLE_PATH);
    await markDocument(page);
    await page.locator('header a[href="/"]').first().click();
    await page.locator('a[href^="/projects/fidelogic-vault"]').first().click();
    await expect(page).toHaveURL(/\/projects\/fidelogic-vault/u);
    expect(await hasDocumentMark(page)).toBe(true);

    const { container } = await openFullscreen(page);
    await page.keyboard.press('Escape');

    await expect(container).not.toHaveClass(/is-fullscreen/);
  });

  test('図が Esc を自分の操作に使った場合は、全画面表示を続ける。', async ({
    page,
  }) => {
    await page.goto(ARTICLE_PATH);
    const { container, diagram } = await openFullscreen(page);
    // ノードを選ぶと、関係する部分への絞り込みになる。最初の Esc は、絞り込みの解除に使われる。
    await diagram.locator('[data-node-id]').first().focus();
    await page.keyboard.press('Enter');
    const focused = diagram.locator('svg[data-focus-active]');
    await expect(focused).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(focused).toHaveCount(0);
    await expect(container).toHaveClass(/is-fullscreen/);

    await page.keyboard.press('Escape');
    await expect(container).not.toHaveClass(/is-fullscreen/);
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

  /** 最初の図の、PC 向けのキャプションと、静止画の注記と、別タブで開くリンク。 */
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
      await expect(notice).toContainText('静止画');
      await expect(notice).toContainText(
        '「Open」で別タブに開くと、拡大縮小のボタンが使えます',
      );
      await expect(notice).toContainText('PCでの閲覧を推奨');
    });

    test('「Open」に文字が出て目立ち、「Expand」は出さない。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const { open, expand } = parts(page);

      await expectOpenLabelShown(open);
      await expect(expand).toBeHidden();
      // 強調は、背景の色と、太字による。強調しない場合の背景は、面の色 (`--color-surface`) である。
      const style = await open.evaluate((element) => {
        const probe = element.appendChild(document.createElement('span'));
        probe.style.backgroundColor = 'var(--color-surface)';
        const surface = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const { backgroundColor, fontWeight } = getComputedStyle(element);
        return { backgroundColor, surface, weight: Number(fontWeight) };
      });
      expect(style.backgroundColor).not.toBe(style.surface);
      expect(style.weight).toBeGreaterThanOrEqual(600);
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

    test('キャプションの案内どおり、ホバー、クリック、拡大中のドラッグが効く。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const iframe = page.locator('.archify-iframe').first();
      // 固定ヘッダーに隠れないよう、図を表示領域の中央に置く。
      await iframe.evaluate((element) =>
        element.scrollIntoView({ block: 'center' }),
      );
      const diagram = page
        .frameLocator('.archify-iframe >> nth=0')
        .locator('.diagram-container svg[data-preset]');
      await expect(diagram).toHaveAttribute('data-view-scale', '1');
      const node = diagram.locator('[data-node-id]').nth(1);
      const hiddenDetails = () =>
        node
          .locator('[data-detail]')
          .evaluateAll(
            (elements) =>
              elements.filter(
                (element) => Number(getComputedStyle(element).opacity) < 0.5,
              ).length,
          );

      await expect.poll(hiddenDetails).toBeGreaterThan(0);
      await node.hover();
      await expect.poll(hiddenDetails).toBe(0);

      await node.click();
      await expect(diagram).toHaveAttribute('data-focus-active', /./);
      // 選んだノードに加えて、つながるノードも強調される。
      await expect
        .poll(() => diagram.locator('[data-node-id][data-focus-match]').count())
        .toBeGreaterThan(1);
      await node.click();
      await expect(diagram).not.toHaveAttribute('data-focus-active', /./);
      await expect(diagram).toHaveAttribute('data-view-scale', '1');

      // クリックで拡大した状態にして、ドラッグで移動する。
      await node.click();
      await expect(diagram).not.toHaveAttribute('data-view-scale', '1');
      // 拡大のアニメーションが終わってから、ドラッグの前の位置を読む。
      await expect(
        page
          .frameLocator('.archify-iframe >> nth=0')
          .locator('[data-camera-transaction]'),
      ).toHaveCount(0);

      // ノードと線の無い余白を、表示領域の中から探してドラッグする。
      const box = await iframe.boundingBox();
      if (!box) throw new Error('図の枠の位置の取得に失敗。');
      const viewport = page.viewportSize();
      if (!viewport) throw new Error('表示領域の大きさの取得に失敗。');
      const point = await diagram.evaluate(
        (svg, bounds) => {
          for (let y = bounds.top; y < bounds.bottom; y += 17) {
            for (let x = 40; x < window.innerWidth - 200; x += 23) {
              const hit = document.elementFromPoint(x, y);
              if (
                hit &&
                svg.contains(hit) &&
                !hit.closest('[data-node-id], [data-edge-id], [data-legend]')
              ) {
                return { x, y };
              }
            }
          }
          return null;
        },
        {
          top: Math.max(40, 100 - box.y),
          bottom: viewport.height - 100 - box.y,
        },
      );
      if (!point) throw new Error('図の余白の検出に失敗。');
      const left = () =>
        diagram.evaluate((svg) => svg.getBoundingClientRect().left);
      const before = await left();
      const zoomed = await diagram.getAttribute('data-view-scale');
      await page.mouse.move(box.x + point.x, box.y + point.y);
      await page.mouse.down();
      await page.mouse.move(box.x + point.x + 150, box.y + point.y + 90, {
        steps: 10,
      });
      await page.mouse.up();
      // 拡大後の表示は図の右寄りにあるため、右へドラッグした分、図が右へ動く。
      await expect.poll(left).toBeGreaterThan(before + 50);
      // ドラッグが始まらないと、離した操作がクリックになって表示が戻る。拡大と強調が残ることで区別する。
      await expect(diagram).toHaveAttribute('data-view-scale', zoomed ?? '');
      await expect(diagram).toHaveAttribute('data-focus-active', /./);
    });

    test('従来どおり、操作の説明を出し、別タブで開く案内は出さない。', async ({
      page,
    }) => {
      await page.goto(ARTICLE_PATH);
      const { caption, notice, open, expand } = parts(page);

      await expect(caption).toBeVisible();
      await expect(caption).toContainText('マウスを重ねると');
      await expect(caption).toContainText('余白をドラッグ');
      await expect(caption).toContainText('補足があるノード');
      // 埋め込み表示で効かない操作は、案内しない。
      await expect(caption).not.toContainText(/ホイール|再生/);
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
      test(`幅 ${width}px では、${narrow ? '静止画の注記' : 'PC 向けのキャプション'}を出す。`, async ({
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

/** 単独表示の図の操作部が、画面の外へ出ないことを確かめる幅 (px)。 */
const STANDALONE_NARROW_WIDTHS: readonly number[] = [
  320, 390, 430, 480, 481, 600,
];

/** 単独表示の図の上部のツールバーに、常に表示されるボタンの `id`。 */
const STANDALONE_TOOLBAR_BUTTON_IDS: readonly string[] = [
  'btn-theme',
  'btn-preset',
  'btn-export',
];

/** 単独表示の図の下部のナビに、常に表示されるボタンの選択子。 */
const STANDALONE_NAV_BUTTON_SELECTORS: readonly string[] = [
  '#btn-route-probe',
  '#btn-semantic-lens',
  '#btn-node-finder',
  '#btn-diagram-guide',
  '[data-view="out"]',
  '[data-view="reset"]',
  '[data-view="in"]',
];

/** 単独表示の図の操作部の、測定結果。 */
interface StandaloneControls {
  /** 上部のツールバーのボタンのうち、左端が画面の外 (負の側) へ出ているものの数。負の側は、スクロールでも届かない。 */
  readonly toolbarBeforeStart: number;
  /** 下部のナビについて、同じ数。 */
  readonly navBeforeStart: number;
  /** 上部のツールバーを右端までスクロールしたとき、右端が画面の外へ出ているボタンの数。 */
  readonly toolbarBeyondEnd: number;
  /** 下部のナビについて、同じ数。 */
  readonly navBeyondEnd: number;
  /** 下部のナビのボタンのうち、文字が複数の行に分かれているものの数。 */
  readonly navWrappedLabels: number;
  /** 検索欄の、計算後の文字の大きさ (px)。 */
  readonly finderFontSize: number;
  /** ページ全体の、横方向のはみ出し (px)。 */
  readonly pageOverflow: number;
}

/**
 * 単独表示の図の操作部を測る。
 *
 * 枠を右端までスクロールしてから、画面の外へ出ているボタンを数える。測定の後、スクロールの位置は戻さない。
 *
 * @param page 対象のページ。
 * @returns 測定結果。
 */
async function measureStandaloneControls(
  page: Page,
): Promise<StandaloneControls> {
  return page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    /** 幅と高さを持つ (表示されている) ボタンを返す。 */
    const visibleButtons = (container: Element | null): Element[] =>
      [...(container?.querySelectorAll('button') ?? [])].filter((button) => {
        const rect = button.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
    const toolbar = document.querySelector('.toolbar');
    const nav = document.querySelector('.diagram-nav');
    const toolbarButtons = visibleButtons(toolbar);
    const navButtons = visibleButtons(nav);
    const beforeStart = (buttons: Element[]): number =>
      buttons.filter((button) => button.getBoundingClientRect().left < -0.5)
        .length;
    const beyondEnd = (buttons: Element[]): number =>
      buttons.filter(
        (button) => button.getBoundingClientRect().right > viewportWidth + 0.5,
      ).length;

    const toolbarBeforeStart = beforeStart(toolbarButtons);
    const navBeforeStart = beforeStart(navButtons);
    if (toolbar) {
      toolbar.scrollLeft = toolbar.scrollWidth;
    }
    if (nav) {
      nav.scrollLeft = nav.scrollWidth;
    }
    const finder = document.querySelector('#node-finder-input');
    return {
      toolbarBeforeStart,
      navBeforeStart,
      toolbarBeyondEnd: beyondEnd(toolbarButtons),
      navBeyondEnd: beyondEnd(navButtons),
      // ボタンの中の文字が、複数の行に分かれているものを数える。
      navWrappedLabels: navButtons.filter((button) => {
        const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if ((node.textContent ?? '').trim() === '') {
            continue;
          }
          const range = document.createRange();
          range.selectNodeContents(node);
          const lineTops = new Set(
            [...range.getClientRects()].map((rect) => Math.round(rect.top)),
          );
          if (lineTops.size > 1) {
            return true;
          }
        }
        return false;
      }).length,
      finderFontSize: finder
        ? Number.parseFloat(getComputedStyle(finder).fontSize)
        : 0,
      pageOverflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    };
  });
}

test.describe('単独で開いた Archify の図 (幅の狭い画面)', () => {
  for (const path of DIAGRAM_PATHS) {
    for (const width of STANDALONE_NARROW_WIDTHS) {
      test(`${path} (幅 ${width}px): 全ボタンへ届き、文字が折り返されず、検索欄が自動で拡大されない。`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        await expect(page.locator('.toolbar')).toBeVisible();

        const controls = await measureStandaloneControls(page);
        // ボタンが消えても成功とみなさないよう、主なボタンの表示を確かめる。
        for (const id of STANDALONE_TOOLBAR_BUTTON_IDS) {
          await expect(page.locator(`.toolbar #${id}`), id).toBeVisible();
        }
        for (const selector of STANDALONE_NAV_BUTTON_SELECTORS) {
          await expect(
            page.locator(`.diagram-nav ${selector}`),
            selector,
          ).toBeVisible();
        }
        // 右端までスクロールできるよう、幅 480px 以下の枠は、指で動かせる `auto` である。
        const overflow = await page.evaluate(() => ({
          toolbar: getComputedStyle(
            document.querySelector('.toolbar') as Element,
          ).overflowX,
          nav: getComputedStyle(
            document.querySelector('.diagram-nav') as Element,
          ).overflowX,
        }));
        if (width <= 480) {
          expect(overflow.toolbar, '上部の overflow-x').toBe('auto');
        }
        expect(overflow.nav, '下部の overflow-x').toBe('auto');
        expect(controls.toolbarBeforeStart, '上部の負の側').toBe(0);
        expect(controls.navBeforeStart, '下部の負の側').toBe(0);
        expect(controls.toolbarBeyondEnd, '上部を右端までスクロール').toBe(0);
        expect(controls.navBeyondEnd, '下部を右端までスクロール').toBe(0);
        expect(controls.navWrappedLabels, '下部のナビの折り返し').toBe(0);
        expect(
          controls.finderFontSize,
          '検索欄の文字の大きさ',
        ).toBeGreaterThanOrEqual(16);
        expect(
          controls.pageOverflow,
          'ページ全体の横スクロール',
        ).toBeLessThanOrEqual(0);
      });
    }
  }

  for (const [width, expected] of [
    [720, 16],
    [721, 12],
  ] as const) {
    test(`マウス操作の幅 ${width}px では、検索欄の文字が ${expected}px である。`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(DIAGRAM_PATHS[0] ?? '');
      await expect(page.locator('.toolbar')).toBeVisible();

      const controls = await measureStandaloneControls(page);
      expect(controls.finderFontSize).toBe(expected);
    });
  }

  test('幅 1280px では、操作部を従来のまま右寄せに置き、検索欄の文字も従来の大きさである。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(DIAGRAM_PATHS[0] ?? '');
    await expect(page.locator('.toolbar')).toBeVisible();

    const controls = await measureStandaloneControls(page);
    expect(controls.toolbarBeforeStart).toBe(0);
    expect(controls.toolbarBeyondEnd).toBe(0);
    expect(controls.finderFontSize).toBe(12);
    const toolbarOverflow = await page
      .locator('.toolbar')
      .evaluate((element) => {
        return getComputedStyle(element).overflowX;
      });
    expect(toolbarOverflow).toBe('visible');
  });

  test.describe('タッチ端末', () => {
    test.use({ hasTouch: true });

    test('幅 1280px でも、検索欄の文字が 16px である。', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(DIAGRAM_PATHS[0] ?? '');
      await expect(page.locator('.toolbar')).toBeVisible();

      const controls = await measureStandaloneControls(page);
      expect(controls.finderFontSize).toBe(16);
    });
  });
});

test('記事の図の iframe は、`load` のリスナーを 1 つずつ持つ。', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const counts = new WeakMap<EventTarget, number>();
    const original = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      type,
      listener,
      options,
    ) {
      if (type === 'load' && this instanceof HTMLIFrameElement) {
        const count = (counts.get(this) ?? 0) + 1;
        counts.set(this, count);
        this.dataset.loadListeners = String(count);
      }
      original.call(this, type, listener, options);
    };
  });
  // `astro:page-load` でも初期化するため、その後で数える。
  await gotoHydrated(page, ARTICLE_PATH);

  const iframes = page.locator('.archify-iframe');
  expect(await iframes.count()).toBeGreaterThan(0);
  for (const iframe of await iframes.all()) {
    await expect(iframe).toHaveAttribute('data-load-listeners', '1');
  }
});

/** テーマごとの、Mermaid の図の線に使うアクセント。 */
const MERMAID_LINE_ACCENTS = { dark: 'cyan', light: 'blue' } as const;

for (const theme of THEMES) {
  test(`${theme} テーマで、記事の Mermaid の図の線の色は、アクセントのトークンと一致する。`, async ({
    page,
    context,
  }) => {
    await useStoredTheme(context, theme);
    await page.goto(ARTICLE_PATH);
    await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);

    const result = await page.evaluate((accent) => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = `var(--color-accent-${accent})`;
      const token = getComputedStyle(probe).color;
      probe.remove();
      const strokes = [
        ...document.querySelectorAll(
          'article.prose .mermaid-rendered svg :is(path, line, polyline)',
        ),
      ].map((element) => getComputedStyle(element).stroke);
      return { token, strokes: [...new Set(strokes)] };
    }, MERMAID_LINE_ACCENTS[theme]);

    expect(result.strokes).toContain(result.token);
  });
}

test('Mermaid の図は、ボタンを押すたびに図かコードの片方だけを表示する。', async ({
  page,
}) => {
  await gotoHydrated(page, ARTICLE_PATH);
  await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);
  const block = page.locator('article.prose .mermaid-block').first();
  const diagram = block.locator('.mermaid-rendered');
  const code = block.locator('pre');
  await expect(diagram).toBeVisible();
  await expect(diagram).toHaveCSS('display', 'flex');
  await expect(code).toBeHidden();

  await block.getByRole('button', { name: '図とコードを切り替える' }).click();
  await expect(diagram).toBeHidden();
  await expect(code).toBeVisible();

  await block.getByRole('button', { name: '図に切り替え' }).click();
  await expect(diagram).toBeVisible();
  await expect(diagram).toHaveCSS('display', 'flex');
  await expect(code).toBeHidden();
  await expect(
    block.getByRole('button', { name: '図とコードを切り替える' }),
  ).toBeVisible();
});

test('ソフト遷移で記事を開くたびに、Mermaid の図を描く。', async ({
  page,
  browserIssues,
}) => {
  // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
  browserIssues.ignore(
    /data:application\/javascript|script-src(-elem)? が data を拒否/u,
  );
  await gotoHydrated(page, '/');
  await markDocument(page);

  // 2 回目はモジュールが読み込み済みのため、`astro:page-load` の処理だけが描く。
  for (let visit = 0; visit < 2; visit += 1) {
    await page.locator('a[href^="/projects/sokuto"]').first().click();
    await expect(page).toHaveURL(/\/projects\/sokuto/u);
    await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);
    await page.locator('header a[href="/"]').first().click();
    await expect(page).toHaveURL('/');
  }

  expect(await hasDocumentMark(page)).toBe(true);
});

test.describe('記事に埋め込んだ Archify の図のテーマ', () => {
  for (const theme of THEMES) {
    const osScheme = theme === 'dark' ? 'light' : 'dark';

    test(`サイトが ${theme}、OS が ${osScheme} でも、図と「Open」のリンクはサイトのテーマになる。`, async ({
      page,
      context,
    }) => {
      await useStoredTheme(context, theme);
      await page.emulateMedia({ colorScheme: osScheme });
      await gotoHydrated(page, ARTICLE_PATH);

      const container = page.locator('.archify-diagram-container').first();
      const iframe = container.locator('iframe');
      await expect(iframe).toHaveAttribute(
        'src',
        new RegExp(`theme=${theme}`, 'u'),
      );
      await expect(container.locator('.archify-open-link')).toHaveAttribute(
        'href',
        new RegExp(`theme=${theme}`, 'u'),
      );
      await iframe.scrollIntoViewIfNeeded();
      await expect(
        container.frameLocator('iframe').locator('html'),
      ).toHaveAttribute('data-theme', theme);
    });
  }

  test('モジュールの script が動く前でも、ライトの閲覧者の図はライトの URL で読み込まれる。', async ({
    page,
    context,
  }) => {
    await useStoredTheme(context, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    // モジュールの script を空にして、HTML の解析中に動く script だけを残す。
    await page.route(/\/_astro\/[^?]+\.js$/u, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: '' }),
    );
    await page.goto(ARTICLE_PATH);

    const container = page.locator('.archify-diagram-container').first();
    const iframe = container.locator('iframe');
    await iframe.scrollIntoViewIfNeeded();
    // HTML の解析の区切り方によっては、書き換える前の URL の要求が出て取り消されるため、要求の有無は検査しない。
    await expect(iframe).toHaveAttribute('src', /theme=light/u);
    // 図の配色は、親の script ではなく URL の `theme` で決まる。
    await expect(
      container.frameLocator('iframe').locator('html'),
    ).toHaveAttribute('data-theme', 'light');
    await expect(container.locator('.archify-open-link')).toHaveAttribute(
      'href',
      /theme=light/u,
    );
  });

  test('図の読み込みの途中でテーマを切り替えても、図は切り替え後のテーマになる。', async ({
    page,
  }) => {
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/diagrams\//u, async (route) => {
      await released;
      await route.continue();
    });
    // 図の読み込みを止めている間は `load` が起きないため、DOM の解析の完了までを待つ。
    await page.goto(ARTICLE_PATH, { waitUntil: 'domcontentloaded' });

    const container = page.locator('.archify-diagram-container').first();
    const iframe = container.locator('iframe');
    await expect(iframe).toHaveAttribute('data-initialized', 'true');
    await iframe.scrollIntoViewIfNeeded();
    // ヘッダーのボタンは `load` の後に動くため、切り替えと同じ通知を直接送る。
    await page.evaluate(
      ([attribute, eventName]) => {
        document.documentElement.setAttribute(attribute, 'light');
        document.dispatchEvent(new Event(eventName));
      },
      [THEME_ATTRIBUTE, THEME_CHANGE_EVENT] as const,
    );
    await expect(iframe).toHaveAttribute('src', /theme=light/u);
    release();
    await expect(
      container.frameLocator('iframe').locator('html'),
    ).toHaveAttribute('data-theme', 'light');
  });

  test('ソフト遷移で開いた記事の図も、サイトのテーマになる。', async ({
    page,
    context,
    browserIssues,
  }) => {
    // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
    browserIssues.ignore(
      /data:application\/javascript|script-src(-elem)? が data を拒否/u,
    );
    await useStoredTheme(context, 'light');
    await gotoHydrated(page, '/');
    await markDocument(page);
    await page.locator('a[href^="/projects/fidelogic-vault"]').first().click();
    await expect(page).toHaveURL(/\/projects\/fidelogic-vault/u);
    expect(await hasDocumentMark(page)).toBe(true);

    const container = page.locator('.archify-diagram-container').first();
    await container.locator('iframe').scrollIntoViewIfNeeded();
    await expect(
      container.frameLocator('iframe').locator('html'),
    ).toHaveAttribute('data-theme', 'light');
    await expect(container.locator('.archify-open-link')).toHaveAttribute(
      'href',
      /theme=light/u,
    );
  });

  test('サイトのテーマを切り替えると、表示中の図も読み込み直さずに切り替わる。', async ({
    page,
  }) => {
    await gotoHydrated(page, ARTICLE_PATH);
    const container = page.locator('.archify-diagram-container').first();
    const iframe = container.locator('iframe');
    const diagramRoot = container.frameLocator('iframe').locator('html');
    await iframe.scrollIntoViewIfNeeded();
    await expect(diagramRoot.locator('.diagram-container')).toBeVisible();
    await expect(diagramRoot).toHaveAttribute('data-theme', 'dark');
    await diagramRoot.evaluate((element) => {
      element.setAttribute('data-e2e-mark', 'true');
    });

    await page.locator('#theme-toggle').click();
    await expect(diagramRoot).toHaveAttribute('data-theme', 'light');
    await expect(diagramRoot).toHaveAttribute('data-e2e-mark', 'true');
    await expect(container.locator('.archify-open-link')).toHaveAttribute(
      'href',
      /theme=light/u,
    );

    // OS の設定が変わっても、図はサイトのテーマのままである。
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(diagramRoot).toHaveAttribute('data-theme', 'light');
  });
});

for (const theme of THEMES) {
  test(`${theme} テーマで、図の全画面表示の背景はページの背景色である。`, async ({
    page,
    context,
  }) => {
    await useStoredTheme(context, theme);
    await gotoHydrated(page, ARTICLE_PATH);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    const container = page.locator('.archify-diagram-container').first();
    await container.locator('.archify-fullscreen-btn').click();
    await expect(container).toHaveClass(/is-fullscreen/);
    const canvas = await page
      .locator('body')
      .evaluate((body) => getComputedStyle(body).backgroundColor);
    await expect(container).toHaveCSS('background-color', canvas);
  });
}

test.describe('記事に埋め込んだ Archify の図の枠の高さ', () => {
  for (const width of [640, 768, 1280]) {
    for (const [path, diagramCount] of [
      [ARTICLE_PATH, 2],
      ['/projects/fidelogic-vault/', 1],
    ] as const) {
      test(`幅 ${width}px の ${path}: 枠の高さは図の高さと一致し、図の下に空白が無い。`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await gotoHydrated(page, path);

        const iframes = page.locator('.archify-iframe');
        await expect(iframes).toHaveCount(diagramCount);
        for (const iframe of await iframes.all()) {
          await iframe.scrollIntoViewIfNeeded();
          // 図の中身の下端と、枠の下端の差。図が読み込まれる前は、大きな値にする。
          await expect
            .poll(() =>
              iframe.evaluate((element) => {
                const frame = element as HTMLIFrameElement;
                const holder =
                  frame.contentDocument?.querySelector('.diagram-container');
                if (!holder) {
                  return Number.POSITIVE_INFINITY;
                }
                const rest =
                  frame.clientHeight - holder.getBoundingClientRect().bottom;
                // 負の値は、図が枠からはみ出して切れることを示す。
                return rest < -0.5 ? Number.POSITIVE_INFINITY : rest;
              }),
            )
            .toBeLessThanOrEqual(1.5);
          expect(
            await iframe.evaluate((element) => {
              const root = (element as HTMLIFrameElement).contentDocument
                ?.documentElement;
              return root ? root.scrollHeight - root.clientHeight : -1;
            }),
          ).toBe(0);
          // 全体を収めるスタイルを足した後も、通常の表示では図が幅いっぱいになる。
          await expect
            .poll(() =>
              iframe.evaluate((element) => {
                const frame = element as HTMLIFrameElement;
                const doc = frame.contentDocument;
                const svg = doc?.querySelector('.diagram-container > svg');
                if (!svg || !doc?.getElementById('portfolio-fit-height')) {
                  return Number.POSITIVE_INFINITY;
                }
                return Math.abs(
                  frame.clientWidth - 16 - svg.getBoundingClientRect().width,
                );
              }),
            )
            .toBeLessThanOrEqual(1);
          // iframe を包む枠にも、空白が無い。
          expect(
            await iframe.evaluate((element) => {
              const wrapper = element.parentElement as HTMLElement;
              return (
                wrapper.clientHeight - (element as HTMLElement).offsetHeight
              );
            }),
          ).toBeLessThanOrEqual(1);
        }
      });
    }
  }
});

test.describe('全画面の Archify の図の収まり', () => {
  for (const { width, height } of [
    { width: 1280, height: 720 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
  ]) {
    test(`${width}x${height}: 図の全体が、縦横比を保って枠の内に収まる。`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await gotoHydrated(page, ARTICLE_PATH);

      const container = page.locator('.archify-diagram-container').first();
      await container.locator('iframe').scrollIntoViewIfNeeded();
      await expect(
        container.frameLocator('iframe').locator('.diagram-container > svg'),
      ).toBeVisible();
      await container.locator('.archify-fullscreen-btn').click();
      await expect(container).toHaveClass(/is-fullscreen/);

      // 図の下端と右端の、枠からのはみ出し。縦横比は、表示の寸法と `viewBox` の差で確かめる。
      await expect
        .poll(() =>
          container.locator('iframe').evaluate((element) => {
            const frame = element as HTMLIFrameElement;
            const svg = frame.contentDocument?.querySelector<SVGSVGElement>(
              '.diagram-container > svg',
            );
            if (!svg) {
              return null;
            }
            const box = svg.getBoundingClientRect();
            const viewBox = svg.viewBox.baseVal;
            return {
              isBottomInside: box.bottom <= frame.clientHeight + 0.5,
              isRightInside: box.right <= frame.clientWidth + 0.5,
              keepsRatio:
                Math.abs(
                  box.width / box.height - viewBox.width / viewBox.height,
                ) < 0.01,
              isCentered:
                Math.abs(box.left - (frame.clientWidth - box.right)) <= 1,
              // 左右か上下の 8px の余白を除いて、枠いっぱいになる。
              fillsFrame:
                Math.abs(box.width - (frame.clientWidth - 16)) <= 1.5 ||
                Math.abs(box.height - (frame.clientHeight - 16)) <= 1.5,
            };
          }),
        )
        .toEqual({
          isBottomInside: true,
          isRightInside: true,
          keepsRatio: true,
          isCentered: true,
          fillsFrame: true,
        });
    });
  }
});

/**
 * ページが要求した図のファイルのパスを、要求の順に集める。
 *
 * @param page 対象のページ。移動の前に呼ぶ。
 * @returns 要求のたびに追加される配列。
 */
function collectDiagramRequests(page: Page): string[] {
  const paths: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/diagrams/')) {
      paths.push(pathname);
    }
  });
  return paths;
}

/**
 * 記事の図を順に画面の内へ送り、遅延読み込みを起こす。
 *
 * @param page 図のある記事を開いたページ。
 */
async function showAllDiagrams(page: Page): Promise<void> {
  for (const container of await page
    .locator('.archify-diagram-container')
    .all()) {
    await container.scrollIntoViewIfNeeded();
  }
}

/**
 * 図ごとに、テーマの静止画だけが見えて読み込まれていることを確かめる。
 *
 * @param page 図のある記事を開いたページ。
 * @param theme サイトのテーマ。
 */
async function expectStaticImages(page: Page, theme: string): Promise<void> {
  const containers = page.locator('.archify-diagram-container');
  expect(await containers.count()).toBeGreaterThan(0);
  for (const container of await containers.all()) {
    await container.scrollIntoViewIfNeeded();
    const image = container.locator('.archify-image:visible');
    await expect(image).toHaveCount(1);
    await expect(image).toHaveAttribute(
      'src',
      new RegExp(`\\.${theme}\\.svg$`, 'u'),
    );
    await expect(image).toHaveAttribute('alt', /./u);
    // 読み込みに成功し、幅いっぱいで、縦横比を保つ。
    await expect
      .poll(() =>
        image.evaluate((element) => {
          const { naturalWidth, naturalHeight, clientWidth, clientHeight } =
            element as HTMLImageElement;
          const frame = element.parentElement?.clientWidth ?? 0;
          return (
            naturalWidth > 0 &&
            Math.abs(clientWidth - frame) <= 1 &&
            Math.abs(
              clientHeight - (clientWidth * naturalHeight) / naturalWidth,
            ) <= 1
          );
        }),
      )
      .toBe(true);
    const iframe = container.locator('iframe');
    await expect(iframe).toBeHidden();
    expect(await iframe.getAttribute('src')).toBeNull();
    await expect(container.locator('.archify-fullscreen-btn')).toBeHidden();
    await expect(container.locator('.archify-badge')).toBeHidden();
    await expect(container.locator('.archify-mobile-notice')).toBeVisible();
  }
}

test.describe('記事に埋め込んだ Archify の図の、狭い画面とタッチ端末の静止画', () => {
  for (const { name, use } of [
    { name: '幅 320px', use: { viewport: { width: 320, height: 640 } } },
    { name: '幅 639px', use: { viewport: { width: 639, height: 800 } } },
    {
      name: '幅の広いタッチ端末',
      use: { viewport: { width: 1024, height: 768 }, hasTouch: true },
    },
  ]) {
    test.describe(name, () => {
      test.use(use);

      for (const theme of THEMES) {
        test(`${theme} テーマの静止画を出し、図の HTML は読み込まない。`, async ({
          page,
          context,
        }) => {
          await useStoredTheme(context, theme);
          const requests = collectDiagramRequests(page);
          await gotoHydrated(page, ARTICLE_PATH);
          await expectStaticImages(page, theme);

          expect(requests.filter((path) => !path.endsWith('.svg'))).toEqual([]);
          expect(
            requests.filter((path) => !path.endsWith(`.${theme}.svg`)),
          ).toEqual([]);
          await expect(
            page.locator('.archify-open-link').first(),
          ).toHaveAttribute('href', new RegExp(`theme=${theme}`, 'u'));
        });
      }
    });
  }

  test.describe('幅の狭い画面の操作', () => {
    test.use({ viewport: MOBILE_VIEWPORT });

    test('テーマを切り替えると静止画も切り替わり、図の HTML は読み込まない。', async ({
      page,
    }) => {
      const requests = collectDiagramRequests(page);
      await gotoHydrated(page, ARTICLE_PATH);
      await expectStaticImages(page, 'dark');

      await page.locator('#theme-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      await expectStaticImages(page, 'light');
      expect(requests.filter((path) => !path.endsWith('.svg'))).toEqual([]);
      await expect(page.locator('.archify-open-link').first()).toHaveAttribute(
        'href',
        /theme=light/u,
      );
    });

    test('幅を広げると今のテーマの図を読み込み、狭めると静止画に戻る。', async ({
      page,
    }) => {
      await gotoHydrated(page, ARTICLE_PATH);
      await page.locator('#theme-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      const container = page.locator('.archify-diagram-container').first();
      const iframe = container.locator('iframe');

      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(iframe).toBeVisible();
      await expect(iframe).toHaveAttribute('src', /theme=light/u);
      await iframe.scrollIntoViewIfNeeded();
      await expect(
        container.frameLocator('iframe').locator('html'),
      ).toHaveAttribute('data-theme', 'light');
      await expect(container.locator('.archify-image:visible')).toHaveCount(0);

      const diagramRoot = container.frameLocator('iframe').locator('html');
      await diagramRoot.evaluate((element) => {
        element.setAttribute('data-e2e-mark', 'true');
      });
      await page.setViewportSize(MOBILE_VIEWPORT);
      await expect(iframe).toBeHidden();
      await expect(container.locator('.archify-image:visible')).toHaveCount(1);

      // 隠れている間のテーマの切り替えも反映し、読み込んだ図は読み込み直さずに使う。
      await page.locator('#theme-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(iframe).toBeVisible();
      await expect(diagramRoot).toHaveAttribute('data-theme', 'dark');
      await expect(diagramRoot).toHaveAttribute('data-e2e-mark', 'true');
    });

    test('ソフト遷移で開いた記事でも、静止画を出す。', async ({
      page,
      browserIssues,
    }) => {
      // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
      browserIssues.ignore(
        /data:application\/javascript|script-src(-elem)? が data を拒否/u,
      );
      const requests = collectDiagramRequests(page);
      await gotoHydrated(page, '/');
      await markDocument(page);
      await page
        .locator('a[href^="/projects/fidelogic-vault"]')
        .first()
        .click();
      await expect(page).toHaveURL(/\/projects\/fidelogic-vault/u);
      expect(await hasDocumentMark(page)).toBe(true);

      await expectStaticImages(page, 'dark');
      expect(requests.filter((path) => !path.endsWith('.svg'))).toEqual([]);
    });
  });

  test('全画面の表示中に幅を狭めると、全画面を終えて静止画を出す。', async ({
    page,
  }) => {
    await gotoHydrated(page, ARTICLE_PATH);
    const container = page.locator('.archify-diagram-container').first();
    await container.locator('.archify-fullscreen-btn').click();
    await expect(container).toHaveClass(/is-fullscreen/);

    await page.setViewportSize(MOBILE_VIEWPORT);
    await expect(container).not.toHaveClass(/is-fullscreen/);
    await expect(container.locator('.archify-image:visible')).toHaveCount(1);
    // 背景のスクロールのロックが残っていないこと。
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
    // 「Expand」は隠れるため、フォーカスは同じ図の「Open」へ移す。
    await expect(container.locator('.archify-open-link')).toBeFocused();
  });

  test('幅の広い画面では、ソフト遷移で開いた記事でも静止画を読み込まない。', async ({
    page,
    browserIssues,
  }) => {
    // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
    browserIssues.ignore(
      /data:application\/javascript|script-src(-elem)? が data を拒否/u,
    );
    const requests = collectDiagramRequests(page);
    await gotoHydrated(page, '/');
    await markDocument(page);
    await page.locator('a[href^="/projects/fidelogic-vault"]').first().click();
    await expect(page).toHaveURL(/\/projects\/fidelogic-vault/u);
    expect(await hasDocumentMark(page)).toBe(true);
    await showAllDiagrams(page);

    await expect(page.locator('.archify-iframe').first()).toBeVisible();
    await expect
      .poll(() => requests.filter((path) => !path.endsWith('.svg')).length)
      .toBeGreaterThan(0);
    expect(requests.filter((path) => path.endsWith('.svg'))).toEqual([]);
  });

  test('幅の広い画面のマウス操作では、静止画を読み込まない。', async ({
    page,
  }) => {
    const requests = collectDiagramRequests(page);
    await gotoHydrated(page, ARTICLE_PATH);
    await showAllDiagrams(page);

    for (const iframe of await page.locator('.archify-iframe').all()) {
      await expect(iframe).toBeVisible();
      await expect(iframe).toHaveAttribute('src', /embed=1/u);
    }
    await expect(page.locator('.archify-badge').first()).toBeVisible();
    await expect(page.locator('.archify-image:visible')).toHaveCount(0);
    await expect
      .poll(() => requests.filter((path) => !path.endsWith('.svg')).length)
      .toBeGreaterThan(0);
    expect(requests.filter((path) => path.endsWith('.svg'))).toEqual([]);
  });

  test('幅の広い画面で 2 回目に開いた記事は、差し替えの直後から今のテーマの iframe になる。', async ({
    page,
    context,
    browserIssues,
  }) => {
    // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
    browserIssues.ignore(
      /data:application\/javascript|script-src(-elem)? が data を拒否/u,
    );
    await useStoredTheme(context, 'light');
    // 同じ内容の inline script は、1 回実行すると、以後の遷移では実行されない。
    await gotoHydrated(page, ARTICLE_PATH);
    await markDocument(page);
    await page.locator('header a[href="/"]').first().click();
    await expect(page).toHaveURL('/');
    await page.evaluate(() => {
      // 差し替えの直後 (描画の前) の状態を記録する。部品の script より後に登録するため、後に呼ばれる。
      document.addEventListener('astro:after-swap', () => {
        const states = [
          ...document.querySelectorAll<HTMLElement>(
            '.archify-diagram-container',
          ),
        ].map(
          (container) =>
            `${container.dataset.mode} ${container.querySelector('iframe')?.getAttribute('src')}`,
        );
        document.documentElement.dataset.statesAtSwap = states.join('\n');
      });
    });
    await page.locator('a[href^="/projects/fidelogic-vault"]').first().click();
    await expect(page).toHaveURL(/\/projects\/fidelogic-vault/u);
    expect(await hasDocumentMark(page)).toBe(true);

    await expect(page.locator('html')).toHaveAttribute(
      'data-states-at-swap',
      /^interactive \/diagrams\/\S+theme=light\S*$/u,
    );
  });

  test('幅の広い画面で、ソフト遷移で初めて開いた記事は、inline の script だけですべての図が iframe になる。', async ({
    page,
    browserIssues,
  }) => {
    // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
    browserIssues.ignore(
      /data:application\/javascript|script-src(-elem)? が data を拒否/u,
    );
    // 部品のモジュールを空にする。Astro は、同じ内容の inline script を 1 回しか実行しない。
    let emptied = 0;
    await page.route(/\/_astro\/ArchifyDiagram[^/]*\.js$/u, (route) => {
      emptied += 1;
      return route.fulfill({ contentType: 'text/javascript', body: '' });
    });
    await gotoHydrated(page, '/');
    await markDocument(page);
    await page.locator('a[href^="/projects/sokuto"]').first().click();
    await expect(page).toHaveURL(/\/projects\/sokuto/u);
    expect(await hasDocumentMark(page)).toBe(true);

    const containers = page.locator('.archify-diagram-container');
    await expect(containers).toHaveCount(2);
    for (const container of await containers.all()) {
      await expect(container).toHaveAttribute('data-mode', 'interactive');
      await expect(container.locator('iframe')).toHaveAttribute(
        'src',
        /embed=1/u,
      );
    }
    expect(emptied).toBeGreaterThan(0);
  });

  test.describe('script が無効', () => {
    test.use({ javaScriptEnabled: false });

    test('静止画と案内を出し、図の iframe は出さない。', async ({ page }) => {
      await page.goto(ARTICLE_PATH);
      const container = page.locator('.archify-diagram-container').first();
      await container.scrollIntoViewIfNeeded();

      const image = container.locator('.archify-image:visible');
      await expect(image).toHaveCount(1);
      // 既定 (ダーク) の画像が、実際に読み込まれている。
      await expect(image).toHaveAttribute('src', /\.dark\.svg$/u);
      await expect
        .poll(() =>
          image.evaluate(
            (element) => (element as HTMLImageElement).naturalWidth,
          ),
        )
        .toBeGreaterThan(0);
      await expect(container.locator('.archify-mobile-notice')).toBeVisible();
      await expect(container.locator('.archify-caption')).toBeHidden();
      await expect(container.locator('iframe')).toBeHidden();
      await expect(container.locator('.archify-fullscreen-btn')).toBeHidden();
    });
  });
});
