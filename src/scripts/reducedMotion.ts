/**
 * 動きを減らす設定 (`prefers-reduced-motion: reduce`) の判定をまとめるモジュール。
 *
 * JS から `scrollIntoView` や `scrollTo` に `behavior: 'smooth'` を渡すと、CSS の `scroll-behavior` に関係なくスムーズにスクロールする。
 * スクロールの `behavior` は {@link getScrollBehavior} から受け取り、設定が reduce のときは即時に移動させる。
 * CSS 側の `scroll-behavior` は、`global.css` の reduced-motion のルールで `auto` に戻している。
 *
 * 最上位では DOM に触れない。`window.matchMedia` は呼び出しのたびに参照する。
 */

/** 動きを減らす設定を問うメディアクエリ。 */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** `window.matchMedia` の差し替え口。テストでは偽物を渡す。 */
export type MatchMedia = (query: string) => { matches: boolean };

/** ブラウザの `window.matchMedia` を呼ぶ。 */
const browserMatchMedia: MatchMedia = (query) => window.matchMedia(query);

/**
 * 動きを減らす設定が有効かを返す。
 *
 * 結果は保存せず、呼び出すたびに問い合わせる。閲覧中に OS の設定を変えても、次の呼び出しから従う。
 *
 * @param matchMedia メディアクエリの判定。省略時はブラウザの `window.matchMedia`。
 * @returns 設定が reduce なら `true`。
 */
export function prefersReducedMotion(
  matchMedia: MatchMedia = browserMatchMedia,
): boolean {
  return matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * スクロールの API に渡す `behavior` を返す。
 *
 * 設定が reduce なら `'auto'` を返す。`'auto'` はスクロールする領域の計算済みの `scroll-behavior` に従い、reduce では CSS が `auto` に戻すため即時に移動する。
 * `'instant'` は、ブラウザの対応を確かめていないため使わない (未対応の値を渡すと `TypeError` になる)。
 *
 * @param matchMedia メディアクエリの判定。省略時はブラウザの `window.matchMedia`。
 * @returns `scrollIntoView` などの `behavior` に渡す値。
 *
 * @example
 * ```ts
 * target.scrollIntoView({ behavior: getScrollBehavior() });
 * ```
 */
export function getScrollBehavior(
  matchMedia: MatchMedia = browserMatchMedia,
): ScrollBehavior {
  return prefersReducedMotion(matchMedia) ? 'auto' : 'smooth';
}
