/**
 * Git タイムライン(`/history`)のスクロールテリング演出モジュール。
 * マルチレーン SVG パスのスクロール伸長(`strokeDashoffset`)と、
 * コミットノード通過時のパルス点灯を提供する。
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

/** イベントリスナーおよびトリガー解除用のクリーンアップ関数配列。 */
let cleanupCallbacks: (() => void)[] = [];

/**
 * タイムライン要素のスクロール連動アニメーションを初期化する。
 * マルチレーン SVG のパスやラインを `strokeDashoffset` と `ScrollTrigger` のスクラブで伸長し、
 * コミットノード到達時にスケールパルスアニメーションを発火させる。
 * `prefers-reduced-motion: reduce` 有効時はアニメーションを適用しない。
 *
 * 線には `pathLength="1"` を付け、長さの比率で伸ばす。項目の開閉で行の高さが変わっても、線は途切れない。
 * ただし、トリガーの位置は自動では計算し直されない。行の高さを変えた側が `window` に `layout-change` を発行する。
 *
 * 対象は `data-animate` の値で探す。`container` の中の各行に `timeline-row`、
 * 行の中のデスクトップ用のグラフの `<svg>` に `timeline-graph`、モバイル用の点に `timeline-mobile-dot` を付ける。
 * 線 (`path`、`line`) とコミットの点 (`circle`) は `timeline-graph` の中だけから探す。
 * 属性の無い要素は演出の対象にならず、エラーも出ない。
 *
 * @param container タイムラインセクションのルート要素。
 */
export function initTimelineMotion(container: HTMLElement): void {
  destroyTimelineMotion();

  const prefersReduced = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;

  const rows = gsap.utils.toArray<HTMLElement>(
    container.querySelectorAll<HTMLElement>('[data-animate="timeline-row"]'),
  );
  if (rows.length === 0) {
    return;
  }

  if (prefersReduced) {
    return;
  }

  rows.forEach((row) => {
    const desktopSvg = row.querySelector<SVGSVGElement>(
      '[data-animate="timeline-graph"]',
    );
    const commitCircles = gsap.utils.toArray<SVGCircleElement>(
      desktopSvg?.querySelectorAll<SVGCircleElement>('circle') ?? [],
    );
    const mobileDot = row.querySelector<HTMLElement>(
      '[data-animate="timeline-mobile-dot"]',
    );

    if (desktopSvg) {
      const pathsAndLines = gsap.utils.toArray<SVGGeometryElement>(
        desktopSvg.querySelectorAll<SVGGeometryElement>('path, line'),
      );

      pathsAndLines.forEach((geom) => {
        // 縦線は `y2="100%"` で行の高さに合わせて伸び縮みするため、長さを測って固定しない。
        // `pathLength` で線の長さを 1 とみなし、破線の長さとずらしを比率で指定する。
        geom.setAttribute('pathLength', '1');
        geom.style.strokeDasharray = '1';
        geom.style.strokeDashoffset = '1';

        const tween = gsap.to(geom, {
          strokeDashoffset: 0,
          ease: 'none',
          scrollTrigger: {
            trigger: row,
            start: 'top 85%',
            end: 'top 55%',
            scrub: 0.3,
          },
        });

        cleanupCallbacks.push(() => {
          tween.scrollTrigger?.kill();
          tween.kill();
          // 破線の指定と `pathLength` を一緒に外し、線を演出の前の描き方 (全体が見える) に戻す。
          geom.removeAttribute('pathLength');
          geom.style.removeProperty('stroke-dasharray');
          geom.style.removeProperty('stroke-dashoffset');
        });
      });
    }

    if (commitCircles.length > 0 || mobileDot) {
      const trigger = ScrollTrigger.create({
        trigger: row,
        start: 'top 75%',
        once: true,
        onEnter: () => {
          if (commitCircles.length > 0) {
            gsap.fromTo(
              commitCircles,
              { scale: 1.4, transformOrigin: 'center center' },
              {
                scale: 1.0,
                duration: 0.4,
                ease: 'back.out(2)',
                clearProps: 'transform',
              },
            );
          }
          if (mobileDot) {
            gsap.fromTo(
              mobileDot,
              { scale: 1.5 },
              {
                scale: 1.0,
                duration: 0.35,
                ease: 'back.out(2)',
                clearProps: 'transform',
              },
            );
          }
        },
      });

      cleanupCallbacks.push(() => {
        trigger.kill();
      });
    }
  });
}

/** タイムラインの `ScrollTrigger` インスタンスおよびアニメーションを破棄する。 */
export function destroyTimelineMotion(): void {
  cleanupCallbacks.forEach((cleanup) => cleanup());
  cleanupCallbacks = [];
}
