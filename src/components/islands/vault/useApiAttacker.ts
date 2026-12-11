import { useEffect, useRef, useState } from 'preact/hooks';
import {
  ApiAttackRunner,
  DEFAULT_SCENARIOS,
  INITIAL_API_ATTACKER_STATE,
  settleApiAttack,
  startApiAttack,
  type ApiAttackError,
  type ApiAttackId,
  type ApiAttackResults,
} from './apiAttackRunner';
import {
  DEFAULT_LIMITS,
  createSandboxVault,
  type LimitSettings,
} from './apiScenarios';
import type { VaultPlayground } from './useVaultPlayground';
import { describeFailure } from './vaultSdk';

export {
  MEASURE_ROUNDS,
  type ApiAttackError,
  type ApiAttackId,
  type UniformityResult,
} from './apiAttackRunner';

/** {@link useApiAttacker} の戻り値。攻撃ごとの直近の結果 ({@link ApiAttackResults}) を含む。 */
export interface ApiAttacker extends ApiAttackResults {
  /** SDK を読み込み済みで、攻撃を始められるか。 */
  readonly ready: boolean;
  /** 実行中の攻撃。無い場合は `undefined`。同時に実行できるのは 1 つだけである。 */
  readonly running: ApiAttackId | undefined;
  /** 期限と再認証の設定。 */
  readonly limits: LimitSettings;
  /** 直近の実行できなかった攻撃の失敗。次の実行を始めると消える。 */
  readonly error: ApiAttackError | undefined;
  /** 攻撃を実行する。ほかの攻撃を実行中、または SDK を読み込んでいない場合は何もしない。 */
  run(_attack: ApiAttackId): Promise<void>;
}

/**
 * 攻撃者のパネル (API を呼べる者) の状態と操作を提供するフック。
 *
 * 攻撃は、利用者の Vault ではなく、パスワードを知っている試験用の Vault に対して行う。
 * 試験用の Vault は、最初の攻撃の実行で 1 つ作り、ページの間は使い回す (保管はしない)。
 * 攻撃ごとに、SDK のセッションを新しく開き、終わったら施錠する。アンマウントすると、待ちを打ち切って施錠する。
 * 実行の手順は {@link ApiAttackRunner}、状態の遷移は `startApiAttack` と `settleApiAttack` が扱う。
 *
 * @param playground 利用者のパネルの状態と操作。SDK の読み込みの状態を使う。
 */
export function useApiAttacker(playground: VaultPlayground): ApiAttacker {
  const [state, setState] = useState(INITIAL_API_ATTACKER_STATE);
  const aliveRef = useRef(true);
  const [runner] = useState(() => new ApiAttackRunner());

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const ready =
    playground.phase !== 'loading' && playground.phase !== 'loadFailed';

  const run = async (attack: ApiAttackId): Promise<void> => {
    const loaded = playground.getLoaded();
    if (loaded === undefined || runner.running) {
      return;
    }
    setState((current) => startApiAttack(current, attack));
    const outcome = await runner.run(attack, {
      createSandbox: () => createSandboxVault(loaded.client),
      makeEnv: (vault) => ({ sdk: loaded.sdk, client: loaded.client, vault }),
      isAlive: () => aliveRef.current,
      scenarios: DEFAULT_SCENARIOS,
    });
    // ランナーが確かめた後、ここで再開するまでの間にアンマウントされた場合も、状態を書かない。
    if (aliveRef.current) {
      setState((current) =>
        settleApiAttack(current, attack, outcome, (error) =>
          describeFailure(loaded.sdk, error),
        ),
      );
    }
  };

  return {
    ready,
    running: state.running,
    limits: DEFAULT_LIMITS,
    ...state.results,
    error: state.error,
    run,
  };
}
