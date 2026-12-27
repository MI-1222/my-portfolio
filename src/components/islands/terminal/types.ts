import type { JSX } from 'preact';
import type { Theme } from '../../../scripts/theme';

/** ターミナルに出力される行の種別。 */
export type TerminalLineType =
  'input' | 'output' | 'error' | 'system' | 'matrix';

/** ターミナルのログ行データ構造。 */
export interface TerminalLine {
  /** 一意識別子。 */
  id: string;
  /** 出力行の種別。 */
  type: TerminalLineType;
  /** プレーンテキスト内容 (オプション)。 */
  text?: string;
  /** 装飾付き JSX ノード (オプション)。 */
  node?: JSX.Element;
}

/** 仮想ファイルシステムのファイル定義。 */
export interface VirtualFile {
  /** ファイル名。 */
  name: string;
  /** ファイルの説明。 */
  description: string;
  /** ファイル本文。登録済みのコマンドから作る本文は、関数にする。 */
  content: string | ((commands: readonly CommandDefinition[]) => string);
}

/** ページ遷移時のオプション。 */
export interface NavigateOptions {
  /** ソフト遷移を使わず、ブラウザの再読み込みを伴うハード遷移を行うか。 */
  reload?: boolean;
}

/** コマンド実行時に渡される実行コンテキスト。 */
export interface CommandContext {
  /** ログ行を追加する。 */
  addLine: (_line: Omit<TerminalLine, 'id'>) => void;
  /** 複数行を一括追加する。 */
  addLines: (_lines: Omit<TerminalLine, 'id'>[]) => void;
  /** 画面バッファを消去する。 */
  clearLines: () => void;
  /** ターミナルモーダルを閉じる。 */
  closeTerminal: () => void;
  /** サイト全体の配色テーマを切り替える。 */
  setTheme: (_theme: Theme) => void;
  /** 今の配色テーマを返す。DOM を読む処理はコマンドの外 (ブラウザ側) に置く。 */
  getTheme: () => Theme;
  /** ページ遷移を実行する。 */
  navigateTo: (_url: string, _options?: NavigateOptions) => void;
  /** コマンド実行中のビジー状態を設定する。 */
  setBusy: (_busy: boolean) => void;
  /** コマンド実行中のビジー状態を取得する。 */
  isBusy: () => boolean;
  /**
   * 演出の待ちを行う。ターミナルを閉じると取り消され、`CommandCancelledError` で失敗する。
   * 取り消しの例外は `executeCommand` が握りつぶす。コマンドは例外を捕まえないか、捕まえた場合は投げ直す。
   */
  wait: (_ms: number) => Promise<void>;
  /** 登録されている全コマンド一覧 (ディスパッチャから注入される)。 */
  commands?: readonly CommandDefinition[];
}

/** コマンドハンドラ関数の型。 */
export type CommandHandler = (
  _args: string[],
  _context: CommandContext,
) => Promise<void> | void;

/** コマンド定義情報。 */
export interface CommandDefinition {
  /** コマンド名。 */
  name: string;
  /** エイリアス名一覧 (オプション)。 */
  aliases?: readonly string[];
  /** コマンドの簡単な説明。`help <command>` で表示する。 */
  description: string;
  /** `help` の一覧に添える短い説明。隠しコマンド以外は必ず持つ。 */
  summary?: string;
  /** 同じ操作をする物理キーの表記。`help` の一覧で説明に添え、タッチ端末では出さない。 */
  keyHint?: string;
  /** 固定の表示を出すだけの演出か。`help` の説明の末尾に、小さく「(演出)」を添える。 */
  simulated?: boolean;
  /** `help` の一覧に載せない隠しコマンドか。実行と補完はほかのコマンドと同じく行える。 */
  hidden?: boolean;
  /** 応答の前の間 (`responseDelay.ts`) を置かずに実行するか。画面の消去や終了のように、待つと邪魔になるコマンドに付ける。 */
  instant?: boolean;
  /** 使用方法の構文例。 */
  usage?: string;
  /** 引数やサブコマンドの補完候補一覧 (オプション)。 */
  subCommands?: string[];
  /** 第2引数以降のサブコマンド別補完候補 (オプション)。 */
  subCommandArgs?: Readonly<Record<string, readonly string[]>>;
  /** コマンドの実行関数。 */
  handler: CommandHandler;
}
