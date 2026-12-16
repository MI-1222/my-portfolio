import { useEffect, useState } from 'preact/hooks';
import { resolveViewportInsets, type ViewportInsets } from './viewportInsets';

/** 余白が無い状態。`visualViewport` が無い環境と、初期値に使う。 */
const NO_INSETS: ViewportInsets = { top: 0, bottom: 0 };

/**
 * 画面キーボードなどが覆う、上下の余白を追う。
 * `visualViewport` の `resize` と `scroll` (iOS が画面を動かしたとき) で更新する。
 *
 * @param active 追うか。ダイアログを表示している間だけ `true` にする。
 * @returns 上下の余白 (px)。`visualViewport` が無い環境では 0。
 */
export function useViewportInsets(active: boolean): ViewportInsets {
  const [insets, setInsets] = useState<ViewportInsets>(NO_INSETS);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) {
      setInsets(NO_INSETS);
      return;
    }
    const update = (): void => {
      const next = resolveViewportInsets(
        window.innerHeight,
        viewport.height,
        viewport.offsetTop,
        viewport.scale,
      );
      // 同じ値のまま再描画しない。
      setInsets((previous) =>
        previous.top === next.top && previous.bottom === next.bottom
          ? previous
          : next,
      );
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [active]);

  return insets;
}
