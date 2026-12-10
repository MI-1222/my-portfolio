/**
 * `rehypeTableScroll` (記事の表を横スクロールの枠で包むプラグイン) のテスト。
 *
 * hast の木を手で組み立てて変換し、表が枠で包まれる位置と、枠の属性を検査する。
 * 枠のクラス名は `global.css` の規則と対になるため、規則が残っていることも検査する。
 * 実際の MDX からの変換 (属性の HTML への書き出し) と画面での見え方は、ビルドしたページをブラウザで確かめる。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import {
  type HastNode,
  rehypeTableScroll,
  TABLE_SCROLL_CLASS,
  TABLE_SCROLL_LABEL,
  wrapTables,
} from './rehypeTableScroll';

/** 中身を区別するための印を持つ表を作る。 */
function table(mark: string): HastNode {
  return {
    type: 'element',
    tagName: 'table',
    properties: {},
    children: [text(mark)],
  };
}

/** 子を持たない文字のノードを作る。 */
function text(value: string): HastNode {
  return { type: 'text', value } as HastNode;
}

/** 任意の要素を作る。 */
function element(tagName: string, children: HastNode[] = []): HastNode {
  return { type: 'element', tagName, properties: {}, children };
}

/** 枠で包まれた表の期待値を作る。 */
function wrapped(inner: HastNode): HastNode {
  return {
    type: 'element',
    tagName: 'div',
    properties: {
      className: [TABLE_SCROLL_CLASS],
      role: 'region',
      ariaLabel: TABLE_SCROLL_LABEL,
      tabIndex: 0,
    },
    children: [inner],
  };
}

/** 木を root で包む。 */
function root(children: HastNode[]): HastNode {
  return { type: 'root', children };
}

describe('wrapTables', () => {
  const cases: {
    name: string;
    input: () => HastNode;
    expected: () => HastNode;
  }[] = [
    {
      name: 'root の直下の表を枠で包む',
      input: () => root([element('p'), table('a'), element('p')]),
      expected: () => root([element('p'), wrapped(table('a')), element('p')]),
    },
    {
      name: '並んだ複数の表をそれぞれ別の枠で包む',
      input: () => root([table('a'), table('b')]),
      expected: () => root([wrapped(table('a')), wrapped(table('b'))]),
    },
    {
      name: '要素の中の表を、その位置のまま包む',
      input: () => root([element('section', [element('p'), table('a')])]),
      expected: () =>
        root([element('section', [element('p'), wrapped(table('a'))])]),
    },
    {
      name: 'MDX の JSX の要素の子の表も包む',
      input: () =>
        root([{ type: 'mdxJsxFlowElement', children: [table('a')] }]),
      expected: () =>
        root([{ type: 'mdxJsxFlowElement', children: [wrapped(table('a'))] }]),
    },
    {
      name: '表の無い木は変えない',
      input: () => root([element('p', [element('code')]), element('pre')]),
      expected: () => root([element('p', [element('code')]), element('pre')]),
    },
    {
      name: '子を持たないノード (段落の文字) を含む木でも、表だけを包む',
      input: () => root([element('p', [text('本文')]), text('\n'), table('a')]),
      expected: () =>
        root([element('p', [text('本文')]), text('\n'), wrapped(table('a'))]),
    },
    {
      name: '空の root は変えない',
      input: () => root([]),
      expected: () => root([]),
    },
    {
      name: '表の中には入らず、入れ子の表は外側の表だけを包む',
      input: () => {
        const outer = table('outer');
        outer.children = [element('tr', [element('td', [table('inner')])])];
        return root([outer]);
      },
      expected: () => {
        const outer = table('outer');
        outer.children = [element('tr', [element('td', [table('inner')])])];
        return root([wrapped(outer)]);
      },
    },
    {
      name: 'table 以外の名前の要素 (thead など) は包まない',
      input: () => root([element('thead'), element('tbody')]),
      expected: () => root([element('thead'), element('tbody')]),
    },
  ];

  for (const { name, input, expected } of cases) {
    test(name, () => {
      const tree = input();
      wrapTables(tree);
      assert.deepEqual(tree, expected());
    });
  }

  test('2 回適用しても枠は二重にならない', () => {
    const tree = root([element('section', [table('a')]), table('b')]);
    wrapTables(tree);
    wrapTables(tree);
    assert.deepEqual(
      tree,
      root([element('section', [wrapped(table('a'))]), wrapped(table('b'))]),
    );
  });

  test('枠ごとに別の properties を持ち、1 つを書き換えても他に波及しない', () => {
    const tree = root([table('a'), table('b')]);
    wrapTables(tree);
    const [first, second] = tree.children ?? [];
    assert.notEqual(first?.properties, second?.properties);
    assert.notEqual(
      first?.properties?.className,
      second?.properties?.className,
    );
  });
});

describe('枠の属性と global.css の規則', () => {
  test('枠はクラス table-scroll、role region、aria-label 表、tabindex 0 を持つ', () => {
    const tree = root([table('a')]);
    wrapTables(tree);
    assert.deepEqual(tree.children?.[0]?.properties, {
      className: ['table-scroll'],
      role: 'region',
      ariaLabel: '表',
      tabIndex: 0,
    });
  });

  test('global.css に、枠のクラスを横スクロールにする規則がある', () => {
    const css = readFileSync(
      new URL('../../styles/global.css', import.meta.url),
      'utf8',
    );
    const rule = css.match(
      new RegExp(`^\\.${TABLE_SCROLL_CLASS} \\{([^}]*)\\}`, 'm'),
    );
    assert.ok(rule, `.${TABLE_SCROLL_CLASS} の規則が見つからない。`);
    assert.match(rule[1] ?? '', /overflow-x:\s*auto;/);
  });
});

describe('rehypeTableScroll', () => {
  test('返す変換は wrapTables と同じく表を包む', () => {
    const tree = root([table('a')]);
    rehypeTableScroll()(tree);
    assert.deepEqual(tree, root([wrapped(table('a'))]));
  });
});
