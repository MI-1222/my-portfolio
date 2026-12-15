/**
 * アクセシビリティの E2E テスト。
 *
 * 主要ページを axe-core で検査し、WCAG 2.x の A / AA の違反が 0 件であることを確かめる。
 * テーマ (dark / light) と画面の幅 (デスクトップ / スマートフォン) の組み合わせごとに検査する。
 *
 * 次は検査の対象外とする。
 * - 記事の図 (Archify が生成した、別文書の iframe) の中身。生成物のため、サイトの側では直せない。
 *   iframe の要素自体に名前 (`title`) があることは、別に確かめる。
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { playgroundPath } from '../src/data/playgrounds';
import { THEMES } from '../src/scripts/theme';
import { expect, gotoHydrated, test, useStoredTheme } from './fixtures';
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
 * axe による検査を実行し、違反を人が読める文の一覧にして返す。
 *
 * @param page 検査するページ。
 * @returns 違反の規則名、影響、対象の要素の選択子を並べた文。違反が無ければ空。
 */
async function findViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags([...WCAG_TAGS])
    .exclude(DIAGRAM_FRAME_SELECTOR)
    .analyze();
  return results.violations.map(
    ({ id, impact, nodes }) =>
      `${id} (${impact ?? '影響不明'}): ${nodes
        .map(({ target }) => target.join(' '))
        .join(', ')}`,
  );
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
          // axe は検査のために、外部の CSS を fetch で先読みする。CSP の connect-src に阻まれて、次の 3 つを出す。サイトの問題ではない。
          browserIssues.ignore(/Couldn't load preload assets/);
          browserIssues.ignore(
            /Connecting to 'https:\/\/fonts\.googleapis\.com\/.*connect-src 'self'/,
          );
          browserIssues.ignore(
            /^csp: connect-src が https:\/\/fonts\.googleapis\.com\//,
          );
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
  browserIssues.ignore(/Couldn't load preload assets/);
  browserIssues.ignore(
    /Connecting to 'https:\/\/fonts\.googleapis\.com\/.*connect-src 'self'/,
  );
  browserIssues.ignore(
    /^csp: connect-src が https:\/\/fonts\.googleapis\.com\//,
  );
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
    browserIssues.ignore(/Couldn't load preload assets/);
    browserIssues.ignore(
      /Connecting to 'https:\/\/fonts\.googleapis\.com\/.*connect-src 'self'/,
    );
    browserIssues.ignore(
      /^csp: connect-src が https:\/\/fonts\.googleapis\.com\//,
    );
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto('/');
    await page.getByRole('banner').locator('summary').click();
    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Works' }),
    ).toBeVisible();

    expect(await findViolations(page)).toEqual([]);
  });
}
