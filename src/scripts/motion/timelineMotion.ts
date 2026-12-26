/**
 * Git タイムライン(`/history`)のスクロールテリング演出モジュール。
 * マルチレーン SVG パスのスクロール伸長(`strokeDashoffset`)と、
 * コミットノード通過時のパルス点灯を提供する。
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { getLineDrawRange } from '../../utils/historyHelper';

/**
 * デスクトップ用のグラフを表示する幅のメディアクエリ。グラフの列の `sm:block` と同じ区切りにする。
 * これより狭い画面ではグラフが `display: none` のため、線の演出を作らず、グラフの点の代わりにモバイル用の点を脈動させる。
 */
const GRAPH_VISIBLE_QUERY = '(min-width: 40rem)';

/** イベントリスナーおよびトリガー解除用のクリーンアップ関数配列。 */
let cleanupCallbacks: (() => void)[] = [];

/**
 * タイムライン要素のスクロール連動アニメーションを初期化する。
 * マルチレーン SVG のパスやラインを `strokeDashoffset` と `ScrollTrigger` のスクラブで伸長し、
 * コミットノード到達時にスケールパルスアニメーションを発火させる。
 * `prefers-reduced-motion: reduce` 有効時はアニメーションを適用しない。
 *
 * 線の演出は、グラフを表示する幅 (640px 以上) のときだけ作る。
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

  // 線の演出は、グラフを表示する幅のときだけ作る。幅が変わると、GSAP が作り直すか取り消す。
  const media = gsap.matchMedia();
  media.add(GRAPH_VISIBLE_QUERY, () => {
    const animatedLines: SVGGeometryElement[] = [];

    rows.forEach((row) => {
      /** 行の線を伸ばすスクロールの範囲。`ScrollTrigger` が計算し直すたびに測る。 */
      const drawRange = () =>
        getLineDrawRange(
          row.getBoundingClientRect().top + window.scrollY,
          window.innerHeight,
          ScrollTrigger.maxScroll(window),
        );
      const lines = row.querySelectorAll<SVGGeometryElement>(
        '[data-animate="timeline-graph"] :is(path, line)',
      );

      lines.forEach((geom) => {
        // 縦線は `y2="100%"` で行の高さに合わせて伸び縮みするため、長さを測って固定しない。
        // `pathLength` で線の長さを 1 とみなし、破線の長さとずらしを比率で指定する。
        geom.setAttribute('pathLength', '1');
        geom.style.strokeDasharray = '1';
        geom.style.strokeDashoffset = '1';
        animatedLines.push(geom);

        gsap.to(geom, {
          strokeDashoffset: 0,
          ease: 'none',
          scrollTrigger: {
            trigger: row,
            start: () => drawRange().start,
            end: () => drawRange().end,
            scrub: 0.3,
          },
        });
      });
    });

    // tween とトリガーは GSAP が取り消す。ここでは、直接付けた指定を外し、線を演出の前の描き方 (全体が見える) に戻す。
    return () => {
      animatedLines.forEach((geom) => {
        geom.removeAttribute('pathLength');
        geom.style.removeProperty('stroke-dasharray');
        geom.style.removeProperty('stroke-dashoffset');
      });
    };
  });
  cleanupCallbacks.push(() => media.revert());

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

    if (commitCircles.length > 0 || mobileDot) {
      const trigger = ScrollTrigger.create({
        trigger: row,
        start: 'top 75%',
        once: true,
        onEnter: () => {
          // 表示している側の点にだけ tween を作る。グラフを出す幅ではグラフの点、狭い幅ではモバイル用の点である。
          const isGraphVisible = window.matchMedia(GRAPH_VISIBLE_QUERY).matches;
          if (commitCircles.length > 0 && isGraphVisible) {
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
          if (mobileDot && !isGraphVisible) {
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
