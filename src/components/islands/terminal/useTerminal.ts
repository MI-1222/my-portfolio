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
import {
  allCommands,
  computeCompletion,
  executeCommand,
} from './commands/registry';
import { useViewportInsets } from './useViewportInsets';
import { useOpenState } from '../useOpenState';
import { isTouchPrimaryInput } from './touchInput';
import { closeOverlay, openOverlay } from '../../../scripts/overlay';
import {
  dispatchCloseCommandPalette,
  OVERLAY_EVENTS,
} from '../../../scripts/overlayEvents';
import {
  getScrollBehavior,
  prefersReducedMotion,
} from '../../../scripts/reducedMotion';
import { getCurrentTheme, setTheme } from '../../../scripts/theme';
import {
  appendHistory,
  INITIAL_HISTORY_CURSOR,
  stepHistory,
  type HistoryCursor,
} from './inputHistory';
import { resolveGlobalShortcut, resolveInputKey } from './terminalKeys';
import { createBusyAccessors } from './busyState';
import { createCommandScheduler } from './commandWait';
import { computeResponseDelayForInput, waitForResponse } from './responseDelay';

/** オーバーレイの共通モジュールに登録する、ターミナルの ID。 */
const OVERLAY_ID = 'terminal';

/** ログバッファの最大保持行数。 */
const MAX_LOG_LINES = 200;

/** 開いてから、入力欄へフォーカスを移して渡されたコマンドを実行するまでの待ち (ミリ秒)。 */
const OPEN_FOCUS_DELAY_MS = 50;

/**
 * 覆われる高さがこの値 (px) を超えて増えたときだけ、最下部へ追従する。
 * 上下の余白は別々に丸めるため、同じ高さでも和が 1px 動き、読んでいる位置を引き戻すのを防ぐ。
 */
const COVERED_HEIGHT_FOLLOW_THRESHOLD_PX = 2;

/**
 * ターミナル内部の入出力バッファおよびキー操作を管理するカスタムフック。
 */
export function useTerminal() {
  const { isOpen, isOpenRef, setOpen } = useOpenState();
  const [lines, setLines] = useState<TerminalLine[]>([]);
  const [input, setInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  /** 処理中の印の最新の値。コマンドが待ちの途中で読んでも、古い値にならないようにする。 */
  const isBusyRef = useRef(false);
  /** 直前の描画での処理中の印。処理中が終わったことの検出に使う。 */
  const wasBusyRef = useRef(false);
  const [history, setHistory] = useState<readonly string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<HistoryCursor>(
    INITIAL_HISTORY_CURSOR,
  );
  /** 画面キーボードが覆っている、上下の余白。ダイアログをこの外へ出さないために使う。 */
  const viewportInsets = useViewportInsets(isOpen);
  const inputRef = useRef<HTMLInputElement>(null);
  /** ダイアログの根の要素への参照。外側を `inert` にする基準である。 */
  const dialogRef = useRef<HTMLDivElement>(null);
  const terminalEndRef = useRef<HTMLDivElement>(null);
  const isInitializedRef = useRef<boolean>(false);
  /** コマンドの演出の待ち。閉じたときとアンマウントのときに、まとめて取り消す。 */
  const [scheduler] = useState(createCommandScheduler);
  /** 開いた直後のフォーカスとコマンドの実行のタイマー。閉じたときに取り消す。 */
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 開いた直後のタイマーが残っていれば取り消す。 */
  const clearOpenTimer = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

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

  /** ターミナルを閉じる。実行中のコマンドの待ちと、開いた直後のタイマーを取り消す。 */
  const closeTerminal = useCallback(() => {
    clearOpenTimer();
    scheduler.cancelAll();
    setOpen(false);
  }, [clearOpenTimer, scheduler, setOpen]);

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
        text: 'SYSTEM: MI-1222 OS',
      },
      {
        type: 'system',
        text: "Type 'help' for available commands, or 'exit' to close.",
      },
    ]);
  }, [addLines]);

  /** コマンド実行処理。処理中は、次のコマンドを実行せずに案内の行を出す (処理中の印が混ざらないようにする)。 */
  const runCommand = useCallback(
    async (commandStr: string) => {
      const trimmed = commandStr.trim();
      if (isBusyRef.current) {
        if (trimmed) {
          addLine({
            type: 'error',
            text: `mi-sh: 処理中のため '${trimmed}' を実行しませんでした。`,
          });
        }
        return;
      }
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
        getTheme: getCurrentTheme,
        navigateTo,
        ...createBusyAccessors(isBusyRef, setIsBusy),
        wait: scheduler.wait,
      };

      // 応答の前に短い間を置く。閉じて取り消された場合は実行しない。
      const delayMs = computeResponseDelayForInput(trimmed, allCommands, {
        reducedMotion: prefersReducedMotion(),
        random: Math.random,
      });
      if (!(await waitForResponse(delayMs, context))) {
        return;
      }
      await executeCommand(trimmed, context);
    },
    [addLine, addLines, clearLines, closeTerminal, navigateTo, scheduler],
  );

  /**
   * ターミナルを開く。
   *
   * @param commandToRun 開いた後に実行するコマンド。
   * @param viaKeyboard ショートカットキーで開いたか。物理キーボードを使っているため、タッチ端末でも入力欄へフォーカスする。
   */
  const openTerminal = useCallback(
    (commandToRun?: string, viaKeyboard = false) => {
      dispatchCloseCommandPalette();
      setOpen(true);
      printWelcome();
      clearOpenTimer();
      openTimerRef.current = setTimeout(() => {
        openTimerRef.current = null;
        if (isTouchPrimaryInput() && !viaKeyboard) {
          // 画面キーボードを勝手に出さない。ダイアログへ移し、スクリーンリーダーの読み上げの起点を保つ。
          dialogRef.current?.focus({ preventScroll: true });
        } else {
          inputRef.current?.focus();
        }
        if (commandToRun) {
          void runCommand(commandToRun);
        }
      }, OPEN_FOCUS_DELAY_MS);
    },
    [printWelcome, runCommand, clearOpenTimer, setOpen],
  );

  /** アンマウントのときに、残っているタイマーとコマンドの待ちを取り消す。 */
  useEffect(
    () => () => {
      clearOpenTimer();
      scheduler.cancelAll();
    },
    [clearOpenTimer, scheduler],
  );

  /** 外部イベントやショートカットキーの購読。 */
  useEffect(() => {
    const handleOpenEvent = (
      e: WindowEventMap[typeof OVERLAY_EVENTS.openTerminal],
    ) => {
      openTerminal(e.detail?.command);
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
        if (isOpenRef.current) {
          closeTerminal();
        }
        return;
      }

      if (shortcut === 'toggleTerminal') {
        e.preventDefault();
        if (isOpenRef.current) {
          closeTerminal();
        } else {
          openTerminal(undefined, true);
        }
      }
    };

    /** ページ遷移前のクローズ処理を行う。 */
    const handleBeforeSwap = (): void => {
      closeTerminal();
    };

    window.addEventListener(OVERLAY_EVENTS.openTerminal, handleOpenEvent);
    window.addEventListener(OVERLAY_EVENTS.closeTerminal, handleCloseEvent);
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('astro:before-swap', handleBeforeSwap);

    return () => {
      window.removeEventListener(OVERLAY_EVENTS.openTerminal, handleOpenEvent);
      window.removeEventListener(
        OVERLAY_EVENTS.closeTerminal,
        handleCloseEvent,
      );
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('astro:before-swap', handleBeforeSwap);
    };
  }, [openTerminal, closeTerminal, isOpenRef]);

  /**
   * 処理中が終わったとき、開いていれば入力欄へフォーカスを戻す。
   * クイックチップから実行した場合などに、フォーカスがボタンに残り、続けて入力できない状態を防ぐ。
   * タッチ端末では戻さない。画面キーボードが、操作していないのに出てしまうため。
   */
  useEffect(() => {
    if (wasBusyRef.current && !isBusy && isOpen && !isTouchPrimaryInput()) {
      inputRef.current?.focus();
    }
    wasBusyRef.current = isBusy;
  }, [isBusy, isOpen]);

  /** スクロールを常に最下部に追従させる。 */
  useEffect(() => {
    if (isOpen) {
      terminalEndRef.current?.scrollIntoView({
        behavior: getScrollBehavior(),
      });
    }
  }, [lines, isOpen]);

  /**
   * 画面キーボードなどで、覆われる高さが増えたとき、最下部へ追従させる。
   * ダイアログが縮み、入力行が隠れるのを防ぐ。iOS は画面を上へずらして下の余白が 0 のままになるため、上下の和で見る。
   * 減るとき (キーボードを閉じる) と、丸めによる数 px の揺れでは、読んでいる位置を動かさない。
   */
  const coveredHeight = viewportInsets.top + viewportInsets.bottom;
  const previousCoveredHeightRef = useRef(0);
  useEffect(() => {
    const increase = coveredHeight - previousCoveredHeightRef.current;
    if (isOpen && increase > COVERED_HEIGHT_FOLLOW_THRESHOLD_PX) {
      terminalEndRef.current?.scrollIntoView({
        behavior: getScrollBehavior(),
      });
    }
    previousCoveredHeightRef.current = coveredHeight;
  }, [coveredHeight, isOpen]);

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
   * 入力の補完 (Tab キーの操作) を行う。
   * 一意に定まれば入力欄を補完し、候補が複数あれば候補の一覧を出す。入力が空なら何もしない。
   * タッチ端末の画面のボタンからも呼ぶ。
   */
  const completeInput = useCallback(() => {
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
  }, [input, addLine]);

  /**
   * 入力履歴を 1 つ前または次へ進めて、入力欄に呼び出す (↑ と ↓ キーの操作)。
   * タッチ端末の画面のボタンからも呼ぶ。
   *
   * @param direction `previous` は古い方、`next` は新しい方へ進める。
   */
  const recallHistory = useCallback(
    (direction: 'previous' | 'next') => {
      const step = stepHistory(history, historyCursor, input, direction);
      if (step) {
        setHistoryCursor(step.cursor);
        setInput(step.input);
      }
    },
    [history, historyCursor, input],
  );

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
        case 'complete':
          completeInput();
          return;
        case 'historyPrevious':
        case 'historyNext':
          recallHistory(action === 'historyPrevious' ? 'previous' : 'next');
          return;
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
    [
      isBusy,
      input,
      runCommand,
      addLine,
      clearLines,
      completeInput,
      recallHistory,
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
    viewportInsets,
    openTerminal,
    closeTerminal,
    runCommand,
    completeInput,
    recallHistory,
    handleKeyDown,
  };
}
