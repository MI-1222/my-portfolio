/**
 * Archify の図 (`/diagrams/`) を単独のページとして開いたときの E2E テスト。
 *
 * 図は記事から iframe で埋め込むほか、単独でも開ける。
 * 単独で開いたときのタブのアイコンと、エクスポートの動作を、Worker が付ける CSP のもとで確かめる。
 * 記事に埋め込んだときの、閲覧環境の注記の出し分けも確かめる。
 * CSP の違反とコンソールのエラーが無いことは、fixture がテストごとに確かめる。
 */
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
