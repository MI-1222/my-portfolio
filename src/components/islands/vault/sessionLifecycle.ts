/**
 * fidelogic-vault のセッションの生涯を表す状態機械。
 *
 * SDK が外から観測できる出来事 (開く、解錠、施錠、自動施錠) だけで、状態を進める。
 * Wasm の内部の状態 (`Unlocking` など、表の操作の前後で観測できないもの) は扱わない。
 * 画面の点灯の根拠になる部分のため、画面から切り離した純粋関数として持つ。
 */

/**
 * セッションの生涯の段階。
 *
 * - `none`: セッションが無い。
 * - `locked`: セッションを開いた。解錠していないため、DEK は Wasm の線形メモリに無い。
 * - `unlocked`: 解錠した。DEK を Wasm が保持し、無操作の期限を見張っている。
 * - `destroyed`: 施錠と破棄を済ませ、Worker を停止した。以後の操作は失敗する。
 * - `expired`: 無操作の期限で Wasm が施錠し、SDK が Worker を停止した。以後の操作は失敗する。
 */
export type SessionLifecycle =
  'none' | 'locked' | 'unlocked' | 'destroyed' | 'expired';

/**
 * セッションの生涯を進める事象。
 *
 * - `opened`: `openVault` に成功した。
 * - `unlocked`: 解錠に成功した。
 * - `unlockFailed`: 解錠に失敗し、開いたセッションを施錠して破棄した。
 * - `locked`: `lock()` でセッションを施錠して破棄した。
 * - `expired`: 無操作の期限か再認証の連続失敗で、SDK が自動で施錠した。
 * - `pageLocked`: タブが隠れたか、ページを離れたために、SDK が自動で施錠した。
 */
export type LifecycleEvent =
  'opened' | 'unlocked' | 'unlockFailed' | 'locked' | 'expired' | 'pageLocked';

/** 現在の段階と、その段階に入った事象、入る前の段階。 */
export interface LifecycleSnapshot {
  readonly lifecycle: SessionLifecycle;
  /** 現在の段階に入った事象。セッションを開く前は `undefined`。 */
  readonly cause: LifecycleEvent | undefined;
  /**
   * 現在の段階に入る前の段階。セッションを開く前は `undefined`。
   * 同じ事象が、複数の段階から同じ段階へ遷移する場合 (`locked` 事象による `destroyed`) に、遷移元を区別する。
   */
  readonly previous: SessionLifecycle | undefined;
}

/** セッションを開く前の状態。 */
export const INITIAL_LIFECYCLE: LifecycleSnapshot = {
  lifecycle: 'none',
  cause: undefined,
  previous: undefined,
};

/**
 * 遷移表。行が現在の段階、列が事象で、セルが次の段階である。
 *
 * 現在の段階と同じ値のセルは「無視」で、状態も原因も変えない。
 * 自己遷移は無いため、段階が変わったかどうかで、遷移と無視を区別できる。
 *
 * 無視にした理由は次のとおり。
 *
 * - 生きているセッションがあるときの `opened`: 開き直しは、前のセッションが無くなってから行う。
 * - `locked` 以外の段階の `unlocked`、`unlockFailed`: 解錠の結果は、施錠中のセッションにしか届かない。
 * - 破棄済みか期限切れのセッションの `locked`: SDK は重複した施錠を、最初の結果と同じにする。
 * - 解錠していないセッションの `expired`、`pageLocked`: SDK は解錠の後に見張りを始めるため、通知は来ない。
 * - 破棄済みか期限切れのセッションの `expired`、`pageLocked`: 見張りは施錠で止まるが、遅れて届いても段階は変えない。
 */
const TRANSITIONS: Readonly<
  Record<SessionLifecycle, Readonly<Record<LifecycleEvent, SessionLifecycle>>>
> = {
  none: {
    opened: 'locked',
    unlocked: 'none',
    unlockFailed: 'none',
    locked: 'none',
    expired: 'none',
    pageLocked: 'none',
  },
  locked: {
    opened: 'locked',
    unlocked: 'unlocked',
    unlockFailed: 'destroyed',
    locked: 'destroyed',
    expired: 'locked',
    pageLocked: 'locked',
  },
  unlocked: {
    opened: 'unlocked',
    unlocked: 'unlocked',
    unlockFailed: 'unlocked',
    locked: 'destroyed',
    expired: 'expired',
    pageLocked: 'destroyed',
  },
  destroyed: {
    opened: 'locked',
    unlocked: 'destroyed',
    unlockFailed: 'destroyed',
    locked: 'destroyed',
    expired: 'destroyed',
    pageLocked: 'destroyed',
  },
  expired: {
    opened: 'locked',
    unlocked: 'expired',
    unlockFailed: 'expired',
    locked: 'expired',
    expired: 'expired',
    pageLocked: 'expired',
  },
};

/**
 * 事象を受けて、次の状態を返す。
 * 遷移表で無視と決めた組は、渡された状態をそのまま返す。
 *
 * @param snapshot 現在の状態。
 * @param event 起きた事象。
 * @returns 次の状態。
 */
export function transitionLifecycle(
  snapshot: LifecycleSnapshot,
  event: LifecycleEvent,
): LifecycleSnapshot {
  const next = TRANSITIONS[snapshot.lifecycle][event];
  return next === snapshot.lifecycle
    ? snapshot
    : { lifecycle: next, cause: event, previous: snapshot.lifecycle };
}
