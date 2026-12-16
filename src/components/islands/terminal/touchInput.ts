/**
 * 入力の主な方式がタッチか。
 * タッチでは、入力欄へのフォーカスが画面キーボードを出す。操作の前に出すと、ダイアログの下端が覆われる。
 *
 * @returns 主なポインターが粗い (`pointer: coarse`) とき `true`。
 */
export function isTouchPrimaryInput(): boolean {
  return window.matchMedia('(pointer: coarse)').matches;
}
