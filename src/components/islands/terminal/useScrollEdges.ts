import { useEffect, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { resolveScrollEdges, type ScrollEdges } from '../../../lib/scrollEdges';

/** 続きが無い状態。要素がまだ無いときの初期値にも使う。 */
const NO_EDGES: ScrollEdges = { hasStart: false, hasEnd: false };

/**
 * 横にスクロールする要素の、続きが隠れている端を追う。
 * スクロールと、要素の大きさの変化 (画面の向き、文字の拡大) で更新する。
 *
 * @param ref 追う要素への参照。
 * @param active 追うか。要素を表示している間だけ `true` にする。
 * @returns 左右の端の、続きの有無。
 */
export function useScrollEdges(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>(NO_EDGES);

  useEffect(() => {
    const element = ref.current;
    if (!active || !element) {
      return;
    }
    const update = (): void => {
      const next = resolveScrollEdges(
        element.scrollLeft,
        element.clientWidth,
        element.scrollWidth,
      );
      // 同じ値のまま再描画しない。
      setEdges((previous) =>
        previous.hasStart === next.hasStart && previous.hasEnd === next.hasEnd
          ? previous
          : next,
      );
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [ref, active]);

  return edges;
}
