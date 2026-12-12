/**
 * Wasm を実行するパスの判定。Worker のヘッダーの付与と、ブラウザのページ遷移の両方が使う。
 *
 * Worker は、このパスの応答にだけ、Wasm 用の CSP (`'wasm-unsafe-eval'`、`worker-src`) と
 * COOP / COEP / CORP を付ける。ヘッダーは文書の読み込み時にだけ効くため、
 * クライアントルーター (`ClientRouter`) で境界をまたいで遷移すると、遷移前の文書のヘッダーが残る。
 * ブラウザ側は {@link requiresDocumentLoad} で、境界をまたぐ遷移を通常の読み込みに切り替える。
 * Turnstile を使うパス (`isTurnstilePath`) は、CSP がさらに加わるため、その出入りも境界として扱う。
 */

/**
 * Wasm を実行するパスのルート。配下のすべてのパスが対象で、`/demos/<名前>/<版>/worker.js` を含む。
 */
export const WASM_PATH_ROOTS: readonly string[] = ['/playground', '/demos'];

/**
 * パスが Wasm を実行するパスの配下かを判定する。
 * `/playground-foo` のような、ルートを接頭辞に持つだけの別のパスは対象にしない。大文字と小文字は区別する。
 *
 * @param pathname URL のパス部分。
 * @returns 対象なら `true`。
 */
export function isWasmPath(pathname: string): boolean {
  return WASM_PATH_ROOTS.some(
    (root) => pathname === root || pathname.startsWith(`${root}/`),
  );
}

/**
 * Turnstile を読み込むパスのルート (sokuto の Playground)。Worker は、このパスの応答にだけ、専用の CSP
 * (`challenges.cloudflare.com` を `script-src`、`frame-src`、`connect-src` に足し、
 * `connect-src` には WASM モードのモデルの取得先 (Hugging Face Hub) も足す) を付ける。
 */
export const TURNSTILE_PATH_ROOTS: readonly string[] = ['/playground/sokuto'];

/**
 * パスが Turnstile を読み込むパスの配下かを判定する。
 * `/playground/sokuto-foo` のような、ルートを接頭辞に持つだけの別のパスは対象にしない。大文字と小文字は区別する。
 *
 * @param pathname URL のパス部分。
 * @returns 対象なら `true`。
 */
export function isTurnstilePath(pathname: string): boolean {
  return TURNSTILE_PATH_ROOTS.some(
    (root) => pathname === root || pathname.startsWith(`${root}/`),
  );
}

/**
 * ページ遷移で、文書を読み込み直す必要があるかを判定する。
 *
 * 遷移元と遷移先の一方だけが Wasm を実行するパス、または Turnstile を読み込むパスの場合に、読み込み直す。
 * 後者は、Playground の中でも、sokuto のページにだけ Turnstile 用の CSP が付くため。
 * 読み込み直さないと、Playground に入るときは Wasm 用のヘッダーが付かず、
 * Playground から出るときは COEP と緩い CSP が残る。
 * 判定するのはリダイレクトの前の遷移先である。境界をまたぐリダイレクトを足す場合は、判定の場所を見直す。
 *
 * @param from 遷移元の URL。
 * @param to 遷移先の URL。
 * @returns 読み込み直す必要があれば `true`。
 */
export function requiresDocumentLoad(from: URL, to: URL): boolean {
  return (
    isWasmPath(from.pathname) !== isWasmPath(to.pathname) ||
    isTurnstilePath(from.pathname) !== isTurnstilePath(to.pathname)
  );
}
