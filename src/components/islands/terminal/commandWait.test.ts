/**
 * コマンドの取り消せる待ち (`commandWait.ts`) のテスト。
 * `setTimeout` は偽物の時計に差し替えて進める。
 */
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  CommandCancelledError,
  createCommandScheduler,
  isCommandCancelled,
} from './commandWait';

/** Promise の解決を、マイクロタスクが尽きるまで進める。 */
async function flush(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

/** Promise の状態を記録する。 */
function track(promise: Promise<void>): {
  state: () => 'pending' | 'resolved' | 'rejected';
  error: () => unknown;
} {
  let state: 'pending' | 'resolved' | 'rejected' = 'pending';
  let error: unknown;
  promise.then(
    () => {
      state = 'resolved';
    },
    (reason: unknown) => {
      state = 'rejected';
      error = reason;
    },
  );
  return { state: () => state, error: () => error };
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => {
  mock.timers.reset();
});

describe('createCommandScheduler の wait', () => {
  it('指定の時間が経つまで終わらず、経つと解決する。', async () => {
    const scheduler = createCommandScheduler();
    const waiting = track(scheduler.wait(100));
    mock.timers.tick(99);
    await flush();
    assert.equal(waiting.state(), 'pending');
    mock.timers.tick(1);
    await flush();
    assert.equal(waiting.state(), 'resolved');
  });

  it('終わった待ちは、終わっていない待ちの数から外れる。', async () => {
    const scheduler = createCommandScheduler();
    void scheduler.wait(10);
    void scheduler.wait(20);
    assert.equal(scheduler.pendingCount(), 2);
    mock.timers.tick(10);
    await flush();
    assert.equal(scheduler.pendingCount(), 1);
    mock.timers.tick(10);
    await flush();
    assert.equal(scheduler.pendingCount(), 0);
  });
});

describe('createCommandScheduler の cancelAll', () => {
  it('終わっていない待ちを、すべて CommandCancelledError で失敗させる。', async () => {
    const scheduler = createCommandScheduler();
    const first = track(scheduler.wait(100));
    const second = track(scheduler.wait(300));
    scheduler.cancelAll();
    await flush();
    assert.equal(first.state(), 'rejected');
    assert.equal(second.state(), 'rejected');
    assert.ok(first.error() instanceof CommandCancelledError);
    assert.ok(second.error() instanceof CommandCancelledError);
    assert.equal(scheduler.pendingCount(), 0);
  });

  it('取り消した待ちのタイマーを解除し、時間が経っても解決に変わらない。', async () => {
    const scheduler = createCommandScheduler();
    const waiting = track(scheduler.wait(100));
    const clearTimeoutSpy = mock.method(globalThis, 'clearTimeout');
    scheduler.cancelAll();
    assert.equal(clearTimeoutSpy.mock.callCount(), 1);
    clearTimeoutSpy.mock.restore();
    mock.timers.tick(200);
    await flush();
    assert.equal(waiting.state(), 'rejected');
  });

  it('終わった待ちには影響しない。', async () => {
    const scheduler = createCommandScheduler();
    const waiting = track(scheduler.wait(10));
    mock.timers.tick(10);
    await flush();
    scheduler.cancelAll();
    await flush();
    assert.equal(waiting.state(), 'resolved');
  });

  it('取り消した後の新しい待ちは、通常どおり解決する。', async () => {
    const scheduler = createCommandScheduler();
    void scheduler.wait(100).catch(() => undefined);
    scheduler.cancelAll();
    const waiting = track(scheduler.wait(50));
    mock.timers.tick(50);
    await flush();
    assert.equal(waiting.state(), 'resolved');
  });

  it('別の管理の待ちは取り消さない。', async () => {
    const cancelled = createCommandScheduler();
    const other = createCommandScheduler();
    const waiting = track(other.wait(10));
    cancelled.cancelAll();
    mock.timers.tick(10);
    await flush();
    assert.equal(waiting.state(), 'resolved');
  });
});

describe('isCommandCancelled', () => {
  it('CommandCancelledError だけを、取り消しと判定する。', () => {
    assert.equal(isCommandCancelled(new CommandCancelledError()), true);
    assert.equal(isCommandCancelled(new Error('取り消し')), false);
    assert.equal(isCommandCancelled('CommandCancelledError'), false);
    assert.equal(isCommandCancelled(undefined), false);
  });
});
