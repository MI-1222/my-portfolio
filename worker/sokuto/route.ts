/**
 * ライブ推論の API のパスの判定と、Origin の検査。
 */

/** API のパスの接頭辞。 */
export const SOKUTO_API_PREFIX = '/api/sokuto';

/** API の種類。 */
export type SokutoEndpoint = 'status' | 'warmup' | 'judge';

/** パスの判定の結果。`null` は、この API のパスではないこと。 */
export type RouteMatch =
  | { readonly kind: 'match'; readonly endpoint: SokutoEndpoint }
  | { readonly kind: 'method_not_allowed'; readonly allow: 'GET' | 'POST' }
  | { readonly kind: 'not_found' };

/** API ごとの許可するメソッド。ここに無いパス (`/metrics`、`/v1/systemone/dag` など) は中継しない。 */
const ENDPOINTS: Readonly<
  Record<string, { endpoint: SokutoEndpoint; method: 'GET' | 'POST' }>
> = {
  [`${SOKUTO_API_PREFIX}/status`]: { endpoint: 'status', method: 'GET' },
  [`${SOKUTO_API_PREFIX}/warmup`]: { endpoint: 'warmup', method: 'POST' },
  [`${SOKUTO_API_PREFIX}/judge`]: { endpoint: 'judge', method: 'POST' },
};

/**
 * リクエストが、ライブ推論の API のどれにあたるかを判定する。
 *
 * @param method HTTP のメソッド。
 * @param pathname URL のパス部分。大文字と小文字、末尾のスラッシュを区別する。
 * @returns 一致した API、許可しないメソッド、未知のパス (`not_found`)。`/api/sokuto` の配下でなければ `null`。
 */
export function matchSokutoRoute(
  method: string,
  pathname: string,
): RouteMatch | null {
  if (
    pathname !== SOKUTO_API_PREFIX &&
    !pathname.startsWith(`${SOKUTO_API_PREFIX}/`)
  ) {
    return null;
  }
  const entry = Object.hasOwn(ENDPOINTS, pathname)
    ? ENDPOINTS[pathname]
    : undefined;
  if (entry === undefined) {
    return { kind: 'not_found' };
  }
  return method === entry.method
    ? { kind: 'match', endpoint: entry.endpoint }
    : { kind: 'method_not_allowed', allow: entry.method };
}

/**
 * Origin ヘッダーが、リクエスト先と同じオリジンかを検査する。
 *
 * - `POST` は、`Origin` が要る。無い、別のオリジン、`null` は拒否する。
 * - `GET` は、同一オリジンのリクエストが `Origin` を付けないため、無くてもよい。あれば同じオリジンに限る。
 *
 * @param request 検査するリクエスト。
 * @returns 許可するなら `true`。
 */
export function isOriginAllowed(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (origin === null) {
    return request.method === 'GET';
  }
  return origin === new URL(request.url).origin;
}
