/**
 * ターミナルのコマンドのテストで共有する、偽物の実行コンテキストと出力の読み取りの補助。
 * 本体のコードからは import しない。
 */
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Fragment } from 'preact';
import { DEFAULT_THEME, type Theme } from '../../../../scripts/theme';
import type {
  CommandContext,
  NavigateOptions,
  TerminalLine,
  TerminalLineType,
} from '../types';

/** 記録した出力の 1 行。`node` の中の文字も `text` に平たくして持つ。 */
export interface RecordedLine {
  /** 行の種別。 */
  readonly type: TerminalLineType;
  /** `text`、または `node` の中の文字を連結した文字列。 */
  readonly text: string;
  /** コマンドが渡した行そのもの。 */
  readonly raw: Omit<TerminalLine, 'id'>;
}

/** 記録したページ遷移。 */
export interface RecordedNavigation {
  /** 遷移先の URL。 */
  readonly url: string;
  /** 遷移のオプション。 */
  readonly options?: NavigateOptions;
}

/** 偽物のコンテキストと、そこへの呼び出しの記録。 */
export interface TestContextRecord {
  /** コマンドに渡すコンテキスト。 */
  readonly context: CommandContext;
  /** 出力された行。`clearLines` で空になる。 */
  readonly lines: RecordedLine[];
  /** `clearLines` の呼び出し回数。 */
  clearCount: number;
  /** `closeTerminal` の呼び出し回数。 */
  closeCount: number;
  /** `setTheme` に渡されたテーマ。 */
  readonly themes: Theme[];
  /** `navigateTo` の呼び出し。 */
  readonly navigations: RecordedNavigation[];
  /** `setBusy` に渡された値の並び。 */
  readonly busyChanges: boolean[];
}

/** `createTestContext` の差し替え。 */
export interface TestContextOverrides {
  /** `navigateTo` の代わりに呼ぶ関数。例外を投げる経路の検査に使う。 */
  readonly navigateTo?: (_url: string, _options?: NavigateOptions) => void;
  /** 最初のテーマ。既定は `DEFAULT_THEME`。 */
  readonly initialTheme?: Theme;
  /** `wait` の代わりに呼ぶ関数。取り消しや例外の経路の検査に使う。 */
  readonly wait?: (_ms: number) => Promise<void>;
}

/**
 * Preact の vnode (JSX の評価結果) から、表示される文字だけを連結して取り出す。
 * `Fragment` は子をたどる。それ以外の関数の部品は描画しないため、出会った場合は例外を投げる。
 *
 * @param node vnode、文字列、数値、配列、`null` など、JSX の子として置ける値。
 * @returns 連結した文字列。真偽値と `null` / `undefined` は空文字になる。
 */
export function vnodeText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') {
    return '';
  }
  if (
    typeof node === 'string' ||
    typeof node === 'number' ||
    typeof node === 'bigint'
  ) {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(vnodeText).join('');
  }
  if (typeof node === 'object' && 'type' in node && 'props' in node) {
    if (typeof node.type === 'function' && node.type !== Fragment) {
      throw new Error('関数の部品は描画しない。');
    }
    const props = node.props as { children?: unknown };
    return vnodeText(props.children);
  }
  throw new Error(`vnode として読めない値: ${String(node)}`);
}

/**
 * vnode の木から、条件に合う要素 (`type` が文字列の vnode) を、深さ優先の順で集める。
 *
 * @param node 探す木の根。
 * @param predicate 要素の種別と props を受け取り、集めるかを返す関数。
 * @returns 条件に合った要素の props の配列。
 */
export function findElements(
  node: unknown,
  predicate: (_type: string, _props: Record<string, unknown>) => boolean,
): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const visit = (current: unknown): void => {
    if (Array.isArray(current)) {
      current.forEach(visit);
      return;
    }
    if (
      current === null ||
      typeof current !== 'object' ||
      !('type' in current) ||
      !('props' in current)
    ) {
      return;
    }
    const props = current.props as Record<string, unknown>;
    if (typeof current.type === 'string' && predicate(current.type, props)) {
      found.push(props);
    }
    visit(props.children);
  };
  visit(node);
  return found;
}

/**
 * コマンドに渡す偽物のコンテキストを作り、呼び出しを記録する。
 * `isBusy` は、最後に `setBusy` へ渡された値を返す。`getTheme` は、最初のテーマか、最後に `setTheme` へ渡された値を返す。`wait` は `setTimeout` で待つ (偽物の時計で進められる)。
 *
 * @param overrides 一部の操作の差し替え。
 * @returns コンテキストと記録。
 */
export function createTestContext(
  overrides: TestContextOverrides = {},
): TestContextRecord {
  let busy = false;
  let theme: Theme = overrides.initialTheme ?? DEFAULT_THEME;
  const record: TestContextRecord = {
    context: undefined as unknown as CommandContext,
    lines: [],
    clearCount: 0,
    closeCount: 0,
    themes: [],
    navigations: [],
    busyChanges: [],
  };
  const pushLine = (line: Omit<TerminalLine, 'id'>): void => {
    record.lines.push({
      type: line.type,
      text: line.text ?? vnodeText(line.node),
      raw: line,
    });
  };
  const context: CommandContext = {
    addLine: pushLine,
    addLines: (lines) => lines.forEach(pushLine),
    clearLines: () => {
      record.lines.length = 0;
      record.clearCount += 1;
    },
    closeTerminal: () => {
      record.closeCount += 1;
    },
    setTheme: (next) => {
      theme = next;
      record.themes.push(next);
    },
    getTheme: () => theme,
    navigateTo:
      overrides.navigateTo ??
      ((url, options) => {
        record.navigations.push(options ? { url, options } : { url });
      }),
    setBusy: (next) => {
      busy = next;
      record.busyChanges.push(next);
    },
    isBusy: () => busy,
    wait:
      overrides.wait ??
      ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
  };
  return Object.assign(record, { context });
}

/**
 * `setTimeout` を偽物の時計に差し替えた状態で、非同期の処理を最後まで進める。
 * 呼び出しの前に `mock.timers.enable({ apis: ['setTimeout'] })` を済ませておく。
 *
 * @param run 進める処理。
 * @param stepMs 1 回に進める時間 (ミリ秒)。
 * @param maxSteps 進める回数の上限。超えたら例外を投げる (終わらない処理の検出)。
 * @returns 処理の結果。
 */
export async function runWithMockTimers<T>(
  run: () => Promise<T>,
  stepMs = 50,
  maxSteps = 1000,
): Promise<T> {
  let settled = false;
  const promise = run().finally(() => {
    settled = true;
  });
  for (let step = 0; step < maxSteps && !settled; step += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    mock.timers.tick(stepMs);
  }
  if (!settled) {
    throw new Error(`${maxSteps * stepMs}ms 進めても終わらない。`);
  }
  return promise;
}

/**
 * 記録した行の中から、文字に `label` を含むボタンを 1 つ探し、押す。
 * 見つからない場合と、2 つ以上ある場合は、テストを失敗させる。
 *
 * @param record 押す行を持つ記録。
 * @param lineIndex 行の位置。
 * @param label ボタンの文字に含まれる文字列。
 */
export function clickButton(
  record: TestContextRecord,
  lineIndex: number,
  label: string,
): void {
  const buttons = findElements(
    record.lines[lineIndex].raw.node,
    (type, props) =>
      type === 'button' && vnodeText(props.children).includes(label),
  );
  assert.equal(buttons.length, 1, `ボタン「${label}」が 1 つではない。`);
  (buttons[0].onClick as () => void)();
}
