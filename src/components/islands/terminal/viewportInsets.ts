/**
 * 画面キーボードなどで隠れる領域の、上下の余白の判定。
 * iOS Safari と Android の Chrome は、キーボードが出てもレイアウトの viewport と `dvh` を縮めない。
 * 見えている範囲 (`visualViewport`) との差を求め、固定配置のダイアログを見える範囲に合わせるために使う。
 * DOM に依存しない純粋な関数で表し、`node:test` で直接検査する。
 */

/** 小数の丸めによる差を、余白と見なさないための許容 (px)。 */
const INSET_TOLERANCE_PX = 1;

/** 拡大率の誤差を、ピンチによる拡大と見なさないための許容。 */
const SCALE_TOLERANCE = 0.01;

/** 見えている範囲の外側にある、上下の余白 (px)。 */
export interface ViewportInsets {
  /** 上の余白。画面が上へずれた分 (iOS がキーボードを避けて画面を動かしたとき)。 */
  readonly top: number;
  /** 下の余白。キーボードなどが覆っている高さ。 */
  readonly bottom: number;
}

/** 余白が無い状態。 */
const NO_INSETS: ViewportInsets = { top: 0, bottom: 0 };

/**
 * 画面 (レイアウトの viewport) に対する、見えている範囲の上下の余白を求める。
 * ピンチで拡大しているときも見える範囲は縮むため、キーボードと区別できず、余白なしとする。
 *
 * @param layoutHeight レイアウトの viewport の高さ (`window.innerHeight`)。
 * @param visualHeight 見えている範囲の高さ (`visualViewport.height`)。
 * @param visualOffsetTop 見えている範囲の上端の位置 (`visualViewport.offsetTop`)。
 * @param scale 拡大率 (`visualViewport.scale`)。
 * @returns 上下の余白。数値が不正なとき、拡大中、許容 (1px) 以下の差は 0。
 */
export function resolveViewportInsets(
  layoutHeight: number,
  visualHeight: number,
  visualOffsetTop: number,
  scale: number,
): ViewportInsets {
  const values = [layoutHeight, visualHeight, visualOffsetTop, scale];
  if (!values.every(Number.isFinite)) {
    return NO_INSETS;
  }
  if (scale > 1 + SCALE_TOLERANCE) {
    return NO_INSETS;
  }
  // 端を引っ張ったときの反発 (iOS) で、上端の位置が負になることがある。ずれは 0 以上として扱う。
  const offsetTop = Math.max(0, visualOffsetTop);
  return {
    top: toInset(offsetTop),
    bottom: toInset(layoutHeight - visualHeight - offsetTop),
  };
}

/** 余白の値を、許容を超えるときだけ四捨五入して返す。負の値は 0。 */
function toInset(value: number): number {
  return value > INSET_TOLERANCE_PX ? Math.round(value) : 0;
}
