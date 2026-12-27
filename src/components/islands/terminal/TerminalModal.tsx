import { useCallback, useRef } from 'preact/hooks';
import type { JSX, TargetedMouseEvent } from 'preact';
import { useTerminal } from './useTerminal';
import { TERMINAL_INPUT_ID } from './terminalKeys';
import { useScrollEdges } from './useScrollEdges';
import { isTouchPrimaryInput } from './touchInput';

/** クイック実行用チップの定義。 */
interface QuickChip {
  label: string;
  command: string;
}

/**
 * 幅 640px 未満とタッチ端末で、タップ対象を 44px 以上にするクラス。
 * チップは見た目が小さく、隣り合うため、幅と高さの両方に最小の大きさを置く。
 */
const TOUCH_TARGET_CLASS =
  'max-sm:min-h-11 max-sm:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11';

/** Quick の帯のボタンに共通する、見た目のクラス。 */
const CHIP_CLASS =
  'shrink-0 cursor-pointer rounded border border-border-subtle bg-surface px-2 py-0.5 font-mono text-[11px] transition-colors hover:border-accent-green/40 hover:bg-surface-subtle hover:text-accent-green aria-disabled:opacity-50';

const QUICK_CHIPS: QuickChip[] = [
  { label: 'help', command: 'help' },
  { label: 'whoami', command: 'whoami' },
  { label: 'projects', command: 'projects' },
  { label: 'history', command: 'history' },
  { label: 'skills', command: 'skills' },
  { label: 'ls', command: 'ls' },
  { label: 'neofetch', command: 'neofetch' },
  { label: 'sokuto', command: 'sokuto benchmark' },
  { label: 'fv', command: 'fv' },
  { label: 'clear', command: 'clear' },
];

/**
 * Interactive Terminal Modal ([>_]) コンポーネント。
 * 開発者の技術スタックと低レイヤ思想を直接探査できる対話型CLI環境を提供する。
 */
export default function TerminalModal(): JSX.Element | null {
  const {
    isOpen,
    lines,
    input,
    setInput,
    isBusy,
    inputRef,
    dialogRef,
    terminalEndRef,
    viewportInsets,
    closeTerminal,
    runCommand,
    completeInput,
    recallHistory,
    handleKeyDown,
  } = useTerminal();

  /** Quick の帯。幅に収まらないとき、続きがあることを端の薄れで示すために、スクロールの位置を追う。 */
  const quickBarRef = useRef<HTMLDivElement>(null);
  const quickEdges = useScrollEdges(quickBarRef, isOpen);

  /**
   * 画面のキー (Tab、↑、↓) を押しても、入力欄からフォーカスを奪わない。
   * フォーカスが外れると、画面キーボードが閉じて、続けて入力できなくなる。
   */
  const keepInputFocus = useCallback(
    (e: TargetedMouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
    },
    [],
  );

  /**
   * ログエリアクリック時に入力プロンプトへフォーカスを復帰させる。
   * タッチ端末では、出力の中のボタンやリンクのタップでは移さない (画面キーボードが、求めていないのに出るため)。
   */
  const handleContainerClick = useCallback(
    (e: TargetedMouseEvent<HTMLDivElement>) => {
      if (
        isTouchPrimaryInput() &&
        e.target instanceof Element &&
        e.target.closest('a, button')
      ) {
        return;
      }
      // ユーザーがテキストを選択している場合はフォーカスを強制移動しない。
      const selection = window.getSelection();
      if (selection && selection.toString().length > 0) {
        return;
      }
      inputRef.current?.focus();
    },
    [inputRef],
  );

  /**
   * 丸いボタンと Quick のチップから、コマンドを実行する。実行中は受け付けない。
   * `clear` のように待ちの無いコマンドは、処理中の表示を経ないためフォーカスが戻らない。処理の完了を待って入力欄へ移す。
   * タッチ端末では移さない (画面キーボードが、求めていないのに出るため)。
   */
  const runFromButton = (command: string): void => {
    if (isBusy) {
      return;
    }
    void runCommand(command).then(() => {
      // 移動などでターミナルが閉じた場合は、入力欄が無く、何もしない。
      if (!isTouchPrimaryInput()) {
        inputRef.current?.focus();
      }
    });
  };

  /** モーダル背景クリックで閉じる。 */
  const handleBackdropClick = useCallback(
    (e: TargetedMouseEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget) {
        closeTerminal();
      }
    },
    [closeTerminal],
  );

  if (!isOpen) {
    return null;
  }

  /*
    画面キーボードが覆う分だけ、背景の上下を縮める。パネルは max-h-full で、縮んだ背景の中に収まる。
    余白が無いときは、クラスの inset-0 に任せる。
  */
  const backdropStyle =
    viewportInsets.top > 0 || viewportInsets.bottom > 0
      ? { top: `${viewportInsets.top}px`, bottom: `${viewportInsets.bottom}px` }
      : undefined;

  /*
    背景は tabIndex={-1} で、タッチ端末の開いた直後のフォーカスの移し先にする (入力欄へ移すと画面キーボードが出るため)。
    画面全体を覆う要素で、輪郭線は意味を持たないため、outline-none にしている。
  */
  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Interactive Terminal"
      tabIndex={-1}
      style={backdropStyle}
      class="fixed inset-0 z-50 flex animate-modal-backdrop items-center justify-center bg-black/60 p-3 backdrop-blur-sm outline-none sm:p-6"
      onClick={handleBackdropClick}
    >
      <div
        class="relative flex h-[85dvh] max-h-full w-full max-w-4xl animate-modal-content flex-col overflow-hidden rounded-lg border border-border-subtle bg-canvas/95 font-mono text-xs text-text-primary shadow-2xl backdrop-blur-md selection:bg-accent-green/20 selection:text-text-primary sm:text-sm"
        onClick={(e) => e.stopPropagation()}
      >
        {/*
          ウィンドウヘッダー (macOS風コントロールとセッション情報)。
          丸いボタンは見た目が 12px のため、::before で押せる範囲を 24px に広げる (WCAG 2.5.8)。範囲が重ならないよう、間隔を 12px にしている。
          幅 640px 未満とタッチ端末では、丸いボタンを隠す。12px の丸は 44px の対象にすると隣と重なり、誤って画面を消去するため。
          代わりに、閉じるのは右の ✕ ボタン (44px)、画面の消去は Quick の `clear` で行える。
        */}
        <div class="flex items-center justify-between border-b border-border-subtle bg-surface/80 px-3 py-2.5 select-none max-sm:py-1 sm:px-4 pointer-coarse:py-1">
          <div class="flex items-center gap-3 max-sm:hidden pointer-coarse:hidden">
            <button
              type="button"
              onClick={closeTerminal}
              class="relative size-3 rounded-full bg-red-500/80 transition-colors before:absolute before:-inset-1.5 hover:bg-red-500"
              aria-label="ターミナルを閉じる"
              title="Close (Esc)"
            />
            <button
              type="button"
              aria-disabled={isBusy}
              onClick={() => runFromButton('clear')}
              class="relative size-3 rounded-full bg-yellow-500/80 transition-colors before:absolute before:-inset-1.5 hover:bg-yellow-500 aria-disabled:opacity-50"
              aria-label="画面を消去する"
              title="Clear"
            />
            <div
              class="size-3 rounded-full bg-green-500/80"
              aria-hidden="true"
            />
          </div>

          <div class="flex items-center gap-2 text-xs text-text-muted">
            <span class="text-accent-green">&gt;_</span>
            <span class="font-semibold text-text-secondary">
              guest@mi1222: ~ (tty1)
            </span>
          </div>

          <div class="flex items-center gap-2">
            <span class="hidden rounded border border-border-subtle px-1.5 py-0.5 text-[11px] text-text-muted sm:inline-block pointer-coarse:hidden">
              Esc to exit
            </span>
            <button
              type="button"
              onClick={closeTerminal}
              class="inline-flex items-center justify-center p-1 text-text-muted hover:text-text-primary max-sm:size-11 pointer-coarse:size-11"
              aria-label="閉じる"
            >
              ✕
            </button>
          </div>
        </div>

        {/* ターミナルのスクロール領域。出力のログと、現在のプロンプトの入力行を縦に並べる。 */}
        <div
          class="flex-1 overflow-y-auto overscroll-contain scroll-smooth p-3 sm:p-4"
          onClick={handleContainerClick}
        >
          {/*
            出力のログ。ライブリージョンには出力だけを入れ、追加された行を読み上げる。
            長い 1 語 (入力の誤りを含むエラー文など) が右端で切れて横にずれないよう、容器で折り返しを許す (子の要素に継承される)。
            ただし、flex の行の子は、折り返しに加えて `min-w-0` が要る (入力のエコーの行が該当する)。入力を flex の行で出す表示を足すときは、同じ指定をする。
            入力のエコーは利用者自身が打った内容のため、aria-hidden で読み上げから外す。入力行はこの領域の外に置く。
            空のときに入力行との間隔を空けないよう、余白は行がある間だけ付ける。
          */}
          <div
            role="log"
            aria-live="polite"
            class="space-y-1.5 wrap-break-word not-empty:mb-1.5"
          >
            {lines.map((line) => {
              if (line.type === 'input') {
                return (
                  <div
                    key={line.id}
                    class="flex items-start gap-2 pt-1"
                    aria-hidden="true"
                  >
                    <span class="shrink-0 font-bold text-accent-green select-none">
                      guest@mi1222:~$
                    </span>
                    <span class="min-w-0 font-medium text-text-primary">
                      {line.text}
                    </span>
                  </div>
                );
              }

              if (line.type === 'error') {
                return (
                  <div key={line.id} class="leading-relaxed text-error">
                    {line.text}
                  </div>
                );
              }

              if (line.type === 'system') {
                return (
                  <div key={line.id} class="leading-relaxed text-text-muted">
                    {line.text}
                  </div>
                );
              }

              if (line.type === 'matrix') {
                return (
                  <div
                    key={line.id}
                    class="overflow-hidden font-bold tracking-widest whitespace-nowrap text-accent-green opacity-90"
                  >
                    {line.text}
                  </div>
                );
              }

              // 通常 output の描画。
              return (
                <div key={line.id} class="leading-relaxed">
                  {line.node ? (
                    line.node
                  ) : (
                    <div class="whitespace-pre-wrap text-text-secondary">
                      {line.text}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/*
            現在のプロンプト入力行。処理中は disabled ではなく readOnly にし、フォーカスをダイアログの中に保つ。
            タッチ端末では、入力欄が 16px 以上になる (global.css) ため、プロンプトの文字の大きさも合わせる。
            文字を大きく拡大して、プロンプトと入力欄が 1 行に収まらないときは、入力欄を次の行へ折り返す。
          */}
          <div class="flex flex-wrap items-center gap-x-2 pt-1 pointer-coarse:text-[max(16px,1rem)]">
            <label
              htmlFor={TERMINAL_INPUT_ID}
              class="shrink-0 font-bold text-accent-green select-none"
            >
              guest@mi1222:~$
            </label>
            <div class="relative flex min-w-32 flex-1 items-center">
              <input
                id={TERMINAL_INPUT_ID}
                ref={inputRef}
                type="text"
                value={input}
                onInput={(e) => setInput(e.currentTarget.value)}
                onKeyDown={handleKeyDown}
                readOnly={isBusy}
                enterKeyHint="go"
                autocomplete="off"
                // 小文字の `autocorrect` と書くと、Chromium では属性が 'on' になる (`literalFieldProps.ts` を参照)。
                autoCorrect="off"
                autocapitalize="off"
                spellcheck={false}
                class="w-full border-0 bg-transparent p-0 font-mono text-xs text-text-primary focus:ring-0 focus:outline-none sm:text-sm"
              />
              {isBusy && (
                <span class="ml-1 inline-block h-4 w-2 animate-pulse bg-accent-cyan" />
              )}
            </div>
          </div>

          <div ref={terminalEndRef} />
        </div>

        {/*
          下部クイックチップバー (モバイルおよび初見ユーザー向け)。
          処理中は disabled ではなく aria-disabled にし、押したボタンがフォーカスを失わないようにする。
        */}
        <div
          ref={quickBarRef}
          data-fade-start={quickEdges.hasStart}
          data-fade-end={quickEdges.hasEnd}
          class="scroll-fade-x flex scroll-px-6 scrollbar-none items-center gap-1.5 overflow-x-auto border-t border-border-subtle bg-surface/50 px-3 py-2 select-none max-sm:gap-2 pointer-coarse:gap-2"
        >
          <span class="mr-1 shrink-0 text-[11px] text-text-muted">Quick:</span>
          {/*
            タッチ端末の画面キーボードには、Tab と矢印のキーが無い。補完と履歴の呼び出しを、ボタンで代える。
            入力の主な方式がタッチでない (キーボードとマウスが主の) 環境では、キーで操作できるため表示しない。
          */}
          <button
            type="button"
            aria-label="Tab (入力の補完)"
            aria-disabled={isBusy}
            onMouseDown={keepInputFocus}
            onClick={() => {
              if (!isBusy) {
                completeInput();
                inputRef.current?.focus();
              }
            }}
            class={`hidden pointer-coarse:block ${CHIP_CLASS} ${TOUCH_TARGET_CLASS}`}
          >
            Tab
          </button>
          <button
            type="button"
            aria-label="↑ (1 つ前のコマンド)"
            aria-disabled={isBusy}
            onMouseDown={keepInputFocus}
            onClick={() => {
              if (!isBusy) {
                recallHistory('previous');
                inputRef.current?.focus();
              }
            }}
            class={`hidden pointer-coarse:block ${CHIP_CLASS} ${TOUCH_TARGET_CLASS}`}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label="↓ (次のコマンド)"
            aria-disabled={isBusy}
            onMouseDown={keepInputFocus}
            onClick={() => {
              if (!isBusy) {
                recallHistory('next');
                inputRef.current?.focus();
              }
            }}
            class={`hidden pointer-coarse:block ${CHIP_CLASS} ${TOUCH_TARGET_CLASS}`}
          >
            ↓
          </button>
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              aria-disabled={isBusy}
              onClick={() => runFromButton(chip.command)}
              class={`${CHIP_CLASS} ${TOUCH_TARGET_CLASS}`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
