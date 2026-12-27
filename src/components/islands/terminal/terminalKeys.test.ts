/**
 * ターミナルのキー操作の判定 (`terminalKeys.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveGlobalShortcut,
  resolveInputKey,
  TERMINAL_INPUT_ID,
  type InputKeyLike,
  type KeyLike,
  type KeyTargetLike,
} from './terminalKeys';

/** 修飾キーの押下の状態。 */
type Modifiers = Pick<KeyLike, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/** 修飾キーを押していない、キーの既定値。 */
const NO_MODIFIERS: Modifiers = {
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
};

/** キーを組み立てる。 */
function key(
  keyValue: string,
  code: string,
  modifiers: Partial<Modifiers> = {},
): KeyLike {
  return {
    key: keyValue,
    code,
    ...NO_MODIFIERS,
    ...modifiers,
    getModifierState: () => false,
  };
}

/** `AltGraph` の状態が有効なキーを組み立てる。 */
function altGraphKey(
  keyValue: string,
  code: string,
  modifiers: Partial<Modifiers> = {},
): KeyLike {
  return {
    ...key(keyValue, code, modifiers),
    getModifierState: (modifier) => modifier === 'AltGraph',
  };
}

/** 入力欄のキーを組み立てる。 */
function inputKey(
  keyValue: string,
  modifiers: Partial<Modifiers> = {},
  composition: { isComposing?: boolean; keyCode?: number } = {},
): InputKeyLike {
  return {
    ...key(keyValue, '', modifiers),
    isComposing: composition.isComposing ?? false,
    keyCode: composition.keyCode ?? 0,
  };
}

/** 文字の入力欄ではない対象。 */
const BODY: KeyTargetLike = { tagName: 'BODY', isContentEditable: false };

describe('resolveGlobalShortcut', () => {
  const cases: readonly {
    name: string;
    event: KeyLike;
    target: KeyTargetLike | null;
    expected: ReturnType<typeof resolveGlobalShortcut>;
  }[] = [
    {
      name: 'Cmd+K はパレット',
      event: key('k', 'KeyK', { metaKey: true }),
      target: BODY,
      expected: 'commandPalette',
    },
    {
      name: 'Ctrl+Shift+K (大文字の K) もパレット',
      event: key('K', 'KeyK', { ctrlKey: true, shiftKey: true }),
      target: BODY,
      expected: 'commandPalette',
    },
    {
      name: '入力欄の中の Ctrl+K もパレット',
      event: key('k', 'KeyK', { ctrlKey: true }),
      target: { tagName: 'INPUT' },
      expected: 'commandPalette',
    },
    {
      name: 'Ctrl+` (US 配列) はターミナル',
      event: key('`', 'Backquote', { ctrlKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Cmd+` はターミナル',
      event: key('`', 'Backquote', { metaKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Ctrl+~ (Shift 付きの `) はターミナル',
      event: key('~', 'Backquote', { ctrlKey: true, shiftKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Ctrl+@ (JIS 配列) はターミナル',
      event: key('@', 'BracketLeft', { ctrlKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: '入力欄の中の Ctrl+` もターミナル',
      event: key('`', 'Backquote', { ctrlKey: true }),
      target: { tagName: 'TEXTAREA' },
      expected: 'toggleTerminal',
    },
    {
      name: 'Alt+T はターミナル',
      event: key('t', 'KeyT', { altKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Alt+Shift+T はターミナル',
      event: key('T', 'KeyT', { altKey: true, shiftKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: '入力欄の外の ` だけでもターミナル',
      event: key('`', 'Backquote'),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: '対象が無い ` だけでもターミナル',
      event: key('`', 'Backquote'),
      target: null,
      expected: 'toggleTerminal',
    },
    {
      name: 'input の中の ` だけでは何もしない',
      event: key('`', 'Backquote'),
      target: { tagName: 'INPUT' },
      expected: null,
    },
    {
      name: 'textarea の中の ` だけでは何もしない',
      event: key('`', 'Backquote'),
      target: { tagName: 'TEXTAREA' },
      expected: null,
    },
    {
      name: '編集できる要素の中の ` だけでは何もしない',
      event: key('`', 'Backquote'),
      target: { tagName: 'DIV', isContentEditable: true },
      expected: null,
    },
    {
      name: 'Alt+` では何もしない',
      event: key('`', 'Backquote', { altKey: true }),
      target: BODY,
      expected: null,
    },
    {
      name: 'AltGr で打つ @ (Ctrl と Alt が押された扱い) では何もしない',
      event: altGraphKey('@', 'KeyQ', { ctrlKey: true, altKey: true }),
      target: { tagName: 'INPUT' },
      expected: null,
    },
    {
      name: 'AltGr で打つ ~ では何もしない',
      event: altGraphKey('~', 'BracketRight', { ctrlKey: true, altKey: true }),
      target: BODY,
      expected: null,
    },
    {
      name: 'AltGr+T で打つ文字では何もしない',
      event: altGraphKey('ŧ', 'KeyT', { ctrlKey: true, altKey: true }),
      target: BODY,
      expected: null,
    },
    {
      name: 'Option で AltGraph が有効になる環境 (macOS の Firefox) の Option+T はターミナル',
      event: altGraphKey('†', 'KeyT', { altKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Ctrl と、key だけが @ のキー (US 配列の Shift+2) はターミナル',
      event: key('@', 'Digit2', { ctrlKey: true, shiftKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Ctrl と、key だけが ~ のキー (JIS 配列の Shift+^) はターミナル',
      event: key('~', 'Equal', { ctrlKey: true, shiftKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Ctrl と、code だけが Backquote のキー (デッドキー) はターミナル',
      event: key('Dead', 'Backquote', { ctrlKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: '入力欄の外の ~ (Shift 付きの `) だけでは何もしない',
      event: key('~', 'Backquote', { shiftKey: true }),
      target: BODY,
      expected: null,
    },
    {
      name: '入力欄の外の ` (JIS 配列の Shift+@) だけでもターミナル',
      event: key('`', 'BracketLeft', { shiftKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Ctrl+[ (US 配列。ブラウザの戻るなどに使う) では何もしない',
      event: key('[', 'BracketLeft', { ctrlKey: true }),
      target: BODY,
      expected: null,
    },
    {
      name: 'Cmd+[ (macOS のブラウザの戻る) では何もしない',
      event: key('[', 'BracketLeft', { metaKey: true }),
      target: BODY,
      expected: null,
    },
    {
      name: 'Cmd+Shift+[ (macOS のタブの切り替え) では何もしない',
      event: key('{', 'BracketLeft', { metaKey: true, shiftKey: true }),
      target: BODY,
      expected: null,
    },
    {
      name: '入力欄の外の「半角/全角」キー (code は Backquote) では何もしない',
      event: key('Zenkaku', 'Backquote'),
      target: BODY,
      expected: null,
    },
    {
      name: '入力欄の外の「半角/全角」キーの逆の切り替えでも何もしない',
      event: key('Hankaku', 'Backquote'),
      target: BODY,
      expected: null,
    },
    {
      name: '入力欄の外の、修飾キーの無いデッドキー (code は Backquote) では何もしない',
      event: key('Dead', 'Backquote'),
      target: BODY,
      expected: null,
    },
    {
      name: '入力欄の外の、IME の処理中のキー (key は Process) では何もしない',
      event: key('Process', 'Backquote'),
      target: BODY,
      expected: null,
    },
    {
      name: 'input の中の Option+T (key は †) では何もしない († を打てるようにする)',
      event: key('†', 'KeyT', { altKey: true }),
      target: { tagName: 'INPUT' },
      expected: null,
    },
    {
      name: 'textarea の中の Option+T (key は †) では何もしない',
      event: key('†', 'KeyT', { altKey: true }),
      target: { tagName: 'TEXTAREA' },
      expected: null,
    },
    {
      name: '編集できる要素の中の Option+T (key は †) では何もしない',
      event: key('†', 'KeyT', { altKey: true }),
      target: { tagName: 'DIV', isContentEditable: true },
      expected: null,
    },
    {
      name: 'ターミナルの入力欄の中の Option+T (key は †) はターミナル (同じキーで閉じる)',
      event: key('†', 'KeyT', { altKey: true }),
      target: { tagName: 'INPUT', id: TERMINAL_INPUT_ID },
      expected: 'toggleTerminal',
    },
    {
      name: 'ターミナルの入力欄の中の ` だけでは何もしない (` を打てるようにする)',
      event: key('`', 'Backquote'),
      target: { tagName: 'INPUT', id: TERMINAL_INPUT_ID },
      expected: null,
    },
    {
      name: 'input の中の Alt+T (key は t。文字を打たない) はターミナル',
      event: key('t', 'KeyT', { altKey: true }),
      target: { tagName: 'INPUT' },
      expected: 'toggleTerminal',
    },
    {
      name: '編集できる要素の中の Alt+T (key は t) はターミナル',
      event: key('t', 'KeyT', { altKey: true }),
      target: { tagName: 'DIV', isContentEditable: true },
      expected: 'toggleTerminal',
    },
    {
      name: 'macOS の Option+T (key は †) はターミナル',
      event: key('†', 'KeyT', { altKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'macOS の Option+Shift+T (key は ˇ) はターミナル',
      event: key('ˇ', 'KeyT', { altKey: true, shiftKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: '入力欄の外の、key だけが ` のキーでもターミナル',
      event: key('`', 'Quote'),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: 'Ctrl+Alt+T もターミナル',
      event: key('t', 'KeyT', { ctrlKey: true, altKey: true }),
      target: BODY,
      expected: 'toggleTerminal',
    },
    {
      name: '修飾キーの無い k では何もしない',
      event: key('k', 'KeyK'),
      target: BODY,
      expected: null,
    },
    {
      name: '修飾キーの無い @ (JIS 配列) では何もしない',
      event: key('@', 'BracketLeft'),
      target: BODY,
      expected: null,
    },
    {
      name: 'ほかの文字では何もしない',
      event: key('a', 'KeyA'),
      target: BODY,
      expected: null,
    },
    {
      name: 'Ctrl とほかの文字では何もしない',
      event: key('a', 'KeyA', { ctrlKey: true }),
      target: BODY,
      expected: null,
    },
    {
      name: 'Alt とほかの文字では何もしない',
      event: key('r', 'KeyR', { altKey: true }),
      target: BODY,
      expected: null,
    },
  ];

  for (const tc of cases) {
    it(`${tc.name}。`, () => {
      assert.equal(resolveGlobalShortcut(tc.event, tc.target), tc.expected);
    });
  }
});

describe('resolveInputKey', () => {
  const cases: readonly {
    name: string;
    event: InputKeyLike;
    isBusy: boolean;
    expected: ReturnType<typeof resolveInputKey>;
  }[] = [
    {
      name: 'Enter は実行',
      event: inputKey('Enter'),
      isBusy: false,
      expected: { action: 'submit', preventDefault: true },
    },
    {
      name: 'Tab は補完',
      event: inputKey('Tab'),
      isBusy: false,
      expected: { action: 'complete', preventDefault: true },
    },
    {
      name: 'Shift+Tab は止めない (ボタンへ移る)',
      event: inputKey('Tab', { shiftKey: true }),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: '↑ は前の履歴',
      event: inputKey('ArrowUp'),
      isBusy: false,
      expected: { action: 'historyPrevious', preventDefault: true },
    },
    {
      name: '↓ は次の履歴',
      event: inputKey('ArrowDown'),
      isBusy: false,
      expected: { action: 'historyNext', preventDefault: true },
    },
    {
      name: 'Ctrl+C は入力の破棄',
      event: inputKey('c', { ctrlKey: true }),
      isBusy: false,
      expected: { action: 'interrupt', preventDefault: true },
    },
    {
      name: 'Ctrl+Shift+C (大文字の C) も入力の破棄',
      event: inputKey('C', { ctrlKey: true, shiftKey: true }),
      isBusy: false,
      expected: { action: 'interrupt', preventDefault: true },
    },
    {
      name: 'Cmd+C は止めない (コピー)',
      event: inputKey('c', { metaKey: true }),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: 'Ctrl+L は画面の消去',
      event: inputKey('l', { ctrlKey: true }),
      isBusy: false,
      expected: { action: 'clearScreen', preventDefault: true },
    },
    {
      name: 'Ctrl+Shift+L (大文字の L) も画面の消去',
      event: inputKey('L', { ctrlKey: true, shiftKey: true }),
      isBusy: false,
      expected: { action: 'clearScreen', preventDefault: true },
    },
    {
      name: 'Cmd+L は止めない (ブラウザのアドレスバー)',
      event: inputKey('l', { metaKey: true }),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: '修飾キーの無い l は止めない',
      event: inputKey('l'),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: 'ふつうの文字は止めない',
      event: inputKey('a'),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: 'Esc は扱わない (オーバーレイの共通の処理に任せる)',
      event: inputKey('Escape'),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: 'IME の変換中の Enter は、実行も抑止もしない',
      event: inputKey('Enter', {}, { isComposing: true }),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: 'keyCode 229 (IME の処理中) の Enter は、実行も抑止もしない',
      event: inputKey('Enter', {}, { keyCode: 229 }),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: 'IME の変換中の ↑ は、履歴を呼ばない',
      event: inputKey('ArrowUp', {}, { isComposing: true }),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: 'IME の変換中の Tab は、補完しない',
      event: inputKey('Tab', {}, { isComposing: true }),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: 'IME の変換中の Ctrl+C と Ctrl+L は、扱わない',
      event: inputKey('c', { ctrlKey: true }, { keyCode: 229 }),
      isBusy: false,
      expected: { action: null, preventDefault: false },
    },
    {
      name: '処理中でも、IME の変換中の Enter は既定の動作を止めない',
      event: inputKey('Enter', {}, { isComposing: true }),
      isBusy: true,
      expected: { action: null, preventDefault: false },
    },
    {
      name: '処理中の Enter は、何もせずに既定の動作だけを止める',
      event: inputKey('Enter'),
      isBusy: true,
      expected: { action: null, preventDefault: true },
    },
    {
      name: '処理中の Tab は、何もせずに既定の動作だけを止める',
      event: inputKey('Tab'),
      isBusy: true,
      expected: { action: null, preventDefault: true },
    },
    {
      name: '処理中の Shift+Tab は止めない',
      event: inputKey('Tab', { shiftKey: true }),
      isBusy: true,
      expected: { action: null, preventDefault: false },
    },
    {
      name: '処理中の ↑ は、履歴を呼ばない',
      event: inputKey('ArrowUp'),
      isBusy: true,
      expected: { action: null, preventDefault: false },
    },
    {
      name: '処理中の ↓ は、履歴を呼ばない',
      event: inputKey('ArrowDown'),
      isBusy: true,
      expected: { action: null, preventDefault: false },
    },
    {
      name: '処理中の Ctrl+C は、入力を破棄しない',
      event: inputKey('c', { ctrlKey: true }),
      isBusy: true,
      expected: { action: null, preventDefault: false },
    },
    {
      name: '処理中の Ctrl+L は、画面を消さない',
      event: inputKey('l', { ctrlKey: true }),
      isBusy: true,
      expected: { action: null, preventDefault: false },
    },
  ];

  for (const tc of cases) {
    it(`${tc.name}。`, () => {
      assert.deepEqual(resolveInputKey(tc.event, tc.isBusy), tc.expected);
    });
  }
});
