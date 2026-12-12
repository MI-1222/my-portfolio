/**
 * Worker のログ。入力の本文、トークン、鍵、IP を出さないよう、出せる項目を型で限る。
 */

/** ログに出せる項目。自由な文字列 (エラーの文、入力、ヘッダーの値) は受け付けない。 */
export interface LogEvent {
  /** 事象の識別子。 */
  readonly event:
    | 'sokuto_upstream_unavailable'
    | 'sokuto_upstream_auth'
    | 'sokuto_upstream_error'
    | 'sokuto_token_error'
    | 'sokuto_turnstile_unavailable'
    | 'sokuto_probe_failed'
    | 'sokuto_internal_error';
  /** Cloud Run の HTTP の状態。 */
  readonly upstreamStatus?: number;
  /** 例外のクラス名。`safeErrorName` で整えた値だけを入れる。 */
  readonly errorName?: string;
}

/**
 * 例外から、ログに出せるクラス名を取り出す。英字だけの短い名前でなければ `unknown` にする。
 * (例外の文や、利用者の入力が混ざりうる値は出さない。)
 *
 * @param error 例外。
 * @returns クラス名または `unknown`。
 */
export function safeErrorName(error: unknown): string {
  return error instanceof Error && /^[A-Za-z]{1,40}$/u.test(error.name)
    ? error.name
    : 'unknown';
}

/**
 * 事象を 1 行の JSON で記録する。
 *
 * @param event 記録する事象。
 */
export function logEvent(event: LogEvent): void {
  console.warn(JSON.stringify(event));
}
