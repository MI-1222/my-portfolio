/**
 * `/robots.txt` の本文の組み立て。
 *
 * クロールはすべて許可し、sitemap の位置だけを示す。検索結果に載せないパス (図、配布物、
 * 正とするホスト以外) は、`Disallow` ではなく Worker の `X-Robots-Tag` で指示する。
 * `Disallow` にすると、クローラーがページの描画に使う JS を取得できず、noindex の指示も読めなくなるためである。
 */

/**
 * robots.txt の本文を作る。
 *
 * @param sitemapUrl sitemap の索引の絶対 URL。
 * @returns 末尾に改行の付いた本文。
 */
export function buildRobotsTxt(sitemapUrl: string): string {
  return ['User-agent: *', 'Allow: /', '', `Sitemap: ${sitemapUrl}`, ''].join(
    '\n',
  );
}
