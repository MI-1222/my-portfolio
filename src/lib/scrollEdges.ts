/**
 * 横にスクロールする帯のうち、スクロールの続きが隠れている端の判定。
 * DOM に依存しない純粋な関数で表し、`node:test` で直接検査する。
 */

/** 小数の丸めによる差を、続きと見なさないための許容 (px)。 */
const EDGE_TOLERANCE_PX = 1;

/** 帯の左右の端に、見えていない続きがあるか。 */
export interface ScrollEdges {
  /** 左 (先頭) の側に、スクロールで隠れた内容があるか。 */
  readonly hasStart: boolean;
  /** 右 (末尾) の側に、まだ見えていない内容があるか。 */
  readonly hasEnd: boolean;
}

/**
 * 横にスクロールする帯の、続きがある端を判定する。
 * 文字を右へ書く向き (左から右) の帯が対象である。
 *
 * @param scrollLeft 横のスクロールの位置 (`scrollLeft`)。
 * @param clientWidth 帯の見えている幅 (`clientWidth`)。
 * @param scrollWidth 内容全体の幅 (`scrollWidth`)。
 * @returns 左右の端の、続きの有無。
 */
export function resolveScrollEdges(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
): ScrollEdges {
  return {
    hasStart: scrollLeft > EDGE_TOLERANCE_PX,
    hasEnd: scrollLeft + clientWidth < scrollWidth - EDGE_TOLERANCE_PX,
  };
}
