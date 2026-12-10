/**
 * オーバーレイ (コマンドパレット、ターミナル、Mermaid の拡大、Archify の全画面) が共有する状態をまとめるモジュール。
 *
 * 今は背景のスクロールのロックを扱う。ロックは開いているオーバーレイの ID の集合で数え、
 * 最初の 1 つが開いたときに `<body>` へ `overflow: hidden` を付け、最後の 1 つが閉じたときに元へ戻す。
 * 同じ ID のロックと解除は何度呼んでも 1 回として扱うため、閉じる処理が重複しても数がずれない。
 *
 * ロック中はスクロールバーが消えるため、スクロールバーを常に表示する環境では、その幅を `<body>` の `padding-right` に足して横のずれを防ぐ。
 * sticky のヘッダーは `<body>` の中にあるため、同じ補正で揃う。
 *
 * 最上位では DOM に触れない。ブラウザの操作は最初の呼び出しで作る。
 */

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

/** ブラウザの `document` に結び付けた環境を作る。 */
function createBrowserEnvironment(): ScrollLockEnvironment {
  return {
    getStyle: () => document.body.style,
    measureScrollbarWidth: () =>
      Math.max(0, window.innerWidth - document.documentElement.clientWidth),
    readComputedPaddingRight: () =>
      Number.parseFloat(getComputedStyle(document.body).paddingRight) || 0,
  };
}

/** ブラウザで共有するロック。最初の呼び出しで作る。 */
let browserScrollLock: ScrollLock | null = null;

/** ブラウザで共有するロックを返す。 */
function getBrowserScrollLock(): ScrollLock {
  browserScrollLock ??= createScrollLock(createBrowserEnvironment());
  return browserScrollLock;
}

/** 背景のスクロールをロックする。詳細は {@link ScrollLock.lock}. */
export function lockScroll(owner: string): void {
  getBrowserScrollLock().lock(owner);
}

/** 背景のスクロールのロックを外す。詳細は {@link ScrollLock.unlock}. */
export function unlockScroll(owner: string): void {
  getBrowserScrollLock().unlock(owner);
}

/** すべてのロックを捨てる。詳細は {@link ScrollLock.reset}. */
export function resetScrollLock(): void {
  getBrowserScrollLock().reset();
}
