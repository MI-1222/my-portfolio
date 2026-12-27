/**
 * ターミナルのキー操作の判定を、DOM と Preact に依存しない純粋な関数で表す。
 * `useTerminal.ts` は、ここが返した判定に従って、状態の更新と既定の動作の抑止を行う。
 */

import { isPaletteShortcut } from '../cmdk/paletteKeys';

/** キーの判定に使う、`KeyboardEvent` の一部。 */
export interface KeyLike {
  /** 押されたキーの文字 (`KeyboardEvent.key`)。 */
  readonly key: string;
  /** 物理キーの位置 (`KeyboardEvent.code`)。 */
  readonly code: string;
  /** Ctrl キーが押されているか。 */
  readonly ctrlKey: boolean;
  /** Meta (Cmd) キーが押されているか。 */
  readonly metaKey: boolean;
  /** Alt (Option) キーが押されているか。 */
  readonly altKey: boolean;
  /** Shift キーが押されているか。 */
  readonly shiftKey: boolean;
  /** 修飾キーの状態を返す (`KeyboardEvent.getModifierState`)。AltGr の判定に使う。 */
  readonly getModifierState: (modifier: 'AltGraph') => boolean;
}

/** イベントの対象のうち、文字の入力欄かどうかの判定に使う部分。 */
export interface KeyTargetLike {
  /** 要素のタグ名 (大文字)。 */
  readonly tagName?: string;
  /** 編集できる要素か。 */
  readonly isContentEditable?: boolean;
  /** 要素の id。ターミナルの入力欄 (`TERMINAL_INPUT_ID`) かどうかの判定に使う。 */
  readonly id?: string;
}

/** ターミナルの入力欄の id。`TerminalModal.tsx` の入力欄と、ショートカットの判定で共有する。 */
export const TERMINAL_INPUT_ID = 'terminal-input';

/**
 * ページ全体で拾うショートカット。
 *
 * - `commandPalette`: コマンドパレットを開閉するキー。ターミナルは開いていれば閉じるだけで、既定の動作は止めない (パレット側が扱う)
 * - `toggleTerminal`: ターミナルを開閉するキー。既定の動作を止める
 */
export type GlobalShortcut = 'commandPalette' | 'toggleTerminal';

/**
 * ページ全体の keydown から、ターミナルに関わるショートカットを判定する。
 *
 * @param event 押されたキー。
 * @param target イベントの対象。文字の入力欄では、修飾キーの無い `` ` `` と、文字を打つ Option+T (macOS) を開閉に使わない。
 *   ただし、ターミナルの入力欄 (`TERMINAL_INPUT_ID`) の中の Option+T は開閉に使う。
 * @returns 該当するショートカット。該当しなければ `null`。
 */
export function resolveGlobalShortcut(
  event: KeyLike,
  target: KeyTargetLike | null,
): GlobalShortcut | null {
  if (isPaletteShortcut(event)) {
    return 'commandPalette';
  }
  const isCtrlOrMeta = event.ctrlKey || event.metaKey;

  // 1. Ctrl / Cmd + ` (US 配列) または Ctrl / Cmd + @ (JIS 配列 / VS Code の標準)。
  //    JIS 配列の @ は、`code` では判定しない。`code` が同じ `BracketLeft` の US 配列の [ (Cmd+[ はブラウザの戻る) と区別できないため。
  const isBackquoteOrAt =
    event.key === '`' ||
    event.key === '~' ||
    event.key === '@' ||
    event.code === 'Backquote';
  const isEditableTarget =
    target !== null &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable === true);
  // 2. Option + T (Alt + T)。OS の予約と衝突しにくい英字のショートカット。
  //    `key` が t のとき (Windows や Linux。文字を打たない) は、入力欄の中でも開閉する。
  //    macOS の Option+T は `key` が † になるため、物理キーの位置 (`code`) で判定する。
  //    ただし、文字を打つ入力欄の中では † を打てるよう開閉に使わない。ターミナルの入力欄だけは、同じキーで閉じられるよう開閉に使う。
  const isTerminalInput = target?.id === TERMINAL_INPUT_ID;
  const isAltT =
    event.altKey &&
    (event.key.toLowerCase() === 't' ||
      (event.code === 'KeyT' && (!isEditableTarget || isTerminalInput)));
  // 3. 文字の入力欄の外での、修飾キーの無い `。
  //    `code` では判定しない。JIS 配列の「半角/全角」キーも `code` が `Backquote` で、IME の切り替えで開閉してしまうため。
  const isBareBackquote =
    !isEditableTarget &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    event.key === '`';

  // AltGr で文字を打つと Ctrl と Alt が押された扱いになる環境があるため、修飾キーの組み合わせとみなさない。
  // `AltGraph` だけでは判定しない。macOS の Firefox は、Option を押しただけでも有効になる。
  // Firefox は Ctrl と Alt の同時押しでも有効にするため、Ctrl+Alt を含む組み合わせは開閉しない。
  const isAltGrInput = event.ctrlKey && event.getModifierState('AltGraph');
  const isModifierShortcut =
    !isAltGrInput && ((isCtrlOrMeta && isBackquoteOrAt) || isAltT);

  if (isModifierShortcut || isBareBackquote) {
    return 'toggleTerminal';
  }
  return null;
}

/** 入力欄のキー操作の種別。 */
export type InputKeyAction =
  | 'submit'
  | 'complete'
  | 'historyPrevious'
  | 'historyNext'
  | 'interrupt'
  | 'clearScreen';

/** 入力欄のキーの判定の結果。 */
export interface InputKeyDecision {
  /** 行う操作。何もしない場合は `null`。 */
  readonly action: InputKeyAction | null;
  /** キーの既定の動作 (フォームの送信、フォーカスの移動など) を止めるか。 */
  readonly preventDefault: boolean;
}

/** 入力欄のキーの判定に使う、`KeyboardEvent` の一部。 */
export interface InputKeyLike extends KeyLike {
  /** IME の変換中か。 */
  readonly isComposing: boolean;
  /** 古い仕様のキーコード。IME の変換中を表す `229` の判定にだけ使う。 */
  readonly keyCode: number;
}

/**
 * ターミナルの入力欄の keydown から、行う操作を判定する。
 *
 * - IME の変換中は、何もせず、既定の動作も止めない
 * - 処理中 (`isBusy`) は、操作をすべて受け付けない。Enter と Tab (Shift なし) だけは既定の動作を止める
 * - Enter: 実行。Tab (Shift なし): 補完。↑ / ↓: 履歴。Ctrl+C: 入力の破棄。Ctrl+L: 画面の消去
 * - Shift+Tab は、ダイアログの中のボタンへ移れるよう、止めない
 *
 * @param event 押されたキー。
 * @param isBusy コマンドの処理中か。
 * @returns 行う操作と、既定の動作を止めるか。
 */
export function resolveInputKey(
  event: InputKeyLike,
  isBusy: boolean,
): InputKeyDecision {
  const ignore: InputKeyDecision = { action: null, preventDefault: false };
  // 日本語の IME の変換を確定する Enter などを、操作として扱わない。
  if (event.isComposing || event.keyCode === 229) {
    return ignore;
  }

  const isTab = event.key === 'Tab' && !event.shiftKey;
  if (isBusy) {
    return event.key === 'Enter' || isTab
      ? { action: null, preventDefault: true }
      : ignore;
  }

  const lowerKey = event.key.toLowerCase();
  let action: InputKeyAction | null = null;
  if (event.key === 'Enter') {
    action = 'submit';
  } else if (isTab) {
    action = 'complete';
  } else if (event.key === 'ArrowUp') {
    action = 'historyPrevious';
  } else if (event.key === 'ArrowDown') {
    action = 'historyNext';
  } else if (event.ctrlKey && lowerKey === 'c') {
    action = 'interrupt';
  } else if (event.ctrlKey && lowerKey === 'l') {
    action = 'clearScreen';
  }
  return action === null ? ignore : { action, preventDefault: true };
}
