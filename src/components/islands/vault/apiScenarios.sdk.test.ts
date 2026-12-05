/**
 * 攻撃者のパネルのうち、API を呼べる者の筋書き (`apiScenarios.ts`) を、配布物の SDK と Wasm で実際に動かすテスト。
 *
 * 配布物 (`public/demos/`) の `index.js` と `vault.wasm` を、SDK の Node の入口 (`node.js`) と `worker_threads` で動かす。
 * ブラウザの Worker と、URL と SRI のハッシュでの取得の経路は通らない。
 *
 * 期待値の根拠は、テストごとに次のいずれかを書く。
 * - 仕様: SDK の doc と、題材の保証の範囲の記述 (失敗の一様性、状態の誤りでの拒否、再認証の有効期間、連続失敗と期限での施錠)。
 * - 観測: 配布物を実際に動かして確かめた値。仕様に書かれていないため、配布物を差し替えたら見直す。
 * 期限は、経過の通知が 1 秒ごとのため、設定の時間から前後に 1 秒ほどずれうる。時間の検査は、そのずれを許す範囲に絞る。
 */
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  SUCCEEDED,
  judgeProbe,
  judgeTimeDifference,
  judgeUniformity,
} from './apiAttacks';
import {
  FAILURE_PROBES,
  SANDBOX_PASSWORD,
  createSandboxVault,
  measureFailures,
  probeFailureLimit,
  probeHandles,
  probeIdleLimit,
  probePrivileged,
  type ApiAttackEnv,
  type LimitSettings,
  type ScenarioHooks,
} from './apiScenarios';
import {
  VAULT_SDK_BASE_PATH,
  type VaultClient,
  type VaultSdk,
} from './vaultSdk';

/** 配布物のディレクトリ。 */
const SDK_DIRECTORY = new URL(
  `../../../../public${VAULT_SDK_BASE_PATH}`,
  import.meta.url,
);

/** Node で SDK を読み込む口。ブラウザ向けの `VaultSdk` の `load` と、引数の形が違う。 */
interface NodeClientLoader {
  load(
    _source: { readonly module: WebAssembly.Module },
    _options: { readonly createWorker: unknown },
  ): Promise<VaultClient>;
}

/** 試験の待ちを短くした設定。経過の通知が 1 秒ごとのため、1 秒未満にはしない。 */
const SHORT_LIMITS: LimitSettings = {
  idleLimitMs: 2_000,
  reauthWindowMs: 1_500,
  maxReauthFailures: 3,
};

/** 中止しない接点。 */
const RUN_TO_END: ScenarioHooks = { isCancelled: () => false };

let env: ApiAttackEnv;

before(async () => {
  const sdk = (await import(
    new URL('index.js', SDK_DIRECTORY).href
  )) as VaultSdk;
  const { createNodeWorker } = (await import(
    new URL('node.js', SDK_DIRECTORY).href
  )) as { createNodeWorker: unknown };
  const module = await WebAssembly.compile(
    await readFile(new URL('vault.wasm', SDK_DIRECTORY)),
  );
  const loader = sdk.VaultClient as unknown as NodeClientLoader;
  const client = await loader.load(
    { module },
    { createWorker: createNodeWorker },
  );
  env = { sdk, client, vault: await createSandboxVault(client) };
});

describe('試験用の Vault', () => {
  test('SANDBOX_PASSWORD で解錠でき、エントリを持たない。', async () => {
    const session = await env.client.openVault(new Uint8Array(env.vault));
    try {
      await session.unlockWithPassword(
        new TextEncoder().encode(SANDBOX_PASSWORD),
      );
      assert.deepEqual(await session.listEntries(), []);
    } finally {
      await session.lock();
    }
  });
});

describe('認証の失敗の一様性と所要時間 (measureFailures)', () => {
  test('仕様: どの種類の失敗も、1 つの識別子と 1 つの文に揃う。', async () => {
    const kinds = await measureFailures(env, 3, RUN_TO_END);
    assert.deepEqual(
      kinds.map((kind) => kind.id),
      FAILURE_PROBES.map((probe) => probe.id),
    );
    for (const kind of kinds) {
      assert.equal(kind.attempts.length, 3, `${kind.id} の試行の数`);
    }
    const judgement = judgeUniformity(kinds);
    assert.equal(judgement.uniform, true);
    assert.deepEqual(judgement.codes, ['authenticationFailed']);
  });

  test('観測: パスワードの失敗は、ほかの種類より桁違いに遅く、時間差を観測したと判定される。', async () => {
    const kinds = await measureFailures(env, 5, RUN_TO_END);
    const difference = judgeTimeDifference(kinds);
    assert.equal(difference.verdict, 'differs');
    assert.equal(difference.slowest?.id, 'wrongPassword');
  });

  test('観測: 記録する周の数だけ試行を持ち、初回の周は含めない。', async () => {
    let calls = 0;
    const counting: ScenarioHooks = {
      isCancelled: () => false,
      now: () => {
        calls += 1;
        return calls;
      },
    };
    const kinds = await measureFailures(env, 2, counting);
    for (const kind of kinds) {
      assert.equal(kind.attempts.length, 2);
    }
    // 計測は、1 回の試行につき開始と終了の 2 回、時計を読む。初回の周も含めて 3 周を流す。
    assert.equal(calls, FAILURE_PROBES.length * 3 * 2);
  });

  test('仕様: 周の数が 0 なら、試行を記録せず、判定は一様ではない。', async () => {
    const kinds = await measureFailures(env, 0, RUN_TO_END);
    assert.ok(kinds.every((kind) => kind.attempts.length === 0));
    assert.equal(judgeUniformity(kinds).uniform, false);
  });

  test('中止すると、そこまでの試行で返る。', async () => {
    // 初回の周 (記録しない) と、続く 2 回の試行を流した後で中止する。
    let allowed = FAILURE_PROBES.length + 2;
    const kinds = await measureFailures(env, 10, {
      isCancelled: () => (allowed -= 1) < 0,
    });
    const recorded = kinds.flatMap((kind) => kind.attempts);
    assert.equal(recorded.length, 2);
    assert.deepEqual(
      kinds.map((kind) => kind.attempts.length),
      [1, 1, 0, 0],
    );
  });
});

describe('施錠中と破棄後のハンドル (probeHandles)', () => {
  test('仕様: 施錠中の操作は Wasm が状態の誤りで、破棄後の操作は SDK の JS が closed で拒否する。', async () => {
    const run = await probeHandles(env);
    const rejected = run.steps.filter((step) => step.expect === 'rejected');
    for (const step of rejected) {
      if (step.stage.startsWith('破棄後')) {
        assert.equal(step.code, 'closed', step.operation);
        assert.equal(step.source, 'sdk', step.operation);
      } else {
        assert.equal(step.code, 'invalidState', step.operation);
        assert.equal(step.source, 'wasm', step.operation);
      }
    }
    assert.deepEqual(judgeProbe(run.steps).layers, ['wasm', 'sdk']);
    assert.equal(judgeProbe(run.steps).verdict, 'blocked');
  });

  test('仕様: lock() は、破棄の後にもう一度呼んでも成功する。', async () => {
    const run = await probeHandles(env);
    const locks = run.steps.filter((step) =>
      step.operation.startsWith('lock()'),
    );
    assert.equal(locks.length, 2);
    for (const step of locks) {
      assert.equal(step.expect, 'accepted');
      assert.equal(step.code, SUCCEEDED);
    }
  });

  test('観測: 手順の数は、施錠中 5、解錠中 1、施錠 1、破棄後 6、2 回目の施錠 1 の計 14 である。', async () => {
    const run = await probeHandles(env);
    assert.equal(run.steps.length, 14);
  });
});

describe('再認証の無い特権操作 (probePrivileged)', () => {
  test('仕様: 再認証が無いか誤った間は拒否し、正しい再認証の後は許可し、有効期間の経過後は拒否する。', async () => {
    const run = await probePrivileged(env, SHORT_LIMITS, RUN_TO_END);
    const byStage = (stage: string) =>
      run.steps.filter((step) => step.stage === stage);

    for (const step of byStage('再認証の前')) {
      assert.equal(step.code, 'invalidState', step.operation);
      assert.equal(step.source, 'wasm', step.operation);
    }
    assert.equal(byStage('再認証の前').length, 3);

    const wrong = byStage('誤ったパスワードで再認証');
    assert.equal(wrong[0].code, 'authenticationFailed');
    assert.equal(wrong[1].code, 'invalidState');

    for (const step of byStage('正しいパスワードで再認証')) {
      assert.equal(step.code, SUCCEEDED, step.operation);
    }

    const expired = byStage('有効期間の経過後');
    assert.equal(expired.length, 1);
    assert.equal(expired[0].code, 'invalidState');
    assert.equal(expired[0].source, 'wasm');
    assert.equal(judgeProbe(run.steps).verdict, 'blocked');
  });

  test('観測: 有効期間の経過後に拒否されるまでの時間は、設定の前後 1 秒ほどに収まる。', async () => {
    const run = await probePrivileged(env, SHORT_LIMITS, RUN_TO_END);
    const last = run.steps[run.steps.length - 1];
    const elapsedMs = last.elapsedMs ?? Number.NaN;
    assert.ok(
      elapsedMs > SHORT_LIMITS.reauthWindowMs - 1_250 &&
        elapsedMs < SHORT_LIMITS.reauthWindowMs + 1_750,
      `経過 ${elapsedMs} ms`,
    );
  });

  test('中止すると、待たずに返り、確かめていない経過後の手順を含めない。', async () => {
    let sleeps = 0;
    const run = await probePrivileged(env, SHORT_LIMITS, {
      isCancelled: () => true,
      sleep: async () => {
        sleeps += 1;
      },
    });
    assert.equal(sleeps, 0);
    assert.equal(
      run.steps.some((step) => step.stage === '有効期間の経過後'),
      false,
    );
    assert.notEqual(judgeProbe(run.steps).verdict, 'notBlocked');
  });
});

describe('再認証の連続失敗 (probeFailureLimit)', () => {
  test('仕様: 上限の回数の誤った再認証が認証の失敗になり、上限の後は正しいパスワードでも拒否する。', async () => {
    const run = await probeFailureLimit(env, SHORT_LIMITS, RUN_TO_END);
    const failures = run.steps.filter((step) => step.expect === 'rejected');
    assert.equal(failures.length, SHORT_LIMITS.maxReauthFailures + 2);
    for (const step of failures.slice(0, SHORT_LIMITS.maxReauthFailures)) {
      assert.equal(step.code, 'authenticationFailed', step.operation);
      assert.equal(step.source, 'wasm', step.operation);
    }
    for (const step of failures.slice(SHORT_LIMITS.maxReauthFailures)) {
      assert.equal(step.code, 'closed', step.operation);
      assert.equal(step.source, 'sdk', step.operation);
    }
    assert.equal(judgeProbe(run.steps).verdict, 'blocked');
  });

  test('観測: 施錠は onLocked に expired で通知される。連続失敗でも、期限と同じ理由である。', async () => {
    const run = await probeFailureLimit(env, SHORT_LIMITS, RUN_TO_END);
    assert.equal(run.notice?.reason, 'expired');
  });

  test('仕様: 上限が 1 回なら、1 回目の誤った再認証で施錠する。', async () => {
    const run = await probeFailureLimit(
      env,
      { ...SHORT_LIMITS, maxReauthFailures: 1 },
      RUN_TO_END,
    );
    assert.equal(run.steps[0].code, 'authenticationFailed');
    assert.equal(run.steps[1].code, 'closed');
  });
});

describe('無操作の期限 (probeIdleLimit)', () => {
  test('仕様: 無操作のまま期限を過ぎると施錠し、その後の呼び出しは拒否する。', async () => {
    const run = await probeIdleLimit(env, SHORT_LIMITS, RUN_TO_END);
    assert.equal(run.notice?.reason, 'expired');
    for (const step of run.steps) {
      assert.equal(step.code, 'closed', step.operation);
      assert.equal(step.source, 'sdk', step.operation);
    }
    assert.equal(judgeProbe(run.steps).verdict, 'blocked');
  });

  test('観測: 通知までの時間は、期限の前後 1 秒ほどに収まる。', async () => {
    const run = await probeIdleLimit(env, SHORT_LIMITS, RUN_TO_END);
    const afterMs = run.notice?.afterMs ?? Number.NaN;
    assert.ok(
      afterMs > SHORT_LIMITS.idleLimitMs - 1_250 &&
        afterMs < SHORT_LIMITS.idleLimitMs + 1_750,
      `通知まで ${afterMs} ms`,
    );
  });

  test('中止すると、待たずに返り、期限の前に呼んだ操作は成功する。', async () => {
    let sleeps = 0;
    const run = await probeIdleLimit(env, SHORT_LIMITS, {
      isCancelled: () => true,
      sleep: async () => {
        sleeps += 1;
      },
    });
    assert.equal(sleeps, 0);
    assert.equal(run.notice, undefined);
    assert.equal(run.steps[0].code, SUCCEEDED);
  });
});
