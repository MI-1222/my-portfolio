/**
 * 部品のスクリプトの、二重登録の防止。
 *
 * 読み込み時の直接の呼び出しと `astro:page-load` の両方で初期化するスクリプトは、同じ要素を 2 回以上たどるため、ここを通して登録する。
 */

/**
 * セレクタに一致する要素のうち、まだ登録していないものに `setup` を適用する。
 *
 * 登録済みの印は、要素の `data-initialized` に付ける。印は要素ごとに 1 つのため、
 * 同じ要素に、別の登録を重ねて使うことはできない。
 *
 * @param selector 登録する要素のセレクタ。
 * @param setup 要素ごとに 1 回だけ実行する登録の処理。
 */
export function bindOnce<T extends HTMLElement>(
  selector: string,
  setup: (element: T) => void,
): void {
  document.querySelectorAll<T>(selector).forEach((element) => {
    if (element.dataset.initialized === 'true') {
      return;
    }
    element.dataset.initialized = 'true';
    setup(element);
  });
}
