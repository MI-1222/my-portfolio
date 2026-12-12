/**
 * 応答に付ける `X-Robots-Tag` の値の判定。
 *
 * 次の応答を検索結果に載せないようにする。robots.txt の `Disallow` は使わない。
 * `Disallow` にするとクローラーがページの描画に使う JS を取得できず、noindex の指示も読めなくなるためである。
 *
 * - 正とする公開ホスト以外 (`*.workers.dev`、プレビュー環境など) へのすべての応答。同じ内容が別の URL で載るのを防ぐ。
 * - `/diagrams/` の Archify の図。記事に iframe で埋め込む部品で、単独のページとしては載せない。
 *   埋め込んだ記事の内容としては評価されるよう、`indexifembedded` を付ける。
 * - `/demos/` の配布物 (JS、Wasm、ライセンスの表記)と、`/api/` の API の応答。
 *
 * `/diagrams/` と `/demos/` の接頭辞は `public/` のディレクトリ名と一致させる。`/api/` は Worker が返す API で、`public/` には無い。
 */

/** 単独のページとしては載せず、埋め込み先の内容としてだけ評価させるパスの接頭辞。 */
const EMBED_ONLY_PREFIXES: readonly string[] = ['/diagrams/'];

/** 検索結果に載せないパスの接頭辞。`/api/` はライブ推論の API。 */
const NOINDEX_PREFIXES: readonly string[] = ['/demos/', '/api/'];

/**
 * 応答に付ける `X-Robots-Tag` の値を返す。
 *
 * @param url リクエストの URL。
 * @param canonicalHost 正とする公開ホスト名 (例: `example.com`)。
 * @returns 付ける値。付けない場合は `null`。
 */
export function resolveRobotsTag(
  url: URL,
  canonicalHost: string,
): string | null {
  if (url.hostname !== canonicalHost) {
    return 'noindex';
  }
  if (EMBED_ONLY_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    return 'noindex, indexifembedded';
  }
  if (NOINDEX_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    return 'noindex';
  }
  return null;
}
