/**
 * `rehypeMathScroll` (数式のブロックをスクロールできる領域にするプラグイン) のテスト。
 *
 * hast の木を手で組み立てて変換し、属性が付く要素と付かない要素を検査する。
 * 実際の KaTeX の出力に対する結果と画面での見え方は、ビルドしたページをブラウザで確かめる。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  markMathScrollRegions,
  MATH_DISPLAY_CLASS,
  MATH_SCROLL_LABEL,
  rehypeMathScroll,
} from './rehypeMathScroll';
import type { HastNode } from './rehypeTableScroll';

/** クラス名と子を持つ要素を作る。 */
function element(
  tagName: string,
  classNames: string[] = [],
  children: HastNode[] = [],
): HastNode {
  return {
    type: 'element',
    tagName,
    properties: classNames.length > 0 ? { className: classNames } : {},
    children,
  };
}

/** 領域の属性が付いた数式のブロックの期待値を作る。 */
function region(children: HastNode[] = []): HastNode {
  return {
    type: 'element',
    tagName: 'span',
    properties: {
      className: [MATH_DISPLAY_CLASS],
      role: 'region',
      ariaLabel: MATH_SCROLL_LABEL,
      tabIndex: 0,
    },
    children,
  };
}

/** 木を root で包む。 */
function root(children: HastNode[]): HastNode {
  return { type: 'root', children };
}

describe('markMathScrollRegions', () => {
  test('数式のブロックに role region、aria-label 数式、tabindex 0 を付け、クラスと中身は保つ', () => {
    const inner = element('span', ['katex']);
    const tree = root([element('span', [MATH_DISPLAY_CLASS], [inner])]);
    markMathScrollRegions(tree);
    assert.deepEqual(tree, root([region([inner])]));
  });

  test('段落の中や JSX の要素の子の数式のブロックにも付ける', () => {
    const tree = root([
      element('p', [], [element('span', [MATH_DISPLAY_CLASS])]),
      {
        type: 'mdxJsxFlowElement',
        children: [element('span', [MATH_DISPLAY_CLASS])],
      },
    ]);
    markMathScrollRegions(tree);
    assert.deepEqual(
      tree,
      root([
        element('p', [], [region()]),
        { type: 'mdxJsxFlowElement', children: [region()] },
      ]),
    );
  });

  test('行内の数式 (katex だけ) には付けない', () => {
    const tree = root([element('p', [], [element('span', ['katex'])])]);
    markMathScrollRegions(tree);
    assert.deepEqual(
      tree,
      root([element('p', [], [element('span', ['katex'])])]),
    );
  });

  test('数式の無い木と、子を持たないノードを含む木は変えない', () => {
    const tree = root([
      element('p', [], [{ type: 'text', value: '本文' } as HastNode]),
    ]);
    markMathScrollRegions(tree);
    assert.deepEqual(
      tree,
      root([element('p', [], [{ type: 'text', value: '本文' } as HastNode])]),
    );
  });

  test('2 回適用しても結果は変わらない', () => {
    const tree = root([element('span', [MATH_DISPLAY_CLASS])]);
    markMathScrollRegions(tree);
    markMathScrollRegions(tree);
    assert.deepEqual(tree, root([region()]));
  });

  test('数式のブロックごとに別の properties を持つ', () => {
    const tree = root([
      element('span', [MATH_DISPLAY_CLASS]),
      element('span', [MATH_DISPLAY_CLASS]),
    ]);
    markMathScrollRegions(tree);
    const [first, second] = tree.children ?? [];
    assert.notEqual(first?.properties, second?.properties);
  });
});

describe('rehypeMathScroll', () => {
  test('返す変換は markMathScrollRegions と同じく属性を付ける', () => {
    const tree = root([element('span', [MATH_DISPLAY_CLASS])]);
    rehypeMathScroll()(tree);
    assert.deepEqual(tree, root([region()]));
  });
});
