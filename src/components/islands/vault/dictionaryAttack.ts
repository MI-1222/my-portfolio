/**
 * 攻撃者のパネルの辞書攻撃で、候補のパスワードを 1 つのセッションに順に試す処理。
 *
 * 画面の状態から切り離し、セッション、失敗の識別、中止の判定、経過の通知を引数で受け取る。
 * SDK の解錠の失敗に回数の制限は無く、認証の失敗の後も同じセッションで試し続けられる。
 * 保管先の複製でセッションを開き、試した後に必ず施錠する手順 ({@link attackStoredCopy}) もここに置く。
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

/** {@link attackStoredCopy} が使うセッション。候補の試行と、件数の確認と、施錠を行う。 */
export interface DictionarySession extends PasswordUnlockable {
  /** 全エントリの要約を取得する。解錠に成功した後に、読めた件数を数えるために呼ぶ。 */
  listEntries(): Promise<readonly unknown[]>;
  /** 施錠して、Worker を停止する。 */
  lock(): Promise<void>;
}

/** {@link attackStoredCopy} がセッションを開くクライアント。 */
export interface DictionarySessionOpener<TSession extends DictionarySession> {
  openVault(_vault: Uint8Array): Promise<TSession>;
}

/** {@link attackStoredCopy} に渡す接点。{@link CandidateTrialHooks} に、セッションの登録を足したもの。 */
export interface DictionaryRunHooks<
  TSession extends DictionarySession,
> extends CandidateTrialHooks {
  /**
   * 開いたセッションを、手順の間だけ登録する。手順の最後に `undefined` で外す。
   * 呼び出し側は、登録中のセッションをアンマウント時に施錠する。
   */
  track(_session: TSession | undefined): void;
}

/** {@link attackStoredCopy} の結果。 */
export interface DictionaryRunResult {
  /** 解錠に成功した場合の、読めたエントリの件数。成功しなかった場合は `undefined`。 */
  readonly entryCount: number | undefined;
  /** 攻撃を続けられなかった失敗。開く、試行、件数の確認のいずれかの失敗を含む。 */
  readonly failure: FailureReport | undefined;
}

/**
 * 保管先のファイルの複製でセッションを開き、候補のパスワードを順に試す。
 *
 * 保管先の配列を SDK に渡さないよう、複製を開く。解錠に成功したら、読めたエントリの件数を数える。
 * 失敗は例外にせず、`failure` で返す。開いたセッションは、どの経路でも登録を外してから施錠する。
 * 施錠の失敗は握りつぶす。
 *
 * @param client セッションを開くクライアント。
 * @param stored 保管先のファイル。書き換えない。
 * @param candidates 試す順の候補。
 * @param hooks 失敗の識別、中止の判定、経過の通知、セッションの登録。
 * @returns 読めた件数と、攻撃を続けられなかった失敗。
 */
export async function attackStoredCopy<TSession extends DictionarySession>(
  client: DictionarySessionOpener<TSession>,
  stored: Uint8Array,
  candidates: readonly string[],
  hooks: DictionaryRunHooks<TSession>,
): Promise<DictionaryRunResult> {
  let session: TSession | undefined;
  let entryCount: number | undefined;
  let failure: FailureReport | undefined;
  try {
    session = await client.openVault(new Uint8Array(stored));
    hooks.track(session);
    const result = await tryCandidates(session, candidates, hooks);
    failure = result.failure;
    if (result.hit) {
      entryCount = (await session.listEntries()).length;
    }
  } catch (error) {
    failure = hooks.describe(error);
  } finally {
    hooks.track(undefined);
    await session?.lock().catch(() => undefined);
  }
  return { entryCount, failure };
}

/**
 * 辞書攻撃の実行の制御。同時に 1 つだけ実行させ、中止と、実行の結果を捨てることを扱う。
 *
 * 実行ごとに番号を振る。{@link DictionaryRunControl.abandon} は番号を進めるため、
 * それより前に始めた実行は {@link DictionaryRunControl.isCurrent} が偽になり、結果を表示に反映しない。
 * 実行中の扱いは、実行が {@link DictionaryRunControl.finish} を呼ぶまで続く。
 */
export class DictionaryRunControl {
  #running = false;
  #runId = 0;
  #cancelled = false;

  /** 実行中か。 */
  get running(): boolean {
    return this.#running;
  }

  /**
   * 実行を始める。実行中であれば始めない。始めた場合は、中止の印を下ろす。
   *
   * @returns 始めた実行の番号。実行中で始めなかった場合は `undefined`。
   */
  begin(): number | undefined {
    if (this.#running) {
      return undefined;
    }
    this.#running = true;
    this.#cancelled = false;
    this.#runId += 1;
    return this.#runId;
  }

  /** 実行を終える。 */
  finish(): void {
    this.#running = false;
  }

  /** 実行中の攻撃を、今の試行の後で止める。結果は表示に反映する。 */
  cancel(): void {
    this.#cancelled = true;
  }

  /** 実行中の攻撃を止め、その結果を以後は表示に反映しない。Vault を捨てたときに呼ぶ。 */
  abandon(): void {
    this.#cancelled = true;
    this.#runId += 1;
  }

  /** 中止の印が立っているか。 */
  isCancelled(): boolean {
    return this.#cancelled;
  }

  /**
   * 実行の結果を、表示に反映してよいか。
   *
   * @param runId {@link DictionaryRunControl.begin} が返した番号。
   * @returns その実行の後に {@link DictionaryRunControl.abandon} も次の実行も無ければ `true`。
   */
  isCurrent(runId: number): boolean {
    return runId === this.#runId;
  }
}
