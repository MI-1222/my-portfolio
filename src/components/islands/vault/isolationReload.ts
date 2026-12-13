/**
 * Playground を COOP / COEP と Wasm 用の CSP を伴わずに開いた場合の、1 回だけの再読み込みの判定。
 *
 * クライアントルーターによるページ遷移では、遷移先の応答のヘッダーが適用されない。
 * 境界をまたぐ遷移は `Layout.astro` が通常の読み込みに切り替えるため、ここは切り替えが効かなかった場合の備えである。
 * `'wasm-unsafe-eval'` の無い共通の CSP が残ったままでは `vault.wasm` をコンパイルできないため、ヘッダー付きで読み込み直す。
 * SDK は COOP / COEP を必要としないが、Wasm 用の CSP と同じ経路で付くため、`crossOriginIsolated` を Wasm 用の CSP の有無の目印にする。
 * ヘッダーを付けない開発サーバーでの無限の再読み込みを避けるため、試行は 1 回に限る。
 */

/** 再読み込みを 1 回だけ試したことを残す `sessionStorage` のキー。 */
export const RELOAD_FLAG_KEY = 'vault-playground-isolation-reload';

/** 判定に使う `sessionStorage` の操作。 */
export type ReloadFlagStorage = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
>;

/**
 * 再読み込みが要るかを判定し、試行の印を更新する。
 *
 * - 分離されていれば、印を消して `false` を返す。次に分離されずに開いたときに、また 1 回試せる。
 * - 分離されておらず、印が無ければ、印を付けて `true` を返す。
 * - 印があれば、試行済みのため `false` を返す。
 * - ストレージが使えない (取得か操作で例外を投げる) 場合は、印を残せず無限に再読み込みしうるため `false` を返す。
 *
 * @param crossOriginIsolated `window.crossOriginIsolated` の値。
 * @param getStorage 印を残すストレージを返す関数。画面では `sessionStorage` を返す。取得自体が例外を投げうるため、関数で受け取る。
 * @returns 再読み込みを始めるべき場合は `true`。
 */
export function shouldReloadForIsolation(
  crossOriginIsolated: boolean,
  getStorage: () => ReloadFlagStorage,
): boolean {
  try {
    const storage = getStorage();
    if (crossOriginIsolated) {
      storage.removeItem(RELOAD_FLAG_KEY);
      return false;
    }
    if (storage.getItem(RELOAD_FLAG_KEY) !== null) {
      return false;
    }
    storage.setItem(RELOAD_FLAG_KEY, '1');
    return true;
  } catch {
    return false;
  }
}
