/**
 * 判定の完了後に、結果の欄へ画面を移す必要があるかの判定。
 */

/** 固定ヘッダーの高さ (px)。これより上にある見出しは、ヘッダーに隠れている。 */
export const STICKY_HEADER_HEIGHT = 65;

/**
 * 見出しの下に、最低限見えていてほしい高さ (px)。見出しだけが下端に見えても、結果が出たと気づけない。
 * 幅 390px で 3 行になる最長のエラー文は、見出しの上端から約 114px まで続く。それが欠けずに収まる高さにする。
 */
export const MIN_VISIBLE_BELOW_HEADING = 120;

/**
 * 結果の欄の見出しが、画面の中の読める位置にあるかを調べ、画面を移す必要があるかを返す。
 *
 * @param headingTop 結果の見出しの上端の、画面の上端からの位置 (px)。`getBoundingClientRect().top`。
 * @param viewportHeight 画面の高さ (px)。
 * @returns 移す必要があれば `true`。固定ヘッダーに隠れているか、下端に近すぎるか、画面の外にあるとき。
 */
export function shouldRevealResults(
  headingTop: number,
  viewportHeight: number,
): boolean {
  return (
    headingTop < STICKY_HEADER_HEIGHT ||
    headingTop > viewportHeight - MIN_VISIBLE_BELOW_HEADING
  );
}
