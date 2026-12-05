/**
 * 攻撃者のパネルの辞書攻撃で、候補のパスワードを 1 つのセッションに順に試す処理。
 *
 * 画面の状態から切り離し、セッション、失敗の識別、中止の判定、経過の通知を引数で受け取る。
 * SDK の解錠の失敗に回数の制限は無く、認証の失敗の後も同じセッションで試し続けられる。
 */
import type { FailureReport } from './vaultSdk';

/** 辞書攻撃で、利用者が足せる候補の上限。 */
export const MAX_CUSTOM_CANDIDATES = 20;

/** 辞書攻撃の既定の候補。よく使われる弱いパスワードの例である。 */
export const BUILT_IN_CANDIDATES: readonly string[] = [
  '123456',
  'password',
  '123456789',
  'qwerty',
  '111111',
  'abc123',
  'password1',
  'iloveyou',
  'admin',
  'letmein',
  'welcome',
  'monkey',
];

const encoder = new TextEncoder();

/** 攻撃を続ける失敗の識別子。これ以外の失敗では、セッションが使えないとみなして止める。 */
const CONTINUABLE_CODE = 'authenticationFailed';

/** 辞書攻撃の 1 回の試行。 */
export interface DictionaryAttempt {
  /** 試した候補。 */
  readonly candidate: string;
  /** `unlockWithPassword` の呼び出しから決着までの時間 (ミリ秒)。 */
  readonly elapsedMs: number;
  /** 解錠に成功したか。 */
  readonly succeeded: boolean;
  /** 失敗の識別子。成功した場合は `undefined`。 */
  readonly code: string | undefined;
}

/** 候補を試すセッション。SDK の `VaultSession` のうち、パスワードの解錠だけを使う。 */
export interface PasswordUnlockable {
  /** パスワードで解錠する。渡した配列は、呼び出しの中でゼロで上書きされうる。 */
  unlockWithPassword(_password: Uint8Array): Promise<void>;
}

/** {@link tryCandidates} に渡す、画面の状態との接点。 */
export interface CandidateTrialHooks {
  /** 解錠の失敗を、表示用の情報と識別子にする。 */
  describe(_error: unknown): FailureReport;
  /** 次の候補を試す前に呼び、真なら止める。 */
  isCancelled(): boolean;
  /** 試行が 1 つ決着するたびに呼ぶ。 */
  onAttempt(_attempt: DictionaryAttempt): void;
  /** 現在の時刻 (ミリ秒)。省略すると `performance.now` を使う。 */
  now?(): number;
}

/** {@link tryCandidates} の結果。 */
export interface CandidateTrialResult {
  /** 試した順の試行。 */
  readonly attempts: readonly DictionaryAttempt[];
  /** 解錠に成功した試行。成功しなかった場合は `undefined`。 */
  readonly hit: DictionaryAttempt | undefined;
  /** 攻撃を続けられなかった失敗 (認証の失敗以外)。続けられた場合は `undefined`。 */
  readonly failure: FailureReport | undefined;
}

/**
 * 候補のパスワードを、1 つのセッションに順に試す。
 *
 * 各候補の前に中止を確かめ、中止されていれば止める。候補は UTF-8 にして、呼び出しごとに新しい配列で渡す。
 * 認証の失敗 (`authenticationFailed`) なら次の候補に進む。解錠に成功したら止める。
 * それ以外の失敗では、セッションが使えないとみなし、その失敗を `failure` にして止める。
 * どの場合も、決着した試行は `attempts` に含み、`onAttempt` で通知する。
 *
 * @param session 施錠状態のセッション。
 * @param candidates 試す順の候補。重複は取り除かない。
 * @param hooks 失敗の識別、中止の判定、経過の通知。
 * @returns 試行の並び、成功した試行、攻撃を続けられなかった失敗。
 */
export async function tryCandidates(
  session: PasswordUnlockable,
  candidates: readonly string[],
  hooks: CandidateTrialHooks,
): Promise<CandidateTrialResult> {
  const now = hooks.now ?? (() => performance.now());
  const attempts: DictionaryAttempt[] = [];

  /** 試行を記録して通知する。 */
  const settle = (attempt: DictionaryAttempt): DictionaryAttempt => {
    attempts.push(attempt);
    hooks.onAttempt(attempt);
    return attempt;
  };

  for (const candidate of candidates) {
    if (hooks.isCancelled()) {
      break;
    }
    const started = now();
    try {
      // SDK は渡した配列をゼロで上書きするため、呼び出しごとに新しく作る。
      await session.unlockWithPassword(encoder.encode(candidate));
    } catch (error) {
      const report = hooks.describe(error);
      settle({
        candidate,
        elapsedMs: now() - started,
        succeeded: false,
        code: report.code,
      });
      if (report.code === CONTINUABLE_CODE) {
        continue;
      }
      return { attempts, hit: undefined, failure: report };
    }
    const hit = settle({
      candidate,
      elapsedMs: now() - started,
      succeeded: true,
      code: undefined,
    });
    return { attempts, hit, failure: undefined };
  }
  return { attempts, hit: undefined, failure: undefined };
}
