/**
 * 幅の狭い画面で、画面の上に貼り付ける状態の帯の、位置の計算。
 * 帯が固定ヘッダーの下に貼り付いているあいだ、画面を移す処理は、ヘッダーと帯の両方の下に収める。
 */
import { STICKY_HEADER_HEIGHT } from '../../../lib/stickyHeader';

/** 状態の帯の属性。帯の要素に付け、位置の計算が探す。 */
export const STATE_BAND_ATTRIBUTE = 'data-vault-state-band';

/** `stickyTopInset` が読む、帯の要素の最小の形。テストで差し替えるために、必要な値だけに絞る。 */
export interface BandElement {
  /** 表示されていないとき `null`。 */
  readonly offsetParent: unknown;
  /** 帯の高さ (px)。 */
  readonly offsetHeight: number;
}

/** 固定ヘッダーの実際の高さ (px)。文字の拡大やメニューの折り返しで、既定の高さから変わるため、測る。 */
function measureHeaderHeight(): number {
  return document.querySelector('header')?.offsetHeight ?? STICKY_HEADER_HEIGHT;
}

/**
 * 画面の上端から、貼り付いた部品の下端までの距離を求める。
 * 状態の帯が表示されていて、貼り付く設定のときは、ヘッダーと帯の高さの和を返す。
 * 帯が無い幅 (1024px 以上) や、画面が低くて貼り付かないときは、ヘッダーの高さだけを返す。
 *
 * @param root 帯を探す範囲。
 * @param readPosition 要素の `position` の計算値を読む関数。
 * @param readHeaderHeight 固定ヘッダーの高さを読む関数。
 * @returns 画面の上端から、貼り付いた部品の下端までの距離 (px)。
 */
export function stickyTopInset(
  root: { querySelector(selector: string): BandElement | null } = document,
  readPosition: (band: BandElement) => string = (band) =>
    getComputedStyle(band as unknown as Element).position,
  readHeaderHeight: () => number = measureHeaderHeight,
): number {
  const headerHeight = readHeaderHeight();
  const band = root.querySelector(`[${STATE_BAND_ATTRIBUTE}]`);
  if (
    band === null ||
    band.offsetParent === null ||
    readPosition(band) !== 'sticky'
  ) {
    return headerHeight;
  }
  return headerHeight + band.offsetHeight;
}
