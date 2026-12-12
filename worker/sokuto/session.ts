/**
 * セッションの Cookie と、Worker の設定値の読み取り。
 *
 * Cookie には、推測できないセッション ID (64 文字の小文字の 16 進数) だけを入れる。
 * 残りの回数などは Durable Object が持ち、Cookie を再送しても回数は戻らない。
 */

/** セッション ID の形。 */
const SESSION_ID_PATTERN = /^[0-9a-f]{64}$/u;

/**
 * セッションの Cookie の名前。
 * https では `__Host-` を付ける (Secure、Path=/、Domain 無しを、ブラウザが強制する)。
 * 手元の開発サーバー (http) では、Secure の Cookie を受け付けないブラウザがあるため、付けない。
 *
 * @param secure https で配信しているか。
 * @returns Cookie の名前。
 */
export function sessionCookieName(secure: boolean): string {
  return secure ? '__Host-sokuto_session' : 'sokuto_session';
}

/** Cookie の共通の属性。 */
function attributes(secure: boolean, maxAgeSeconds: number): string {
  return `Max-Age=${maxAgeSeconds}; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict`;
}

/**
 * セッションを設定する `Set-Cookie` の値を作る。
 *
 * @param sessionId セッション ID。
 * @param secure https で配信しているか。
 * @param maxAgeSeconds 有効期間 (秒)。切り上げて整数にする。
 * @returns `Set-Cookie` の値。
 */
export function buildSessionCookie(
  sessionId: string,
  secure: boolean,
  maxAgeSeconds: number,
): string {
  return `${sessionCookieName(secure)}=${sessionId}; ${attributes(secure, Math.ceil(maxAgeSeconds))}`;
}

/**
 * セッションの Cookie を消す `Set-Cookie` の値を作る。
 *
 * @param secure https で配信しているか。
 * @returns `Set-Cookie` の値。
 */
export function buildClearCookie(secure: boolean): string {
  return `${sessionCookieName(secure)}=; ${attributes(secure, 0)}`;
}

/**
 * リクエストの Cookie から、セッション ID を取り出す。形が正しくない値は、無いものとして扱う。
 *
 * @param request リクエスト。
 * @param secure https で配信しているか (Cookie の名前が変わる)。
 * @returns セッション ID。無ければ `undefined`。
 */
export function parseSessionId(
  request: Request,
  secure: boolean,
): string | undefined {
  const header = request.headers.get('Cookie');
  if (header === null) {
    return undefined;
  }
  const name = sessionCookieName(secure);
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) {
      continue;
    }
    const value = part.slice(separator + 1).trim();
    return SESSION_ID_PATTERN.test(value) ? value : undefined;
  }
  return undefined;
}

/**
 * 停止スイッチ (`SOKUTO_LIVE_ENABLED`) の値を読む。文字列の `true` のときだけ有効とする。
 * 未設定や、それ以外の値 (`1`、`TRUE`、前後に空白のある値を含む) は無効とする (停止側に倒す)。
 *
 * @param value 変数の値。
 * @returns ライブ推論を受け付けるなら `true`。
 */
export function isLiveEnabled(value: string | undefined): boolean {
  return value === 'true';
}

/**
 * Cloud Run のサービスの URL を整える。末尾のスラッシュを除く。
 * https の URL に限る。手元の確認用の偽のサーバーに向けるため、localhost と 127.0.0.1 だけは http も許す。
 * パス、クエリ、フラグメント、認証情報を含む値は受け付けない。
 *
 * @param value 変数の値。
 * @returns 整えた URL。使えない値なら `undefined`。
 */
export function normalizeCloudRunUrl(
  value: string | undefined,
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return undefined;
  }
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  const schemeAllowed =
    url.protocol === 'https:' || (url.protocol === 'http:' && isLocal);
  const hasExtra =
    (url.pathname !== '/' && url.pathname !== '') ||
    url.search !== '' ||
    url.hash !== '' ||
    url.username !== '' ||
    url.password !== '';
  if (!schemeAllowed || hasExtra) {
    return undefined;
  }
  return url.origin;
}
