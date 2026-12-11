/**
 * 利用者のパネルの操作の実行 (`operationGate.ts`) のテスト。
 *
 * 画面との接点は、呼ばれた順を記録する偽物に差し替える。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OperationGate,
  canDiscardVault,
  canOverwriteStored,
  type OperationHooks,
  type StoredAccessState,
} from './operationGate';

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

/** 呼ばれた順を記録する接点。`gate` を渡すと、各接点の時点の `busy` も記録する。 */
function recordingHooks<R>(
  log: unknown[],
  gate?: OperationGate,
): OperationHooks<R> {
  const busy = (): string => (gate === undefined ? '' : `:${gate.busy}`);
  return {
    onStart: () => log.push(`start${busy()}`),
    onSucceeded: (result) => log.push(['succeeded', result]),
    onFailed: (error) => log.push(['failed', error]),
    onSettled: () => log.push(`settled${busy()}`),
    onSkipped: () => log.push('skipped'),
  };
}

describe('OperationGate', () => {
  test('操作が成功すると、開始・成功・終了の順に呼び、true を返す。', async () => {
    const gate = new OperationGate();
    const log: unknown[] = [];
    const ran = await gate.run(async () => 'result', recordingHooks(log, gate));
    assert.equal(ran, true);
    assert.deepEqual(log, [
      'start:true',
      ['succeeded', 'result'],
      'settled:false',
    ]);
    assert.equal(gate.busy, false);
  });

  test('結果が undefined でも、成功として渡す。', async () => {
    const gate = new OperationGate();
    const log: unknown[] = [];
    assert.equal(
      await gate.run(async () => undefined, recordingHooks(log)),
      true,
    );
    assert.deepEqual(log, ['start', ['succeeded', undefined], 'settled']);
  });

  test('操作が例外を投げると、失敗を渡して false を返す。例外は投げ直さない。', async () => {
    const gate = new OperationGate();
    const log: unknown[] = [];
    const failure = new Error('操作の失敗');
    const ran = await gate.run(
      async () => {
        throw failure;
      },
      recordingHooks(log, gate),
    );
    assert.equal(ran, false);
    assert.deepEqual(log, ['start:true', ['failed', failure], 'settled:false']);
    assert.equal(gate.busy, false);
  });

  test('成功の処理が例外を投げても、失敗として扱い、実行中を解く。', async () => {
    const gate = new OperationGate();
    const log: unknown[] = [];
    const failure = new Error('表示の失敗');
    const ran = await gate.run(async () => 'result', {
      ...recordingHooks<string>(log, gate),
      onSucceeded: () => {
        throw failure;
      },
    });
    assert.equal(ran, false);
    assert.deepEqual(log, ['start:true', ['failed', failure], 'settled:false']);
  });

  test('操作の実行中に別の操作を渡すと、実行せずに onSkipped を呼び、false を返す。', async () => {
    const gate = new OperationGate();
    const log: unknown[] = [];
    const pending = defer<string>();
    const first = gate.run(() => pending.promise, recordingHooks(log));
    assert.equal(gate.busy, true);

    let secondCalled = false;
    const second = await gate.run(async () => {
      secondCalled = true;
      return 'second';
    }, recordingHooks(log));
    assert.equal(second, false);
    assert.equal(secondCalled, false);
    assert.deepEqual(log, ['start', 'skipped']);

    pending.resolve('first');
    assert.equal(await first, true);
    assert.deepEqual(log, [
      'start',
      'skipped',
      ['succeeded', 'first'],
      'settled',
    ]);
  });

  test('onSkipped が無くても、実行中の別の操作は実行しない。', async () => {
    const gate = new OperationGate();
    const pending = defer<void>();
    const first = gate.run(() => pending.promise, recordingHooks([]));
    const { onSkipped: _omitted, ...hooks } = recordingHooks<void>([]);
    let called = false;
    assert.equal(
      await gate.run(async () => {
        called = true;
      }, hooks),
      false,
    );
    assert.equal(called, false);
    pending.resolve();
    await first;
  });

  test('失敗した操作の後は、次の操作を実行できる。', async () => {
    const gate = new OperationGate();
    await gate.run(async () => {
      throw new Error('操作の失敗');
    }, recordingHooks([]));
    const log: unknown[] = [];
    assert.equal(await gate.run(async () => 'next', recordingHooks(log)), true);
    assert.deepEqual(log, ['start', ['succeeded', 'next'], 'settled']);
  });

  test('操作が Promise を返さずに同期で例外を投げても、失敗として扱い、実行中を解く。', async () => {
    const gate = new OperationGate();
    const log: unknown[] = [];
    const failure = new Error('同期の失敗');
    const ran = await gate.run(
      (): Promise<string> => {
        throw failure;
      },
      recordingHooks(log, gate),
    );
    assert.equal(ran, false);
    assert.deepEqual(log, ['start:true', ['failed', failure], 'settled:false']);
  });

  test('操作は、開始の処理の後で呼ぶ。', async () => {
    const gate = new OperationGate();
    const log: unknown[] = [];
    await gate.run(async () => {
      log.push('operation');
      return 'result';
    }, recordingHooks(log));
    assert.deepEqual(log, [
      'start',
      'operation',
      ['succeeded', 'result'],
      'settled',
    ]);
  });
});

/** 状態の全 8 通りと、捨てる・書き換えるの可否。 */
const ACCESS_TABLE: readonly (readonly [
  StoredAccessState,
  { readonly discard: boolean; readonly overwrite: boolean },
])[] = [
  [
    { hasStored: true, hasSession: false, busy: false },
    { discard: true, overwrite: true },
  ],
  [
    { hasStored: true, hasSession: true, busy: false },
    { discard: false, overwrite: false },
  ],
  [
    { hasStored: true, hasSession: false, busy: true },
    { discard: false, overwrite: false },
  ],
  [
    { hasStored: true, hasSession: true, busy: true },
    { discard: false, overwrite: false },
  ],
  [
    { hasStored: false, hasSession: false, busy: false },
    { discard: true, overwrite: false },
  ],
  [
    { hasStored: false, hasSession: true, busy: false },
    { discard: false, overwrite: false },
  ],
  [
    { hasStored: false, hasSession: false, busy: true },
    { discard: false, overwrite: false },
  ],
  [
    { hasStored: false, hasSession: true, busy: true },
    { discard: false, overwrite: false },
  ],
];

describe('保管先を外から変える操作の可否', () => {
  for (const [state, expected] of ACCESS_TABLE) {
    const label = `保管 ${state.hasStored}、セッション ${state.hasSession}、実行中 ${state.busy}`;
    test(`${label}: 捨てる ${expected.discard}、書き換える ${expected.overwrite}。`, () => {
      assert.equal(canDiscardVault(state), expected.discard);
      assert.equal(canOverwriteStored(state), expected.overwrite);
    });
  }
});
