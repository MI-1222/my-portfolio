/**
 * `fidelogic-vault` (エイリアス `fv`) のサブコマンドの表。
 * 使用法の表示、Tab の補完候補、概要の一覧、入力の振り分けは、この表から作る。
 */
import type { CommandContext } from '../../types';
import { projectPath } from '../../../../../data/projects';
import { runAuditReplay } from './auditReplay';
import { renderAssuranceScope } from './assuranceScope';
import { openPlayground, PLAYGROUND_URL } from './shared';
import {
  renderStatus,
  runGet,
  runInit,
  runInspect,
  runList,
  runLock,
  runSet,
  runTamper,
  runUnlock,
  VALID_TAMPER_ACTIONS,
} from './simulatorCli';

/** 概要の一覧の 1 行。 */
export interface OverviewRow {
  /** 行を置く列。`reference` は検証と参照、`cli` は擬似 Vault の操作である。 */
  readonly column: 'reference' | 'cli';
  /** 入力の形。 */
  readonly label: string;
  /** 行の説明。 */
  readonly summary: string;
}

/** サブコマンド 1 つの定義。 */
export interface VaultSubcommand {
  /** 正規のサブコマンド名。 */
  readonly name: string;
  /** `name` のほかに受け付ける名前。補完と一覧には出さない。 */
  readonly aliases?: readonly string[];
  /** サブコマンドに続く引数の補完候補。 */
  readonly argCandidates?: readonly string[];
  /** 概要の一覧の行。ほかのサブコマンドの行にまとめて載せる場合は省く。 */
  readonly overview?: OverviewRow;
  /**
   * サブコマンドを実行する。
   *
   * @param args `fv` に続く引数。先頭は入力されたサブコマンド名である。
   * @param context コマンド実行環境。
   */
  run(args: string[], context: CommandContext): void | Promise<void>;
}

/** サブコマンドの一覧。使用法と補完候補は、この順に並べる。 */
export const VAULT_SUBCOMMANDS: readonly VaultSubcommand[] = [
  {
    name: 'audit',
    aliases: ['--audit'],
    overview: {
      column: 'reference',
      label: 'fv audit',
      summary: 'CI監査ゲートの再現',
    },
    run: (_args, context) => runAuditReplay(context),
  },
  {
    name: 'scope',
    aliases: ['--scope', 'matrix'],
    overview: {
      column: 'reference',
      label: 'fv scope',
      summary: '4 層境界と保証しないこと',
    },
    run: (_args, context) => renderAssuranceScope(context),
  },
  {
    name: 'init',
    overview: {
      column: 'cli',
      label: 'fv init <pw>',
      summary: 'Vault 作成 (--force で再作成)',
    },
    run: runInit,
  },
  { name: 'unlock', run: runUnlock },
  {
    name: 'set',
    overview: {
      column: 'cli',
      label: 'fv set <k> <v>',
      summary: 'エントリ保存 (世代 +1)',
    },
    run: runSet,
  },
  {
    name: 'get',
    overview: {
      column: 'cli',
      label: 'fv get / list',
      summary: '解錠中エントリの取得・一覧',
    },
    run: runGet,
  },
  { name: 'list', run: runList },
  {
    name: 'lock',
    overview: {
      column: 'cli',
      label: 'fv lock / unlock',
      summary: 'ハンドル破棄・再解錠',
    },
    run: runLock,
  },
  {
    name: 'inspect',
    overview: {
      column: 'cli',
      label: 'fv inspect',
      summary: 'v1 バイナリ区間と Hex 表示',
    },
    run: runInspect,
  },
  {
    name: 'tamper',
    argCandidates: VALID_TAMPER_ACTIONS,
    overview: {
      column: 'cli',
      label: 'fv tamper [種別]',
      // `restore` は改ざんではなく復元のため、種別の例には載せない。
      summary: VALID_TAMPER_ACTIONS.filter(
        (action) => action !== 'restore',
      ).join('/'),
    },
    run: runTamper,
  },
  {
    name: 'status',
    overview: {
      column: 'cli',
      label: 'fv status',
      summary: '現在のセッション状態',
    },
    run: (_args, context) => renderStatus(context),
  },
  {
    name: 'playground',
    aliases: ['--playground'],
    overview: {
      column: 'reference',
      label: 'fv playground',
      summary: '実機 Wasm Playground へ移動',
    },
    run: (_args, context) => {
      context.addLine({
        type: 'system',
        text: `Navigating to ${PLAYGROUND_URL} ...`,
      });
      openPlayground(context);
    },
  },
  {
    name: 'article',
    aliases: ['--article'],
    overview: {
      column: 'reference',
      label: 'fv article',
      summary: '設計判断と失敗談の記事へ移動',
    },
    run: (_args, context) => {
      context.addLine({
        type: 'system',
        text: `Navigating to ${projectPath('fidelogic-vault')} ...`,
      });
      context.navigateTo(projectPath('fidelogic-vault'));
    },
  },
];
