/**
 * 攻撃者のパネル (API を呼べる者) の攻撃を実行する手順。
 *
 * 画面の状態から切り離し、試験用の Vault の作成、筋書きの選択、同時実行の防止、
 * アンマウント後の結果の破棄を扱う。筋書きそのものは `apiScenarios.ts` にある。
 */
import type { FailureKind } from './apiAttacks';
import {
  DEFAULT_LIMITS,
  measureFailures,
  probeFailureLimit,
  probeHandles,
  probeIdleLimit,
  probePrivileged,
  type ApiAttackEnv,
  type LimitSettings,
  type ProbeRun,
  type ScenarioHooks,
} from './apiScenarios';

/** 攻撃者のパネル (API を呼べる者) の攻撃。 */
export type ApiAttackId =
  'uniformity' | 'handles' | 'privileged' | 'failureLimit' | 'idleLimit';

/** 失敗の所要時間の計測で、記録する周の数。種類ごとの試行の数になる。 */
export const MEASURE_ROUNDS = 30;

/** 認証の失敗の計測の結果。 */
export interface UniformityResult {
  /** 種類ごとの試行。 */
  readonly kinds: readonly FailureKind[];
  /** 記録した周の数。 */
  readonly rounds: number;
}

/** 攻撃ごとの結果。`attack` で、どの攻撃の結果かを区別する。 */
export type ApiAttackResult =
  | { readonly attack: 'uniformity'; readonly value: UniformityResult }
  | { readonly attack: 'handles'; readonly value: ProbeRun }
  | { readonly attack: 'privileged'; readonly value: ProbeRun }
  | { readonly attack: 'failureLimit'; readonly value: ProbeRun }
  | { readonly attack: 'idleLimit'; readonly value: ProbeRun };

/** 攻撃ごとの直近の結果。まだ結果の無い攻撃は `undefined`。 */
export interface ApiAttackResults {
  readonly uniformity: UniformityResult | undefined;
  readonly handles: ProbeRun | undefined;
  readonly privileged: ProbeRun | undefined;
  readonly failureLimit: ProbeRun | undefined;
  readonly idleLimit: ProbeRun | undefined;
}

/** どの攻撃も実行していない状態。 */
export const NO_RESULTS: ApiAttackResults = {
  uniformity: undefined,
  handles: undefined,
  privileged: undefined,
  failureLimit: undefined,
  idleLimit: undefined,
};

/**
 * 攻撃の結果を、その攻撃の直近の結果として記録する。ほかの攻撃の結果は残す。
 *
 * @param results これまでの結果。
 * @param result 新しい結果。
 * @returns 新しい結果を記録した、別のオブジェクト。
 */
export function recordApiAttackResult(
  results: ApiAttackResults,
  result: ApiAttackResult,
): ApiAttackResults {
  switch (result.attack) {
    case 'uniformity':
      return { ...results, uniformity: result.value };
    case 'handles':
      return { ...results, handles: result.value };
    case 'privileged':
      return { ...results, privileged: result.value };
    case 'failureLimit':
      return { ...results, failureLimit: result.value };
    case 'idleLimit':
      return { ...results, idleLimit: result.value };
  }
}

/**
 * 攻撃が使う筋書き。既定は `apiScenarios.ts` の関数で、テストでは偽物に差し替える。
 *
 * @typeParam Env 筋書きに渡す環境。既定は SDK と試験用の Vault ({@link ApiAttackEnv})。
 */
export interface ApiAttackScenarios<Env = ApiAttackEnv> {
  measureFailures(
    _env: Env,
    _rounds: number,
    _hooks: ScenarioHooks,
  ): Promise<readonly FailureKind[]>;
  probeHandles(_env: Env): Promise<ProbeRun>;
  probePrivileged(
    _env: Env,
    _limits: LimitSettings,
    _hooks: ScenarioHooks,
  ): Promise<ProbeRun>;
  probeFailureLimit(
    _env: Env,
    _limits: LimitSettings,
    _hooks: ScenarioHooks,
  ): Promise<ProbeRun>;
  probeIdleLimit(
    _env: Env,
    _limits: LimitSettings,
    _hooks: ScenarioHooks,
  ): Promise<ProbeRun>;
}

/** `apiScenarios.ts` の筋書き。 */
export const DEFAULT_SCENARIOS: ApiAttackScenarios = {
  measureFailures,
  probeHandles,
  probePrivileged,
  probeFailureLimit,
  probeIdleLimit,
};

/**
 * 攻撃に対応する筋書きを、画面で使う設定 ({@link MEASURE_ROUNDS}、{@link DEFAULT_LIMITS}) で実行する。
 *
 * @param attack 実行する攻撃。
 * @param env SDK と試験用の Vault。
 * @param hooks 中止の判定。
 * @param scenarios 筋書き。画面では {@link DEFAULT_SCENARIOS}。
 * @returns 攻撃の結果。
 */
export async function performApiAttack<Env>(
  attack: ApiAttackId,
  env: Env,
  hooks: ScenarioHooks,
  scenarios: ApiAttackScenarios<Env>,
): Promise<ApiAttackResult> {
  switch (attack) {
    case 'uniformity':
      return {
        attack,
        value: {
          kinds: await scenarios.measureFailures(env, MEASURE_ROUNDS, hooks),
          rounds: MEASURE_ROUNDS,
        },
      };
    case 'handles':
      return { attack, value: await scenarios.probeHandles(env) };
    case 'privileged':
      return {
        attack,
        value: await scenarios.probePrivileged(env, DEFAULT_LIMITS, hooks),
      };
    case 'failureLimit':
      return {
        attack,
        value: await scenarios.probeFailureLimit(env, DEFAULT_LIMITS, hooks),
      };
    case 'idleLimit':
      return {
        attack,
        value: await scenarios.probeIdleLimit(env, DEFAULT_LIMITS, hooks),
      };
    default: {
      const unreachable: never = attack;
      throw new Error(`未知の攻撃: ${String(unreachable)}`);
    }
  }
}

/**
 * {@link ApiAttackRunner.run} の結果。
 *
 * - `busy`: 別の攻撃の実行中で、実行しなかった。
 * - `completed`: 実行を終えた。
 * - `discarded`: 実行中にアンマウントされた。結果は途中までのため捨てた。失敗も捨てる。
 * - `failed`: 実行できなかった。
 */
export type ApiAttackOutcome =
  | { readonly kind: 'busy' }
  | { readonly kind: 'completed'; readonly result: ApiAttackResult }
  | { readonly kind: 'discarded' }
  | { readonly kind: 'failed'; readonly error: unknown };

/** 攻撃を実行できなかった失敗。 */
export interface ApiAttackError {
  /** 失敗した攻撃。 */
  readonly attack: ApiAttackId;
  /** 利用者に見せる説明。 */
  readonly message: string;
  /** 失敗の識別子。 */
  readonly code: string;
}

/** 攻撃者のパネル (API を呼べる者) の画面の状態。 */
export interface ApiAttackerState {
  /** 実行中の攻撃。無い場合は `undefined`。 */
  readonly running: ApiAttackId | undefined;
  /** 攻撃ごとの直近の結果。 */
  readonly results: ApiAttackResults;
  /** 直近の実行できなかった攻撃の失敗。次の実行を始めると消える。 */
  readonly error: ApiAttackError | undefined;
}

/** 何も実行していない画面の状態。 */
export const INITIAL_API_ATTACKER_STATE: ApiAttackerState = {
  running: undefined,
  results: NO_RESULTS,
  error: undefined,
};

/**
 * 攻撃を始めたときの画面の状態を返す。実行中の攻撃を設定し、前の失敗を消す。結果は残す。
 *
 * 実行中かは確かめない。呼び出し側は、{@link ApiAttackRunner.running} が偽のときだけ呼ぶ。
 * 実行中に呼ぶと、実行中の攻撃の表示が別の攻撃に置き換わる。
 *
 * @param state これまでの状態。
 * @param attack 始めた攻撃。
 * @returns 新しい状態。
 */
export function startApiAttack(
  state: ApiAttackerState,
  attack: ApiAttackId,
): ApiAttackerState {
  return { ...state, running: attack, error: undefined };
}

/**
 * 攻撃の実行の結果を、画面の状態に反映する。
 *
 * - `completed`: 結果を記録し、実行中を解く。
 * - `failed`: 失敗を記録し、実行中を解く。結果は前のものを残す。
 * - `busy`、`discarded`: 状態を変えない。`busy` は別の攻撃の実行中のため、その攻撃の終了が実行中を解く。
 *   ただし、{@link startApiAttack} を実行中に呼ばない限り、`busy` は届かない。
 *   `discarded` はアンマウントの後のため、画面に反映しない。
 *
 * @param state これまでの状態。
 * @param attack 実行した攻撃。
 * @param outcome 実行の結果。
 * @param describe 失敗を、利用者に見せる説明と識別子にする関数。
 * @returns 新しい状態。変えない場合は `state` そのもの。
 */
export function settleApiAttack(
  state: ApiAttackerState,
  attack: ApiAttackId,
  outcome: ApiAttackOutcome,
  describe: (_error: unknown) => { message: string; code: string },
): ApiAttackerState {
  switch (outcome.kind) {
    case 'completed':
      return {
        ...state,
        running: undefined,
        results: recordApiAttackResult(state.results, outcome.result),
      };
    case 'failed':
      return {
        ...state,
        running: undefined,
        error: { attack, ...describe(outcome.error) },
      };
    case 'busy':
    case 'discarded':
      return state;
  }
}

/**
 * {@link ApiAttackRunner.run} に渡す、SDK と画面との接点。
 *
 * @typeParam Env 筋書きに渡す環境。
 */
export interface ApiAttackContext<Env = ApiAttackEnv> {
  /** 試験用の Vault を作る。成功するまで、実行のたびに呼ぶ。成功した結果は使い回す。 */
  createSandbox(): Promise<Uint8Array>;
  /** 試験用の Vault から、筋書きに渡す環境を作る。 */
  makeEnv(_vault: Uint8Array): Env;
  /** Island がマウントされているか。偽になると、筋書きの待ちを打ち切り、結果を捨てる。 */
  isAlive(): boolean;
  /** 筋書き。画面では {@link DEFAULT_SCENARIOS}。 */
  readonly scenarios: ApiAttackScenarios<Env>;
}

/**
 * 攻撃を 1 つずつ実行し、試験用の Vault を使い回す。
 *
 * 試験用の Vault は、作成に成功した場合だけ保持する。失敗した場合は、次の実行で作り直す。
 */
export class ApiAttackRunner {
  #running = false;
  #sandbox: Uint8Array | undefined;

  /** 実行中か。 */
  get running(): boolean {
    return this.#running;
  }

  /**
   * 攻撃を実行する。実行中であれば実行しない。
   *
   * @param attack 実行する攻撃。
   * @param context SDK と画面との接点。
   * @returns 実行の結果。例外は投げない。
   */
  async run<Env>(
    attack: ApiAttackId,
    context: ApiAttackContext<Env>,
  ): Promise<ApiAttackOutcome> {
    if (this.#running) {
      return { kind: 'busy' };
    }
    this.#running = true;
    try {
      this.#sandbox ??= await context.createSandbox();
      const result = await performApiAttack(
        attack,
        context.makeEnv(this.#sandbox),
        { isCancelled: () => !context.isAlive() },
        context.scenarios,
      );
      return context.isAlive()
        ? { kind: 'completed', result }
        : { kind: 'discarded' };
    } catch (error) {
      return context.isAlive()
        ? { kind: 'failed', error }
        : { kind: 'discarded' };
    } finally {
      this.#running = false;
    }
  }
}
