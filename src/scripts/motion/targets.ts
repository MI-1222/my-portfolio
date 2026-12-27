/**
 * 演出の対象になる要素のセレクタ。
 *
 * 対象のあるページだけで演出のモジュールを読み込むため、GSAP に依存しないモジュールに置く。
 */

/** 登場の演出をする、ヒーローのセクション。 */
export const HERO_SELECTOR = '[data-animate="hero-container"]';

/** カードの演出をする一覧。トップの制作物の一覧か、Playground の目次。どちらか 1 つだけがページにある。 */
export const CARD_LIST_SELECTOR =
  '#works, #works-grid-container, [data-animate="card-grid"]';

/** スクロールに合わせて描くタイムライン。 */
export const TIMELINE_SELECTOR = '[data-animate="timeline-container"]';

/** 演出の対象のいずれかに一致するセレクタ。演出を足す場合は、ここにも加える。 */
export const MOTION_TARGET_SELECTOR = [
  HERO_SELECTOR,
  CARD_LIST_SELECTOR,
  TIMELINE_SELECTOR,
].join(', ');
