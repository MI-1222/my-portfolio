/**
 * 利用者のパネルの操作 (作成、解錠、追加、保存、施錠) を 1 つずつ実行する仕組みと、
 * 保管先を外から変える操作 (捨てる、書き換える) を受け付けてよいかの判定。
 *
 * 操作は SDK の非同期の呼び出しを含むため、実行中に次の操作を始めると、セッションや保管先の扱いが競合する。
 * 実行中の操作があれば、次の操作は実行せず、渡された秘密の消去だけを行う。
 */

/**
 * {@link OperationGate.run} に渡す、画面との接点。
 *
 * @typeParam R 操作の結果。
 */
export interface OperationHooks<R> {
  /** 操作を始める直前に呼ぶ。実行中の表示に使う。 */
  onStart(): void;
  /** 操作が成功したときに、結果を渡して呼ぶ。 */
  onSucceeded(_result: R): void;
  /** 操作が例外を投げたときに呼ぶ。例外は呼び出し側に投げ直さない。 */
  onFailed(_error: unknown): void;
  /** 成功と失敗のどちらでも、最後に呼ぶ。実行中の表示を消すのに使う。 */
  onSettled(): void;
  /** 別の操作の実行中で、操作を実行しなかったときに呼ぶ。渡した秘密の消去に使う。 */
  onSkipped?(): void;
}

/** 操作を 1 つずつ実行する。 */
export class OperationGate {
  #busy = false;

  /** 操作の実行中か。 */
  get busy(): boolean {
    return this.#busy;
  }

  /**
   * 操作を実行する。別の操作の実行中であれば、実行せずに `onSkipped` を呼ぶ。
   *
   * @param operation 操作。
   * @param hooks 画面との接点。
   * @returns 操作が成功した場合は `true`。失敗した場合と、実行しなかった場合は `false`。
   */
  async run<R>(
    operation: () => Promise<R>,
    hooks: OperationHooks<R>,
  ): Promise<boolean> {
    if (this.#busy) {
      hooks.onSkipped?.();
      return false;
    }
    this.#busy = true;
    hooks.onStart();
    try {
      hooks.onSucceeded(await operation());
      return true;
    } catch (error) {
      hooks.onFailed(error);
      return false;
    } finally {
      this.#busy = false;
      hooks.onSettled();
    }
  }
}

/** 保管先を外から変えてよいかの判定に使う、利用者のパネルの状態。 */
export interface StoredAccessState {
  /** Vault を保管しているか。 */
  readonly hasStored: boolean;
  /** セッションを開いているか (解錠中か、解錠の途中)。 */
  readonly hasSession: boolean;
  /** 操作の実行中か。 */
  readonly busy: boolean;
}

/**
 * 保管している Vault を捨ててよいかを判定する。施錠中で、操作の実行中でない場合だけ捨てられる。
 *
 * @param state 利用者のパネルの状態。
 * @returns 捨ててよい場合は `true`。保管していない場合も `true` (捨てても変わらない)。
 */
export function canDiscardVault(state: StoredAccessState): boolean {
  return !state.hasSession && !state.busy;
}

/**
 * 攻撃者のパネルが保管先を書き換えてよいかを判定する。
 * 保管していて、施錠中で、操作の実行中でない場合だけ書き換えられる。
 * 解錠中や操作の途中で書き換えると、開いているセッションの保存先と保管先が食い違う。
 *
 * @param state 利用者のパネルの状態。
 * @returns 書き換えてよい場合は `true`。
 */
export function canOverwriteStored(state: StoredAccessState): boolean {
  return state.hasStored && !state.hasSession && !state.busy;
}
