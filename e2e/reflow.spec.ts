/**
 * 幅の狭い画面と文字の拡大での、リフローの E2E テスト。
 *
 * 幅 320px (WCAG のリフローの基準) と、ルートの文字の拡大で、本文の要素が表示領域からはみ出さないことを検査する。
 * 本文の検査は、サイト共通のヘッダーとフッターを `findOverflowingElements` の対象から外している。
 * ヘッダーは、ページ全体の横スクロールの検査と、文字を大きく拡大したときの専用の検査で確かめる。
 */
import { expect, test } from './fixtures';
import { MISSING_PATH, PAGES, openPage, type PageCase } from './pageCases';
import { findOverflowingElements, setRootFontScale } from './reflow';

/** 状態の遷移の表で、きっかけの文言の列に必要な最小の幅。これより狭いと、文言が極端に細い列に潰れているとみなす。 */
const MIN_TRIGGER_WIDTH = 100;

/** リフローの基準となる、最も狭い画面の幅。 */
const REFLOW_WIDTH = 320;

/** 経歴の本文にある、長い URL のリンク。折り返しの検査の対象である。 */
const LONG_URL_LINK_PATTERN = /^https?:\/\/\S{30,}$/;

/**
 * 検査するページの定義を、パスから取り出す。
 *
 * @param path ページのパス。
 * @returns 一覧にあるページの定義。
 * @throws 一覧にパスが無い場合。
 */
function pageCaseOf(path: string): PageCase {
  const pageCase = PAGES.find((candidate) => candidate.path === path);
  if (pageCase === undefined) {
    throw new Error(`${path} が検査するページの一覧に無い。`);
  }
  return pageCase;
}

test.describe('幅 320px', () => {
  test.use({ viewport: { width: REFLOW_WIDTH, height: 844 } });

  test('/history で、長い URL のリンクが折り返され、はみ出さない。', async ({
    page,
    browserIssues,
  }) => {
    await openPage(page, pageCaseOf('/history'), browserIssues);

    await expect(
      page.getByRole('link', { name: LONG_URL_LINK_PATTERN }).first(),
    ).toBeVisible();
    expect(await findOverflowingElements(page)).toEqual([]);
  });

  test('記事の末尾の「NEXT DOSSIER」で、長いタイトルがカードの内側に収まり、省略される。', async ({
    page,
    browserIssues,
  }) => {
    await openPage(
      page,
      pageCaseOf('/projects/fidelogic-vault'),
      browserIssues,
    );

    const card = page.getByRole('link', { name: /NEXT DOSSIER/ });
    const title = card.locator('span.truncate');
    await expect(title).toBeVisible();
    const cardBox = await card.boundingBox();
    const titleBox = await title.boundingBox();
    if (cardBox === null || titleBox === null) {
      throw new Error('次の記事のカードかタイトルが描画されていない。');
    }

    expect(titleBox.x).toBeGreaterThanOrEqual(cardBox.x);
    expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(
      cardBox.x + cardBox.width,
    );
    // 幅 320px では全文が入りきらず、省略されている。
    expect(
      await title.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      ),
    ).toBe(true);
    expect(await findOverflowingElements(page)).toEqual([]);
  });
});

test.describe('幅 390px で、ルートの文字を 125% に拡大', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('/history で、長い URL のリンクが折り返され、はみ出さない。', async ({
    page,
    browserIssues,
  }) => {
    await openPage(page, pageCaseOf('/history'), browserIssues);
    await setRootFontScale(page, 125);

    await expect(
      page.getByRole('link', { name: LONG_URL_LINK_PATTERN }).first(),
    ).toBeVisible();
    expect(await findOverflowingElements(page)).toEqual([]);
  });
});

test.describe('幅 390px で、ルートの文字を 200% に拡大', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('404 で、`[FILE_NOT_FOUND]` がカードに切り取られず、はみ出さない。', async ({
    page,
    browserIssues,
  }) => {
    await openPage(page, pageCaseOf(MISSING_PATH), browserIssues);
    await setRootFontScale(page, 200);

    await expect(page.getByText('[FILE_NOT_FOUND]')).toBeVisible();

    expect(await findOverflowingElements(page)).toEqual([]);
  });
});

test.describe('幅 390px で、ルートの文字を 150% に拡大', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const path of ['/projects/sokuto', '/projects/fidelogic-vault']) {
    test(`${path} で、長いインラインコードが折り返され、はみ出さない。`, async ({
      page,
      browserIssues,
    }) => {
      await openPage(page, pageCaseOf(path), browserIssues);
      await setRootFontScale(page, 150);

      // 検査の対象になる、表の外の長い識別子があることを確かめる。
      await expect(
        page
          .locator('article :not(pre, td, th) > code')
          .filter({ hasText: /^\S{20,}$/ })
          .first(),
      ).toBeVisible();
      expect(await findOverflowingElements(page)).toEqual([]);
    });
  }

  test('/playground/fidelogic-vault/ で、状態の遷移の表が折り返され、はみ出さない。', async ({
    page,
    browserIssues,
  }) => {
    await openPage(
      page,
      pageCaseOf('/playground/fidelogic-vault/'),
      browserIssues,
    );
    await setRootFontScale(page, 150);

    const transitions = page.getByLabel('状態の遷移').locator('li');
    await expect(transitions.first()).toBeVisible();
    // 2 列目が 1 文字ずつ改行されるほど潰れていない。
    const triggerWidths = await transitions.evaluateAll((items) =>
      items.map((item) => item.children[1]?.getBoundingClientRect().width ?? 0),
    );
    expect(triggerWidths.length).toBeGreaterThan(0);
    for (const width of triggerWidths) {
      expect(width).toBeGreaterThanOrEqual(MIN_TRIGGER_WIDTH);
    }
    expect(await findOverflowingElements(page)).toEqual([]);
  });
});

/**
 * ページ全体が、横にスクロールできないことを確かめる条件。
 * 幅 320px は WCAG のリフローの基準で、幅 390px の 125% と 150% は、文字を拡大して使う利用者の想定である。
 * 200% は、ヘッダーだけを別に検査する。本文には、収まらない部品が残っている。
 */
const PAGE_WIDE_CONDITIONS = [
  { width: REFLOW_WIDTH, percent: 100 },
  { width: 390, percent: 125 },
  { width: 390, percent: 150 },
] as const;

for (const { width, percent } of PAGE_WIDE_CONDITIONS) {
  test.describe(`ページ全体: 幅 ${width}px、ルートの文字 ${percent}%`, () => {
    test.use({ viewport: { width, height: 844 } });

    for (const pageCase of PAGES) {
      test(`${pageCase.path} が横にスクロールできない。`, async ({
        page,
        browserIssues,
      }) => {
        await openPage(page, pageCase, browserIssues);
        await setRootFontScale(page, percent);

        // 縦のスクロールバーの幅を含まない、表示領域の幅と比べる。
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
      });
    }
  });
}

/** ヘッダーを検査する範囲。サイト共通のヘッダーを、除外せずに含める。 */
const HEADER_SCOPE = { within: 'body > header', excludeSiteChrome: false };

/** ヘッダーを文字の拡大で検査する、画面の幅。幅 390px はメニューの配置、幅 768px は、広い画面の並びを折り返す配置を確かめる。 */
const HEADER_WIDTHS = [390, 768];

for (const width of HEADER_WIDTHS) {
  test.describe(`幅 ${width}px で、ルートの文字を 200% に拡大したヘッダー`, () => {
    test.use({ viewport: { width, height: 844 } });

    test('ブランドの下の段に折り返され、枠から出ず、表示領域に収まる。', async ({
      page,
      browserIssues,
    }) => {
      await openPage(page, pageCaseOf('/'), browserIssues);
      await setRootFontScale(page, 200);
      const header = page.getByRole('banner');

      const brand = await header
        .getByRole('link', { name: /MI-1222/ })
        .boundingBox();
      const nav = await header.locator('nav').boundingBox();
      if (brand === null || nav === null) {
        throw new Error('ブランドかナビゲーションが描画されていない。');
      }
      // ナビゲーションが、ブランドの下の段にある。
      expect(nav.y).toBeGreaterThanOrEqual(brand.y + brand.height - 1);
      // 折り返した中身が、ヘッダーの枠から出ていない。
      expect(
        await header.evaluate(
          (element) => element.scrollHeight - element.clientHeight,
        ),
      ).toBeLessThanOrEqual(0);
      expect(await findOverflowingElements(page, HEADER_SCOPE)).toEqual([]);
    });
  });
}

test.describe('幅 390px で、ルートの文字を 200% に拡大したヘッダーのメニュー', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Menu を開いても、表示領域に収まる。', async ({
    page,
    browserIssues,
  }) => {
    await openPage(page, pageCaseOf('/'), browserIssues);
    await setRootFontScale(page, 200);

    await page.getByRole('banner').locator('summary').click();
    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Works' }),
    ).toBeVisible();
    expect(await findOverflowingElements(page, HEADER_SCOPE)).toEqual([]);
  });
});
