import type { RefObject } from 'preact';
import { useLayoutEffect } from 'preact/hooks';

/**
 * 表示の切り替えで、範囲の中のフォーカスのある要素が消えたときに、代わりの要素へフォーカスを移す。
 * 何もしないと、フォーカスは `body` へ外れ、次の Tab がページの先頭から始まる。
 *
 * この hook を呼ぶ部品が描画し直されたときに働く。フォーカスが範囲の外にあった場合は、移さない。
 * 消えた要素が画面の外にあった場合は、移してもスクロールしない。利用者が、ほかの場所を読んでいるためである。
 *
 * @param scopeRef 対象の範囲。
 * @param fallbackRef 移す先。`tabindex` を持つか、もともとフォーカスできる要素。
 */
export function useFocusFallback(
  scopeRef: RefObject<HTMLElement | null>,
  fallbackRef: RefObject<HTMLElement | null>,
): void {
  // 描画の時点の DOM は、更新の前のものである。消える前に、フォーカスが中にあったかを調べる。
  // サーバーでの描画では参照が空のため、`document` には触れない。
  const focused = scopeRef.current?.contains(document.activeElement)
    ? document.activeElement
    : null;
  const rect = focused?.getBoundingClientRect();
  const wasInViewport =
    rect !== undefined && rect.bottom > 0 && rect.top < window.innerHeight;
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (focused !== null && (active === null || active === document.body)) {
      fallbackRef.current?.focus({ preventScroll: !wasInViewport });
    }
  });
}
