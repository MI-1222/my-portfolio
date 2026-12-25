/**
 * 記事の表を、横にスクロールできる枠で包む rehype のプラグイン。
 *
 * 表の最小幅 (折り返さない数式や長い語を含むセルの幅) が本文の列より広いと、
 * 表がはみ出してページ全体が横にスクロールする。
 * 各 `<table>` を `overflow-x: auto` の枠 (`div.table-scroll`) で包み、はみ出しを枠の中に閉じ込める。
 * 枠はキーボードでもスクロールできるよう、フォーカスを受け取る領域 (`role="region"`、`tabindex="0"`) にする。
 * 枠の見た目は `global.css` の `.prose .table-scroll` で定める。
 */

/** hast のノードのうち、このプラグインが読み書きする部分だけを表す型。 */
export interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/** 枠に付けるクラス名。`global.css` の規則と対になる。 */
export const TABLE_SCROLL_CLASS = 'table-scroll';

/** 枠の領域の名前 (`aria-label`)。 */
export const TABLE_SCROLL_LABEL = '表';

/**
 * 木の中のすべての `<table>` を、横スクロールの枠で包む。
 *
 * 木をその場で書き換える。MDX の JSX の要素 (`mdxJsxFlowElement`) の子の表も包む。
 * すでに枠の直下にある表は包み直さないため、同じ木に 2 回適用しても枠は二重にならない。
 * 表の中には入らない (入れ子の表は外側の表だけを包む)。
 *
 * @param tree hast の木 (通常は `root`)。
 */
export function wrapTables(tree: HastNode): void {
  const children = tree.children;
  if (!children) return;
  const parentIsWrapper = isTableScroll(tree);
  children.forEach((child, index) => {
    if (isElement(child, 'table')) {
      if (!parentIsWrapper) children[index] = createWrapper(child);
      return;
    }
    wrapTables(child);
  });
}

/** ノードが指定した名前の要素かを返す。 */
function isElement(node: HastNode, tagName: string): boolean {
  return node.type === 'element' && node.tagName === tagName;
}

/** ノードがこのプラグインの枠かを返す。 */
function isTableScroll(node: HastNode): boolean {
  const className = node.properties?.className;
  return (
    isElement(node, 'div') &&
    Array.isArray(className) &&
    className.includes(TABLE_SCROLL_CLASS)
  );
}

/** 表を包む枠を作る。properties は枠ごとに新しく作り、枠どうしで共有しない。 */
function createWrapper(table: HastNode): HastNode {
  return {
    type: 'element',
    tagName: 'div',
    properties: {
      className: [TABLE_SCROLL_CLASS],
      role: 'region',
      ariaLabel: TABLE_SCROLL_LABEL,
      tabIndex: 0,
    },
    children: [table],
  };
}

/**
 * Astro の Markdown の処理系 (`unified()`) の `rehypePlugins` に渡すプラグイン。
 *
 * @returns 木を受け取り、{@link wrapTables} を適用する変換。
 */
export function rehypeTableScroll(): (tree: HastNode) => void {
  return wrapTables;
}
