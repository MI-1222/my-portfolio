/**
 * ページの正規の URL (canonical、`og:url`) を組み立てる関数群。
 *
 * Worker の `html_handling: "auto-trailing-slash"` は、`/history` を `/history/` へ転送し、
 * 200 を返すのは末尾にスラッシュの付いた URL である。正規の URL もその形にそろえる。
 */

/**
 * HTML のページのパスを、末尾にスラッシュの付いた形にする。
 * ファイル (`/robots.txt` など) のパスは扱わない。スラッグに `.` を含むページも、ページとして扱うためである。
 *
 * @param pathname ページのパス。クエリとフラグメントを含めない。先頭の `/` が無ければ補う。
 * @returns 正規化したパス。
 */
export function toCanonicalPath(pathname: string): string {
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return path.endsWith('/') ? path : `${path}/`;
}

/**
 * サイト内のパスを、公開オリジンの絶対 URL にする。
 *
 * @param pathname `/` で始まるパス。
 * @param origin 公開オリジン (例: `https://example.com`)。末尾のスラッシュの有無は問わない。
 * @returns 絶対 URL の文字列。
 */
export function toAbsoluteUrl(pathname: string, origin: string): string {
  return new URL(pathname, origin).href;
}

/**
 * ページのパスから、正規の絶対 URL を作る。
 *
 * @param pathname `/` で始まるページのパス。
 * @param origin 公開オリジン。
 * @returns 末尾にスラッシュの付いた正規の URL。
 */
export function toCanonicalUrl(pathname: string, origin: string): string {
  return toAbsoluteUrl(toCanonicalPath(pathname), origin);
}
