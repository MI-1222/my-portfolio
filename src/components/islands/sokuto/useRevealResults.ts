import { useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import { shouldRevealResults } from '../../../lib/sokuto/scrollReveal';
import { getScrollBehavior } from '../../../scripts/reducedMotion';

/** 判定の状況のうち、移動の判断に使う区分。 */
type OutcomeStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * 判定が完了したとき、結果の欄が画面の外にあれば、そこへ画面を移すためのフック。
 * 縦積みでは、結果や失敗の表示が画面の下に出て、何も起きなかったように見えるため。
 *
 * - 判定の開始 (`loading`) の後の、成功 (`ready`) と失敗 (`error`) のときだけ移す。表示を開いた直後や、入力の誤りでは移さない。
 * - 結果の見出しが、固定ヘッダーに隠れず、画面の下端に近すぎない位置にあれば、移さない。
 * - 動きを減らす設定 (`prefers-reduced-motion`) では、滑らかに動かさず、即座に移す。
 * - フォーカスは移さない。結果と失敗の通知は、結果の欄の `role` が読み上げる。
 * - 移すかどうかは、判定の完了を描画した時点の 1 回だけ判断する。その後に、上の欄の高さが変わっても、判断し直さない。
 *
 * @param status 判定の状況。
 * @returns 移動先の要素に付ける ref。固定ヘッダーに隠れないよう、要素に `scroll-mt-20` などを付ける。
 */
export function useRevealResults(
  status: OutcomeStatus,
): RefObject<HTMLDivElement | null> {
  const target = useRef<HTMLDivElement>(null);
  const judging = useRef(false);

  useEffect(() => {
    if (status === 'loading') {
      judging.current = true;
      return;
    }
    if (!judging.current) {
      return;
    }
    judging.current = false;
    if (status !== 'ready' && status !== 'error') {
      return;
    }
    const element = target.current;
    if (element === null) {
      return;
    }
    // 判定は、外枠ではなく見出しの位置で行う (枠線と余白の分だけ、見出しは下にある)。
    const heading = element.querySelector('h2') ?? element;
    if (
      !shouldRevealResults(
        heading.getBoundingClientRect().top,
        window.innerHeight,
      )
    ) {
      return;
    }
    element.scrollIntoView({ block: 'start', behavior: getScrollBehavior() });
  }, [status]);

  return target;
}
