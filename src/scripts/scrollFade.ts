/**
 * 横にスクロールする枠に、続きがある端の薄れを付ける仕組み。
 *
 * 枠には `.scroll-fade-x` (`global.css`) を付けておく。
 * この関数は、スクロールの位置と枠の大きさから、続きが隠れている端を調べ、
 * `data-fade-start` と `data-fade-end` を更新して、薄れを出し入れする。
 * Preact の部品のうち、ターミナルの Quick バーは同じ判定を `useScrollEdges` で行い、Vault の `ScrollRegion` はこの関数を使う。
 *
 * 枠に中身が収まらず、スクロールできるあいだは、キーボードでも枠に届いてスクロールできるよう、
 * フォーカスを受け取るリージョンにもする (WCAG の `scrollable-region-focusable`)。
 * 枠に常にリージョンの属性を付けておく場合は、`keepRegion` を指定して、属性の付け外しを止められる。
 */
import { resolveScrollEdges } from '../lib/scrollEdges';

/** 続きが隠れる差を、スクロールできると見なさないための許容 (px)。小数の丸めを吸収する。 */
const SCROLLABLE_TOLERANCE_PX = 1;

/**
 * 枠の左右の端の薄れを、スクロールと大きさの変化に合わせて更新し続ける。
 *
 * @param element 横にスクロールする枠。`.scroll-fade-x` を持つ。
 * @param label 枠がスクロールできるあいだ、リージョンの名前に使う文。
 * @param options.keepRegion `true` なら、`role`、`aria-label`、`tabindex` に触れない。呼び出し側が常に付けておく枠に指定する。
 * @returns 追跡をやめる関数。枠を残したまま追跡をやめるときに呼ぶ。枠ごと取り除く場合は、呼ばなくてよい (枠と共に破棄される)。
 */
export function attachScrollFade(
  element: HTMLElement,
  label: string,
  options: { readonly keepRegion?: boolean } = {},
): () => void {
  /** 現在のスクロールの位置から、薄れの属性とフォーカスの受け取りを更新する。 */
  const update = (): void => {
    const { hasStart, hasEnd } = resolveScrollEdges(
      element.scrollLeft,
      element.clientWidth,
      element.scrollWidth,
    );
    element.dataset.fadeStart = String(hasStart);
    element.dataset.fadeEnd = String(hasEnd);

    if (options.keepRegion === true) {
      return;
    }
    const isScrollable =
      element.scrollWidth > element.clientWidth + SCROLLABLE_TOLERANCE_PX;
    if (isScrollable) {
      element.setAttribute('role', 'region');
      element.setAttribute('aria-label', label);
      element.tabIndex = 0;
    } else {
      element.removeAttribute('role');
      element.removeAttribute('aria-label');
      element.removeAttribute('tabindex');
    }
  };

  update();
  element.addEventListener('scroll', update, { passive: true });
  const observer = new ResizeObserver(update);
  observer.observe(element);
  // 枠の中身 (SVG の大きさ) が後から変わっても追えるよう、子の大きさも見る。
  for (const child of Array.from(element.children)) {
    observer.observe(child);
  }

  return () => {
    element.removeEventListener('scroll', update);
    observer.disconnect();
  };
}
