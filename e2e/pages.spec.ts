/**
 * 主要ページの表示の E2E テスト。
 *
 * Worker の配信を通して各ページを開き、応答の状態、見出し、オリジンの分離の状態、
 * コンソールのエラーと CSP の違反が無いこと (fixture が確かめる)、狭い画面で横にはみ出さないことを検査する。
 */
import { readdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { playgroundPath, playgrounds } from '../src/data/playgrounds';
import { extractProjectSlug, projects } from '../src/data/projects';
import { THEMES } from '../src/scripts/theme';
import { expect, test, useStoredTheme, type BrowserIssues } from './fixtures';

/** 検査するページ。 */
interface PageCase {
  /** 開くパス。 */
  readonly path: string;
  /** 文書の応答の状態コード。 */
  readonly status: number;
  /** COOP / COEP によりオリジンが分離される (`crossOriginIsolated` が `true` になる) か。 */
  readonly isolated: boolean;
  /** 検索結果に載せない (`noindex`) ページか。記事の無い制作物の準備中のページが当たる。 */
  readonly noindex?: boolean;
  /**
   * 読み込みの後に非同期で進む処理の、完了を示す文。
   * 完了を待ってから検査を終えることで、その処理で起きたエラーも fixture の確認に含める。
   */
  readonly readyText?: string;
}

/** 存在しないパス。404 のページを返す。 */
const MISSING_PATH = '/no-such-page/';

/** 記事の MDX がある制作物の id。ファイル名から拡張子を除いたもの。 */
const articleIds = new Set(
  readdirSync(new URL('../src/content/projects/', import.meta.url)).map(
    (fileName) => fileName.replace(/\.mdx?$/, ''),
  ),
);

/** 詳細ページのある制作物と、その slug。ページの側と同じく、`link` から slug を取り出す。記事の無い制作物は、準備中のページになる。 */
const linkedProjects = projects.flatMap((project) => {
  const slug = extractProjectSlug(project.link);
  return slug === null ? [] : [{ path: project.link as string, slug }];
});

/** 検査するページの一覧。Playground のページだけが、分離される。 */
const PAGES: readonly PageCase[] = [
  { path: '/', status: 200, isolated: false },
  { path: '/history', status: 200, isolated: false },
  ...linkedProjects.map(({ path, slug }) => ({
    path,
    status: 200,
    isolated: false,
    noindex: !articleIds.has(slug),
  })),
  { path: '/playground/', status: 200, isolated: true },
  ...playgrounds.map((item) => ({
    path: playgroundPath(item.id),
    status: 200,
    isolated: true,
    readyText: 'SDK の読み込みに成功。',
  })),
  { path: MISSING_PATH, status: 404, isolated: false },
];

/** スマートフォンを想定した、狭い画面の大きさ。 */
const MOBILE_VIEWPORT = { width: 390, height: 844 };

/** 正規表現の記号を、文字として一致するように逃がす。 */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * ページを開き、応答の状態を確かめ、読み込みの後に進む処理の完了を待つ。
 *
 * 演出のモジュールや記事の図は、読み込みの後に非同期で読み込まれる。
 * 通信が止まるまで待ち、遅延読み込みの iframe (記事の図) は画面に入れて読み込ませる。
 * これにより、それらの処理で起きたエラーも fixture の確認に含める。
 *
 * @param page 開くページ。
 * @param pageCase 検査するページ。
 * @param browserIssues 意図した 404 の読み込みの失敗を、確認から外すための記録。
 */
async function openPage(
  page: Page,
  { path, status, readyText }: PageCase,
  browserIssues: BrowserIssues,
): Promise<void> {
  if (status === 404) {
    // 文書の要求の 404 を、ブラウザはコンソールのエラーとして出す。外すのは、このパスの文書の分に限る。
    browserIssues.ignore(
      new RegExp(`status of 404 .*\\(http://[^/]+${escapeRegExp(path)}\\)$`),
    );
  }
  const response = await page.goto(path, { waitUntil: 'networkidle' });
  expect(response?.status()).toBe(status);

  for (const frame of await page.locator('iframe').all()) {
    await frame.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        frame.evaluate((element: HTMLIFrameElement) => {
          const frameDocument = element.contentDocument;
          return (
            frameDocument !== null &&
            frameDocument.URL !== 'about:blank' &&
            frameDocument.readyState === 'complete'
          );
        }),
      )
      .toBe(true);
  }

  if (readyText !== undefined) {
    await expect(page.getByText(readyText)).toBeVisible();
  }
}

test('詳細ページの一覧に、記事のあるページと準備中のページの両方が含まれる。', () => {
  const withArticle = linkedProjects.filter(({ slug }) => articleIds.has(slug));
  const workInProgress = linkedProjects.filter(
    ({ slug }) => !articleIds.has(slug),
  );

  expect(withArticle.length).toBeGreaterThan(0);
  expect(workInProgress.length).toBeGreaterThan(0);
});

for (const theme of THEMES) {
  test.describe(`${theme} テーマ`, () => {
    test.beforeEach(async ({ context }) => {
      await useStoredTheme(context, theme);
    });

    for (const pageCase of PAGES) {
      test(`${pageCase.path} を表示できる。`, async ({
        page,
        browserIssues,
      }) => {
        await openPage(page, pageCase, browserIssues);

        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('h1').first()).toBeVisible();
        await expect(page).toHaveTitle(/\S/);
        expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(
          pageCase.isolated,
        );
        if (pageCase.noindex === true) {
          await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
            'content',
            /noindex/,
          );
        } else if (pageCase.status === 200) {
          await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
        }
      });
    }
  });
}

test.describe('狭い画面', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  for (const pageCase of PAGES) {
    test(`${pageCase.path} が横にはみ出さない。`, async ({
      page,
      browserIssues,
    }) => {
      await openPage(page, pageCase, browserIssues);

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
