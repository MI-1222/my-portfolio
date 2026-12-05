import { useEffect, useRef, useState } from 'preact/hooks';
import type { FailureKind } from './apiAttacks';
import {
  DEFAULT_LIMITS,
  createSandboxVault,
  measureFailures,
  probeFailureLimit,
  probeHandles,
  probeIdleLimit,
  probePrivileged,
  type LimitSettings,
  type ProbeRun,
} from './apiScenarios';
import type { VaultPlayground } from './useVaultPlayground';
import { describeFailure } from './vaultSdk';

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

/** 攻撃を実行できなかった失敗。 */
export interface ApiAttackError {
  /** 失敗した攻撃。 */
  readonly attack: ApiAttackId;
  /** 利用者に見せる説明。 */
  readonly message: string;
  /** 失敗の識別子。 */
  readonly code: string;
}

/** {@link useApiAttacker} の戻り値。 */
export interface ApiAttacker {
  /** SDK を読み込み済みで、攻撃を始められるか。 */
  readonly ready: boolean;
  /** 実行中の攻撃。無い場合は `undefined`。同時に実行できるのは 1 つだけである。 */
  readonly running: ApiAttackId | undefined;
  /** 期限と再認証の設定。 */
  readonly limits: LimitSettings;
  readonly uniformity: UniformityResult | undefined;
  readonly handles: ProbeRun | undefined;
  readonly privileged: ProbeRun | undefined;
  readonly failureLimit: ProbeRun | undefined;
  readonly idleLimit: ProbeRun | undefined;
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
 *
 * @param playground 利用者のパネルの状態と操作。SDK の読み込みの状態を使う。
 */
export function useApiAttacker(playground: VaultPlayground): ApiAttacker {
  const [running, setRunning] = useState<ApiAttackId | undefined>();
  const [uniformity, setUniformity] = useState<UniformityResult | undefined>();
  const [handles, setHandles] = useState<ProbeRun | undefined>();
  const [privileged, setPrivileged] = useState<ProbeRun | undefined>();
  const [failureLimit, setFailureLimit] = useState<ProbeRun | undefined>();
  const [idleLimit, setIdleLimit] = useState<ProbeRun | undefined>();
  const [error, setError] = useState<ApiAttackError | undefined>();

  const aliveRef = useRef(true);
  const runningRef = useRef(false);
  const sandboxRef = useRef<Uint8Array | undefined>(undefined);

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
    if (loaded === undefined || runningRef.current) {
      return;
    }
    runningRef.current = true;
    setRunning(attack);
    setError(undefined);
    try {
      sandboxRef.current ??= await createSandboxVault(loaded.client);
      const env = {
        sdk: loaded.sdk,
        client: loaded.client,
        vault: sandboxRef.current,
      };
      const hooks = { isCancelled: () => !aliveRef.current };
      // 中止した結果は途中までのため、画面に反映しない。
      const keep = <T>(apply: (_value: T) => void, value: T): void => {
        if (aliveRef.current) {
          apply(value);
        }
      };
      switch (attack) {
        case 'uniformity':
          keep(setUniformity, {
            kinds: await measureFailures(env, MEASURE_ROUNDS, hooks),
            rounds: MEASURE_ROUNDS,
          });
          break;
        case 'handles':
          keep(setHandles, await probeHandles(env));
          break;
        case 'privileged':
          keep(
            setPrivileged,
            await probePrivileged(env, DEFAULT_LIMITS, hooks),
          );
          break;
        case 'failureLimit':
          keep(
            setFailureLimit,
            await probeFailureLimit(env, DEFAULT_LIMITS, hooks),
          );
          break;
        case 'idleLimit':
          keep(setIdleLimit, await probeIdleLimit(env, DEFAULT_LIMITS, hooks));
          break;
      }
    } catch (failure) {
      if (aliveRef.current) {
        setError({ attack, ...describeFailure(loaded.sdk, failure) });
      }
    } finally {
      runningRef.current = false;
      if (aliveRef.current) {
        setRunning(undefined);
      }
    }
  };

  return {
    ready,
    running,
    limits: DEFAULT_LIMITS,
    uniformity,
    handles,
    privileged,
    failureLimit,
    idleLimit,
    error,
    run,
  };
}
