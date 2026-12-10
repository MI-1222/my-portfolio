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
import { playClickSound, playKeySound } from '../../../scripts/motion/soundFX';
import { closeOverlay, openOverlay } from '../../../scripts/overlay';
import { getScrollBehavior } from '../../../scripts/reducedMotion';
import { setTheme } from '../../../scripts/theme';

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
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const tempInputRef = useRef<string>('');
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
    playClickSound();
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
      setHistory((prev) => [...prev, trimmed]);
      setHistoryIndex(-1);
      setInput('');
      playClickSound();

      const context: CommandContext = {
        addLine,
        addLines,
        clearLines,
        closeTerminal,
        setTheme,
        navigateTo,
        setBusy: setIsBusy,
        isBusy: () => isBusy,
      };

      await executeCommand(trimmed, context);
    },
    [addLine, addLines, clearLines, closeTerminal, navigateTo, isBusy],
  );

  /** ターミナルを開く。 */
  const openTerminal = useCallback(
    (commandToRun?: string) => {
      playClickSound();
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

    /** 開閉のショートカットを検知する。Esc はオーバーレイの共通モジュールが扱う。 */
    const handleKeyDown = (e: KeyboardEvent) => {
      // Command Palette (⌘K) が押されたらターミナルを閉じる。
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (isOpen) {
          closeTerminal();
        }
        return;
      }

      // ターミナルの起動ショートカット判定:
      // 1. Ctrl / Cmd + ` (US配列) または Ctrl / Cmd + @ (JIS配列 / VS Code標準)
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      const isBackquoteOrAt =
        e.key === '`' ||
        e.key === '~' ||
        e.key === '@' ||
        e.code === 'Backquote' ||
        e.code === 'BracketLeft';

      // 2. Option + T (Alt + T): OS予約衝突を回避するアルファベットショートカット。
      const isAltT = e.altKey && e.key.toLowerCase() === 't';

      // 3. 入力欄フォーカス時以外の ` (Backquote) 単体押下。
      const target = e.target as HTMLElement | null;
      const isInputActive =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      const isBareBackquote =
        !isInputActive &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (e.key === '`' || e.code === 'Backquote');

      if ((isCtrlOrMeta && isBackquoteOrAt) || isAltT || isBareBackquote) {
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

  /** キー入力イベントハンドラ。 */
  const handleKeyDown = useCallback(
    async (e: TargetedKeyboardEvent<HTMLInputElement>) => {
      // 日本語IME変換中のEnter誤爆を防止する。
      if (e.isComposing || e.keyCode === 229) {
        return;
      }

      // 処理中は入力欄を readOnly にしてフォーカスを保つだけで、キーは受け付けない (履歴の呼び出し、Ctrl+C、Ctrl+L を含む)。
      // Enter と Tab は既定の動作 (フォームの送信、フォーカスの移動) も止める。Shift+Tab はダイアログの中のボタンへの移動に使うため通す。
      if (isBusy) {
        if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
          e.preventDefault();
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        await runCommand(input);
        return;
      }

      // Tab補完。Shift+Tab は止めず、入力欄からダイアログの中のボタンへ移れるようにする。
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        playKeySound();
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

      // ↑キー (過去の履歴へ戻る)。
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        playKeySound();
        if (history.length === 0) {
          return;
        }

        if (historyIndex === -1) {
          tempInputRef.current = input;
          const nextIdx = history.length - 1;
          setHistoryIndex(nextIdx);
          setInput(history[nextIdx]);
        } else if (historyIndex > 0) {
          const nextIdx = historyIndex - 1;
          setHistoryIndex(nextIdx);
          setInput(history[nextIdx]);
        }
        return;
      }

      // ↓キー (未来の履歴へ進む)。
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        playKeySound();
        if (historyIndex === -1) {
          return;
        }

        if (historyIndex < history.length - 1) {
          const nextIdx = historyIndex + 1;
          setHistoryIndex(nextIdx);
          setInput(history[nextIdx]);
        } else {
          setHistoryIndex(-1);
          setInput(tempInputRef.current);
        }
        return;
      }

      // Ctrl + C (現在入力を破棄して新プロンプト)。
      if (e.ctrlKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        addLine({ type: 'input', text: `${input}^C` });
        setInput('');
        setHistoryIndex(-1);
        return;
      }

      // Ctrl + L (画面クリア)。
      if (e.ctrlKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        clearLines();
        return;
      }
    },
    [
      input,
      isBusy,
      history,
      historyIndex,
      runCommand,
      computeCompletion,
      addLine,
      clearLines,
    ],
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
