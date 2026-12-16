/**
 * 攻撃のカードと、利用者のパネルの間を行き来する移動。
 * 幅の狭い画面では、2 つが離れているため、カードから利用者のパネルへ移るリンクと、戻るリンクを置く。
 */
import { getScrollBehavior } from '../../../scripts/reducedMotion';
import { stickyTopInset } from './stickyInset';

/** 利用者のパネルの見出しの `id`。移動の先になる。 */
export const USER_PANEL_HEADING_ID = 'user-panel-heading';

/** 移った先の見出しと、貼り付いた部品の下端との間に空ける余白 (px)。 */
const HEADING_MARGIN = 12;

/** 移る前の場所。利用者のパネルから戻るために覚える。 */
export interface ReturnOrigin {
  /** 戻る先の見出しの `id`。 */
  readonly headingId: string;
  /** 戻る先の名前。リンクの文言に使う。 */
  readonly label: string;
}

/**
 * 見出しが、貼り付いたヘッダーと状態の帯の直下に来る位置まで、画面を移す。
 * 移った先の見出しにフォーカスを置き、画面の読み上げでも、移った先が分かるようにする。
 * フォーカスは、画面を移した後の位置を変えないよう、移さずに置く。
 *
 * @param headingId 移る先の見出しの `id`。見出しは `tabindex="-1"` を持つ。
 */
export function scrollToHeading(headingId: string): void {
  const heading = document.getElementById(headingId);
  if (heading === null) {
    return;
  }
  const top =
    heading.getBoundingClientRect().top +
    window.scrollY -
    stickyTopInset() -
    HEADING_MARGIN;
  window.scrollTo({ top: Math.max(0, top), behavior: getScrollBehavior() });
  heading.focus({ preventScroll: true });
}
