/**
 * コマンドに渡す処理中の印の読み書き (`busyState.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBusyAccessors } from './busyState';

describe('createBusyAccessors', () => {
  it('setBusy の後の isBusy は、作った時点の値ではなく、最新の値を返す。', () => {
    const changes: boolean[] = [];
    const accessors = createBusyAccessors({ current: false }, (busy) => {
      changes.push(busy);
    });
    accessors.setBusy(true);
    assert.equal(accessors.isBusy(), true);
    accessors.setBusy(false);
    assert.equal(accessors.isBusy(), false);
    assert.deepEqual(changes, [true, false]);
  });

  it('setBusy は、渡した入れ物に値を書く (同じ入れ物から作ったほかの読み書きからも見える)。', () => {
    const busyRef = { current: false };
    const earlier = createBusyAccessors(busyRef, () => {});
    const later = createBusyAccessors(busyRef, () => {});
    later.setBusy(true);
    assert.equal(earlier.isBusy(), true);
    assert.equal(busyRef.current, true);
  });
});
