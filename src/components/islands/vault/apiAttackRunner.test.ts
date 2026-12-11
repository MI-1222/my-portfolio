/**
 * 攻撃者のパネル (API を呼べる者) の実行の手順 (`apiAttackRunner.ts`) のテスト。
 *
 * 筋書きと試験用の Vault の作成は偽物に差し替える。筋書きそのものは `apiScenarios.sdk.test.ts` が SDK で確かめる。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FailureKind } from './apiAttacks';
import {
  ApiAttackRunner,
  DEFAULT_SCENARIOS,
  INITIAL_API_ATTACKER_STATE,
  MEASURE_ROUNDS,
  NO_RESULTS,
  performApiAttack,
  recordApiAttackResult,
  settleApiAttack,
  startApiAttack,
  type ApiAttackContext,
  type ApiAttackOutcome,
  type ApiAttackerState,
  type ApiAttackId,
  type ApiAttackResult,
  type ApiAttackResults,
  type ApiAttackScenarios,
} from './apiAttackRunner';
import {
  DEFAULT_LIMITS,
  measureFailures,
  probeFailureLimit,
  probeHandles,
  probeIdleLimit,
  probePrivileged,
  type LimitSettings,
  type ProbeRun,
  type ScenarioHooks,
} from './apiScenarios';

/** 偽物の筋書きに渡す環境。 */
interface FakeEnv {
  readonly vault: Uint8Array;
}

/** 外から解決できる Promise。 */
interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(_value: T): void;
  reject(_error: unknown): void;
}

function defer<T>(): Deferred<T> {
  let resolve: (_value: T) => void = () => undefined;
  let reject: (_error: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/**
 * Promise の結果を、待ちの無い処理 (マイクロタスク) が尽きるまでに限って待つ。
 * それまでに決まらなければ `'pending'` を返し、テストを止めない。
 */
async function settledSoon<T>(promise: Promise<T>): Promise<T | 'pending'> {
  return Promise.race([
    promise,
    new Promise<'pending'>((resolve) => {
      setTimeout(() => resolve('pending'), 0);
    }),
  ]);
}

/** 筋書きの呼び出しの記録。 */
interface ScenarioCall {
  readonly name: keyof ApiAttackScenarios<FakeEnv>;
  readonly env: FakeEnv;
  readonly rounds: number | undefined;
  readonly limits: LimitSettings | undefined;
  readonly hooks: ScenarioHooks | undefined;
}

/** 筋書きごとに異なる結果を返し、呼び出しを記録する偽物の筋書き。 */
class FakeScenarios implements ApiAttackScenarios<FakeEnv> {
  readonly calls: ScenarioCall[] = [];
  readonly kinds: readonly FailureKind[] = [
    { id: 'wrong', label: '誤ったパスワード', attempts: [] },
  ];
  readonly runs: Record<
    Exclude<keyof ApiAttackScenarios<FakeEnv>, 'measureFailures'>,
    ProbeRun
  > = {
    probeHandles: { steps: [], settings: undefined, notice: undefined },
    probePrivileged: { steps: [], settings: DEFAULT_LIMITS, notice: undefined },
    probeFailureLimit: {
      steps: [],
      settings: DEFAULT_LIMITS,
      notice: undefined,
    },
    probeIdleLimit: { steps: [], settings: DEFAULT_LIMITS, notice: undefined },
  };
  /** 設定すると、筋書きはこの Promise の結果を待ってから返る。 */
  gate: Promise<void> | undefined;
  readonly #entered = defer<void>();

  /** 最初の筋書きが呼ばれると解決する。 */
  get entered(): Promise<void> {
    return this.#entered.promise;
  }

  /** 各呼び出しの時点の `isCancelled()` の値。中止の判定を受け取らない筋書きは `undefined`。 */
  readonly cancelledAtCall: (boolean | undefined)[] = [];

  #record(call: ScenarioCall): void {
    this.calls.push(call);
    this.cancelledAtCall.push(call.hooks?.isCancelled());
    this.#entered.resolve();
  }

  async measureFailures(
    env: FakeEnv,
    rounds: number,
    hooks: ScenarioHooks,
  ): Promise<readonly FailureKind[]> {
    this.#record({
      name: 'measureFailures',
      env,
      rounds,
      limits: undefined,
      hooks,
    });
    await this.gate;
    return this.kinds;
  }

  async probeHandles(env: FakeEnv): Promise<ProbeRun> {
    this.#record({
      name: 'probeHandles',
      env,
      rounds: undefined,
      limits: undefined,
      hooks: undefined,
    });
    await this.gate;
    return this.runs.probeHandles;
  }

  async probePrivileged(
    env: FakeEnv,
    limits: LimitSettings,
    hooks: ScenarioHooks,
  ): Promise<ProbeRun> {
    this.#record({
      name: 'probePrivileged',
      env,
      rounds: undefined,
      limits,
      hooks,
    });
    await this.gate;
    return this.runs.probePrivileged;
  }

  async probeFailureLimit(
    env: FakeEnv,
    limits: LimitSettings,
    hooks: ScenarioHooks,
  ): Promise<ProbeRun> {
    this.#record({
      name: 'probeFailureLimit',
      env,
      rounds: undefined,
      limits,
      hooks,
    });
    await this.gate;
    return this.runs.probeFailureLimit;
  }

  async probeIdleLimit(
    env: FakeEnv,
    limits: LimitSettings,
    hooks: ScenarioHooks,
  ): Promise<ProbeRun> {
    this.#record({
      name: 'probeIdleLimit',
      env,
      rounds: undefined,
      limits,
      hooks,
    });
    await this.gate;
    return this.runs.probeIdleLimit;
  }
}

/** 試験用の Vault の作成とマウントの状態を偽物にした、実行の接点。 */
class FakeContext implements ApiAttackContext<FakeEnv> {
  readonly scenarios = new FakeScenarios();
  /** 作成した試験用の Vault。作成のたびに新しい配列を返す。 */
  readonly created: Uint8Array[] = [];
  /** 環境を作った試験用の Vault。 */
  readonly envVaults: Uint8Array[] = [];
  alive = true;
  /** 設定すると、作成はこの値で失敗する。 */
  createFailure: Error | undefined;
  /** 設定すると、作成はこの Promise の結果を待ってから返る。 */
  createGate: Promise<void> | undefined;

  async createSandbox(): Promise<Uint8Array> {
    await this.createGate;
    if (this.createFailure !== undefined) {
      throw this.createFailure;
    }
    const vault = new Uint8Array([this.created.length + 1]);
    this.created.push(vault);
    return vault;
  }

  makeEnv(vault: Uint8Array): FakeEnv {
    this.envVaults.push(vault);
    return { vault };
  }

  isAlive(): boolean {
    return this.alive;
  }
}

const HOOKS: ScenarioHooks = { isCancelled: () => false };
const ENV: FakeEnv = { vault: new Uint8Array([7]) };

describe('performApiAttack', () => {
  test('uniformity は、失敗の計測を MEASURE_ROUNDS 周で呼び、周の数を結果に添える。', async () => {
    const scenarios = new FakeScenarios();
    const result = await performApiAttack('uniformity', ENV, HOOKS, scenarios);
    assert.deepEqual(result, {
      attack: 'uniformity',
      value: { kinds: scenarios.kinds, rounds: MEASURE_ROUNDS },
    });
    assert.equal(MEASURE_ROUNDS, 30);
    assert.deepEqual(scenarios.calls, [
      {
        name: 'measureFailures',
        env: ENV,
        rounds: MEASURE_ROUNDS,
        limits: undefined,
        hooks: HOOKS,
      },
    ]);
  });

  test('handles は、ハンドルの筋書きを環境だけで呼ぶ。', async () => {
    const scenarios = new FakeScenarios();
    const result = await performApiAttack('handles', ENV, HOOKS, scenarios);
    assert.deepEqual(result, {
      attack: 'handles',
      value: scenarios.runs.probeHandles,
    });
    assert.equal(result.value, scenarios.runs.probeHandles);
    assert.deepEqual(
      scenarios.calls.map((call) => [call.name, call.env]),
      [['probeHandles', ENV]],
    );
  });

  for (const [attack, name] of [
    ['privileged', 'probePrivileged'],
    ['failureLimit', 'probeFailureLimit'],
    ['idleLimit', 'probeIdleLimit'],
  ] as const) {
    test(`${attack} は、${name} を画面の設定と中止の判定で呼ぶ。`, async () => {
      const scenarios = new FakeScenarios();
      const result = await performApiAttack(attack, ENV, HOOKS, scenarios);
      assert.equal(result.attack, attack);
      assert.equal(result.value, scenarios.runs[name]);
      assert.deepEqual(scenarios.calls, [
        {
          name,
          env: ENV,
          rounds: undefined,
          limits: DEFAULT_LIMITS,
          hooks: HOOKS,
        },
      ]);
    });
  }

  test('筋書きの例外は、そのまま投げる。', async () => {
    const scenarios = new FakeScenarios();
    const failure = new Error('筋書きの失敗');
    scenarios.gate = Promise.reject(failure);
    await assert.rejects(
      performApiAttack('privileged', ENV, HOOKS, scenarios),
      (error) => error === failure,
    );
  });

  test('未知の攻撃は、例外を投げる。', async () => {
    await assert.rejects(
      performApiAttack(
        'unknown' as unknown as ApiAttackId,
        ENV,
        HOOKS,
        new FakeScenarios(),
      ),
      /未知の攻撃: unknown/,
    );
  });
});

describe('ApiAttackRunner', () => {
  test('試験用の Vault を作り、その環境で攻撃を実行して、結果を返す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const outcome = await runner.run('handles', context);
    assert.deepEqual(outcome, {
      kind: 'completed',
      result: { attack: 'handles', value: context.scenarios.runs.probeHandles },
    });
    assert.equal(context.created.length, 1);
    assert.deepEqual(context.envVaults, context.created);
    assert.equal(context.scenarios.calls[0]?.env.vault, context.created[0]);
  });

  test('試験用の Vault は、2 回目以降の実行で作り直さず、同じ配列を使い回す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    await runner.run('handles', context);
    await runner.run('privileged', context);
    await runner.run('uniformity', context);
    assert.equal(context.created.length, 1);
    assert.equal(context.envVaults.length, 3);
    for (const vault of context.envVaults) {
      assert.equal(vault, context.created[0]);
    }
  });

  test('実行中は running が真で、終わると偽に戻る。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const gate = defer<void>();
    context.scenarios.gate = gate.promise;
    assert.equal(runner.running, false);
    const pending = runner.run('handles', context);
    assert.equal(runner.running, true);
    gate.resolve();
    await pending;
    assert.equal(runner.running, false);
  });

  test('実行中に重ねて実行すると、busy を返し、作成も筋書きも呼ばない。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const gate = defer<void>();
    context.scenarios.gate = gate.promise;
    const first = runner.run('handles', context);
    // 重ねた実行が待ちに入った場合も止まらないよう、門を開ける前は settledSoon で待つ。
    assert.deepEqual(await settledSoon(runner.run('privileged', context)), {
      kind: 'busy',
    });
    // 断った実行が、最初の実行の実行中の印を消さないこと。
    assert.equal(runner.running, true);
    assert.deepEqual(await settledSoon(runner.run('idleLimit', context)), {
      kind: 'busy',
    });
    gate.resolve();
    assert.equal((await first).kind, 'completed');
    assert.deepEqual(
      context.scenarios.calls.map((call) => call.name),
      ['probeHandles'],
    );
    assert.equal(context.created.length, 1);
  });

  test('試験用の Vault の作成中に重ねて実行しても、busy を返す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const gate = defer<void>();
    context.createGate = gate.promise;
    const first = runner.run('handles', context);
    assert.deepEqual(await settledSoon(runner.run('handles', context)), {
      kind: 'busy',
    });
    assert.equal(runner.running, true);
    gate.resolve();
    assert.equal((await first).kind, 'completed');
    assert.equal(context.created.length, 1);
  });

  test('試験用の Vault の作成に失敗すると、failed を返し、次の実行で作り直す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const failure = new Error('作成の失敗');
    context.createFailure = failure;
    assert.deepEqual(await runner.run('handles', context), {
      kind: 'failed',
      error: failure,
    });
    assert.equal(runner.running, false);
    assert.deepEqual(context.scenarios.calls, []);

    context.createFailure = undefined;
    assert.equal((await runner.run('handles', context)).kind, 'completed');
    assert.equal(context.created.length, 1);
    assert.equal(context.envVaults[0], context.created[0]);
  });

  test('筋書きが失敗すると、failed を返す。試験用の Vault は使い回す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const failure = new Error('筋書きの失敗');
    context.scenarios.gate = Promise.reject(failure);
    assert.deepEqual(await runner.run('idleLimit', context), {
      kind: 'failed',
      error: failure,
    });
    assert.equal(runner.running, false);

    context.scenarios.gate = undefined;
    assert.equal((await runner.run('idleLimit', context)).kind, 'completed');
    assert.equal(context.created.length, 1);
  });

  test('Error でない例外も、そのまま failed の error にする。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    context.scenarios.gate = Promise.reject('文字列の例外');
    assert.deepEqual(await runner.run('handles', context), {
      kind: 'failed',
      error: '文字列の例外',
    });
  });

  test('筋書きに渡す中止の判定は、マウントの状態に従う。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const gate = defer<void>();
    context.scenarios.gate = gate.promise;
    const pending = runner.run('failureLimit', context);
    await context.scenarios.entered;
    assert.deepEqual(context.scenarios.cancelledAtCall, [false]);
    const hooks = context.scenarios.calls[0]?.hooks;
    assert.ok(hooks);
    assert.equal(hooks.isCancelled(), false);
    context.alive = false;
    assert.equal(hooks.isCancelled(), true);
    gate.resolve();
    assert.deepEqual(await pending, { kind: 'discarded' });
  });

  test('筋書きの実行中にアンマウントすると、結果を捨てて discarded を返す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const gate = defer<void>();
    context.scenarios.gate = gate.promise;
    const pending = runner.run('privileged', context);
    // 作成を終え、筋書きが始まってからアンマウントする。
    await context.scenarios.entered;
    context.alive = false;
    gate.resolve();
    assert.deepEqual(await pending, { kind: 'discarded' });
    assert.equal(runner.running, false);
  });

  test('アンマウントの後に筋書きが失敗しても、失敗を捨てて discarded を返す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const gate = defer<void>();
    context.scenarios.gate = gate.promise;
    const pending = runner.run('privileged', context);
    await context.scenarios.entered;
    context.alive = false;
    gate.reject(new Error('打ち切りによる失敗'));
    assert.deepEqual(await pending, { kind: 'discarded' });
    assert.equal(runner.running, false);
  });

  test('試験用の Vault の作成中にアンマウントすると、筋書きは中止の状態で始まり、discarded を返す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const gate = defer<void>();
    context.createGate = gate.promise;
    const pending = runner.run('uniformity', context);
    context.alive = false;
    gate.resolve();
    assert.deepEqual(await pending, { kind: 'discarded' });
    assert.deepEqual(context.scenarios.cancelledAtCall, [true]);
  });

  test('試験用の Vault の作成中にアンマウントして作成が失敗しても、discarded を返す。', async () => {
    const runner = new ApiAttackRunner();
    const context = new FakeContext();
    const gate = defer<void>();
    context.createGate = gate.promise;
    context.createFailure = new Error('作成の失敗');
    const pending = runner.run('uniformity', context);
    context.alive = false;
    gate.resolve();
    assert.deepEqual(await pending, { kind: 'discarded' });
    assert.deepEqual(context.scenarios.calls, []);
  });
});

describe('DEFAULT_SCENARIOS', () => {
  test('各筋書きは、apiScenarios.ts の同名の関数である。', () => {
    assert.equal(DEFAULT_SCENARIOS.measureFailures, measureFailures);
    assert.equal(DEFAULT_SCENARIOS.probeHandles, probeHandles);
    assert.equal(DEFAULT_SCENARIOS.probePrivileged, probePrivileged);
    assert.equal(DEFAULT_SCENARIOS.probeFailureLimit, probeFailureLimit);
    assert.equal(DEFAULT_SCENARIOS.probeIdleLimit, probeIdleLimit);
  });
});

/** 攻撃ごとに区別できる、偽物の結果。 */
function probeRun(label: string): ProbeRun {
  return {
    steps: [],
    settings: { ...DEFAULT_LIMITS, maxReauthFailures: label.length },
    notice: undefined,
  };
}

describe('recordApiAttackResult', () => {
  const uniformity = { kinds: [], rounds: MEASURE_ROUNDS };
  const cases: readonly [ApiAttackResult, keyof ApiAttackResults][] = [
    [{ attack: 'uniformity', value: uniformity }, 'uniformity'],
    [{ attack: 'handles', value: probeRun('handles') }, 'handles'],
    [{ attack: 'privileged', value: probeRun('privileged') }, 'privileged'],
    [
      { attack: 'failureLimit', value: probeRun('failureLimit') },
      'failureLimit',
    ],
    [{ attack: 'idleLimit', value: probeRun('idleLimit') }, 'idleLimit'],
  ];

  for (const [result, key] of cases) {
    test(`${result.attack} の結果は、${key} だけに記録する。`, () => {
      const recorded = recordApiAttackResult(NO_RESULTS, result);
      assert.deepEqual(recorded, { ...NO_RESULTS, [key]: result.value });
      assert.equal(recorded[key], result.value);
    });
  }

  test('5 種を順に記録すると、すべての結果がそろう。', () => {
    let results = NO_RESULTS;
    for (const [result] of cases) {
      results = recordApiAttackResult(results, result);
    }
    assert.deepEqual(
      results,
      Object.fromEntries(cases.map(([result, key]) => [key, result.value])),
    );
  });

  /** すべての攻撃に、`cases` と異なる結果がある状態。 */
  const full: ApiAttackResults = {
    uniformity: { kinds: [], rounds: 1 },
    handles: probeRun('h'),
    privileged: probeRun('pr'),
    failureLimit: probeRun('fai'),
    idleLimit: probeRun('idle'),
  };

  for (const [result, key] of cases) {
    test(`${result.attack} の結果は、ほかの攻撃の結果を残し、${key} だけを置き換える。`, () => {
      assert.deepEqual(recordApiAttackResult(full, result), {
        ...full,
        [key]: result.value,
      });
    });
  }

  test('渡した結果のオブジェクトは書き換えない。', () => {
    const frozen = Object.freeze({ ...NO_RESULTS });
    const recorded = recordApiAttackResult(frozen, cases[1][0]);
    assert.notEqual(recorded, frozen);
    assert.deepEqual(frozen, NO_RESULTS);
  });

  test('何も実行していない状態は、すべての攻撃が undefined である。', () => {
    assert.deepEqual(NO_RESULTS, {
      uniformity: undefined,
      handles: undefined,
      privileged: undefined,
      failureLimit: undefined,
      idleLimit: undefined,
    });
  });
});

/** 失敗の説明の偽物。渡された例外を、説明の文に入れる。 */
function describeForTest(error: unknown): { message: string; code: string } {
  return { message: `説明: ${String(error)}`, code: 'testCode' };
}

describe('攻撃者のパネルの状態の遷移', () => {
  const handlesRun = probeRun('handles');
  const previousError = {
    attack: 'privileged',
    message: '前の失敗',
    code: 'previous',
  } as const;
  /** 前の攻撃の結果と失敗が残り、handles を実行中の状態。 */
  const running: ApiAttackerState = Object.freeze({
    running: 'handles',
    results: { ...NO_RESULTS, uniformity: { kinds: [], rounds: 1 } },
    error: undefined,
  });

  test('始めると、実行中の攻撃を設定し、前の失敗を消す。結果は残す。', () => {
    const before: ApiAttackerState = {
      running: undefined,
      results: running.results,
      error: previousError,
    };
    assert.deepEqual(startApiAttack(before, 'idleLimit'), {
      running: 'idleLimit',
      results: running.results,
      error: undefined,
    });
  });

  test('初期の状態は、実行中も結果も失敗も無い。', () => {
    assert.deepEqual(INITIAL_API_ATTACKER_STATE, {
      running: undefined,
      results: NO_RESULTS,
      error: undefined,
    });
  });

  /** 結果の種類ごとの、遷移後の状態。`undefined` は状態を変えない (同じ参照を返す) ことを表す。 */
  const table: readonly (readonly [
    string,
    ApiAttackOutcome,
    ApiAttackerState | undefined,
  ])[] = [
    [
      'completed',
      {
        kind: 'completed',
        result: { attack: 'handles', value: handlesRun },
      },
      {
        running: undefined,
        results: { ...running.results, handles: handlesRun },
        error: undefined,
      },
    ],
    [
      'failed',
      { kind: 'failed', error: new Error('筋書きの失敗') },
      {
        running: undefined,
        results: running.results,
        error: {
          attack: 'handles',
          message: '説明: Error: 筋書きの失敗',
          code: 'testCode',
        },
      },
    ],
    ['busy', { kind: 'busy' }, undefined],
    ['discarded', { kind: 'discarded' }, undefined],
  ];

  for (const [label, outcome, expected] of table) {
    test(`${label}: ${expected === undefined ? '状態を変えない。' : '実行中を解き、結果か失敗を記録する。'}`, () => {
      const settled = settleApiAttack(
        running,
        'handles',
        outcome,
        describeForTest,
      );
      if (expected === undefined) {
        assert.equal(settled, running);
      } else {
        assert.deepEqual(settled, expected);
      }
    });
  }

  test('失敗は、実行中の表示によらず、渡した攻撃の失敗として記録する。', () => {
    const settled = settleApiAttack(
      running,
      'idleLimit',
      { kind: 'failed', error: '文字列の例外' },
      describeForTest,
    );
    assert.deepEqual(settled.error, {
      attack: 'idleLimit',
      message: '説明: 文字列の例外',
      code: 'testCode',
    });
  });

  test('始めてから失敗し、次を始めると、失敗が消えて結果は残る。', () => {
    let state = startApiAttack(INITIAL_API_ATTACKER_STATE, 'handles');
    state = settleApiAttack(
      state,
      'handles',
      { kind: 'completed', result: { attack: 'handles', value: handlesRun } },
      describeForTest,
    );
    state = startApiAttack(state, 'privileged');
    state = settleApiAttack(
      state,
      'privileged',
      { kind: 'failed', error: new Error('x') },
      describeForTest,
    );
    assert.equal(state.running, undefined);
    assert.equal(state.error?.attack, 'privileged');
    state = startApiAttack(state, 'uniformity');
    assert.deepEqual(state, {
      running: 'uniformity',
      results: { ...NO_RESULTS, handles: handlesRun },
      error: undefined,
    });
  });
});
