/**
 * ヒーローセクションの登場の演出モジュール。
 * 疑似ターミナルを浮かび上がらせる。
 */
import { gsap } from 'gsap';

/**
 * ヒーローセクションの登場の演出を初期化して再生する。
 * `prefers-reduced-motion: reduce` 有効時は何もしない。
 *
 * このモジュールは描画の後に読み込まれるため、要素をいったん消す演出は、表示済みの内容の点滅になる。
 * 名前、紹介文、ボタンは動かさない。
 *
 * @param container ヒーローセクションのルート要素。
 */
export function initHeroMotion(container: HTMLElement): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const terminal = container.querySelector<HTMLElement>(
    '[data-animate="hero-terminal"]',
  );
  if (terminal) {
    gsap.from(terminal, {
      scale: 0.98,
      autoAlpha: 0.7,
      duration: 0.45,
      ease: 'power3.out',
      clearProps: 'all',
    });
  }
}
