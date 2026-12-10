import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'preact/hooks';
import type { TargetedKeyboardEvent } from 'preact';
import { navigate } from 'astro:transitions/client';
import type { TerminalLine, CommandContext, NavigateOptions } from './types';
import { executeCommand, computeCompletion } from './commands/registry';
import { closeOverlay, openOverlay } from '../../../scripts/overlay';
import { getScrollBehavior } from '../../../scripts/reducedMotion';
import { setTheme } from '../../../scripts/theme';
import {
  appendHistory,
  INITIAL_HISTORY_CURSOR,
  stepHistory,
  type HistoryCursor,
} from './inputHistory';
import { resolveGlobalShortcut, resolveInputKey } from './terminalKeys';
import { createBusyAccessors } from './busyState';

/** オーバーレイの共通モジュールに登録する、ターミナルの ID。 */
const OVERLAY_ID = 'terminal';

/** ログバッファの最大保持行数。 */
const MAX_LOG_LINES = 200;

/**
 * ターミナル内部の入出力バッファおよびキー操作を管理するカスタムフック。
 */
export function useTerminal() {
  const [isOpen, setIsOpen] = useState(false);
  const [lines, setLines] = useState<TerminalLine[]>([]);
  const [input, setInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  /** 処理中の印の最新の値。コマンドが待ちの途中で読んでも、古い値にならないようにする。 */
  const isBusyRef = useRef(false);
  const [history, setHistory] = useState<readonly string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<HistoryCursor>(
    INITIAL_HISTORY_CURSOR,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  /** ダイアログの根の要素への参照。外側を `inert` にする基準である。 */
  const dialogRef = useRef<HTMLDivElement>(null);
  const terminalEndRef = useRef<HTMLDivElement>(null);
  const isInitializedRef = useRef<boolean>(false);

  /** ログ行を追加する。 */
  const addLine = useCallback((line: Omit<TerminalLine, 'id'>) => {
    const id = `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setLines((prev) => [...prev.slice(-MAX_LOG_LINES), { ...line, id }]);
  }, []);

  /** 複数行を一括追加する。 */
  const addLines = useCallback((newLines: Omit<TerminalLine, 'id'>[]) => {
    const formatted = newLines.map((line) => ({
      ...line,
      id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    }));
    setLines((prev) => [...prev.slice(-MAX_LOG_LINES), ...formatted]);
  }, []);

  /** ログ行をすべて消去する。 */
  const clearLines = useCallback(() => {
    setLines([]);
  }, []);

  /** ターミナルを閉じる。 */
  const closeTerminal = useCallback(() => {
    setIsOpen(false);
  }, []);

  /** ページ遷移を実行する。 */
  const navigateTo = useCallback(
    (url: string, options?: NavigateOptions) => {
      closeTerminal();
      if (options?.reload) {
        window.location.assign(url);
        return;
      }
      if (url.startsWith('/#')) {
        const hash = url.replace('/', '');
        if (
          window.location.pathname === '/' ||
          window.location.pathname === ''
        ) {
          const target = document.querySelector(hash);
          target?.scrollIntoView({ behavior: getScrollBehavior() });
          window.history.pushState(null, '', hash);
          return;
        }
      }
      navigate(url);
    },
    [closeTerminal],
  );

  /** 初期ウェルカムメッセージを表示する。 */
  const printWelcome = useCallback(() => {
    if (isInitializedRef.current) {
      return;
    }
    isInitializedRef.current = true;

    addLines([
      {
        type: 'system',
        text: 'SYSTEM: MI-1222 OS v2.4 (x86_64-cloudflare-workers)',
      },
      {
        type: 'system',
        text: "Type 'help' for available commands, or 'exit' to close.",
      },
    ]);
  }, [addLines]);

  /** コマンド実行処理。 */
  const runCommand = useCallback(
    async (commandStr: string) => {
      const trimmed = commandStr.trim();
      if (!trimmed) {
        addLine({ type: 'input', text: '' });
        return;
      }

      // プロンプト行をログに追加する。
      addLine({ type: 'input', text: trimmed });

      // 履歴配列に追加する。
      setHistory((prev) => appendHistory(prev, trimmed));
      setHistoryCursor(INITIAL_HISTORY_CURSOR);
      setInput('');

      const context: CommandContext = {
        addLine,
        addLines,
        clearLines,
        closeTerminal,
        setTheme,
        navigateTo,
        ...createBusyAccessors(isBusyRef, setIsBusy),
      };

      await executeCommand(trimmed, context);
    },
    [addLine, addLines, clearLines, closeTerminal, navigateTo],
  );

  /** ターミナルを開く。 */
  const openTerminal = useCallback(
    (commandToRun?: string) => {
      window.dispatchEvent(new CustomEvent('close-cmdk'));
      setIsOpen(true);
      printWelcome();
      setTimeout(() => {
        inputRef.current?.focus();
        if (commandToRun) {
          void runCommand(commandToRun);
        }
      }, 50);
    },
    [printWelcome, runCommand],
  );

  /** 外部イベントやショートカットキーの購読。 */
  useEffect(() => {
    const handleOpenEvent = (e: Event) => {
      const customEvent = e as CustomEvent<{ command?: string }>;
      openTerminal(customEvent.detail?.command);
    };

    const handleCloseEvent = () => {
      closeTerminal();
    };

    /**
     * 開閉のショートカットを検知する。判定は `resolveGlobalShortcut` が行う。Esc はオーバーレイの共通モジュールが扱う。
     * コマンドパレットのキーでは、開いていれば閉じるだけで、既定の動作はパレットの側に任せる。
     */
    const handleKeyDown = (e: KeyboardEvent) => {
      const shortcut = resolveGlobalShortcut(
        e,
        e.target instanceof HTMLElement ? e.target : null,
      );
      if (shortcut === 'commandPalette') {
        if (isOpen) {
          closeTerminal();
        }
        return;
      }

      if (shortcut === 'toggleTerminal') {
        e.preventDefault();
        if (isOpen) {
          closeTerminal();
        } else {
          openTerminal();
        }
      }
    };

    /** ページ遷移前のクローズ処理を行う。 */
    const handleBeforeSwap = (): void => {
      closeTerminal();
    };

    window.addEventListener('open-terminal', handleOpenEvent);
    window.addEventListener('close-terminal', handleCloseEvent);
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('astro:before-swap', handleBeforeSwap);

    return () => {
      window.removeEventListener('open-terminal', handleOpenEvent);
      window.removeEventListener('close-terminal', handleCloseEvent);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('astro:before-swap', handleBeforeSwap);
    };
  }, [isOpen, openTerminal, closeTerminal]);

  /** スクロールを常に最下部に追従させる。 */
  useEffect(() => {
    if (isOpen) {
      terminalEndRef.current?.scrollIntoView({
        behavior: getScrollBehavior(),
      });
    }
  }, [lines, isOpen]);

  /**
   * 開いている間だけオーバーレイとして登録する。背景のスクロールのロック、外側の `inert`、Esc で閉じること、閉じたときのフォーカスの復帰を共通モジュールが行う。
   * `useEffect` は描画の後に走り、最初のフレームだけスクロールバーが残ってモーダルが横にずれるため、描画の前に走る `useLayoutEffect` を使う。
   */
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) {
      return;
    }
    openOverlay(OVERLAY_ID, { element: dialog, onEscape: closeTerminal });
    return () => {
      closeOverlay(OVERLAY_ID);
    };
  }, [isOpen, closeTerminal]);

  /**
   * 入力欄のキー入力イベントハンドラ。行う操作の判定は `resolveInputKey` が行う。
   * 処理中は入力欄を readOnly にしてフォーカスを保ち、キーは受け付けない (Enter と Tab の既定の動作だけを止める)。
   */
  const handleKeyDown = useCallback(
    async (e: TargetedKeyboardEvent<HTMLInputElement>) => {
      const { action, preventDefault } = resolveInputKey(e, isBusy);
      if (preventDefault) {
        e.preventDefault();
      }

      switch (action) {
        case 'submit':
          await runCommand(input);
          return;
        case 'complete': {
          if (!input.trim()) {
            return;
          }
          const { completedInput, candidates } = computeCompletion(input);
          if (completedInput) {
            setInput(completedInput);
          } else if (candidates.length > 1) {
            addLine({
              type: 'system',
              text: `補完候補: ${candidates.join('  ')}`,
            });
          }
          return;
        }
        case 'historyPrevious':
        case 'historyNext': {
          const step = stepHistory(
            history,
            historyCursor,
            input,
            action === 'historyPrevious' ? 'previous' : 'next',
          );
          if (step) {
            setHistoryCursor(step.cursor);
            setInput(step.input);
          }
          return;
        }
        case 'interrupt':
          addLine({ type: 'input', text: `${input}^C` });
          setInput('');
          setHistoryCursor(INITIAL_HISTORY_CURSOR);
          return;
        case 'clearScreen':
          clearLines();
          return;
        case null:
          return;
      }
    },
    [input, isBusy, history, historyCursor, runCommand, addLine, clearLines],
  );

  return {
    isOpen,
    lines,
    input,
    setInput,
    isBusy,
    inputRef,
    dialogRef,
    terminalEndRef,
    openTerminal,
    closeTerminal,
    runCommand,
    handleKeyDown,
  };
}
