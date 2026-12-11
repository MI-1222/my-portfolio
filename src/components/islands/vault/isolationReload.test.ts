/**
 * Playground の 1 回だけの再読み込みの判定 (`isolationReload.ts`) のテスト。
 *
 * `sessionStorage` は、操作を記録する偽物に差し替える。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RELOAD_FLAG_KEY,
  shouldReloadForIsolation,
  type ReloadFlagStorage,
} from './isolationReload';

/** 操作を記録する偽物のストレージ。 */
class FakeStorage implements ReloadFlagStorage {
  readonly items = new Map<string, string>();
  readonly log: string[] = [];
  /** 設定すると、操作はこの値を投げる。 */
  failure: Error | undefined;

  getItem(key: string): string | null {
    this.log.push(`get:${key}`);
    this.#throwIfFailing();
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.log.push(`set:${key}=${value}`);
    this.#throwIfFailing();
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.log.push(`remove:${key}`);
    this.#throwIfFailing();
    this.items.delete(key);
  }

  #throwIfFailing(): void {
    if (this.failure !== undefined) {
      throw this.failure;
    }
  }
}

describe('shouldReloadForIsolation', () => {
  test('分離されていなければ、印を付けて再読み込みを求める。', () => {
    const storage = new FakeStorage();
    assert.equal(
      shouldReloadForIsolation(false, () => storage),
      true,
    );
    assert.equal(storage.items.get(RELOAD_FLAG_KEY), '1');
  });

  test('印がある間は、分離されていなくても再読み込みを求めない。', () => {
    const storage = new FakeStorage();
    storage.items.set(RELOAD_FLAG_KEY, '1');
    assert.equal(
      shouldReloadForIsolation(false, () => storage),
      false,
    );
    assert.deepEqual(storage.log, [`get:${RELOAD_FLAG_KEY}`]);
  });

  test('印の値によらず、印があれば再読み込みを求めない。', () => {
    const storage = new FakeStorage();
    storage.items.set(RELOAD_FLAG_KEY, '');
    assert.equal(
      shouldReloadForIsolation(false, () => storage),
      false,
    );
  });

  test('分離されていれば、印を消して再読み込みを求めない。', () => {
    const storage = new FakeStorage();
    storage.items.set(RELOAD_FLAG_KEY, '1');
    assert.equal(
      shouldReloadForIsolation(true, () => storage),
      false,
    );
    assert.equal(storage.items.has(RELOAD_FLAG_KEY), false);
  });

  test('再読み込みで分離された後に、また分離されずに開くと、もう 1 回だけ再読み込みを求める。', () => {
    const storage = new FakeStorage();
    assert.equal(
      shouldReloadForIsolation(false, () => storage),
      true,
    );
    assert.equal(
      shouldReloadForIsolation(true, () => storage),
      false,
    );
    assert.equal(
      shouldReloadForIsolation(false, () => storage),
      true,
    );
    assert.equal(
      shouldReloadForIsolation(false, () => storage),
      false,
    );
  });

  test('ほかのキーには触れない。', () => {
    const storage = new FakeStorage();
    storage.items.set('other', 'value');
    shouldReloadForIsolation(false, () => storage);
    shouldReloadForIsolation(true, () => storage);
    assert.equal(storage.items.get('other'), 'value');
    for (const entry of storage.log) {
      assert.match(entry, new RegExp(`:${RELOAD_FLAG_KEY}`));
    }
  });

  test('ストレージの取得が例外を投げると、再読み込みを求めない。', () => {
    for (const isolated of [false, true]) {
      assert.equal(
        shouldReloadForIsolation(isolated, () => {
          throw new Error('SecurityError');
        }),
        false,
      );
    }
  });

  test('印の読み書きが例外を投げると、再読み込みを求めない。', () => {
    for (const isolated of [false, true]) {
      const storage = new FakeStorage();
      storage.failure = new Error('QuotaExceededError');
      assert.equal(
        shouldReloadForIsolation(isolated, () => storage),
        false,
      );
    }
  });

  test('印を付けられなかった場合は、再読み込みを求めない。', () => {
    const storage = new FakeStorage();
    storage.setItem = (key: string, value: string): void => {
      storage.log.push(`set:${key}=${value}`);
      throw new Error('QuotaExceededError');
    };
    assert.equal(
      shouldReloadForIsolation(false, () => storage),
      false,
    );
    assert.deepEqual(storage.log, [
      `get:${RELOAD_FLAG_KEY}`,
      `set:${RELOAD_FLAG_KEY}=1`,
    ]);
  });
});
