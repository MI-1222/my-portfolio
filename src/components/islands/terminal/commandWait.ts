/**
 * コマンドの演出の待ちを、まとめて取り消せる形で管理する。
 * ターミナルを閉じたときやアンマウントのときに `cancelAll` を呼び、途中のコマンドを止める。
 */

/** 待ちが取り消されたことを表す例外。`executeCommand` はこれをエラーとして表示しない。 */
export class CommandCancelledError extends Error {
  constructor() {
    super('コマンドの待ちを取り消した。');
    this.name = 'CommandCancelledError';
  }
}

/**
 * 値が、待ちの取り消しを表す例外かを判定する。
 *
 * @param error 判定する値。
 * @returns `CommandCancelledError` なら `true`。
 */
export function isCommandCancelled(
  error: unknown,
): error is CommandCancelledError {
  return error instanceof CommandCancelledError;
}

/** 取り消せる待ちの管理。 */
export interface CommandScheduler {
  /**
   * 指定の時間だけ待つ。`cancelAll` が先に呼ばれた場合は `CommandCancelledError` で失敗する。
   *
   * @param ms 待つ時間 (ミリ秒)。
   */
  readonly wait: (ms: number) => Promise<void>;
  /** 終わっていない待ちをすべて取り消す。取り消した後も、新しい待ちは使える。 */
  readonly cancelAll: () => void;
  /** 終わっていない待ちの数。 */
  readonly pendingCount: () => number;
}

/**
 * 取り消せる待ちの管理を作る。時計には `setTimeout` と `clearTimeout` を使う。
 *
 * @returns 新しい管理。
 */
export function createCommandScheduler(): CommandScheduler {
  /** 終わっていない待ちの、タイマーと失敗させる関数。 */
  const pending = new Map<ReturnType<typeof setTimeout>, () => void>();

  return {
    wait: (ms) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(timer);
          resolve();
        }, ms);
        pending.set(timer, () => reject(new CommandCancelledError()));
      }),
    cancelAll: () => {
      const cancelled = [...pending];
      pending.clear();
      for (const [timer, cancel] of cancelled) {
        clearTimeout(timer);
        cancel();
      }
    },
    pendingCount: () => pending.size,
  };
}
