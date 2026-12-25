/**
 * 記事の数式のブロックを、キーボードでもスクロールできる領域にする rehype のプラグイン。
 *
 * KaTeX の数式のブロック (`span.katex-display`) は、本文の列より広いと枠の中で横にスクロールする (`global.css`)。
 * 枠がフォーカスを受け取れないと、キーボードだけで操作する利用者は式の右側を読めない。
 * そのため、`role="region"`、`tabindex="0"`、`aria-label` を付け、記事の表の枠 (`rehypeTableScroll`) と同じ形にする。
 * 数式の中身は変えない。`rehypeKatex` の後に実行する必要がある。
 */
import type { HastNode } from './rehypeTableScroll';

/** KaTeX が数式のブロックに付けるクラス名。 */
export const MATH_DISPLAY_CLASS = 'katex-display';

/** 数式のブロックの領域の名前 (`aria-label`)。 */
export const MATH_SCROLL_LABEL = '数式';

/**
 * 木の中のすべての数式のブロックに、領域の属性を付ける。
 *
 * 木をその場で書き換える。数式のブロックの中には入らない。
 * すでに付いた属性は同じ値で上書きするだけのため、同じ木に 2 回適用しても結果は変わらない。
 *
 * @param tree hast の木 (通常は `root`)。
 */
export function markMathScrollRegions(tree: HastNode): void {
  for (const child of tree.children ?? []) {
    if (isMathDisplay(child)) {
      child.properties = {
        ...child.properties,
        role: 'region',
        ariaLabel: MATH_SCROLL_LABEL,
        tabIndex: 0,
      };
      continue;
    }
    markMathScrollRegions(child);
  }
}

/** ノードが数式のブロックの要素かを返す。 */
function isMathDisplay(node: HastNode): boolean {
  const className = node.properties?.className;
  return (
    node.type === 'element' &&
    Array.isArray(className) &&
    className.includes(MATH_DISPLAY_CLASS)
  );
}

/**
 * Astro の Markdown の処理系 (`unified()`) の `rehypePlugins` に渡すプラグイン。
 *
 * @returns 木を受け取り、{@link markMathScrollRegions} を適用する変換。
 */
export function rehypeMathScroll(): (tree: HastNode) => void {
  return markMathScrollRegions;
}
