/**
 * Cloudflare Turnstile のトークンの検証 (siteverify)。
 *
 * 利用者の IP は送らない。トークンは 300 秒で失効し、1 回しか使えない。
 */
import type { FetchLike } from './jwt';

/** siteverify の URL。 */
const SITEVERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** siteverify の応答を待つ上限 (ミリ秒)。 */
const VERIFY_TIMEOUT_MS = 10_000;

/** トークンの最大の長さ (Turnstile の仕様)。 */
const MAX_TOKEN_LENGTH = 2048;

/** 検証の結果。`rejected` はトークンが不正、`unavailable` は検証そのものができなかったこと。 */
export type TurnstileResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'rejected' | 'unavailable' };

/**
 * Turnstile が公開しているテスト用の秘密鍵か。
 * 常に成功する `1x…`、常に失敗する `2x…`、使用済みを返す `3x…` がある。
 * この鍵では、応答の `hostname` が `example.com` になり、`action` が無い。
 *
 * @param secret 秘密鍵。
 * @returns テスト用なら `true`。
 */
export function isTurnstileTestSecret(secret: string): boolean {
  return /^[123]x0{31}AA$/u.test(secret);
}

/**
 * トークンを検証する。
 *
 * @param options.secret 秘密鍵。
 * @param options.token 画面が得たトークン。
 * @param options.expectedHostname 応答の `hostname` に期待する値 (リクエスト先のホスト名)。
 * @param options.expectedAction 応答の `action` に期待する値。
 * @param options.fetch siteverify を呼ぶ関数。
 * @returns 検証の結果。テスト用の秘密鍵では、`hostname` と `action` を照合しない。
 */
export async function verifyTurnstile(options: {
  secret: string;
  token: string;
  expectedHostname: string;
  expectedAction: string;
  fetch: FetchLike;
}): Promise<TurnstileResult> {
  const { token } = options;
  if (token === '' || token.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: 'rejected' };
  }
  // `this` を失わないよう、取り出した関数を呼ぶ。
  const fetchFn = options.fetch;
  let body: unknown;
  try {
    const response = await fetchFn(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: options.secret,
        response: token,
      }).toString(),
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    if (!response.ok) {
      return { ok: false, reason: 'unavailable' };
    }
    body = await response.json();
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, reason: 'unavailable' };
  }
  const result = body as {
    success?: unknown;
    hostname?: unknown;
    action?: unknown;
  };
  if (result.success !== true) {
    return { ok: false, reason: 'rejected' };
  }
  if (
    !isTurnstileTestSecret(options.secret) &&
    (result.hostname !== options.expectedHostname ||
      result.action !== options.expectedAction)
  ) {
    return { ok: false, reason: 'rejected' };
  }
  return { ok: true };
}
