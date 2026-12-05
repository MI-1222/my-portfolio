import { useEffect, useRef, useState } from 'preact/hooks';
import type { FileSnapshot } from './fileAttacks';
import {
  INITIAL_LIFECYCLE,
  transitionLifecycle,
  type LifecycleEvent,
  type LifecycleSnapshot,
} from './sessionLifecycle';
import {
  describeFailure,
  loadVault,
  type EntryFields,
  type EntrySummary,
  type LoadedVault,
  type LockReason,
  type VaultSession,
} from './vaultSdk';

/** 利用者のパネルの段階。 */
export type PlaygroundPhase =
  /** SDK と `vault.wasm` を読み込み中。 */
  | 'loading'
  /** 読み込みに失敗した。操作はできない。 */
  | 'loadFailed'
  /** 保管している Vault が無い。 */
  | 'empty'
  /** 作成した Vault と、リカバリーコードを表示し、控えたことの確認を待っている。 */
  | 'confirmRecovery'
  /** Vault を保管していて、施錠している。 */
  | 'locked'
  /** セッションを解錠している。 */
  | 'unlocked';

/** 解錠に使う秘密の種類。 */
export type UnlockMethod = 'password' | 'recoveryCode';

/** 直前の操作の結果。 */
export interface OperationStatus {
  /** 結果の説明。 */
  readonly message: string;
  /** 失敗の識別子。成功と情報には付かない。 */
  readonly code: string | undefined;
  /** 結果の種類。 */
  readonly tone: 'info' | 'success' | 'failure';
}

/** 画面に出すエントリ 1 件。値は復号済みの文字列である。 */
export interface EntryView {
  readonly entryId: string;
  readonly title: string;
  readonly username: string;
  readonly url: string;
  /** 更新日時の表示。無い場合は空文字列。 */
  readonly updatedAt: string;
  readonly hasPassword: boolean;
}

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

/** {@link useVaultPlayground} の戻り値。 */
export interface VaultPlayground {
  readonly phase: PlaygroundPhase;
  /** 操作の実行中か。 */
  readonly busy: boolean;
  /** 直前の操作の結果。 */
  readonly status: OperationStatus;
  /** 保管しているファイルのバイト列。無い場合は `undefined`。 */
  readonly storedVault: Uint8Array | undefined;
  /** 解錠中のエントリ。施錠中は空。 */
  readonly entries: readonly EntryView[];
  /** 保存していない変更があるか。 */
  readonly dirty: boolean;
  /** 直近のセッションの生涯の段階。次のセッションを開くか、Vault を捨てるまで、前のセッションの最後の段階を残す。 */
  readonly lifecycle: LifecycleSnapshot;
  /** 控えの確認を待っているリカバリーコード。待っていない場合は `undefined`。 */
  readonly recoveryCode: string | undefined;
  /** 作成と保存で保管したファイルの履歴 (古い順)。保管先を外から書き換えたファイルは含まない。 */
  readonly history: readonly FileSnapshot[];
  /** 直近の解錠の結果。保管先を外から書き換えると、`undefined` に戻る。 */
  readonly lastUnlock: UnlockOutcome | undefined;
  /** 読み込んだ SDK とクライアント。読み込み前と、読み込みに失敗した場合は `undefined`。 */
  getLoaded(): LoadedVault | undefined;
  /**
   * 保管しているファイルを、利用者の操作によらずに書き換える。攻撃者の操作の再現に使う。
   * 施錠中で、実行中の操作が無い場合だけ書き換える。履歴には加えない。
   *
   * @param vault 新しいファイルのバイト列。
   * @returns 書き換えた場合は `true`。
   */
  overwriteStored(_vault: Uint8Array): boolean;
  /** パスワードから Vault を作る。配列は、操作を実行しなかった場合も含めて、ゼロで上書きされる。 */
  createVault(_password: Uint8Array): Promise<void>;
  /** リカバリーコードを控えたと確認し、Vault を保管する。 */
  confirmRecoveryCode(): void;
  /** 保管している Vault を開いて解錠する。配列はゼロで上書きされる。 */
  unlock(_secret: Uint8Array, _method: UnlockMethod): Promise<void>;
  /**
   * エントリを追加する。配列は、操作を実行しなかった場合も含めて、ゼロで上書きされる。
   *
   * @returns 追加に成功した場合は `true`。
   */
  addEntry(_fields: EntryFields): Promise<boolean>;
  /** 世代を進めて保存する。 */
  save(): Promise<void>;
  /** 施錠する。 */
  lock(): Promise<void>;
  /** 保管している Vault を捨てる。施錠中だけ呼べる。 */
  discardVault(): void;
}

/** `crossOriginIsolated` が偽のときに、再読み込みを 1 回だけ試したことを残す `sessionStorage` のキー。 */
const RELOAD_FLAG_KEY = 'vault-playground-isolation-reload';

/** 自動施錠の理由ごとの表示。 */
const AUTO_LOCK_MESSAGES: Record<LockReason, string> = {
  expired: '無操作の期限か再認証の連続失敗により、自動で施錠。',
  hidden: 'タブが隠れたため、自動で施錠。',
  pagehide: 'ページを離れたため、自動で施錠。',
};

const decoder = new TextDecoder();

/** 秘密でない要約を、画面に出す形にする。 */
function toEntryView(summary: EntrySummary): EntryView {
  return {
    entryId: summary.entryId,
    title: summary.title ? decoder.decode(summary.title) : '',
    username: summary.username ? decoder.decode(summary.username) : '',
    url: summary.url ? decoder.decode(summary.url) : '',
    updatedAt:
      summary.updatedAt === undefined
        ? ''
        : new Date(Number(summary.updatedAt) * 1000).toLocaleString('ja-JP'),
    hasPassword: summary.secretFields.password,
  };
}

/**
 * ページが COOP / COEP と Wasm 用の CSP を伴って読み込まれていない場合に、再読み込みを 1 回だけ試す。
 *
 * クライアントルーターによるページ遷移では、遷移先の応答のヘッダーが適用されない。
 * その状態では `vault.wasm` をコンパイルできないため、ヘッダー付きで読み込み直す。
 * ヘッダーを付けない開発サーバーでの無限の再読み込みを避けるため、試行は 1 回に限る。
 *
 * @returns 再読み込みを始めた場合は `true`。
 */
function reloadWithIsolationHeaders(): boolean {
  try {
    if (window.crossOriginIsolated) {
      sessionStorage.removeItem(RELOAD_FLAG_KEY);
      return false;
    }
    if (sessionStorage.getItem(RELOAD_FLAG_KEY) !== null) {
      return false;
    }
    sessionStorage.setItem(RELOAD_FLAG_KEY, '1');
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/**
 * 利用者のパネルの状態と操作を提供するフック。
 *
 * SDK と `vault.wasm` を、マウント時に読み込む。保管先はメモリ上の 1 つのファイルだけで、
 * ページを離れると消える。アンマウント時には、開いているセッションを施錠する。
 *
 * 秘密 (パスワード、リカバリーコード) は `Uint8Array` で受け取り、SDK に渡す。
 * SDK は渡された配列をゼロで上書きするが、入力欄の文字列や画面に出した文字列は消せない。
 */
export function useVaultPlayground(): VaultPlayground {
  const [phase, setPhase] = useState<PlaygroundPhase>('loading');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<OperationStatus>({
    message: 'SDK を読み込み中。',
    code: undefined,
    tone: 'info',
  });
  const [storedVault, setStoredVault] = useState<Uint8Array | undefined>();
  const [entries, setEntries] = useState<readonly EntryView[]>([]);
  const [dirty, setDirty] = useState(false);
  const [lifecycle, setLifecycle] =
    useState<LifecycleSnapshot>(INITIAL_LIFECYCLE);
  const [recoveryCode, setRecoveryCode] = useState<string | undefined>();
  const [history, setHistory] = useState<readonly FileSnapshot[]>([]);
  const [lastUnlock, setLastUnlock] = useState<UnlockOutcome | undefined>();

  const loadedRef = useRef<LoadedVault | undefined>(undefined);
  const sessionRef = useRef<VaultSession | undefined>(undefined);
  const storedRef = useRef<Uint8Array | undefined>(undefined);
  const dirtyRef = useRef(false);
  const busyRef = useRef(false);
  const aliveRef = useRef(true);
  const confirmRecoveryRef = useRef<(() => void) | undefined>(undefined);

  /** 保管しているファイルを差し替える。 */
  const replaceStored = (vault: Uint8Array | undefined): void => {
    storedRef.current = vault;
    setStoredVault(vault);
  };

  /** 作成と保存で保管したファイルを、履歴に加える。 */
  const recordHistory = (vault: Uint8Array, epoch: bigint): void => {
    setHistory((current) => [...current, { bytes: vault, epoch }]);
  };

  /** 解錠の結果を残す。アンマウント後は何もしない。 */
  const recordUnlock = (outcome: UnlockOutcome): void => {
    if (aliveRef.current) {
      setLastUnlock(outcome);
    }
  };

  /** 保存していない変更の有無を設定する。 */
  const markDirty = (value: boolean): void => {
    dirtyRef.current = value;
    setDirty(value);
  };

  /** セッションの生涯の段階を進める。アンマウント後は何もしない。 */
  const advanceLifecycle = (event: LifecycleEvent): void => {
    if (aliveRef.current) {
      setLifecycle((current) => transitionLifecycle(current, event));
    }
  };

  /** 結果を表示する。アンマウント後は何もしない。 */
  const report = (
    tone: OperationStatus['tone'],
    message: string,
    code?: string,
  ): void => {
    if (aliveRef.current) {
      setStatus({ message, code, tone });
    }
  };

  /** 失敗を表示する。 */
  const reportFailure = (error: unknown): void => {
    const failure = describeFailure(loadedRef.current?.sdk, error);
    report('failure', failure.message, failure.code);
  };

  /** 解錠の画面の状態を捨てて、施錠中の状態にする。 */
  const showLocked = (): void => {
    sessionRef.current = undefined;
    setEntries([]);
    markDirty(false);
    setPhase('locked');
  };

  /**
   * 操作を 1 つずつ実行する。実行中は `busy` を立て、失敗は表示に回す。
   *
   * @param operation 操作。成功時に表示する結果を返す。
   * @param onSkipped 別の操作の実行中で、`operation` を実行しなかったときに呼ぶ。渡した秘密の消去に使う。
   * @returns 操作が成功した場合は `true`。失敗した場合と、実行しなかった場合は `false`。
   */
  const run = async (
    operation: () => Promise<OperationStatus | undefined>,
    onSkipped?: () => void,
  ): Promise<boolean> => {
    if (busyRef.current) {
      onSkipped?.();
      return false;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await operation();
      if (result && aliveRef.current) {
        setStatus(result);
      }
      return true;
    } catch (error) {
      reportFailure(error);
      return false;
    } finally {
      busyRef.current = false;
      if (aliveRef.current) {
        setBusy(false);
      }
    }
  };

  useEffect(() => {
    aliveRef.current = true;
    if (!reloadWithIsolationHeaders()) {
      loadVault().then(
        (loaded) => {
          if (!aliveRef.current) {
            return;
          }
          loadedRef.current = loaded;
          setPhase('empty');
          setStatus({
            message: 'SDK の読み込みに成功。Vault を作成できます。',
            code: undefined,
            tone: 'success',
          });
        },
        (error: unknown) => {
          if (!aliveRef.current) {
            return;
          }
          setPhase('loadFailed');
          reportFailure(error);
        },
      );
    }
    return () => {
      aliveRef.current = false;
      confirmRecoveryRef.current?.();
      void sessionRef.current?.lock().catch(() => undefined);
    };
  }, []);

  const createVault = async (password: Uint8Array): Promise<void> => {
    const loaded = loadedRef.current;
    if (!loaded || storedRef.current) {
      password.fill(0);
      return;
    }
    await run(
      async () => {
        try {
          const created = await loaded.client.createVault(
            password,
            (code) =>
              new Promise<void>((resolve) => {
                confirmRecoveryRef.current = resolve;
                setRecoveryCode(decoder.decode(code));
                setPhase('confirmRecovery');
                report(
                  'info',
                  'リカバリーコードを控えたら、確認してください。確認すると Vault を保管します。',
                );
              }),
          );
          confirmRecoveryRef.current = undefined;
          setRecoveryCode(undefined);
          replaceStored(created.vault);
          recordHistory(created.vault, created.metadata.epoch);
          setPhase('locked');
          return {
            message: `Vault の作成に成功。保管したファイルは ${created.vault.length} バイト。`,
            code: undefined,
            tone: 'success',
          };
        } catch (error) {
          // 控えの確認の画面を出していた場合は、作成の画面に戻す。
          confirmRecoveryRef.current = undefined;
          setRecoveryCode(undefined);
          setPhase('empty');
          throw error;
        }
      },
      () => password.fill(0),
    );
  };

  const confirmRecoveryCode = (): void => {
    confirmRecoveryRef.current?.();
  };

  const unlock = async (
    secret: Uint8Array,
    method: UnlockMethod,
  ): Promise<void> => {
    const loaded = loadedRef.current;
    const stored = storedRef.current;
    if (!loaded || !stored || sessionRef.current) {
      secret.fill(0);
      return;
    }
    await run(
      async () => {
        let opened: VaultSession | undefined;
        let entryCount = 0;
        try {
          opened = await loaded.client.openVault(stored, {
            onLocked: (reason) => {
              if (opened === undefined || sessionRef.current !== opened) {
                return;
              }
              const lost = dirtyRef.current;
              advanceLifecycle(reason === 'expired' ? 'expired' : 'pageLocked');
              if (aliveRef.current) {
                showLocked();
                report(
                  'info',
                  lost
                    ? `${AUTO_LOCK_MESSAGES[reason]}保存していない変更は失われました。`
                    : AUTO_LOCK_MESSAGES[reason],
                );
              }
            },
          });
        } catch (error) {
          secret.fill(0);
          recordUnlock({
            succeeded: false,
            method,
            code: describeFailure(loaded.sdk, error).code,
          });
          throw error;
        }
        advanceLifecycle('opened');
        let reachedUnlocked = false;
        try {
          if (method === 'password') {
            await opened.unlockWithPassword(secret);
          } else {
            await opened.unlockWithRecoveryCode(secret);
          }
          reachedUnlocked = true;
          advanceLifecycle('unlocked');
          // 解錠の後は SDK が見張りを始めるため、一覧の取得を待つ間の自動施錠も受けられるように、先に記録する。
          sessionRef.current = opened;
          const summaries = await opened.listEntries();
          if (sessionRef.current !== opened) {
            // 一覧の取得を待つ間に自動施錠された。画面と結果の表示は、通知を受けた側で済んでいる。
            return undefined;
          }
          entryCount = summaries.length;
          setEntries(summaries.map(toEntryView));
          markDirty(false);
          setPhase('unlocked');
          recordUnlock({
            succeeded: true,
            method,
            epoch: opened.metadata.epoch,
            entryCount,
          });
        } catch (error) {
          if (sessionRef.current === opened) {
            sessionRef.current = undefined;
          }
          recordUnlock({
            succeeded: false,
            method,
            code: describeFailure(loaded.sdk, error).code,
          });
          await opened.lock().catch(() => undefined);
          // 解錠に失敗した場合と、解錠の後の一覧の取得に失敗した場合で、段階を進める事象が違う。
          advanceLifecycle(reachedUnlocked ? 'locked' : 'unlockFailed');
          throw error;
        }
        return {
          message: `解錠に成功。エントリは ${entryCount} 件。`,
          code: undefined,
          tone: 'success',
        };
      },
      () => secret.fill(0),
    );
  };

  const addEntry = (fields: EntryFields): Promise<boolean> => {
    const wipe = (): void => {
      for (const value of Object.values(fields)) {
        value?.fill(0);
      }
    };
    const session = sessionRef.current;
    if (!session) {
      wipe();
      return Promise.resolve(false);
    }
    return run(async () => {
      await session.upsertEntry(fields);
      // 一覧の取得に失敗しても、セッションには追加が入っているため、先に未保存の印を付ける。
      markDirty(true);
      const summaries = await session.listEntries();
      setEntries(summaries.map(toEntryView));
      return {
        message:
          'エントリの追加に成功。保存するまで、保管しているファイルは変わりません。',
        code: undefined,
        tone: 'success',
      };
    }, wipe);
  };

  const save = async (): Promise<void> => {
    const loaded = loadedRef.current;
    const session = sessionRef.current;
    const stored = storedRef.current;
    if (!loaded || !session || !stored) {
      return;
    }
    await run(async () => {
      const expectedEpoch = loaded.sdk.readVaultMetadata(stored).epoch;
      const sealed = await session.seal(expectedEpoch);
      replaceStored(sealed.vault);
      recordHistory(sealed.vault, sealed.metadata.epoch);
      markDirty(false);
      return {
        message: `保存に成功。世代は ${sealed.metadata.epoch} になりました。ファイルは ${sealed.vault.length} バイト。`,
        code: undefined,
        tone: 'success',
      };
    });
  };

  const lock = async (): Promise<void> => {
    const session = sessionRef.current;
    if (!session) {
      return;
    }
    await run(async () => {
      const lost = dirtyRef.current;
      try {
        await session.lock();
      } finally {
        // 施錠の確認に失敗しても、Worker は停止しているため、解錠中の画面は残さない。
        showLocked();
        advanceLifecycle('locked');
      }
      return {
        message: lost
          ? '施錠に成功。保存していない変更は破棄しました。'
          : '施錠に成功。',
        code: undefined,
        tone: 'success',
      };
    });
  };

  const discardVault = (): void => {
    if (sessionRef.current || busyRef.current) {
      return;
    }
    replaceStored(undefined);
    setHistory([]);
    setLastUnlock(undefined);
    // 捨てた Vault のセッションの段階は、次の Vault と無関係のため、点灯を消す。セッションの事象ではない。
    setLifecycle(INITIAL_LIFECYCLE);
    setPhase('empty');
    setStatus({
      message: '保管していた Vault を捨てました。新しく作成できます。',
      code: undefined,
      tone: 'info',
    });
  };

  const getLoaded = (): LoadedVault | undefined => loadedRef.current;

  const overwriteStored = (vault: Uint8Array): boolean => {
    if (!storedRef.current || sessionRef.current || busyRef.current) {
      return false;
    }
    replaceStored(vault);
    setLastUnlock(undefined);
    return true;
  };

  return {
    phase,
    busy,
    status,
    storedVault,
    entries,
    dirty,
    lifecycle,
    recoveryCode,
    history,
    lastUnlock,
    getLoaded,
    overwriteStored,
    createVault,
    confirmRecoveryCode,
    unlock,
    addEntry,
    save,
    lock,
    discardVault,
  };
}
