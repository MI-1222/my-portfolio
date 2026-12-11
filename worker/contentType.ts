/**
 * 応答の `Content-Type` の補正。
 *
 * Static Assets は、本番と PR のプレビュー環境で、`.txt` を `charset` の無い `text/plain` で返した。
 * 2026-12-11 に確認した。`wrangler dev` では `charset=utf-8` が付く。
 * `/llms.txt` は日本語を含むため、文字コードの指定が無いと、ブラウザや取得するツールによっては文字化けする。
 * 出力するテキストはすべて UTF-8 なので、`charset` の無い `text/plain` に `utf-8` を補う。
 * `public/` に UTF-8 以外のテキスト (配布物のライセンスの表記など) を置く場合は、この前提を見直す。
 */

/**
 * `charset` の無い `text/plain` の値に、`charset=utf-8` を補う。
 * ほかの MIME タイプと、`charset` が付いている値は変えない。
 *
 * @param contentType 応答の `Content-Type` の値。無ければ `null`。
 * @returns 補った値。変えない場合は受け取った値をそのまま返す。
 */
export function withTextCharset(contentType: string | null): string | null {
  if (contentType === null) {
    return null;
  }
  const [mediaType, ...parameters] = contentType.split(';');
  if (mediaType.trim().toLowerCase() !== 'text/plain') {
    return contentType;
  }
  const hasCharset = parameters.some((parameter) =>
    parameter.trim().toLowerCase().startsWith('charset='),
  );
  return hasCharset ? contentType : `${contentType}; charset=utf-8`;
}
