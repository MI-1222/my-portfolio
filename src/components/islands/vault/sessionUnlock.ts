/**
 * 利用者のパネルで、保管している Vault を開いて解錠する手順。
 *
 * 画面の状態 (現在のセッション、生涯の段階、結果の表示) から切り離し、接点を引数で受け取る。
 * 開いたセッションは、解錠に失敗した場合と、手順の途中で Island がアンマウントされた場合に、必ず施錠して破棄する。
 */
import type { LifecycleEvent } from './sessionLifecycle';
import type {
  EntrySummary,
  FailureReport,
  LockReason,
  OpenVaultOptions,
  VaultMetadata,
} from './vaultSdk';

/** 解錠に使う秘密の種類。 */
export type UnlockMethod = 'password' | 'recoveryCode';

/**
 * 直近の解錠の結果。`method` は解錠に使った秘密の種類である。
 * 成功した場合は、開いたファイルの世代と、エントリの件数を持つ。失敗した場合は、失敗の識別子を持つ。
 */
export type UnlockOutcome =
  | {
      readonly succeeded: true;
      readonly method: UnlockMethod;
      readonly epoch: bigint;
      readonly entryCount: number;
    }
  | {
      readonly succeeded: false;
      readonly method: UnlockMethod;
      readonly code: string;
    };

/** 解錠の手順が使うセッションの操作。SDK の `VaultSession` の一部である。 */
export interface UnlockableSession {
  readonly metadata: VaultMetadata;
  unlockWithPassword(_password: Uint8Array): Promise<void>;
  unlockWithRecoveryCode(_code: Uint8Array): Promise<void>;
  listEntries(): Promise<EntrySummary[]>;
  lock(): Promise<void>;
}

/** 解錠の手順が使うクライアントの操作。SDK の `VaultClient` の一部である。 */
export interface SessionOpener<TSession extends UnlockableSession> {
  openVault(_vault: Uint8Array, _options?: OpenVaultOptions): Promise<TSession>;
}

/** {@link openAndUnlock} に渡す、画面の状態との接点。 */
export interface UnlockHooks<TSession extends UnlockableSession> {
  /** Island がマウントされているか。偽になった後は、開いたセッションを画面に渡さずに破棄する。 */
  isAlive(): boolean;
  /** セッションの生涯を進める事象を伝える。 */
  advance(_event: LifecycleEvent): void;
  /** 解錠したセッションを、画面の現在のセッションにする。 */
  adopt(_session: TSession): void;
  /** セッションが、画面の現在のセッションか。 */
  isCurrent(_session: TSession): boolean;
  /** セッションが画面の現在のセッションであれば、外す。 */
  release(_session: TSession): void;
  /** 画面の現在のセッションが、`lock()` によらずに施錠されたときに呼ぶ。生涯の事象は伝え済みである。 */
  onAutoLocked(_reason: LockReason): void;
  /** 解錠の結果を残す。 */
  recordOutcome(_outcome: UnlockOutcome): void;
  /** 失敗を、表示用の情報と識別子にする。 */
  describe(_error: unknown): FailureReport;
}

/**
 * {@link openAndUnlock} の結果。失敗は例外で返す。
 *
 * - `unlocked`: 解錠して一覧を取得した。セッションは画面の現在のセッションである。
 * - `autoLocked`: 一覧の取得を待つ間に自動施錠された。画面の更新は {@link UnlockHooks.onAutoLocked} で済んでいる。
 * - `abandoned`: 手順の途中で Island がアンマウントされた。開いたセッションは施錠した。
 */
export type UnlockResult<TSession extends UnlockableSession> =
  | {
      readonly kind: 'unlocked';
      readonly session: TSession;
      readonly summaries: readonly EntrySummary[];
    }
  | { readonly kind: 'autoLocked' }
  | { readonly kind: 'abandoned' };

/** 自動施錠の理由を、生涯の事象にする。 */
function lockReasonToEvent(reason: LockReason): LifecycleEvent {
  return reason === 'expired' ? 'expired' : 'pageLocked';
}

/**
 * 保管している Vault を開き、秘密で解錠して、エントリの一覧を取得する。
 *
 * 秘密の配列は、どの経路でもゼロで上書きされる (解錠に渡した場合は SDK が上書きする)。
 * 生涯の事象は、開いたら `opened`、解錠したら `unlocked`、解錠に失敗したら `unlockFailed`、
 * 解錠の後の一覧の取得に失敗したら `locked` を伝える。
 * 開く、解錠、一覧の取得のそれぞれの完了の後に {@link UnlockHooks.isAlive} を調べ、偽であれば、
 * 事象を伝えずにセッションを外して施錠し、`abandoned` を返す。失敗の経路では、アンマウントの後も事象と結果を伝える。
 *
 * @param client セッションを開くクライアント。
 * @param stored 保管しているファイルのバイト列。
 * @param secret パスワードかリカバリーコードの UTF-8 のバイト列。
 * @param method 秘密の種類。
 * @param hooks 画面の状態との接点。
 * @returns 手順の結果。
 * @throws 開く、解錠、一覧の取得のいずれかに失敗した場合。開いたセッションは施錠してから投げる。
 */
export async function openAndUnlock<TSession extends UnlockableSession>(
  client: SessionOpener<TSession>,
  stored: Uint8Array,
  secret: Uint8Array,
  method: UnlockMethod,
  hooks: UnlockHooks<TSession>,
): Promise<UnlockResult<TSession>> {
  const recordFailure = (error: unknown): void => {
    hooks.recordOutcome({
      succeeded: false,
      method,
      code: hooks.describe(error).code,
    });
  };

  let opened: TSession | undefined;
  try {
    opened = await client.openVault(stored, {
      onLocked: (reason) => {
        if (opened === undefined || !hooks.isCurrent(opened)) {
          return;
        }
        hooks.advance(lockReasonToEvent(reason));
        hooks.onAutoLocked(reason);
      },
    });
  } catch (error) {
    secret.fill(0);
    recordFailure(error);
    throw error;
  }
  const session = opened;
  if (!hooks.isAlive()) {
    secret.fill(0);
    await session.lock().catch(() => undefined);
    return { kind: 'abandoned' };
  }
  hooks.advance('opened');

  let reachedUnlocked = false;
  try {
    if (method === 'password') {
      await session.unlockWithPassword(secret);
    } else {
      await session.unlockWithRecoveryCode(secret);
    }
    reachedUnlocked = true;
    if (!hooks.isAlive()) {
      await session.lock().catch(() => undefined);
      return { kind: 'abandoned' };
    }
    hooks.advance('unlocked');
    // 解錠の後は SDK が見張りを始めるため、一覧の取得を待つ間の自動施錠も受けられるように、先に記録する。
    hooks.adopt(session);
    const summaries = await session.listEntries();
    if (!hooks.isAlive()) {
      hooks.release(session);
      await session.lock().catch(() => undefined);
      return { kind: 'abandoned' };
    }
    if (!hooks.isCurrent(session)) {
      return { kind: 'autoLocked' };
    }
    hooks.recordOutcome({
      succeeded: true,
      method,
      epoch: session.metadata.epoch,
      entryCount: summaries.length,
    });
    return { kind: 'unlocked', session, summaries };
  } catch (error) {
    hooks.release(session);
    recordFailure(error);
    await session.lock().catch(() => undefined);
    // 解錠に失敗した場合と、解錠の後の一覧の取得に失敗した場合で、段階を進める事象が違う。
    hooks.advance(reachedUnlocked ? 'locked' : 'unlockFailed');
    throw error;
  }
}
