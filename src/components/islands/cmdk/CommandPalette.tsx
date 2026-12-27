import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'preact/hooks';
import type { JSX, TargetedKeyboardEvent, TargetedMouseEvent } from 'preact';
import { buildCommandItems } from './commandItems';
import { filterItems } from './commandFilter';
import { isPaletteShortcut, resolvePaletteKey } from './paletteKeys';
import { closeOverlay, openOverlay } from '../../../scripts/overlay';
import {
  dispatchCloseTerminal,
  OVERLAY_EVENTS,
} from '../../../scripts/overlayEvents';
import { useOpenState } from '../useOpenState';

/** オーバーレイの共通モジュールに登録する、パレットの ID。 */
const OVERLAY_ID = 'command-palette';

/**
 * サイト内統合 HUD コマンドパレット (`⌘K` / `Ctrl+K`) コンポーネント。
 * ファジー検索、2 ペイン HUD インスペクター、キーボード完全操作を提供する。
 *
 * @returns コマンドパレットモーダルの JSX 要素。
 */
export default function CommandPalette(): JSX.Element | null {
  /** パレットが開いているかどうか。 */
  const { isOpen, isOpenRef, setOpen } = useOpenState();
  /** 検索入力クエリ。 */
  const [query, setQuery] = useState('');
  /** 選択中アイテムのインデックス番号。 */
  const [selectedIndex, setSelectedIndex] = useState(0);

  /** ダイアログの根の要素への参照。外側を `inert` にする基準である。 */
  const dialogRef = useRef<HTMLDivElement>(null);
  /** 検索入力フィールドへの参照。 */
  const inputRef = useRef<HTMLInputElement>(null);
  /** 選択中リスト要素への参照。 */
  const selectedItemRef = useRef<HTMLDivElement>(null);
  /** マウス移動検知用ポインタ座標キャッシュ。 */
  const lastPointerPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  /** パレットを閉じる。 */
  const closePalette = useCallback((): void => {
    setOpen(false);
    setQuery('');
    setSelectedIndex(0);
  }, [setOpen]);

  /** パレットを開く。 */
  const openPalette = useCallback((): void => {
    dispatchCloseTerminal();
    setOpen(true);
    setSelectedIndex(0);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  }, [setOpen]);

  const allItems = useMemo(
    () => buildCommandItems(closePalette),
    [closePalette],
  );
  const filteredItems = useMemo(
    () => filterItems(allItems, query),
    [allItems, query],
  );
  const selectedItem = filteredItems[selectedIndex] || filteredItems[0];

  useEffect(() => {
    /** ショートカットキー (`⌘K` / `Ctrl+K`) の押下を検知する。Esc はオーバーレイの共通モジュールが扱う。 */
    const handleGlobalKeyDown = (event: KeyboardEvent): void => {
      if (isPaletteShortcut(event)) {
        event.preventDefault();
        if (isOpenRef.current) {
          closePalette();
        } else {
          openPalette();
        }
      }
    };

    /** カスタムイベントによるオープン処理を行う。 */
    const handleCustomOpen = (): void => {
      openPalette();
    };

    /** カスタムイベントによるクローズ処理を行う。 */
    const handleCustomClose = (): void => {
      closePalette();
    };

    /** ページ遷移前のクローズ処理を行う。 */
    const handleBeforeSwap = (): void => {
      closePalette();
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener(
      OVERLAY_EVENTS.openCommandPalette,
      handleCustomOpen,
    );
    window.addEventListener(
      OVERLAY_EVENTS.closeCommandPalette,
      handleCustomClose,
    );
    window.addEventListener(OVERLAY_EVENTS.openTerminal, handleCustomClose);
    document.addEventListener('astro:before-swap', handleBeforeSwap);

    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener(
        OVERLAY_EVENTS.openCommandPalette,
        handleCustomOpen,
      );
      window.removeEventListener(
        OVERLAY_EVENTS.closeCommandPalette,
        handleCustomClose,
      );
      window.removeEventListener(
        OVERLAY_EVENTS.openTerminal,
        handleCustomClose,
      );
      document.removeEventListener('astro:before-swap', handleBeforeSwap);
    };
  }, [closePalette, openPalette, isOpenRef]);

  /**
   * 開いている間だけオーバーレイとして登録する。背景のスクロールのロック、外側の `inert`、Esc で閉じること、閉じたときのフォーカスの復帰を共通モジュールが行う。
   * `useEffect` は描画の後に走り、最初のフレームだけスクロールバーが残ってパネルが横にずれるため、描画の前に走る `useLayoutEffect` を使う。
   */
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) {
      return;
    }
    openOverlay(OVERLAY_ID, { element: dialog, onEscape: closePalette });
    return () => {
      closeOverlay(OVERLAY_ID);
    };
  }, [isOpen, closePalette]);

  useEffect(() => {
    if (selectedItemRef.current) {
      selectedItemRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  /**
   * 検索語を変え、選択を先頭に戻す。
   * 選択の位置を同じ更新で戻すことで、`aria-activedescendant` が指す候補と `aria-selected` の候補が、描画のたびに一致する。
   *
   * @param nextQuery 新しい検索語。
   */
  const updateQuery = (nextQuery: string): void => {
    setQuery(nextQuery);
    setSelectedIndex(0);
  };

  /**
   * ポインタ移動時にのみ選択インデックスを更新する。
   *
   * @param index 対象アイテムのインデックス番号。
   * @param event マウスイベント。
   */
  const handleMouseMove = (
    index: number,
    event: TargetedMouseEvent<HTMLDivElement>,
  ): void => {
    if (
      lastPointerPos.current.x === event.clientX &&
      lastPointerPos.current.y === event.clientY
    ) {
      return;
    }
    lastPointerPos.current = { x: event.clientX, y: event.clientY };
    setSelectedIndex(index);
  };

  /**
   * 検索欄でのキーボード操作 (↑↓ で候補の移動、Enter で実行) を処理する。
   * Esc はオーバーレイの共通モジュールが扱う。Tab は止めず、ダイアログの中のボタンへ移れるようにする (外側は `inert` のため出られない)。
   *
   * @param event キーボードイベント。
   */
  const handleInputKeyDown = (
    event: TargetedKeyboardEvent<HTMLInputElement>,
  ): void => {
    if (!isOpen) {
      return;
    }
    const resolved = resolvePaletteKey(
      event,
      filteredItems.length,
      selectedIndex,
    );
    if (resolved === null) {
      return;
    }
    event.preventDefault();
    if (resolved.type === 'select') {
      setSelectedIndex(resolved.index);
    } else {
      selectedItem?.action();
    }
  };

  if (!isOpen) {
    return null;
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="コマンドパレット"
      class="fixed inset-0 z-50 flex items-start justify-center p-3 pt-12 sm:p-6 sm:pt-20"
    >
      <div
        class="fixed inset-0 animate-modal-backdrop bg-canvas/80 backdrop-blur-md"
        onClick={closePalette}
        aria-hidden="true"
      />

      <div class="relative flex max-h-full w-full max-w-4xl animate-modal-content flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-2xl">
        <div class="flex items-center gap-2.5 border-b border-border-subtle px-3 py-2 sm:px-5">
          <span class="font-mono text-sm font-bold text-accent-cyan">
            &gt;_
          </span>
          {/*
            APG の combobox のパターン。候補の一覧 (listbox) は開いている間は常に表示するため、aria-expanded は常に true である。
            Preact の型は list の無い type="search" に combobox を許さないため、type="text" にし、モバイルの Enter キーの表示を enterKeyHint で保つ。
          */}
          <input
            ref={inputRef}
            type="text"
            enterKeyHint="search"
            name="cmdk-search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellcheck={false}
            data-1p-ignore="true"
            data-lpignore="true"
            data-form-type="other"
            data-bwignore="true"
            role="combobox"
            aria-label="コマンド・制作物・経歴を検索"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="cmdk-list"
            aria-activedescendant={selectedItem ? selectedItem.id : undefined}
            value={query}
            onInput={(e) => updateQuery(e.currentTarget.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="検索 #タグ >操作 /移動"
            class="min-w-0 flex-1 bg-transparent font-mono text-sm text-ellipsis text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                updateQuery('');
                // このボタンは、検索語が空になると消える。
                inputRef.current?.focus();
              }}
              class="inline-flex shrink-0 items-center justify-center rounded px-1.5 py-0.5 font-mono text-xs text-text-muted hover:bg-surface-subtle hover:text-text-primary max-sm:min-h-11 max-sm:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            >
              Clear
            </button>
          )}
          {/*
            閉じるボタン。タッチ端末では Esc キーを押せないため、押して閉じられるようにする。
            タップ対象は、幅 640px 未満とタッチ端末で 44px にする。物理キーの案内 (Esc) は、フッターに出す。
          */}
          <button
            type="button"
            onClick={closePalette}
            aria-label="閉じる"
            title="閉じる (Esc)"
            class="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded font-mono text-sm text-text-muted hover:bg-surface-subtle hover:text-text-primary max-sm:size-11 pointer-coarse:size-11"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>

        {/*
          リストの領域。件数が少なくても低くなりすぎないよう、画面に余裕があるとき (高さ 34rem 以上。ヘッダーとフッターを足しても収まる) だけ、最小の高さ (320px) を置く。
          横向きなどで画面が低いときは、パネル全体を画面に収め、リストを縮めて中でスクロールさせる。
          高さの単位は、ブラウザの操作領域の増減に追従する dvh にする。
        */}
        <div class="flex max-h-[60dvh] flex-col overflow-hidden md:flex-row [@media(min-height:34rem)]:min-h-80">
          <div
            id="cmdk-list"
            role="listbox"
            aria-label="検索結果"
            class="flex-1 divide-y divide-border-subtle/40 overflow-y-auto overscroll-contain border-b border-border-subtle md:border-r md:border-b-0"
          >
            {filteredItems.length === 0 ? (
              <div class="flex h-48 flex-col items-center justify-center gap-2 text-center text-text-muted">
                <span class="font-mono text-xs">NO_MATCH_FOUND</span>
                <span class="text-xs">
                  一致する項目が見つかりませんでした。
                </span>
              </div>
            ) : (
              filteredItems.map((item, index) => {
                const isSelected = index === selectedIndex;
                return (
                  <div
                    key={item.id}
                    id={item.id}
                    ref={isSelected ? selectedItemRef : null}
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => item.action()}
                    onMouseMove={(e) => handleMouseMove(index, e)}
                    class={`group flex cursor-pointer items-start justify-between gap-3 px-4 py-2.5 transition-colors ${
                      isSelected
                        ? 'border-l-2 border-accent-cyan bg-surface-subtle text-accent-cyan'
                        : 'text-text-secondary hover:bg-surface-subtle/60 hover:text-text-primary'
                    }`}
                  >
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center gap-2">
                        <span
                          class={`truncate font-mono text-xs font-semibold ${
                            isSelected
                              ? 'text-accent-cyan'
                              : 'text-text-primary'
                          }`}
                        >
                          {item.title}
                        </span>
                        {item.isExternal && (
                          <span class="text-[10px] text-text-secondary">↗</span>
                        )}
                      </div>
                      {item.subtitle && (
                        <p class="truncate font-mono text-[10.5px] text-text-secondary">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                    <span class="shrink-0 rounded border border-border-subtle/80 bg-surface px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                      {item.category}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <div class="hidden w-2/5 flex-col overflow-y-auto overscroll-contain bg-surface/40 p-4 font-mono md:flex">
            <div class="mb-3 flex items-center justify-between border-b border-border-subtle pb-2 text-[10px] text-text-muted">
              <span>INSPECTOR // PREVIEW</span>
              {selectedItem && (
                <span class="text-accent-green">STATUS: READY</span>
              )}
            </div>

            {selectedItem ? (
              <div class="flex flex-col gap-3">
                <div>
                  <span class="text-[10px] text-accent-cyan">
                    {selectedItem.categoryLabel}
                  </span>
                  <h3 class="mt-0.5 text-sm font-bold text-text-primary">
                    {selectedItem.title}
                  </h3>
                  {selectedItem.subtitle && (
                    <p class="mt-1 font-mono text-[11px] text-text-muted">
                      {selectedItem.subtitle}
                    </p>
                  )}
                </div>

                {selectedItem.tags && selectedItem.tags.length > 0 && (
                  <div class="flex flex-wrap gap-1">
                    {selectedItem.tags.map((tag) => (
                      <span
                        key={tag}
                        class="rounded bg-surface px-1.5 py-0.5 text-[10px] text-text-muted"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}

                {selectedItem.detail?.summary && (
                  <div class="rounded border border-border-subtle bg-surface/60 p-2.5 text-xs text-text-secondary">
                    <p class="leading-relaxed">{selectedItem.detail.summary}</p>
                  </div>
                )}

                {selectedItem.detail?.metrics &&
                  selectedItem.detail.metrics.length > 0 && (
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[10px] text-text-muted">METRICS</span>
                      <div class="grid grid-cols-2 gap-1.5">
                        {selectedItem.detail.metrics.map((metric) => (
                          <div
                            key={metric.label}
                            class="rounded border border-border-subtle/80 bg-surface px-2 py-1"
                          >
                            <div class="truncate text-[9px] text-text-muted">
                              {metric.label}
                            </div>
                            <div class="text-xs font-semibold text-accent-cyan">
                              {metric.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {selectedItem.detail?.architectureHighlight && (
                  <div class="rounded border border-border-subtle/60 bg-surface/40 p-2 text-[11px] text-accent-purple">
                    <span class="text-[9px] text-text-muted">
                      ARCHITECTURE:
                    </span>
                    <p class="mt-0.5 leading-snug">
                      {selectedItem.detail.architectureHighlight}
                    </p>
                  </div>
                )}

                <div class="mt-auto pt-2">
                  <div class="flex items-center justify-between text-[11px] text-text-muted">
                    {/* Enter キーの案内は、フッターと同じく、ホバーできる環境だけに出す。 */}
                    <span class="hidden [@media(hover:hover)]:inline">
                      Press ↵ to execute
                    </span>
                    {selectedItem.detail?.linkUrl && (
                      <span class="ml-auto text-accent-cyan">
                        {selectedItem.detail.linkUrl}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div class="flex h-full items-center justify-center text-xs text-text-muted">
                SELECT_ITEM_TO_INSPECT
              </div>
            )}
          </div>
        </div>

        <div class="flex items-center justify-between border-t border-border-subtle bg-surface/80 px-4 py-2 font-mono text-[11px] text-text-muted">
          {/* キーの案内は、物理キーボードを使える (ホバーできる) 環境だけに出す。タッチ端末では、閉じるボタンと候補のタップで操作する。 */}
          <div class="hidden items-center gap-3 [@media(hover:hover)]:flex">
            <span>
              <kbd class="text-text-secondary">↑↓</kbd> 移動
            </span>
            <span>
              <kbd class="text-text-secondary">↵</kbd> 決定
            </span>
            <span>
              <kbd class="text-text-secondary">ESC</kbd> 閉じる
            </span>
          </div>
          <div class="ml-auto">
            COUNT: <span class="text-text-primary">{filteredItems.length}</span>{' '}
            items
          </div>
        </div>
      </div>
    </div>
  );
}
