/**
 * アクセシビリティの E2E テスト。
 *
 * 主要ページを axe-core で検査し、WCAG 2.x の A / AA の違反が 0 件であることを確かめる。
 * テーマ (dark / light) と画面の幅 (デスクトップ / スマートフォン) の組み合わせごとに検査する。
 * 開いた状態のうち、直していない違反があるものは、その違反だけであることを確かめる。
 *
 * 次は検査の対象外とする。
 * - 記事の図 (Archify が生成した、別文書の iframe) の中身。生成物のため、サイトの側では直せない。
 *   iframe の要素自体に名前 (`title`) があることは、別に確かめる。
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { playgroundPath } from '../src/data/playgrounds';
import { THEMES } from '../src/scripts/theme';
import {
  expect,
  gotoHydrated,
  test,
  useStoredTheme,
  type BrowserIssues,
} from './fixtures';
import { SOKUTO_DIAGRAM_COUNT, waitForMermaidRendered } from './mermaid';
import { MOBILE_VIEWPORT, PAGES, openPage } from './pageCases';

/** 検査する WCAG の規則の分類。A と AA を、2.0 から 2.2 まで含める。 */
const WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
] as const;

/** 検査から外す、記事の図の iframe の選択子。 */
const DIAGRAM_FRAME_SELECTOR = '.archify-iframe';

/** デスクトップを想定した、広い画面の大きさ。 */
const DESKTOP_VIEWPORT = { width: 1280, height: 720 };

/** 検査する画面の大きさ。 */
const VIEWPORTS = [
  { name: 'デスクトップ', size: DESKTOP_VIEWPORT },
  { name: 'スマートフォン', size: MOBILE_VIEWPORT },
] as const;

/**
 * axe の検査に伴うコンソールのエラーを、確認の対象から外す。
 * axe は検査のために外部の CSS を fetch で先読みし、CSP の connect-src に阻まれて 3 つのエラーを出す。サイトの問題ではない。
 *
 * @param browserIssues ページの問題の記録。
 */
function ignoreAxePreload(browserIssues: BrowserIssues): void {
  browserIssues.ignore(/Couldn't load preload assets/);
  browserIssues.ignore(
    /Connecting to 'https:\/\/fonts\.googleapis\.com\/.*connect-src 'self'/,
  );
  browserIssues.ignore(
    /^csp: connect-src が https:\/\/fonts\.googleapis\.com\//,
  );
}

/** axe が返す違反の 1 件。 */
type Violation = Awaited<
  ReturnType<AxeBuilder['analyze']>
>['violations'][number];

/**
 * axe による検査を実行する。
 *
 * @param page 検査するページ。
 * @returns 違反の一覧。
 */
async function analyze(page: Page): Promise<Violation[]> {
  const results = await new AxeBuilder({ page })
    .withTags([...WCAG_TAGS])
    .exclude(DIAGRAM_FRAME_SELECTOR)
    .analyze();
  return results.violations;
}

/** 違反を、規則名、影響、対象の要素の選択子を並べた、人が読める文にする。 */
function describeViolation({ id, impact, nodes }: Violation): string {
  return `${id} (${impact ?? '影響不明'}): ${nodes
    .map(({ target }) => target.join(' '))
    .join(', ')}`;
}

/**
 * axe による検査を実行し、違反を人が読める文の一覧にして返す。
 *
 * @param page 検査するページ。
 * @returns 違反ごとの文。違反が無ければ空。
 */
async function findViolations(page: Page): Promise<string[]> {
  return (await analyze(page)).map(describeViolation);
}

/**
 * 違反が、直していない既知の 1 種類だけであることを確かめる。
 * ほかの規則の違反と、同じ規則でも別の要素の違反は失敗にする。
 * 既知の違反の対象が減った場合も失敗にするため、直したときは違反が 0 件の検査へ置き換える。
 *
 * @param page 検査するページ。
 * @param known 既知の違反の規則名、対象の要素に一致する選択子、対象の要素の数。
 */
async function expectOnlyKnownViolation(
  page: Page,
  known: {
    readonly rule: string;
    readonly selector: string;
    readonly count: number;
  },
): Promise<void> {
  const violations = await analyze(page);
  expect(
    violations.filter(({ id }) => id !== known.rule).map(describeViolation),
  ).toEqual([]);

  const targets = violations
    .filter(({ id }) => id === known.rule)
    .flatMap(({ nodes }) => nodes.map(({ target }) => target.join(' ')));
  expect(targets, `既知の違反 (${known.rule}) の対象`).toHaveLength(
    known.count,
  );
  for (const target of targets) {
    expect(
      await page
        .locator(target)
        .evaluate(
          (element, selector) => element.matches(selector),
          known.selector,
        ),
      `${known.rule} の対象 (${target})`,
    ).toBe(true);
  }
}

for (const theme of THEMES) {
  for (const { name, size } of VIEWPORTS) {
    test.describe(`${theme} テーマ、${name}の幅`, () => {
      // トップの演出の途中の色を、コントラストの検査が拾わないようにする。
      test.use({ viewport: size, reducedMotion: 'reduce' });

      test.beforeEach(async ({ context }) => {
        await useStoredTheme(context, theme);
      });

      for (const pageCase of PAGES) {
        test(`${pageCase.path} に、WCAG の違反が無い。`, async ({
          page,
          browserIssues,
        }) => {
          ignoreAxePreload(browserIssues);
          await openPage(page, pageCase, browserIssues);

          expect(await findViolations(page)).toEqual([]);
        });
      }
    });
  }
}

test('ライブ推論の画面 (入力欄と入力の誤りの表示) に、WCAG の違反が無い。', async ({
  page,
  browserIssues,
}) => {
  ignoreAxePreload(browserIssues);
  // 準備完了の状態を模した応答。通信は Worker に届かない。
  await page.route('**/api/sokuto/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        turnstileSiteKey: '1x00000000000000000000AA',
        session: { remainingJudges: 20, expiresAt: Date.now() + 600_000 },
        instance: { phase: 'ready' },
        dailyJudgesExhausted: false,
      }),
    }),
  );
  await gotoHydrated(page, playgroundPath('sokuto'));
  await page
    .locator('label')
    .filter({ hasText: /^ライブ推論/u })
    .click();
  await expect(page.getByTestId('live-state')).toHaveText('準備完了');
  // 入力の誤りを出して、その表示も検査する。
  await page.getByLabel('State').fill('');
  await page.getByRole('button', { name: '判定する' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  expect(await findViolations(page)).toEqual([]);
});

test('記事の図の iframe が、すべて名前を持つ。', async ({
  page,
  browserIssues,
}) => {
  const diagramPages = PAGES.filter(({ path }) =>
    path.startsWith('/projects/'),
  );
  let frameCount = 0;
  for (const pageCase of diagramPages) {
    await openPage(page, pageCase, browserIssues);
    const titles = await page
      .locator(DIAGRAM_FRAME_SELECTOR)
      .evaluateAll((frames) =>
        frames.map((frame) => frame.getAttribute('title')?.trim() ?? ''),
      );
    frameCount += titles.length;
    for (const title of titles) {
      expect(title).not.toBe('');
    }
  }
  expect(frameCount).toBeGreaterThan(0);
});

for (const theme of THEMES) {
  test(`${theme} テーマで、メニューを開いたヘッダーに、WCAG の違反が無い。`, async ({
    page,
    context,
    browserIssues,
  }) => {
    await useStoredTheme(context, theme);
    ignoreAxePreload(browserIssues);
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto('/');
    await page.getByRole('banner').locator('summary').click();
    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Works' }),
    ).toBeVisible();

    expect(await findViolations(page)).toEqual([]);
  });
}

for (const theme of THEMES) {
  test(`${theme} テーマで、検索結果が 0 件のコマンドパレットの WCAG の違反は、既知の 1 種類だけである。`, async ({
    page,
    context,
    browserIssues,
  }) => {
    await useStoredTheme(context, theme);
    ignoreAxePreload(browserIssues);
    // 開く動きの途中の色を、コントラストの検査が拾わないようにする。
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await gotoHydrated(page, '/');
    await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));
    const palette = page.getByRole('dialog', { name: 'コマンドパレット' });
    await palette.getByRole('combobox').fill('zzzz-no-match');
    await expect(
      palette.getByText('一致する項目が見つかりませんでした。'),
    ).toBeVisible();
    await expect(palette.getByRole('option')).toHaveCount(0);

    // 0 件の文を listbox の中に置いているため、option の無い listbox になる。
    await expectOnlyKnownViolation(page, {
      rule: 'aria-required-children',
      selector: '#cmdk-list',
      count: 1,
    });
  });

  test(`${theme} テーマで、Mermaid の図をコードの表示にした記事の WCAG の違反は、既知の 1 種類だけである。`, async ({
    page,
    context,
    browserIssues,
  }) => {
    await useStoredTheme(context, theme);
    ignoreAxePreload(browserIssues);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/projects/sokuto/');
    await waitForMermaidRendered(page, SOKUTO_DIAGRAM_COUNT);
    const toggles = page.getByRole('button', {
      name: '図とコードを切り替える',
    });
    await expect(toggles).toHaveCount(SOKUTO_DIAGRAM_COUNT);
    // 押すとボタンの名前が変わるため、先頭から順に、残っている方を押す。
    for (let index = 0; index < SOKUTO_DIAGRAM_COUNT; index += 1) {
      await toggles.first().click();
    }
    await expect(
      page.getByRole('button', { name: '図に切り替え' }),
    ).toHaveCount(SOKUTO_DIAGRAM_COUNT);

    // コードの表示の枠は、横にスクロールするが、キーボードのフォーカスを受けない。
    // 違反になるのは、中身が横にあふれている枠である。
    const codeFrame = '.mermaid-block > div:has(> pre)';
    const overflowing = await page
      .locator(codeFrame)
      .evaluateAll(
        (frames) =>
          frames.filter((frame) => frame.scrollWidth > frame.clientWidth)
            .length,
      );
    expect(overflowing).toBeGreaterThan(0);
    await expectOnlyKnownViolation(page, {
      rule: 'scrollable-region-focusable',
      selector: codeFrame,
      count: overflowing,
    });
  });
}
