/**
 * hex 表示で区間を選んだとき、説明の欄へ画面を移す必要があるかの判定。
 */

/** 固定ヘッダーの高さ (px)。これより上にある説明は、ヘッダーに隠れている。 */
export const STICKY_HEADER_HEIGHT = 65;

/**
 * 説明の欄が、画面の中に全部見えているかを調べ、見えていなければ画面を移す必要があると返す。
 * 区間を選ぶ操作は、枠の中のバイトをタップするため、枠は画面の中にある。説明は枠の直下にあり、下へはみ出しやすい。
 *
 * @param top 説明の欄の上端の、画面の上端からの位置 (px)。`getBoundingClientRect().top`。
 * @param bottom 説明の欄の下端の、画面の上端からの位置 (px)。`getBoundingClientRect().bottom`。
 * @param viewportHeight 画面の高さ (px)。
 * @param topInset 画面の上端から、貼り付いた部品 (ヘッダー、状態の帯) の下端までの距離 (px)。既定はヘッダーの高さ。
 * @returns 固定ヘッダーに隠れているか、画面の下端を越えているときは `true`。
 */
export function needsRevealExplanation(
  top: number,
  bottom: number,
  viewportHeight: number,
  topInset: number = STICKY_HEADER_HEIGHT,
): boolean {
  return top < topInset || bottom > viewportHeight;
}
