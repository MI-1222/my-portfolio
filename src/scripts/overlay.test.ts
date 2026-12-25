/**
 * オーバーレイのモジュール (`overlay.ts`) のテスト。
 *
 * 偽物の環境の上で、次を検査する。
 *
 * - スクロールのロック: ID の集合による数え方、重複した呼び出しの扱い、ロック前の値への復元、スクロールバーの幅の補正
 * - 重なりの管理: 外側への `inert` の付け外し、Esc で閉じる順序、閉じたときのフォーカスの戻り先
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  createOverlayStack,
  createScrollLock,
  type OverlayStackEnvironment,
  type ScrollLockEnvironment,
  type ScrollLockStyle,
  isDismissKey,
} from './overlay';

/** 偽物の環境の作り方。 */
interface FakeEnvironmentOptions {
  /** スクロールバーの幅 (px)。 */
  scrollbarWidth?: number;
  /** 計算済みの `padding-right` (px)。 */
  computedPaddingRight?: number;
  /** インラインのスタイルの初期値。 */
  initialStyle?: Partial<ScrollLockStyle>;
}

/** 偽物の環境と、書き換えられるスタイル。 */
interface FakeEnvironment {
  environment: ScrollLockEnvironment;
  /** 今の `<body>` のスタイル。{@link FakeEnvironment.replaceBody} の後は新しいものを返す。 */
  readonly style: ScrollLockStyle;
  /** `measureScrollbarWidth` を呼んだ回数。 */
  measureCount: () => number;
  /** ページの遷移で `<body>` が替わったことを模し、新しいスタイルへ差し替える。 */
  replaceBody: (next: ScrollLockStyle) => void;
}

/**
 * 偽物の環境を作る。
 *
 * @param options 環境の初期値。
 * @returns 偽物の環境と、書き換えられるスタイル。
 */
function createFakeEnvironment(
  options: FakeEnvironmentOptions = {},
): FakeEnvironment {
  let style: ScrollLockStyle = {
    overflow: options.initialStyle?.overflow ?? '',
    paddingRight: options.initialStyle?.paddingRight ?? '',
  };
  let measureCount = 0;
  return {
    environment: {
      getStyle: () => style,
      measureScrollbarWidth: () => {
        measureCount += 1;
        // ロック中はスクロールバーが消える。
        return style.overflow === 'hidden' ? 0 : (options.scrollbarWidth ?? 0);
      },
      readComputedPaddingRight: () => options.computedPaddingRight ?? 0,
    },
    get style() {
      return style;
    },
    measureCount: () => measureCount,
    replaceBody: (next) => {
      style = next;
    },
  };
}

describe('スクロールのロックの数え方', () => {
  test('最初のロックで overflow を hidden にすることに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');

    assert.equal(fake.style.overflow, 'hidden');
    assert.equal(scrollLock.isLocked(), true);
  });

  test('別の ID のロックが残る間は解除せず、最後の解除で外すことに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('archify:diagram-1');
    scrollLock.lock('palette');
    scrollLock.unlock('palette');

    assert.equal(fake.style.overflow, 'hidden');
    assert.equal(scrollLock.isLocked(), true);

    scrollLock.unlock('archify:diagram-1');

    assert.equal(fake.style.overflow, '');
    assert.equal(scrollLock.isLocked(), false);
  });

  test('同じ ID で 2 回ロックしても、1 回の解除で外すことに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('terminal');
    scrollLock.lock('terminal');
    scrollLock.unlock('terminal');

    assert.equal(fake.style.overflow, '');
    assert.equal(scrollLock.isLocked(), false);
  });

  test('ロックを持たない ID の解除で、他のロックを保つことに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('terminal');
    scrollLock.unlock('palette');
    scrollLock.unlock('palette');

    assert.equal(fake.style.overflow, 'hidden');
    assert.equal(scrollLock.isLocked(), true);
  });

  test('ロック中に別の ID を足しても、測り直さずに補正を保つことに成功。', () => {
    const fake = createFakeEnvironment({ scrollbarWidth: 15 });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('archify:diagram-1');
    scrollLock.lock('palette');

    assert.equal(fake.measureCount(), 1);
    assert.equal(fake.style.paddingRight, '15px');
  });
});

describe('ロック前の値への復元', () => {
  test('解除でロック前のインラインの値へ戻すことに成功。', () => {
    const fake = createFakeEnvironment({
      initialStyle: { overflow: 'clip', paddingRight: '4px' },
      scrollbarWidth: 15,
      computedPaddingRight: 4,
    });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('mermaid-modal');
    scrollLock.unlock('mermaid-modal');

    assert.equal(fake.style.overflow, 'clip');
    assert.equal(fake.style.paddingRight, '4px');
  });

  test('reset ですべてのロックを捨て、ロック前の値へ戻すことに成功。', () => {
    const fake = createFakeEnvironment({ scrollbarWidth: 15 });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('mermaid-modal');
    scrollLock.lock('palette');
    scrollLock.reset();

    assert.equal(fake.style.overflow, '');
    assert.equal(fake.style.paddingRight, '');
    assert.equal(scrollLock.isLocked(), false);
  });

  test('reset の後に届いた解除を無視することに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('terminal');
    scrollLock.reset();
    fake.style.overflow = 'scroll';
    scrollLock.unlock('terminal');

    assert.equal(fake.style.overflow, 'scroll');
  });

  test('ロックしていない間の reset で、スタイルを保つことに成功。', () => {
    const fake = createFakeEnvironment({
      initialStyle: { overflow: 'auto', paddingRight: '2px' },
    });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.reset();

    assert.equal(fake.style.overflow, 'auto');
    assert.equal(fake.style.paddingRight, '2px');
  });

  test('解除の後に再びロックすることに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');
    scrollLock.unlock('palette');
    scrollLock.lock('terminal');

    assert.equal(fake.style.overflow, 'hidden');
  });

  test('解除の後のロックで、元の値の記録と幅の計測をやり直すことに成功。', () => {
    const fake = createFakeEnvironment({ scrollbarWidth: 15 });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('terminal');
    scrollLock.unlock('terminal');
    fake.style.paddingRight = '5px';
    scrollLock.lock('palette');

    assert.equal(fake.measureCount(), 2);
    assert.equal(fake.style.paddingRight, '15px');

    scrollLock.unlock('palette');

    assert.equal(fake.style.paddingRight, '5px');
  });

  test('reset の後に <body> が替わっても、新しい <body> をロックすることに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);
    const previousBody = fake.style;

    scrollLock.lock('mermaid-modal');
    scrollLock.reset();
    const nextBody: ScrollLockStyle = { overflow: '', paddingRight: '' };
    fake.replaceBody(nextBody);
    scrollLock.lock('palette');

    assert.equal(nextBody.overflow, 'hidden');
    assert.equal(previousBody.overflow, '');

    scrollLock.unlock('palette');

    assert.equal(nextBody.overflow, '');
  });
});

describe('スクロールバーの幅の補正', () => {
  test('スクロールバーの幅を padding-right に足すことに成功。', () => {
    const fake = createFakeEnvironment({ scrollbarWidth: 15 });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');

    assert.equal(fake.style.paddingRight, '15px');
  });

  test('CSS で付いた padding-right に幅を足すことに成功。', () => {
    const fake = createFakeEnvironment({
      scrollbarWidth: 12,
      computedPaddingRight: 8,
    });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');

    assert.equal(fake.style.paddingRight, '20px');
  });

  test('スクロールバーの幅が 0 の環境で、padding-right を保つことに成功。', () => {
    const fake = createFakeEnvironment({
      initialStyle: { paddingRight: '3px' },
      scrollbarWidth: 0,
    });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');

    assert.equal(fake.style.paddingRight, '3px');
    assert.equal(fake.style.overflow, 'hidden');
  });
});

/** 重なりの管理のテストで使う、偽物の要素。 */
interface FakeNode {
  name: string;
  parent: FakeNode | null;
  children: FakeNode[];
  inert: boolean;
}

/**
 * 偽物の要素を作り、子を結び付ける。
 *
 * @param name テストの表示に使う名前。
 * @param children 子の要素。
 * @returns 偽物の要素。
 */
function node(name: string, children: FakeNode[] = []): FakeNode {
  const created: FakeNode = { name, parent: null, children, inert: false };
  for (const child of children) {
    child.parent = created;
  }
  return created;
}

/** ページを模した偽物の木と、フォーカスの記録。 */
interface FakeTree {
  environment: OverlayStackEnvironment<FakeNode>;
  /** 名前で引ける、木の要素。 */
  nodes: Record<string, FakeNode>;
  /** 今フォーカスを持つ要素を変える。 */
  focus: (target: FakeNode | null) => void;
  /** `restoreFocus` で戻された要素の名前。 */
  restored: string[];
  /** `inert` の要素の名前を、名前の順に返す。 */
  inertNames: () => string[];
}

/**
 * ページを模した偽物の木を作る。
 *
 * `body` の下に、ヘッダー、`main` (記事の中に Archify の図と段落)、フッター、パレットとターミナルの島を置く。
 *
 * @returns 偽物の木。
 */
function createFakeTree(): FakeTree {
  const headerButton = node('headerButton');
  const zoomButton = node('zoomButton');
  const archify = node('archify', [zoomButton]);
  const paletteInput = node('paletteInput');
  const paletteDialog = node('paletteDialog', [paletteInput]);
  const terminalDialog = node('terminalDialog');
  const body = node('body', [
    node('header', [headerButton]),
    node('main', [node('article', [archify, node('paragraph')])]),
    node('footer'),
    node('paletteIsland', [paletteDialog]),
    node('terminalIsland', [terminalDialog]),
  ]);

  const nodes: Record<string, FakeNode> = {};
  const collect = (current: FakeNode): void => {
    nodes[current.name] = current;
    current.children.forEach(collect);
  };
  collect(body);

  let active: FakeNode | null = null;
  const restored: string[] = [];
  return {
    environment: {
      getRoot: () => body,
      getParent: (target) => target.parent,
      getChildren: (target) => target.children,
      isInert: (target) => target.inert,
      setInert: (target, value) => {
        target.inert = value;
      },
      contains: (container, target) => {
        for (let current: FakeNode | null = target; current;) {
          if (current === container) {
            return true;
          }
          current = current.parent;
        }
        return false;
      },
      getActiveElement: () => active,
      restoreFocus: (target) => {
        restored.push(target.name);
        active = target;
      },
    },
    nodes,
    focus: (target) => {
      active = target;
    },
    restored,
    inertNames: () =>
      Object.values(nodes)
        .filter((current) => current.inert)
        .map((current) => current.name)
        .sort(),
  };
}

/** 閉じる処理を呼ばれた回数を数える、偽物の閉じる処理。 */
function createEscapeCounter(): { onEscape: () => void; count: () => number } {
  let count = 0;
  return {
    onEscape: () => {
      count += 1;
    },
    count: () => count,
  };
}

describe('外側への inert の付け外し', () => {
  test('body の直下のオーバーレイで、他の兄弟だけを inert にすることに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);

    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });

    assert.deepEqual(tree.inertNames(), [
      'footer',
      'header',
      'main',
      'terminalIsland',
    ]);
  });

  test('main の中のオーバーレイで、祖先を除く各階層の兄弟を inert にすることに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);

    stack.open('archify', { element: tree.nodes.archify, onEscape: () => {} });

    assert.deepEqual(tree.inertNames(), [
      'footer',
      'header',
      'paletteIsland',
      'paragraph',
      'terminalIsland',
    ]);
  });

  test('閉じると、付けた inert をすべて外すことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);

    stack.open('archify', { element: tree.nodes.archify, onEscape: () => {} });
    stack.close('archify');

    assert.deepEqual(tree.inertNames(), []);
  });

  test('重ねたときは最上位の外側だけを inert にし、閉じると下のものに合わせ直すことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);

    stack.open('archify', { element: tree.nodes.archify, onEscape: () => {} });
    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });

    assert.deepEqual(tree.inertNames(), [
      'footer',
      'header',
      'main',
      'terminalIsland',
    ]);

    stack.close('palette');

    assert.deepEqual(tree.inertNames(), [
      'footer',
      'header',
      'paletteIsland',
      'paragraph',
      'terminalIsland',
    ]);
  });

  test('元から inert だった要素の inert を外さないことに成功。', () => {
    const tree = createFakeTree();
    tree.nodes.footer.inert = true;
    const stack = createOverlayStack(tree.environment);

    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    stack.close('palette');

    assert.deepEqual(tree.inertNames(), ['footer']);
  });

  test('reset で、付けた inert を外して登録を捨てることに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    tree.focus(tree.nodes.zoomButton);

    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    stack.reset();

    assert.deepEqual(tree.inertNames(), []);
    assert.equal(stack.isOpen('palette'), false);
    assert.deepEqual(tree.restored, []);
  });

  test('reset の後に届いた close を無視することに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    tree.focus(tree.nodes.headerButton);

    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    stack.reset();
    stack.close('palette');

    assert.deepEqual(tree.restored, []);
    assert.deepEqual(tree.inertNames(), []);
  });
});

describe('Esc で閉じる順序', () => {
  test('最後に開いたものの閉じる処理だけを呼ぶことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    const archify = createEscapeCounter();
    const palette = createEscapeCounter();

    stack.open('archify', {
      element: tree.nodes.archify,
      onEscape: archify.onEscape,
    });
    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: palette.onEscape,
    });

    assert.equal(stack.handleEscape(), true);
    assert.equal(palette.count(), 1);
    assert.equal(archify.count(), 0);
  });

  test('上のものを閉じた後は、下のものの閉じる処理を呼ぶことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    const archify = createEscapeCounter();

    stack.open('archify', {
      element: tree.nodes.archify,
      onEscape: archify.onEscape,
    });
    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => stack.close('palette'),
    });

    stack.handleEscape();
    stack.handleEscape();

    assert.equal(stack.isOpen('palette'), false);
    assert.equal(archify.count(), 1);
  });

  test('開いているものが無いときに false を返すことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);

    assert.equal(stack.handleEscape(), false);
  });

  test('同じ ID で開き直すと、位置を変えずに閉じる処理を差し替えることに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    const first = createEscapeCounter();
    const second = createEscapeCounter();
    const palette = createEscapeCounter();

    stack.open('archify', {
      element: tree.nodes.archify,
      onEscape: first.onEscape,
    });
    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: palette.onEscape,
    });
    stack.open('archify', {
      element: tree.nodes.archify,
      onEscape: second.onEscape,
    });
    stack.handleEscape();
    stack.close('palette');
    stack.handleEscape();

    assert.equal(palette.count(), 1);
    assert.equal(first.count(), 0);
    assert.equal(second.count(), 1);
  });
});

describe('閉じたときのフォーカスの戻り先', () => {
  test('開く前にフォーカスがあった要素へ戻すことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    tree.focus(tree.nodes.zoomButton);

    stack.open('terminal', {
      element: tree.nodes.terminalDialog,
      onEscape: () => {},
    });
    tree.focus(tree.nodes.terminalDialog);
    stack.close('terminal');

    assert.deepEqual(tree.restored, ['zoomButton']);
  });

  test('開く前にフォーカスが無ければ、何も戻さないことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);

    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    stack.close('palette');

    assert.deepEqual(tree.restored, []);
  });

  test('最上位でないものを閉じたときは、フォーカスを戻さないことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    tree.focus(tree.nodes.zoomButton);

    stack.open('archify', { element: tree.nodes.archify, onEscape: () => {} });
    tree.focus(tree.nodes.headerButton);
    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    stack.close('archify');

    assert.deepEqual(tree.restored, []);
    assert.deepEqual(tree.inertNames(), [
      'footer',
      'header',
      'main',
      'terminalIsland',
    ]);
  });

  test('別のオーバーレイの中から開いたときは、その戻り先を引き継ぐことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    tree.focus(tree.nodes.headerButton);

    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    tree.focus(tree.nodes.paletteInput);
    stack.open('terminal', {
      element: tree.nodes.terminalDialog,
      onEscape: () => {},
    });
    stack.close('palette');
    stack.close('terminal');

    assert.deepEqual(tree.restored, ['headerButton']);
  });

  test('開いたままの別のオーバーレイの中から開いたときは、その中の要素へ戻すことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    tree.focus(tree.nodes.headerButton);

    stack.open('archify', { element: tree.nodes.archify, onEscape: () => {} });
    tree.focus(tree.nodes.zoomButton);
    stack.open('terminal', {
      element: tree.nodes.terminalDialog,
      onEscape: () => {},
    });
    stack.close('terminal');

    assert.deepEqual(tree.restored, ['zoomButton']);
  });

  test('3 つを重ね、中ほどを先に閉じたときは、さらに下の戻り先までたどることに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    tree.focus(tree.nodes.headerButton);

    stack.open('archify', { element: tree.nodes.archify, onEscape: () => {} });
    tree.focus(tree.nodes.zoomButton);
    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    tree.focus(tree.nodes.paletteInput);
    stack.open('terminal', {
      element: tree.nodes.terminalDialog,
      onEscape: () => {},
    });
    stack.close('palette');
    stack.close('terminal');
    stack.close('archify');

    assert.deepEqual(tree.restored, ['zoomButton', 'headerButton']);
  });

  test('同じ ID で開き直しても、最初の戻り先を保つことに成功。', () => {
    const tree = createFakeTree();
    const stack = createOverlayStack(tree.environment);
    tree.focus(tree.nodes.headerButton);

    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    tree.focus(tree.nodes.paletteInput);
    stack.open('palette', {
      element: tree.nodes.paletteDialog,
      onEscape: () => {},
    });
    stack.close('palette');

    assert.deepEqual(tree.restored, ['headerButton']);
  });
});

describe('isDismissKey', () => {
  const escape = { key: 'Escape', isComposing: false, keyCode: 27 };

  test('Esc は閉じる操作である。', () => {
    assert.equal(isDismissKey(escape), true);
  });

  test('ほかのキーは閉じる操作ではない。', () => {
    assert.equal(isDismissKey({ ...escape, key: 'Enter' }), false);
  });

  test('IME の変換中の Esc は閉じる操作ではない。', () => {
    assert.equal(isDismissKey({ ...escape, isComposing: true }), false);
    assert.equal(isDismissKey({ ...escape, keyCode: 229 }), false);
  });
});
