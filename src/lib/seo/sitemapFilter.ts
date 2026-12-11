/**
 * sitemap から noindex のページを外すための判定。`astro.config.mjs` の `@astrojs/sitemap` の `filter` に使う。
 *
 * どのページが noindex か (準備中の記事など) は、各ページが `Layout` に渡す `noindex` だけで決める。
 * 設定ファイルで同じ条件を組み立て直すと判定が 2 か所に分かれるため、
 * ビルドした HTML の `<meta name="robots">` を読んで判定する。
 * `@astrojs/sitemap` は、HTML の書き出しの後 (`astro:build:done`) に `filter` を呼ぶ。
 */
import { readFileSync } from 'node:fs';

/** `<meta>` 要素を 1 つずつ取り出す正規表現。 */
const META_TAG_PATTERN = /<meta\s[^>]*>/gi;

/**
 * 要素の文字列から、属性の値を取り出す。
 *
 * @param tag `<meta ...>` の文字列。
 * @param name 属性名。
 * @returns 属性の値。無ければ `null`。
 */
function readAttribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, 'i').exec(tag);
  return match ? match[2] : null;
}

/**
 * HTML に、noindex を指示する `<meta name="robots">` があるかを判定する。
 *
 * @param html ページの HTML。
 * @returns noindex の指示があれば `true`。
 */
export function hasNoindexMeta(html: string): boolean {
  for (const tag of html.match(META_TAG_PATTERN) ?? []) {
    if (readAttribute(tag, 'name')?.toLowerCase() !== 'robots') {
      continue;
    }
    const directives = (readAttribute(tag, 'content') ?? '')
      .split(',')
      .map((directive) => directive.trim().toLowerCase());
    if (directives.includes('noindex') || directives.includes('none')) {
      return true;
    }
  }
  return false;
}

/**
 * ページの URL から、ビルドの出力先での HTML のファイルの相対パスを求める。
 * Astro の既定の `build.format: 'directory'` を前提に、`/a/b/` は `a/b/index.html` とする。
 *
 * @param pageUrl ページの絶対 URL。
 * @returns 出力先からの相対パス。
 */
export function builtHtmlPath(pageUrl: string): string {
  const pathname = decodeURIComponent(new URL(pageUrl).pathname);
  const directory = pathname.endsWith('/') ? pathname : `${pathname}/`;
  return `${directory.slice(1)}index.html`;
}

/**
 * sitemap に載せるページかを判定する関数を作る。
 * HTML のファイルが見つからない場合は、出力先の前提が崩れているため、例外を投げてビルドを止める。
 *
 * @param outDir ビルドの出力先のディレクトリの URL (末尾にスラッシュを付ける)。
 * @returns ページの URL を受け取り、載せるなら `true` を返す関数。
 */
export function createSitemapFilter(outDir: URL): (pageUrl: string) => boolean {
  return (pageUrl) => {
    const htmlFile = new URL(builtHtmlPath(pageUrl), outDir);
    let html: string;
    try {
      html = readFileSync(htmlFile, 'utf-8');
    } catch (error) {
      throw new Error(
        `sitemap の判定で、${pageUrl} の HTML (${htmlFile.pathname}) を読めませんでした。`,
        { cause: error },
      );
    }
    return !hasNoindexMeta(html);
  };
}
