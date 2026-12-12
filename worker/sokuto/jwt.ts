/**
 * サービスアカウントの鍵による JWT (RS256) の署名と、Cloud Run を呼ぶための ID トークンの取得。
 *
 * Google のトークンエンドポイントへ、サービスアカウントの JWT (`target_audience` に Cloud Run の URL を指定) を送ると、
 * その URL を宛先とする ID トークンに交換される。署名には Web Crypto を使い、依存を足さない。
 * 読み込んだ鍵 (`CryptoKey`) と、取得した ID トークンは、isolate のグローバル変数に置いて使い回す。
 * エラーの文には、鍵、トークン、応答の本文を含めない。
 */

/** Google のトークンエンドポイントの既定の URL。鍵の JSON に `token_uri` が無いときに使う。 */
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';

/** JWT の有効期間 (秒)。Google が受け付ける上限である 1 時間にする。 */
const JWT_LIFETIME_SECONDS = 3600;

/** ID トークンの期限より、この時間 (ミリ秒) だけ早く交換し直す。 */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

/** トークンのエンドポイントの応答を待つ上限 (ミリ秒)。決着しない交換が、以後の呼び出しをすべて止めないようにする。 */
const EXCHANGE_TIMEOUT_MS = 10_000;

/** サービスアカウントの鍵が使えないことを表す。設定の誤りであり、再試行しても直らない。 */
export class ServiceAccountKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServiceAccountKeyError';
  }
}

/** ID トークンの取得に失敗したことを表す。通信の失敗と、トークンのエンドポイントの異常な応答を含む。 */
export class IdTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IdTokenError';
  }
}

/** サービスアカウントの鍵のうち、署名に使う項目。 */
export interface ServiceAccountKey {
  /** サービスアカウントのメールアドレス。 */
  readonly clientEmail: string;
  /** PKCS#8 の PEM (`BEGIN PRIVATE KEY`)。 */
  readonly privateKeyPem: string;
  /** 鍵の ID。JWT のヘッダーの `kid` になる。 */
  readonly keyId?: string;
  /** トークンのエンドポイントの URL。 */
  readonly tokenUri: string;
}

/** `fetch` の形。テストで差し替える。 */
export type FetchLike = (
  url: string | URL,
  init?: RequestInit,
) => Promise<Response>;

/**
 * バイト列または文字列 (UTF-8) を、パディング無しの Base64URL にする。
 *
 * @param input 符号化する値。
 * @returns Base64URL の文字列。
 */
export function base64urlEncode(input: string | Uint8Array): string {
  const bytes =
    typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/u, '');
}

/**
 * Base64URL の文字列を、UTF-8 の文字列に復号する。パディングの有無は問わない。
 *
 * @param input Base64URL の文字列。
 * @returns 復号した文字列。
 */
export function base64urlDecodeToString(input: string): string {
  const base64 = input.replaceAll('-', '+').replaceAll('_', '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * PKCS#8 の PEM を DER に直す。
 *
 * @param pem `-----BEGIN PRIVATE KEY-----` で始まる PEM。改行は LF と CRLF のどちらでもよい。
 * @returns DER のバイト列。
 * @throws {ServiceAccountKeyError} PKCS#8 の PEM でない場合 (PKCS#1 の `RSA PRIVATE KEY` を含む)。
 */
export function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const match =
    /^\s*-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----\s*$/u.exec(
      pem,
    );
  const body = match?.[1]?.replace(/\s+/gu, '') ?? '';
  if (body === '' || !/^[A-Za-z0-9+/]+={0,2}$/u.test(body)) {
    throw new ServiceAccountKeyError(
      'サービスアカウントの鍵が、PKCS#8 の PEM として読めません。',
    );
  }
  try {
    return Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
  } catch {
    throw new ServiceAccountKeyError(
      'サービスアカウントの鍵が、PKCS#8 の PEM として読めません。',
    );
  }
}

/**
 * ID トークンの交換に使う JWT のクレームを組み立てる。
 *
 * @param input.clientEmail サービスアカウントのメールアドレス。`iss` と `sub` になる。
 * @param input.tokenUri トークンのエンドポイントの URL。`aud` になる。
 * @param input.audience ID トークンの宛先 (Cloud Run のサービスの URL)。`target_audience` になる。
 * @param input.nowSeconds 現在時刻 (秒)。小数は切り捨てる。
 * @returns クレーム。`exp` は発行の 1 時間後。
 */
export function buildIdTokenClaims(input: {
  clientEmail: string;
  tokenUri: string;
  audience: string;
  nowSeconds: number;
}): {
  iss: string;
  sub: string;
  aud: string;
  target_audience: string;
  iat: number;
  exp: number;
} {
  const iat = Math.floor(input.nowSeconds);
  return {
    iss: input.clientEmail,
    sub: input.clientEmail,
    aud: input.tokenUri,
    target_audience: input.audience,
    iat,
    exp: iat + JWT_LIFETIME_SECONDS,
  };
}

/** 読み込んだ署名用の鍵。PEM ごとに 1 度だけ読み込み、isolate の間で使い回す。失敗は残さない。 */
const signingKeyCache = new Map<string, Promise<CryptoKey>>();

/** 署名用の鍵を読み込む。同じ PEM は取り込みを繰り返さない。失敗した読み込みは覚えない。 */
function loadSigningKey(pem: string): Promise<CryptoKey> {
  const cached = signingKeyCache.get(pem);
  if (cached !== undefined) {
    return cached;
  }
  if (signingKeyCache.size >= 4) {
    signingKeyCache.clear();
  }
  const loading = crypto.subtle
    .importKey(
      'pkcs8',
      pemToDer(pem),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    .catch(() => {
      signingKeyCache.delete(pem);
      throw new ServiceAccountKeyError(
        'サービスアカウントの鍵を署名に使えません。',
      );
    });
  signingKeyCache.set(pem, loading);
  return loading;
}

/**
 * クレームに RS256 で署名し、JWT を返す。
 *
 * @param input.claims JWT のクレーム。
 * @param input.privateKeyPem PKCS#8 の PEM。
 * @param input.keyId 鍵の ID。あればヘッダーの `kid` に入れる。
 * @returns `header.payload.signature` の形の JWT。
 * @throws {ServiceAccountKeyError} 鍵を読み込めない場合。
 */
export async function signJwt(input: {
  claims: Record<string, unknown>;
  privateKeyPem: string;
  keyId?: string;
}): Promise<string> {
  const key = await loadSigningKey(input.privateKeyPem);
  const header: Record<string, string> = { alg: 'RS256', typ: 'JWT' };
  if (input.keyId !== undefined) {
    header.kid = input.keyId;
  }
  const signingInput = `${base64urlEncode(JSON.stringify(header))}.${base64urlEncode(JSON.stringify(input.claims))}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64urlEncode(new Uint8Array(signature))}`;
}

/**
 * サービスアカウントの鍵の JSON を読み、署名に使う項目を取り出す。
 *
 * @param text 鍵の JSON の文字列。シークレットから読んだ値。
 * @returns 署名に使う項目。`token_uri` が無ければ Google の既定の URL になる。
 * @throws {ServiceAccountKeyError} 未設定、JSON でない、または必要な項目が文字列でない場合。
 */
export function parseServiceAccountKey(
  text: string | undefined,
): ServiceAccountKey {
  if (text === undefined || text === '') {
    throw new ServiceAccountKeyError('サービスアカウントの鍵が未設定です。');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ServiceAccountKeyError(
      'サービスアカウントの鍵が JSON として読めません。',
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ServiceAccountKeyError(
      'サービスアカウントの鍵が JSON のオブジェクトではありません。',
    );
  }
  const record = parsed as Record<string, unknown>;
  const { client_email, private_key, private_key_id, token_uri } = record;
  if (typeof client_email !== 'string' || client_email === '') {
    throw new ServiceAccountKeyError(
      'サービスアカウントの鍵に client_email がありません。',
    );
  }
  if (typeof private_key !== 'string' || private_key === '') {
    throw new ServiceAccountKeyError(
      'サービスアカウントの鍵に private_key がありません。',
    );
  }
  if (
    token_uri !== undefined &&
    (typeof token_uri !== 'string' || token_uri === '')
  ) {
    throw new ServiceAccountKeyError(
      'サービスアカウントの鍵の token_uri が文字列ではありません。',
    );
  }
  return {
    clientEmail: client_email,
    privateKeyPem: private_key,
    keyId: typeof private_key_id === 'string' ? private_key_id : undefined,
    tokenUri: token_uri ?? DEFAULT_TOKEN_URI,
  };
}

/**
 * ID トークンの有効期限 (ミリ秒) を読む。署名は検証しない (交換の応答の値を、期限の管理にだけ使う)。
 *
 * @param token JWT の形の ID トークン。
 * @returns 有効期限のエポックミリ秒。読めなければ `undefined`。
 */
function readExpiryMs(token: string): number | undefined {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return undefined;
  }
  try {
    const payload: unknown = JSON.parse(base64urlDecodeToString(parts[1]));
    if (typeof payload !== 'object' || payload === null) {
      return undefined;
    }
    const { exp } = payload as { exp?: unknown };
    return typeof exp === 'number' && Number.isFinite(exp)
      ? exp * 1000
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * ID トークンを取得して使い回す提供元を作る。
 *
 * - 期限の 5 分前までは、取得済みのトークンを返す。
 * - 交換の最中に呼ばれたら、同じ交換の結果を待つ (トークンのエンドポイントを 1 度しか呼ばない)。
 * - 交換の応答は 10 秒まで待つ。失敗は覚えず、次の呼び出しで交換し直す。
 * - 更新に失敗しても、取得済みのトークンがまだ有効なら、そのトークンを返す。
 *
 * @param options.key サービスアカウントの鍵。
 * @param options.audience ID トークンの宛先 (Cloud Run のサービスの URL)。
 * @param options.now 現在時刻 (エポックミリ秒) を返す関数。
 * @param options.fetch トークンのエンドポイントを呼ぶ関数。
 * @returns `getIdToken` を持つオブジェクト。
 */
export function createIdTokenProvider(options: {
  key: ServiceAccountKey;
  audience: string;
  now: () => number;
  fetch: FetchLike;
}): { getIdToken: () => Promise<string> } {
  const { key, audience, now } = options;
  let cached: { token: string; expiresAtMs: number } | undefined;
  let inflight: Promise<string> | undefined;

  async function exchange(): Promise<string> {
    const assertion = await signJwt({
      claims: buildIdTokenClaims({
        clientEmail: key.clientEmail,
        tokenUri: key.tokenUri,
        audience,
        nowSeconds: now() / 1000,
      }),
      privateKeyPem: key.privateKeyPem,
      keyId: key.keyId,
    });
    // `this` を失わないよう、取り出した関数を呼ぶ (グローバルの `fetch` をそのまま渡されても動く)。
    const fetchFn = options.fetch;
    let response: Response;
    try {
      response = await fetchFn(key.tokenUri, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
        signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
      });
    } catch {
      throw new IdTokenError(
        'トークンのエンドポイントへ接続できませんでした。',
      );
    }
    if (!response.ok) {
      throw new IdTokenError(
        `ID トークンの交換に失敗しました (状態 ${response.status})。`,
      );
    }
    let idToken: unknown;
    try {
      idToken = ((await response.json()) as { id_token?: unknown }).id_token;
    } catch {
      throw new IdTokenError('ID トークンの交換の応答を読めませんでした。');
    }
    const expiresAtMs =
      typeof idToken === 'string' ? readExpiryMs(idToken) : undefined;
    if (
      typeof idToken !== 'string' ||
      expiresAtMs === undefined ||
      expiresAtMs <= now()
    ) {
      throw new IdTokenError(
        'ID トークンの交換の応答が想定の形ではありません。',
      );
    }
    cached = { token: idToken, expiresAtMs };
    return idToken;
  }

  return {
    getIdToken: () => {
      if (
        cached !== undefined &&
        now() < cached.expiresAtMs - REFRESH_MARGIN_MS
      ) {
        return Promise.resolve(cached.token);
      }
      inflight ??= exchange()
        .catch((error: unknown) => {
          // 更新に失敗しても、取得済みのトークンがまだ有効なら使う。
          if (cached !== undefined && now() < cached.expiresAtMs) {
            return cached.token;
          }
          throw error;
        })
        .finally(() => {
          inflight = undefined;
        });
      return inflight;
    },
  };
}

/** 共有の提供元と、それを作った入力。入力が変わったら作り直す。 */
let shared:
  | { fingerprint: string; provider: { getIdToken: () => Promise<string> } }
  | undefined;

/**
 * isolate のグローバル変数に置いた提供元を返す。鍵と宛先が前回と同じなら、取得済みのトークンを使い回す。
 *
 * @param keyJson サービスアカウントの鍵の JSON (シークレット)。
 * @param audience ID トークンの宛先。
 * @param fetchFn トークンのエンドポイントを呼ぶ関数。最初に渡した関数を使い続ける (鍵と宛先が変わらない間は、提供元を作り直さないため)。
 * @returns ID トークンの提供元。
 * @throws {ServiceAccountKeyError} 鍵の JSON が読めない、または必要な項目が無い場合。PEM の誤りは、`getIdToken` の拒否で分かる。
 */
export function getSharedIdTokenProvider(
  keyJson: string | undefined,
  audience: string,
  fetchFn: FetchLike,
): { getIdToken: () => Promise<string> } {
  const key = parseServiceAccountKey(keyJson);
  const fingerprint = `${audience}\n${keyJson}`;
  if (shared?.fingerprint !== fingerprint) {
    shared = {
      fingerprint,
      provider: createIdTokenProvider({
        key,
        audience,
        now: () => Date.now(),
        fetch: fetchFn,
      }),
    };
  }
  return shared.provider;
}
