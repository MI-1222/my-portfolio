/**
 * コマンドパレットのキー操作の判定を、DOM と Preact に依存しない純粋な関数で表す。
 * 開閉のショートカット (`⌘K` / `Ctrl+K`) と、検索欄での候補の移動と実行を扱う。
 * Esc はオーバーレイの共通モジュールが扱い、Tab は止めない (ここでは判定しない)。
 */

/** 開閉のショートカットの判定に使う、`KeyboardEvent` の一部。 */
export interface PaletteShortcutLike {
  /** 押されたキーの文字 (`KeyboardEvent.key`)。 */
  readonly key: string;
  /** ⌘ キー (Windows では Windows キー) が押されているか。 */
  readonly metaKey: boolean;
  /** Ctrl キーが押されているか。 */
  readonly ctrlKey: boolean;
}

/**
 * パレットを開閉するショートカット (`⌘K` / `Ctrl+K`) かを判定する。Shift などが同時に押されていても、K なら開閉する。
 *
 * @param event 押されたキー。
 * @returns 開閉のショートカットなら `true`。
 */
export function isPaletteShortcut(event: PaletteShortcutLike): boolean {
  return (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
}

/** キーの判定に使う、`KeyboardEvent` の一部。 */
export interface PaletteKeyLike {
  /** 押されたキーの文字 (`KeyboardEvent.key`)。 */
  readonly key: string;
  /** IME の変換中か。 */
  readonly isComposing: boolean;
  /** 古いブラウザで IME の変換中を表す `229` を含む、キーの番号。 */
  readonly keyCode: number;
}

/**
 * 判定の結果。`null` は何もせず、既定の動作も止めないことを表す。
 *
 * - `select`: 選択を `index` の候補へ移す
 * - `execute`: 選択中の候補を実行する
 */
export type PaletteKeyAction =
  | { readonly type: 'select'; readonly index: number }
  | { readonly type: 'execute' }
  | null;

/**
 * 検索欄のキー入力から、行う操作を判定する。操作が `null` 以外のときは、既定の動作を止める。
 *
 * @param event 押されたキー。
 * @param itemCount 表示している候補の数。
 * @param selectedIndex 選択中の候補の位置。
 * @returns 行う操作。
 */
export function resolvePaletteKey(
  event: PaletteKeyLike,
  itemCount: number,
  selectedIndex: number,
): PaletteKeyAction {
  if (itemCount <= 0) {
    return null;
  }
  switch (event.key) {
    case 'ArrowDown':
      return { type: 'select', index: (selectedIndex + 1) % itemCount };
    case 'ArrowUp':
      return {
        type: 'select',
        index: (selectedIndex - 1 + itemCount) % itemCount,
      };
    case 'Enter':
      // IME の変換の確定に使う Enter では、候補を実行しない。
      if (event.isComposing || event.keyCode === 229) {
        return null;
      }
      return { type: 'execute' };
    default:
      return null;
  }
}
