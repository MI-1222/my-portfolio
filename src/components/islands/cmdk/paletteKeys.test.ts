/**
 * コマンドパレットの検索欄のキー判定 (`paletteKeys.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isPaletteShortcut,
  resolvePaletteKey,
  type PaletteKeyLike,
  type PaletteShortcutLike,
} from './paletteKeys';

/**
 * テスト用のキー入力を作る。
 *
 * @param key 押されたキー。
 * @param fields 上書きする欄。
 * @returns キー入力。
 */
function press(
  key: string,
  fields: Partial<PaletteKeyLike> = {},
): PaletteKeyLike {
  return { key, isComposing: false, keyCode: 0, ...fields };
}

/**
 * テスト用の、修飾キー付きのキー入力を作る。
 *
 * @param key 押されたキー。
 * @param fields 上書きする欄。
 * @returns キー入力。
 */
function chord(
  key: string,
  fields: Partial<PaletteShortcutLike> = {},
): PaletteShortcutLike {
  return { key, metaKey: false, ctrlKey: false, ...fields };
}

describe('isPaletteShortcut', () => {
  it('⌘K と Ctrl+K を開閉のショートカットとみなす。', () => {
    assert.equal(isPaletteShortcut(chord('k', { metaKey: true })), true);
    assert.equal(isPaletteShortcut(chord('k', { ctrlKey: true })), true);
  });

  it('Shift や Caps Lock で大文字の K になっても、開閉のショートカットとみなす。', () => {
    assert.equal(isPaletteShortcut(chord('K', { metaKey: true })), true);
    assert.equal(isPaletteShortcut(chord('K', { ctrlKey: true })), true);
  });

  it('修飾キーの無い K は、検索語の入力として扱う。', () => {
    assert.equal(isPaletteShortcut(chord('k')), false);
    assert.equal(isPaletteShortcut(chord('K')), false);
  });

  it('⌘ や Ctrl と K 以外のキーの組み合わせは、開閉しない。', () => {
    for (const key of ['j', 'l', 'Enter', 'Meta', 'Control']) {
      assert.equal(
        isPaletteShortcut(chord(key, { metaKey: true })),
        false,
        key,
      );
      assert.equal(
        isPaletteShortcut(chord(key, { ctrlKey: true })),
        false,
        key,
      );
    }
  });
});

describe('resolvePaletteKey', () => {
  it('下矢印で次の候補へ移り、末尾からは先頭へ戻る。', () => {
    assert.deepEqual(resolvePaletteKey(press('ArrowDown'), 3, 0), {
      type: 'select',
      index: 1,
    });
    assert.deepEqual(resolvePaletteKey(press('ArrowDown'), 3, 2), {
      type: 'select',
      index: 0,
    });
  });

  it('上矢印で前の候補へ移り、先頭からは末尾へ戻る。', () => {
    assert.deepEqual(resolvePaletteKey(press('ArrowUp'), 3, 2), {
      type: 'select',
      index: 1,
    });
    assert.deepEqual(resolvePaletteKey(press('ArrowUp'), 3, 0), {
      type: 'select',
      index: 2,
    });
  });

  it('候補が 1 件なら、矢印を押しても同じ候補にとどまる。', () => {
    for (const key of ['ArrowDown', 'ArrowUp']) {
      assert.deepEqual(resolvePaletteKey(press(key), 1, 0), {
        type: 'select',
        index: 0,
      });
    }
  });

  it('選択の位置が候補の数を超えていても、候補の範囲に戻す。', () => {
    assert.deepEqual(resolvePaletteKey(press('ArrowDown'), 3, 5), {
      type: 'select',
      index: 0,
    });
    assert.deepEqual(resolvePaletteKey(press('ArrowUp'), 3, 5), {
      type: 'select',
      index: 1,
    });
  });

  it('Enter で選択中の候補を実行する。', () => {
    assert.deepEqual(resolvePaletteKey(press('Enter'), 3, 1), {
      type: 'execute',
    });
  });

  it('IME の変換中の Enter は、確定に使うため何もしない。', () => {
    assert.equal(
      resolvePaletteKey(press('Enter', { isComposing: true }), 3, 0),
      null,
    );
    assert.equal(
      resolvePaletteKey(press('Enter', { keyCode: 229 }), 3, 0),
      null,
    );
  });

  it('候補が無ければ、矢印も Enter も何もしない。', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'Enter']) {
      assert.equal(resolvePaletteKey(press(key), 0, 0), null, key);
    }
  });

  it('ほかのキーは何もせず、既定の動作に任せる。', () => {
    for (const key of ['a', 'Tab', 'Escape', 'ArrowLeft', 'Home', ' ']) {
      assert.equal(resolvePaletteKey(press(key), 3, 0), null, key);
    }
  });
});
