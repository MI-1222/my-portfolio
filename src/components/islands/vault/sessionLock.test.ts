/**
 * 利用者のパネルの施錠 (`sessionLock.ts`) のテスト。
 *
 * セッションと画面との接点は、呼ばれた順を記録する偽物に差し替える。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_LOCK_MESSAGES,
  describeAutoLock,
  lockByUser,
  type LockHooks,
  type LockableSession,
} from './sessionLock';
import type { LockReason } from './vaultSdk';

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

/** 施錠の呼び出しを記録し、結果を外から決める偽物のセッション。 */
class FakeSession implements LockableSession {
  readonly #log: string[];
  readonly #result = defer<void>();

  constructor(log: string[]) {
    this.#log = log;
  }

  lock(): Promise<void> {
    this.#log.push('lock');
    return this.#result.promise;
  }

  succeed(): void {
    this.#result.resolve();
  }

  fail(error: unknown): void {
    this.#result.reject(error);
  }
}

/** 呼ばれた順を記録する接点。未保存の変更の有無は、呼ばれるたびに `dirty` を読む。 */
function recordingHooks(log: string[], state: { dirty: boolean }): LockHooks {
  return {
    hasUnsavedChanges: () => {
      log.push('read-dirty');
      return state.dirty;
    },
    showLocked: () => log.push('show-locked'),
  };
}

describe('lockByUser', () => {
  test('施錠に成功すると、施錠の後に施錠中の画面にし、成功の文を返す。', async () => {
    const log: string[] = [];
    const session = new FakeSession(log);
    const pending = lockByUser(session, recordingHooks(log, { dirty: false }));
    assert.deepEqual(log, ['read-dirty', 'lock']);
    session.succeed();
    assert.equal(await pending, '施錠に成功。');
    assert.deepEqual(log, ['read-dirty', 'lock', 'show-locked']);
  });

  test('保存していない変更があれば、破棄したことを伝える。', async () => {
    const log: string[] = [];
    const session = new FakeSession(log);
    const pending = lockByUser(session, recordingHooks(log, { dirty: true }));
    session.succeed();
    assert.equal(
      await pending,
      '施錠に成功。保存していない変更は破棄しました。',
    );
  });

  test('変更の有無は施錠の前に読む。施錠の途中で印が消えても、破棄したことを伝える。', async () => {
    const log: string[] = [];
    const state = { dirty: true };
    const session = new FakeSession(log);
    const pending = lockByUser(session, recordingHooks(log, state));
    state.dirty = false;
    session.succeed();
    assert.equal(
      await pending,
      '施錠に成功。保存していない変更は破棄しました。',
    );
    assert.deepEqual(
      log.filter((entry) => entry === 'read-dirty'),
      ['read-dirty'],
    );
  });

  test('施錠の確認に失敗しても、施錠中の画面にしてから、例外を投げ直す。', async () => {
    const log: string[] = [];
    const session = new FakeSession(log);
    const failure = new Error('施錠の確認の失敗');
    const pending = lockByUser(session, recordingHooks(log, { dirty: true }));
    session.fail(failure);
    await assert.rejects(pending, (error) => error === failure);
    assert.deepEqual(log, ['read-dirty', 'lock', 'show-locked']);
  });
});

describe('describeAutoLock', () => {
  /** 理由ごとの、変更が無い場合と、ある場合の表示。変更前の文言をそのまま固定する。 */
  const expected: readonly (readonly [LockReason, string, string])[] = [
    [
      'expired',
      '無操作の期限か再認証の連続失敗により、自動で施錠。',
      '無操作の期限か再認証の連続失敗により、自動で施錠。保存していない変更は失われました。',
    ],
    [
      'hidden',
      'タブが隠れたため、自動で施錠。',
      'タブが隠れたため、自動で施錠。保存していない変更は失われました。',
    ],
    [
      'pagehide',
      'ページを離れたため、自動で施錠。',
      'ページを離れたため、自動で施錠。保存していない変更は失われました。',
    ],
  ];

  for (const [reason, kept, lost] of expected) {
    test(`${reason}: 変更が無ければ理由だけを、あれば失われたことを加えて伝える。`, () => {
      assert.equal(describeAutoLock(reason, false), kept);
      assert.equal(describeAutoLock(reason, true), lost);
      assert.equal(AUTO_LOCK_MESSAGES[reason], kept);
    });
  }
});
