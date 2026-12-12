/**
 * Cloud Run の応答と API のエラーの対応、およびエラーの応答の組み立て。
 *
 * API の 429 は、Worker が数える回数の上限だけを表す。Cloud Run の 429 (インスタンスの不足など) は、
 * 画面が上限と取り違えないよう、503 にする。
 */

/** 503 の応答の `Retry-After` に入れる秒数。 */
export const UPSTREAM_RETRY_AFTER_SECONDS = 5;

/** API のエラーの内容。 */
export interface ApiError {
  readonly status: 413 | 422 | 502 | 503;
  readonly code: string;
  readonly message: string;
  /** Cloud Run が、起動中または再起動中で応答できないことを表す。判定で真なら、インスタンスの状態を再起動中に戻す。 */
  readonly unavailable: boolean;
  readonly retryAfterSeconds?: number;
}

/** 応答できない場合のエラー。 */
const UNAVAILABLE: ApiError = {
  status: 503,
  code: 'upstream_unavailable',
  message:
    '判定のサーバーが、起動中または再起動中です。しばらくしてから試してください。',
  unavailable: true,
  retryAfterSeconds: UPSTREAM_RETRY_AFTER_SECONDS,
};

/**
 * Cloud Run の応答の状態を、API のエラーに直す。成功 (2xx) では呼ばない。
 *
 * @param upstreamStatus Cloud Run の HTTP の状態。通信の失敗やタイムアウトで応答が無ければ `undefined`。
 * @returns API のエラー。
 */
export function apiErrorForUpstream(
  upstreamStatus: number | undefined,
): ApiError {
  switch (upstreamStatus) {
    case 400:
    case 422:
      return {
        status: 422,
        code: 'rejected_input',
        message: '入力を判定できませんでした。内容を見直してください。',
        unavailable: false,
      };
    case 413:
      return {
        status: 413,
        code: 'input_too_large',
        message: '入力が、受け付けられる上限を超えています。',
        unavailable: false,
      };
    case 401:
    case 403:
      return {
        status: 502,
        code: 'upstream_auth',
        message: '判定のサーバーへの認証に失敗しました。',
        unavailable: false,
      };
    // 408 (要求のタイムアウト) は、429 や 5xx と同じく、時間を置けば成功しうる一時的な失敗として扱う。
    case 408:
    case 429:
    case undefined:
      return UNAVAILABLE;
    default:
      return upstreamStatus >= 500
        ? UNAVAILABLE
        : {
            status: 502,
            code: 'upstream_error',
            message: '判定のサーバーから想定外の応答がありました。',
            unavailable: false,
          };
  }
}

/** `errorResponse` の追加の指定。 */
export interface ErrorResponseOptions {
  /** 再試行までの秒数。切り上げた整数で `Retry-After` に入れる (最小 1)。 */
  readonly retryAfterSeconds?: number;
  /** 追加のヘッダー。 */
  readonly headers?: Record<string, string>;
}

/**
 * エラーの JSON の応答を作る。キャッシュはさせない。
 *
 * @param status HTTP の状態。
 * @param code 画面が分岐に使うエラーの識別子。
 * @param message 利用者に見せてよい説明。入力の内容を含めない。
 * @param options 再試行までの秒数と、追加のヘッダー。
 * @returns `{ error: { code, message } }` の応答。
 */
export function errorResponse(
  status: number,
  code: string,
  message: string,
  options: ErrorResponseOptions = {},
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...options.headers,
  });
  if (options.retryAfterSeconds !== undefined) {
    headers.set(
      'Retry-After',
      String(Math.max(1, Math.ceil(options.retryAfterSeconds))),
    );
  }
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers,
  });
}
