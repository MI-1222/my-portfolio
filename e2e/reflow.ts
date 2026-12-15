/**
 * 幅の狭い画面と文字の拡大での、リフロー (横へのはみ出し) の検査に使う補助関数。
 */
import type { Page } from '@playwright/test';

/**
 * ルートの文字の大きさを、標準の何 % にするかを指定して変える。
 * ブラウザの設定で文字を拡大した状態を、ページの読み込みの後に再現する。
 *
 * @param page 対象のページ。
 * @param percent ルートの文字の大きさ (標準の 16px を 100 とした割合)。
 */
export async function setRootFontScale(
  page: Page,
  percent: number,
): Promise<void> {
  await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
}

/** {@link findOverflowingElements} の指定。 */
export interface OverflowSearchOptions {
  /** 検査する範囲の選択子。この要素の子孫を調べる。既定は `body`。 */
  readonly within?: string;
  /** サイト共通のヘッダーとフッターを対象から外すか。既定は外す。 */
  readonly excludeSiteChrome?: boolean;
}

/**
 * 表示領域の幅を超えて描画されている要素を集める。
 *
 * 次の要素は、利用者が横へはみ出しとして受け取らないため、対象から外す。
 * - サイト共通のヘッダーとフッター (`body` の直下のもの)。本文の検査とは分けて扱う。ページの中の `<header>` は対象に含める。`excludeSiteChrome` を `false` にすると含める
 * - 数式の代替表現 (`math`、`.katex-mathml`)。視覚的には隠れている
 * - 横にスクロールできる枠 (`overflow-x: auto | scroll`) の内側の要素。枠の内側で見られる
 *
 * `overflow-x: hidden | clip` の枠の内側の要素は、枠の左右の端を超えたものを対象にする。
 * 枠に切り取られて、読めなくなるためである。
 *
 * @param page 対象のページ。
 * @param options 検査する範囲と、サイト共通のヘッダーとフッターの扱い。
 * @returns はみ出した要素の説明 (タグ、左右の端、検査に使った枠の範囲、先頭の文字)。はみ出しが無ければ空配列。
 * @throws `within` に一致する要素が無い場合。何も検査せずに成功するのを防ぐ。
 */
export async function findOverflowingElements(
  page: Page,
  { within = 'body', excludeSiteChrome = true }: OverflowSearchOptions = {},
): Promise<string[]> {
  return page.evaluate(
    ({ within: scope, excludeSiteChrome: excludeChrome }) => {
      /** 端の位置の比較の許容。小数の丸めを吸収する。 */
      const TOLERANCE = 0.5;
      const excluded = excludeChrome
        ? 'body > header, body > footer, math, .katex-mathml'
        : 'math, .katex-mathml';
      const viewportWidth = document.documentElement.clientWidth;
      const overflowing: string[] = [];

      if (document.querySelector(scope) === null) {
        throw new Error(`検査の範囲 ${scope} に一致する要素が無い。`);
      }

      for (const element of document.querySelectorAll(`${scope} *`)) {
        if (element.closest(excluded) !== null) {
          continue;
        }
        const box = element.getBoundingClientRect();
        if (box.width === 0) {
          continue;
        }

        let inScroller = false;
        let limit = viewportWidth;
        let leftLimit = 0;
        for (
          let ancestor = element.parentElement;
          ancestor !== null && ancestor !== document.body;
          ancestor = ancestor.parentElement
        ) {
          const { overflowX } = getComputedStyle(ancestor);
          if (overflowX === 'auto' || overflowX === 'scroll') {
            inScroller = true;
            break;
          }
          if (overflowX === 'hidden' || overflowX === 'clip') {
            const ancestorBox = ancestor.getBoundingClientRect();
            limit = Math.min(limit, ancestorBox.right);
            leftLimit = Math.max(leftLimit, ancestorBox.left);
          }
        }
        if (inScroller) {
          continue;
        }

        if (box.right > limit + TOLERANCE || box.left < leftLimit - TOLERANCE) {
          const text = (element.textContent ?? '').trim().slice(0, 30);
          overflowing.push(
            `<${element.tagName.toLowerCase()}> left=${Math.round(box.left)} right=${Math.round(box.right)} (表示領域 ${viewportWidth}, 枠 ${Math.round(leftLimit)}〜${Math.round(limit)}) "${text}"`,
          );
        }
      }
      return overflowing;
    },
    { within, excludeSiteChrome },
  );
}
