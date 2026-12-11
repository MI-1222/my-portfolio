/**
 * 保管先の書き換えの記録 (`storedOverwrite.ts`) のテスト。
 *
 * 「書き換えが残っている」は配列の参照の一致で判定する。中身が同じ別の配列 (保存し直したファイルなど) は、残っていない扱いである。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { UnlockOutcome } from './sessionUnlock';
import {
  attachUnlockOutcome,
  canOverwrite,
  isOverwriteInEffect,
  type StoredOverwrite,
} from './storedOverwrite';

const original = new Uint8Array([1, 2, 3]);
const written = new Uint8Array([1, 2, 2]);

/** 解錠の結果を持たない書き換えの記録。 */
const overwrite: StoredOverwrite = Object.freeze({
  kind: 'tamper',
  label: 'ヘッダーの最下位ビットを反転',
  original,
  written,
  outcome: undefined,
});

const failedUnlock: UnlockOutcome = {
  succeeded: false,
  method: 'password',
  code: 'authenticationFailed',
};

const succeededUnlock: UnlockOutcome = {
  succeeded: true,
  method: 'password',
  epoch: 2n,
  entryCount: 1,
};

describe('isOverwriteInEffect', () => {
  test('保管先が書き込んだ配列そのものであれば、残っている。', () => {
    assert.equal(isOverwriteInEffect(overwrite, written), true);
  });

  test('中身が同じでも別の配列であれば、残っていない。', () => {
    assert.equal(
      isOverwriteInEffect(overwrite, new Uint8Array(written)),
      false,
    );
  });

  test('書き換える前のファイルに戻した後は、残っていない。', () => {
    assert.equal(isOverwriteInEffect(overwrite, original), false);
  });

  test('書き換えの記録か保管先が無ければ、残っていない。', () => {
    assert.equal(isOverwriteInEffect(undefined, written), false);
    assert.equal(isOverwriteInEffect(overwrite, undefined), false);
    assert.equal(isOverwriteInEffect(undefined, undefined), false);
  });
});

describe('canOverwrite', () => {
  test('書き換えの記録が無ければ、書き換えられる。', () => {
    assert.equal(canOverwrite(undefined, original), true);
  });

  test('直前の書き換えが残っている間は、重ねて書き換えられない。', () => {
    assert.equal(canOverwrite(overwrite, written), false);
  });

  test('利用者の保存で書き換えが外れた後は、書き換えられる。', () => {
    assert.equal(canOverwrite(overwrite, new Uint8Array([9])), true);
  });

  test('保管先が無ければ、書き換えられない。', () => {
    assert.equal(canOverwrite(undefined, undefined), false);
    assert.equal(canOverwrite(overwrite, undefined), false);
  });
});

describe('attachUnlockOutcome', () => {
  test('書き換えが残っていれば、解錠の結果を結び付けた新しい記録を返す。', () => {
    const attached = attachUnlockOutcome(overwrite, written, failedUnlock);
    assert.deepEqual(attached, { ...overwrite, outcome: failedUnlock });
    assert.notEqual(attached, overwrite);
    assert.equal(overwrite.outcome, undefined);
  });

  test('後の解錠の結果は、前の結果を置き換える。', () => {
    const first = attachUnlockOutcome(overwrite, written, failedUnlock);
    const second = attachUnlockOutcome(first, written, succeededUnlock);
    assert.equal(second?.outcome, succeededUnlock);
  });

  test('書き換えが外れた後の解錠の結果は、結び付けず、記録をそのまま返す。', () => {
    const attached = attachUnlockOutcome(overwrite, written, failedUnlock);
    const saved = new Uint8Array(written);
    assert.equal(
      attachUnlockOutcome(attached, saved, succeededUnlock),
      attached,
    );
  });

  test('保管先が無ければ、結び付けず、記録をそのまま返す。', () => {
    assert.equal(
      attachUnlockOutcome(overwrite, undefined, succeededUnlock),
      overwrite,
    );
  });

  test('書き換えの記録が無ければ、undefined のままである。', () => {
    assert.equal(
      attachUnlockOutcome(undefined, written, succeededUnlock),
      undefined,
    );
  });
});
