/**
 * 押せないボタンを、フォーカスを保ったまま表すための属性。
 *
 * `disabled` を付けると、ブラウザはそのボタンからフォーカスを外し、行き先が `body` になる。
 * 押した直後に無効になるボタンでは、キーボードと読み上げの利用者が操作の場所を失う。
 * そのため、見た目と読み上げは `aria-disabled` で示し、押下は自分で打ち消す。
 */

/** ボタンに展開して渡す属性。 */
export interface UnavailableButtonProps {
  readonly 'aria-disabled': boolean;
  readonly onClick: (event: Event) => void;
}

/**
 * ボタンの押せる状態を表す属性を作る。`disabled` の代わりに使う。
 * クラスの指定には、`disabled:` ではなく `aria-disabled:` を使う。
 *
 * @param unavailable 押せない場合は `true`。
 * @param onClick 押せるときの処理。フォームの送信だけを行うボタンでは省く。
 * @returns ボタンに展開する属性。押せない間の押下は、フォームの送信も含めて打ち消す。
 */
export function unavailableButtonProps(
  unavailable: boolean,
  onClick?: () => void,
): UnavailableButtonProps {
  return {
    'aria-disabled': unavailable,
    onClick: (event) => {
      if (unavailable) {
        event.preventDefault();
        return;
      }
      onClick?.();
    },
  };
}
