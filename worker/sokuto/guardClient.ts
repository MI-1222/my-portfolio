/**
 * Worker から、Durable Object (`SokutoGuard`) の `GuardCore` を呼ぶ窓口。
 *
 * API の処理 (`api.ts`) は、この窓口の形だけを知る。本番は Durable Object への `fetch`、
 * テストは `GuardCore` を直接呼ぶ実装を差し込む。
 */
import type {
  GuardCore,
  JudgeAdmission,
  StatusResult,
  WarmupResult,
} from './guard';

/** `GuardCore` を呼ぶ窓口。 */
export interface GuardClient {
  status(sessionId: string | undefined): Promise<StatusResult>;
  warmup(sessionId: string | undefined): Promise<WarmupResult>;
  admitJudge(sessionId: string | undefined): Promise<JudgeAdmission>;
  recordProbe(succeeded: boolean): Promise<void>;
  recordJudgeOutcome(outcome: 'served' | 'unavailable'): Promise<void>;
}

/** Durable Object の名前空間のうち、使う範囲の型。 */
export interface GuardNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

/** 唯一の Durable Object の名前。回数の上限を 1 か所で数えるため、常に同じ名前を使う。 */
const GUARD_NAME = 'sokuto-guard';

/** Durable Object の内部の呼び出しで使うオリジン。実際には通信しない。 */
const INTERNAL_ORIGIN = 'https://sokuto-guard.internal';

/**
 * Durable Object の名前空間から、窓口を作る。
 *
 * @param namespace Durable Object の名前空間 (`env.SOKUTO_GUARD`)。
 * @returns 窓口。
 */
export function createGuardClient(namespace: GuardNamespaceLike): GuardClient {
  const stub = namespace.get(namespace.idFromName(GUARD_NAME));
  async function call<T>(path: string, body: unknown): Promise<T> {
    const response = await stub.fetch(
      new Request(`${INTERNAL_ORIGIN}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
    if (!response.ok) {
      throw new Error(
        `ガードの呼び出しに失敗しました (状態 ${response.status})。`,
      );
    }
    return (await response.json()) as T;
  }
  return {
    status: (sessionId) => call<StatusResult>('/status', { sessionId }),
    warmup: (sessionId) => call<WarmupResult>('/warmup', { sessionId }),
    admitJudge: (sessionId) => call<JudgeAdmission>('/admit', { sessionId }),
    recordProbe: async (succeeded) => {
      await call('/probe', { succeeded });
    },
    recordJudgeOutcome: async (outcome) => {
      await call('/outcome', { outcome });
    },
  };
}

/**
 * `GuardCore` を直接呼ぶ窓口を作る。テストと、ローカルでの確認に使う。
 *
 * @param core 呼び出し先。
 * @param now 現在時刻 (エポックミリ秒) を返す関数。
 * @returns 窓口。
 */
export function createDirectGuardClient(
  core: GuardCore,
  now: () => number,
): GuardClient {
  return {
    status: async (sessionId) => core.status(sessionId, now()),
    warmup: async (sessionId) => core.warmup(sessionId, now()),
    admitJudge: async (sessionId) => core.admitJudge(sessionId, now()),
    recordProbe: async (succeeded) => core.recordProbe(succeeded, now()),
    recordJudgeOutcome: async (outcome) =>
      core.recordJudgeOutcome(outcome, now()),
  };
}
