/**
 * 主要ページの E2E テストが共有する、検査対象のページの一覧と、ページを開く手順。
 */
import { readdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { playgroundPath, playgrounds } from '../src/data/playgrounds';
import { extractProjectSlug, projects } from '../src/data/projects';
import { expect, type BrowserIssues } from './fixtures';

/** 検査するページ。 */
export interface PageCase {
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

/** Playground ごとの、読み込みの完了を示す文。 */
const PLAYGROUND_READY_TEXTS: Readonly<Record<string, string>> = {
  'fidelogic-vault': 'SDK の読み込みに成功。',
  sokuto: '事前計算の結果を表示中。',
};

/**
 * Playground の、読み込みの完了を示す文を返す。
 *
 * @param id Playground の id。
 * @returns 完了を示す文。
 * @throws 一覧に Playground を足して、`PLAYGROUND_READY_TEXTS` に足し忘れた場合。完了を待たずに検査が終わるのを防ぐ。
 */
function playgroundReadyText(id: string): string {
  const text = PLAYGROUND_READY_TEXTS[id];
  if (text === undefined) {
    throw new Error(
      `Playground '${id}' の完了を示す文が、e2e/pageCases.ts に無い。`,
    );
  }
  return text;
}

/** 存在しないパス。404 のページを返す。 */
export const MISSING_PATH = '/no-such-page/';

/** 記事の MDX がある制作物の id。ファイル名から拡張子を除いたもの。 */
export const articleIds = new Set(
  readdirSync(new URL('../src/content/projects/', import.meta.url)).map(
    (fileName) => fileName.replace(/\.mdx?$/, ''),
  ),
);

/** 詳細ページのある制作物と、その slug。ページの側と同じく、`link` から slug を取り出す。記事の無い制作物は、準備中のページになる。 */
export const linkedProjects = projects.flatMap((project) => {
  const slug = extractProjectSlug(project.link);
  return slug === null ? [] : [{ path: project.link as string, slug }];
});

/** 検査するページの一覧。Playground のページだけが、分離される。 */
export const PAGES: readonly PageCase[] = [
  { path: '/', status: 200, isolated: false },
  { path: '/history/', status: 200, isolated: false },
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
    readyText: playgroundReadyText(item.id),
  })),
  { path: MISSING_PATH, status: 404, isolated: false },
];

/** スマートフォンを想定した、狭い画面の大きさ。 */
export const MOBILE_VIEWPORT = { width: 390, height: 844 };

/** 正規表現の記号を、文字として一致するように逃がす。 */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * ページを開き、応答の状態を確かめ、読み込みの後に進む処理の完了を待つ。
 *
 * 演出のモジュールや記事の図は、読み込みの後に非同期で読み込まれる。
 * 通信が止まるまで待ち、遅延読み込みの iframe と画像 (記事の図) は画面に入れて読み込ませる。
 * 図は、画面の幅と入力の方式で iframe か静止画になるため、表示している方を対象にする。
 * これにより、それらの処理で起きたエラーも fixture の確認に含める。
 *
 * @param page 開くページ。
 * @param pageCase 検査するページ。
 * @param browserIssues 意図した 404 の読み込みの失敗を、確認から外すための記録。
 */
export async function openPage(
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

  for (const image of await page.locator('img:visible').all()) {
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        image.evaluate(
          (element: HTMLImageElement) =>
            element.complete && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
  }

  for (const frame of await page.locator('iframe:visible').all()) {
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
    // 同じ文が複数の場所に出るページ (狭い画面の状態の帯など) があるため、表示されている最初の 1 つを見る。
    await expect(
      page.getByText(readyText).filter({ visible: true }).first(),
    ).toBeVisible();
  }
}
