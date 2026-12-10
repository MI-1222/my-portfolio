/**
 * 待ちを含むコマンドの、取り消しと例外の経路のテスト。
 * コンテキストの `wait` を差し替え、ターミナルを閉じたとき (取り消し) と、途中で例外が起きたときを再現する。
 */
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { executeCommand } from './registry';
import { CommandCancelledError, createCommandScheduler } from '../commandWait';
import { createTestContext } from './terminalTestContext';

/** 処理中の印を立てて待つコマンド。`exit` も、閉じるまでの待ちの間は処理中にする。 */
const BUSY_COMMANDS = ['sokuto', 'lean', 'matrix', 'fv audit', 'exit'];

/**
 * 最初の待ちで、指定の理由で失敗する `wait` を作る。
 *
 * @param reason 失敗の理由。
 * @returns 差し替えの `wait` と、呼ばれた回数の読み取り。
 */
function failingWait(reason: unknown): {
  wait: (_ms: number) => Promise<void>;
  calls: () => number;
} {
  let calls = 0;
  return {
    wait: () => {
      calls += 1;
      return Promise.reject(reason);
    },
    calls: () => calls,
  };
}

describe('待ちの取り消し', () => {
  for (const input of BUSY_COMMANDS) {
    it(`${input} は、取り消されるとその場で止まり、処理中の印を下ろす。`, async () => {
      const failing = failingWait(new CommandCancelledError());
      const record = createTestContext({ wait: failing.wait });
      await executeCommand(input, record.context);
      assert.equal(failing.calls(), 1);
      assert.deepEqual(record.busyChanges, [true, false]);
      assert.equal(record.lines.length, 1, '最初の待ちの後の行を出さない。');
    });

    it(`${input} の取り消しは、エラーの行にしない。`, async () => {
      const record = createTestContext({
        wait: failingWait(new CommandCancelledError()).wait,
      });
      await executeCommand(input, record.context);
      assert.equal(
        record.lines.some((line) => line.type === 'error'),
        false,
      );
    });

    it(`${input} は、途中で例外が起きても処理中の印を下ろし、エラーの行を出す。`, async () => {
      const record = createTestContext({
        wait: failingWait(new Error('boom')).wait,
      });
      await executeCommand(input, record.context);
      assert.deepEqual(record.busyChanges, [true, false]);
      assert.equal(record.lines.at(-1)?.type, 'error');
      assert.match(record.lines.at(-1)?.text ?? '', /boom/);
    });
  }

  for (const input of BUSY_COMMANDS) {
    it(`${input} の待ちは、すべてコンテキストの wait を通る。`, async () => {
      // 時計を止めたまま、wait だけをすぐに解決させる。setTimeout を直に使う待ちが残っていれば終わらない。
      mock.timers.enable({ apis: ['setTimeout'] });
      try {
        const record = createTestContext({ wait: () => Promise.resolve() });
        let settled = false;
        void executeCommand(input, record.context).then(() => {
          settled = true;
        });
        for (let step = 0; step < 20 && !settled; step += 1) {
          await new Promise((resolve) => setImmediate(resolve));
        }
        assert.equal(settled, true);
      } finally {
        mock.timers.reset();
      }
    });
  }

  it('exit は、閉じる前に取り消されると、ターミナルを閉じない。', async () => {
    const record = createTestContext({
      wait: failingWait(new CommandCancelledError()).wait,
    });
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      await executeCommand('exit', record.context);
      mock.timers.tick(1000);
    } finally {
      mock.timers.reset();
    }
    assert.equal(record.closeCount, 0);
    assert.equal(record.lines.length, 1);
    assert.match(record.lines[0].text, /Goodbye/);
  });

  it('実物の管理で、途中の待ちを取り消すと、そこで止まって処理中の印を下ろす。', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const scheduler = createCommandScheduler();
      const record = createTestContext({ wait: scheduler.wait });
      const pending = executeCommand('sokuto', record.context);
      await new Promise((resolve) => setImmediate(resolve));
      mock.timers.tick(200);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(record.lines.length, 2, '1 回目の待ちの後の行まで出す。');

      scheduler.cancelAll();
      await pending;
      mock.timers.tick(10_000);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(record.lines.length, 2);
      assert.deepEqual(record.busyChanges, [true, false]);
      assert.equal(scheduler.pendingCount(), 0);
    } finally {
      mock.timers.reset();
    }
  });
});
