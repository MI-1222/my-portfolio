/**
 * オーバーレイ (コマンドパレット、ターミナル、Mermaid の拡大、Archify の全画面) が共有する状態をまとめるモジュール。
 *
 * 次の 3 つを、オーバーレイの ID ごとに一元管理する。各部品は {@link openOverlay} と {@link closeOverlay} だけを呼ぶ。
 *
 * - 背景のスクロールのロック: 開いているオーバーレイの ID の集合で数え、最初の 1 つが開いたときに `<body>` へ `overflow: hidden` を付け、
 *   最後の 1 つが閉じたときに元へ戻す。同じ ID のロックと解除は何度呼んでも 1 回として扱うため、閉じる処理が重複しても数がずれない。
 *   ロック中はスクロールバーが消えるため、スクロールバーを常に表示する環境では、その幅を `<body>` の `padding-right` に足して横のずれを防ぐ。
 *   sticky のヘッダーは `<body>` の中にあるため、同じ補正で揃う。
 * - 重なりの順序: 開いた順に積み、Esc は最後に開いたものだけを閉じる。Esc の処理は {@link handleDismissKeydown} の 1 つだけである。
 *   iframe の中の `keydown` は親の `window` に届かないため、iframe を持つ部品は、中の `window` にも同じ関数を登録する。
 * - 背景の `inert` とフォーカスの復帰: 最上位のオーバーレイの外側をすべて `inert` にし、Tab の移動とスクリーンリーダーの読み上げを中に閉じ込める。
 *   閉じたときは、開く前にフォーカスがあった要素へ戻す。
 *
 * 最上位では DOM に触れない。ブラウザの操作は最初の呼び出しで作る。
 */

/**
 * オーバーレイを閉じる操作の Esc かを返す。IME の変換中の Esc は、変換の取り消しに使われるため含めない。
 *
 * @param event `keydown` のイベント。
 * @returns 閉じる操作なら `true`。
 */
export function isDismissKey(
  event: Pick<KeyboardEvent, 'key' | 'isComposing' | 'keyCode'>,
): boolean {
  return event.key === 'Escape' && !event.isComposing && event.keyCode !== 229;
}

/** ロックで書き換える `<body>` のインラインのスタイル。 */
export interface ScrollLockStyle {
  overflow: string;
  paddingRight: string;
}

/** {@link createScrollLock} に渡す、ブラウザの機能の差し替え口。テストでは偽物を渡す。 */
export interface ScrollLockEnvironment {
  /** ロックの対象 (`document.body`) のスタイルを返す。ページの遷移で `<body>` が替わるため、毎回取り直す。 */
  getStyle: () => ScrollLockStyle;
  /** 今のスクロールバーの幅 (px) を返す。オーバーレイのスクロールバーの環境では 0 である。 */
  measureScrollbarWidth: () => number;
  /** 対象の計算済みの `padding-right` (px) を返す。CSS で付いた余白に補正を足すために使う。 */
  readComputedPaddingRight: () => number;
}

/** スクロールのロックの操作。 */
export interface ScrollLock {
  /**
   * `owner` のロックを取る。ロックが 1 つも無かった場合だけ、スタイルを書き換える。
   * 同じ `owner` で取り直しても数は増えない。
   */
  lock(owner: string): void;
  /**
   * `owner` のロックを外す。最後の 1 つを外した場合だけ、スタイルをロック前の値へ戻す。
   * ロックを持たない `owner` で呼んでも何もしない。
   */
  unlock(owner: string): void;
  /** ロックを持つオーバーレイがあるか。 */
  isLocked(): boolean;
  /**
   * すべてのロックを捨て、スタイルをロック前の値へ戻す。
   * ページの遷移の直前に呼ぶ。ページの中のオーバーレイ (Mermaid の拡大、Archify の全画面) は、遷移で消えても解除を呼ばないためである。
   */
  reset(): void;
}

/**
 * スクロールのロックを作る。
 *
 * @param environment ブラウザの機能。テストでは偽物を渡す。
 * @returns ロックの操作。
 */
export function createScrollLock(
  environment: ScrollLockEnvironment,
): ScrollLock {
  /** ロックを持つオーバーレイの ID。 */
  const owners = new Set<string>();
  /** ロック前のインラインのスタイル。ロックしていない間は `null` である。 */
  let savedStyle: ScrollLockStyle | null = null;

  /** スタイルをロックの状態にし、元の値を覚える。 */
  const applyLock = (): void => {
    const style = environment.getStyle();
    savedStyle = { overflow: style.overflow, paddingRight: style.paddingRight };
    // overflow を変える前に測る。変えた後はスクロールバーが消えて 0 になる。
    const scrollbarWidth = environment.measureScrollbarWidth();
    if (scrollbarWidth > 0) {
      const paddingRight =
        environment.readComputedPaddingRight() + scrollbarWidth;
      style.paddingRight = `${paddingRight}px`;
    }
    style.overflow = 'hidden';
  };

  /** スタイルをロック前の値へ戻す。 */
  const restoreStyle = (): void => {
    if (savedStyle === null) {
      return;
    }
    const style = environment.getStyle();
    style.overflow = savedStyle.overflow;
    style.paddingRight = savedStyle.paddingRight;
    savedStyle = null;
  };

  return {
    lock(owner) {
      if (owners.has(owner)) {
        return;
      }
      owners.add(owner);
      if (owners.size === 1) {
        applyLock();
      }
    },
    unlock(owner) {
      if (!owners.delete(owner)) {
        return;
      }
      if (owners.size === 0) {
        restoreStyle();
      }
    },
    isLocked() {
      return owners.size > 0;
    },
    reset() {
      owners.clear();
      restoreStyle();
    },
  };
}

/** {@link createOverlayStack} に渡す、木構造とフォーカスの操作の差し替え口。テストでは偽物の節を渡す。 */
export interface OverlayStackEnvironment<OverlayNode> {
  /** 背景を `inert` にする範囲の根 (`document.body`) を返す。ページの遷移で替わるため、毎回取り直す。 */
  getRoot: () => OverlayNode;
  /** 親の節を返す。根の外や、木から外れた節では `null` である。 */
  getParent: (node: OverlayNode) => OverlayNode | null;
  /** 子の要素を返す。 */
  getChildren: (node: OverlayNode) => readonly OverlayNode[];
  /** 節が `inert` 属性を持つか。 */
  isInert: (node: OverlayNode) => boolean;
  /** 節の `inert` 属性を付け外しする。 */
  setInert: (node: OverlayNode, value: boolean) => void;
  /** `container` が `node` を含むか (`node` 自身を含む)。 */
  contains: (container: OverlayNode, node: OverlayNode) => boolean;
  /** 今フォーカスを持つ要素を返す。 */
  getActiveElement: () => OverlayNode | null;
  /** `node` へフォーカスを戻す。木から外れた要素や `inert` の中の要素など、戻せない場合は何もしない。 */
  restoreFocus: (node: OverlayNode) => void;
}

/** オーバーレイを開くときに渡す情報。 */
export interface OverlayEntryOptions<OverlayNode> {
  /** オーバーレイの根の要素。これと祖先を除く要素が `inert` になる。 */
  element: OverlayNode;
  /** 最上位のときに Esc で呼ぶ、閉じる処理。この中 (または後の描画) で {@link OverlayStack.close} を呼ぶ。 */
  onEscape: () => void;
}

/** オーバーレイの重なりの操作。 */
export interface OverlayStack<OverlayNode> {
  /**
   * `id` のオーバーレイを最上位に積み、外側を `inert` にする。今フォーカスを持つ要素を、閉じたときの戻り先として覚える。
   * 同じ `id` が開いていれば、位置と戻り先を変えずに要素と閉じる処理だけを差し替える。
   */
  open(id: string, options: OverlayEntryOptions<OverlayNode>): void;
  /**
   * `id` のオーバーレイを外し、`inert` を次の最上位に合わせて付け直す。最上位を閉じた場合だけ、覚えた要素へフォーカスを戻す。
   * 覚えた要素が先に閉じた別のオーバーレイの中にあった場合は、そのオーバーレイの戻り先へとたどる。
   * 開いていない `id` で呼んでも何もしない。
   */
  close(id: string): void;
  /** 最上位のオーバーレイの閉じる処理を呼ぶ。開いているものがあれば `true` を返す。 */
  handleEscape(): boolean;
  /** `id` のオーバーレイが開いているか。 */
  isOpen(id: string): boolean;
  /**
   * すべてのオーバーレイを捨て、付けた `inert` を外す。フォーカスは戻さない。
   * ページの遷移の直前に呼ぶ。
   */
  reset(): void;
}

/** 積んだオーバーレイ。 */
interface OverlayEntry<OverlayNode> extends OverlayEntryOptions<OverlayNode> {
  id: string;
  /** 開く直前にフォーカスを持っていた要素。閉じたときの戻り先の候補である。 */
  returnFocus: OverlayNode | null;
  /** {@link returnFocus} を含んでいたオーバーレイ。ページの要素からフォーカスを移した場合は `null` である。 */
  returnOwner: OverlayEntry<OverlayNode> | null;
}

/**
 * オーバーレイの重なりを作る。
 *
 * `inert` は最上位のオーバーレイについてだけ付ける。要素から根までの祖先をたどり、各階層の兄弟をすべて `inert` にする。
 * そのため、`<body>` の直下にないオーバーレイ (Archify の全画面は `<main>` の中にある) でも、外側だけが操作できなくなる。
 * 自分で付けた `inert` だけを覚えて外し、元から `inert` だった要素には触れない。
 *
 * @param environment 木構造とフォーカスの操作。テストでは偽物を渡す。
 * @returns 重なりの操作。
 */
export function createOverlayStack<OverlayNode>(
  environment: OverlayStackEnvironment<OverlayNode>,
): OverlayStack<OverlayNode> {
  /** 開いた順のオーバーレイ。末尾が最上位である。 */
  let entries: OverlayEntry<OverlayNode>[] = [];
  /** このモジュールが `inert` を付けた要素。 */
  const inertNodes = new Set<OverlayNode>();

  /** 付けた `inert` をすべて外す。 */
  const clearInert = (): void => {
    for (const node of inertNodes) {
      environment.setInert(node, false);
    }
    inertNodes.clear();
  };

  /** 最上位のオーバーレイの外側を `inert` にする。 */
  const applyInert = (): void => {
    clearInert();
    const top = entries.at(-1);
    if (!top) {
      return;
    }
    const root = environment.getRoot();
    let node = top.element;
    while (node !== root) {
      const parent = environment.getParent(node);
      if (parent === null) {
        return;
      }
      for (const sibling of environment.getChildren(parent)) {
        if (sibling !== node && !environment.isInert(sibling)) {
          environment.setInert(sibling, true);
          inertNodes.add(sibling);
        }
      }
      node = parent;
    }
  };

  /**
   * 閉じるときの戻り先を決める。
   *
   * 開く直前の要素が別のオーバーレイの中にあった場合、その持ち主が開いたままなら、その要素へ戻す (Mermaid の拡大の上でターミナルを開いた場合)。
   * 持ち主が先に閉じていれば、中の要素は消えているか `inert` の中にあるため、持ち主の戻り先へとたどる
   * (パレットからターミナルを開き、パレットが続けて閉じた場合)。
   *
   * @param closed 閉じたオーバーレイ。
   * @returns 戻す要素。戻す先が無ければ `null`。
   */
  const resolveReturnFocus = (
    closed: OverlayEntry<OverlayNode>,
  ): OverlayNode | null => {
    let target = closed.returnFocus;
    let owner = closed.returnOwner;
    while (owner !== null && !entries.includes(owner)) {
      target = owner.returnFocus;
      owner = owner.returnOwner;
    }
    return target;
  };

  return {
    open(id, options) {
      const existing = entries.find((entry) => entry.id === id);
      if (existing) {
        existing.element = options.element;
        existing.onEscape = options.onEscape;
      } else {
        const active = environment.getActiveElement();
        const owner =
          active === null
            ? undefined
            : entries.findLast((entry) =>
                environment.contains(entry.element, active),
              );
        entries.push({
          id,
          ...options,
          returnFocus: active,
          returnOwner: owner ?? null,
        });
      }
      applyInert();
    },
    close(id) {
      const index = entries.findIndex((entry) => entry.id === id);
      if (index === -1) {
        return;
      }
      const [closed] = entries.splice(index, 1);
      const wasTop = index === entries.length;
      applyInert();
      if (!wasTop) {
        return;
      }
      const target = resolveReturnFocus(closed);
      if (target !== null) {
        environment.restoreFocus(target);
      }
    },
    handleEscape() {
      const top = entries.at(-1);
      if (!top) {
        return false;
      }
      top.onEscape();
      return true;
    },
    isOpen(id) {
      return entries.some((entry) => entry.id === id);
    },
    reset() {
      entries = [];
      clearInert();
    },
  };
}

/** ブラウザの `document` に結び付けた、スクロールのロックの環境を作る。 */
function createBrowserScrollLockEnvironment(): ScrollLockEnvironment {
  return {
    getStyle: () => document.body.style,
    measureScrollbarWidth: () =>
      Math.max(0, window.innerWidth - document.documentElement.clientWidth),
    readComputedPaddingRight: () =>
      Number.parseFloat(getComputedStyle(document.body).paddingRight) || 0,
  };
}

/**
 * 閉じた `<details>` の中の要素は表示されず、フォーカスを移せない。そのときは、開閉の `<summary>` を返す。
 * ヘッダーのメニューは、パレットやターミナルを開くと閉じるため、中の要素は戻り先にできない。
 * 入れ子の場合は、表示されている最も内側の `<summary>` になるよう、外側の閉じた要素までたどる。
 */
function visibleFocusTarget(node: HTMLElement): HTMLElement {
  let target = node;
  for (
    let details = node.closest('details:not([open])');
    details !== null;
    details = details.parentElement?.closest('details:not([open])') ?? null
  ) {
    const summary = details.querySelector<HTMLElement>(':scope > summary');
    if (summary !== null && !summary.contains(node)) {
      target = summary;
    }
  }
  return target;
}

/** ブラウザの `document` に結び付けた、重なりの環境を作る。 */
function createBrowserOverlayStackEnvironment(): OverlayStackEnvironment<Element> {
  return {
    getRoot: () => document.body,
    getParent: (node) => node.parentElement,
    getChildren: (node) => Array.from(node.children),
    isInert: (node) => node.hasAttribute('inert'),
    setInert: (node, value) => node.toggleAttribute('inert', value),
    contains: (container, node) => container.contains(node),
    getActiveElement: () => document.activeElement,
    restoreFocus: (node) => {
      if (
        node instanceof HTMLElement &&
        node.isConnected &&
        node !== document.body &&
        node.closest('[inert]') === null
      ) {
        // 戻す先は開く前に画面にあった要素のため、スクロールさせない。
        visibleFocusTarget(node).focus({ preventScroll: true });
      }
    },
  };
}

/** ブラウザで共有する状態。最初の呼び出しで作る。 */
interface BrowserOverlays {
  scrollLock: ScrollLock;
  stack: OverlayStack<Element>;
}

/** ブラウザで共有する状態。 */
let browserOverlays: BrowserOverlays | null = null;

/**
 * Esc の `keydown` で、最上位のオーバーレイを閉じる。閉じた場合は、既定の動作を止める。
 * 先に別の処理が既定の動作を止めていた場合は、Esc がそこで使われたとみなして何もしない。
 *
 * 親の `window` には、このモジュールが登録する。iframe の中で押した Esc も受けるには、中の `window` に登録する。
 * 同じ関数の登録は重ならないため、何度登録してもよい。
 *
 * @param event `keydown` のイベント。
 */
export function handleDismissKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || !isDismissKey(event)) {
    return;
  }
  if (getBrowserOverlays().stack.handleEscape()) {
    event.preventDefault();
  }
}

/**
 * ブラウザで共有する状態を返す。
 * 最初の呼び出しで、Esc を拾う `keydown` のリスナーを `window` に 1 度だけ登録する。
 * キャプチャの段階で拾うため、入力欄などの各部品の処理より先に、最上位のオーバーレイだけを閉じる。
 */
function getBrowserOverlays(): BrowserOverlays {
  if (browserOverlays === null) {
    const overlays: BrowserOverlays = {
      scrollLock: createScrollLock(createBrowserScrollLockEnvironment()),
      stack: createOverlayStack(createBrowserOverlayStackEnvironment()),
    };
    window.addEventListener('keydown', handleDismissKeydown, true);
    browserOverlays = overlays;
  }
  return browserOverlays;
}

/** {@link openOverlay} に渡す情報。 */
export type OverlayOptions = OverlayEntryOptions<HTMLElement>;

/**
 * オーバーレイを開いたことを登録する。背景のスクロールをロックし、最上位に積んで外側を `inert` にする。
 * 中の要素へのフォーカスの移動は、呼び出し側で行う。
 *
 * @param id オーバーレイの ID (`command-palette`、`terminal`、`mermaid-modal`、`archify-fullscreen:<図の id>`)。
 * @param options オーバーレイの根の要素と、Esc で呼ぶ閉じる処理。
 */
export function openOverlay(id: string, options: OverlayOptions): void {
  const overlays = getBrowserOverlays();
  overlays.scrollLock.lock(id);
  overlays.stack.open(id, options);
}

/**
 * オーバーレイを閉じたことを登録する。ロックを外し、最上位だった場合は開く前の要素へフォーカスを戻す。
 * 開いていない ID で呼んでも何もしない。
 *
 * @param id {@link openOverlay} に渡した ID。
 */
export function closeOverlay(id: string): void {
  const overlays = getBrowserOverlays();
  // ロックを先に外す。フォーカスを戻すときに、スクロールの位置が確定しているようにするためである。
  overlays.scrollLock.unlock(id);
  overlays.stack.close(id);
}

/**
 * すべてのオーバーレイの登録を捨て、スクロールのロックと `inert` を元へ戻す。
 * ページの遷移の直前に呼ぶ。ページの中のオーバーレイ (Mermaid の拡大、Archify の全画面) は、遷移で消えても {@link closeOverlay} を呼ばないためである。
 */
export function resetOverlays(): void {
  const overlays = getBrowserOverlays();
  overlays.stack.reset();
  overlays.scrollLock.reset();
}
