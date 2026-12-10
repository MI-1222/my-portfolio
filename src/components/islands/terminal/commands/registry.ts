import type { CommandDefinition, CommandContext } from '../types';
import { systemCommands } from './systemCommands';
import { contentCommands } from './contentCommands';
import { fsCommands } from './fsCommands';
import { vaultCommands } from './vaultCommands';
import { easterEggCommands } from './easterEggCommands';
import { isCommandCancelled } from '../commandWait';
import {
  attachAliasCompletion,
  computeCompletionForCommands,
  findCommand,
  tokenizeInput,
  type CompletionResult,
} from './commandResolver';

export { tokenizeInput, findCommand, collectAliases } from './commandResolver';
export type { CompletionResult, AliasEntry } from './commandResolver';

/** 各モジュールで定義したコマンドを、登録の順に並べたもの。 */
const definedCommands: readonly CommandDefinition[] = [
  ...systemCommands,
  ...contentCommands,
  ...fsCommands,
  ...vaultCommands,
  ...easterEggCommands,
];

/**
 * 登録されている全コマンド定義のマスターリスト。
 * `alias` の補完候補は、手書きにせず、登録されたエイリアスから作る。
 */
export const allCommands: CommandDefinition[] =
  attachAliasCompletion(definedCommands);

/**
 * コマンドディスパッチャ。
 * 入力コマンド (正規名およびエイリアス) を探索してハンドラを実行する。
 *
 * @param input ユーザーの入力文字列。
 * @param context コマンド実行環境コンテキスト。
 */
export async function executeCommand(
  input: string,
  context: CommandContext,
): Promise<void> {
  const { commandName, args, unclosedQuote } = tokenizeInput(input);
  if (unclosedQuote) {
    context.addLine({
      type: 'error',
      text: `mi-sh: 引用符 (${unclosedQuote}) が閉じていません。`,
    });
    return;
  }
  if (!commandName) {
    return;
  }

  const command = findCommand(commandName, allCommands);

  if (!command) {
    context.addLine({
      type: 'error',
      text: `mi-sh: コマンドが見つかりません: '${commandName}'。'help' を実行して利用可能なコマンドを確認してください。`,
    });
    return;
  }

  try {
    await command.handler(args, { ...context, commands: allCommands });
  } catch (err) {
    // ターミナルを閉じたことによる待ちの取り消しは、エラーとして表示しない。
    if (isCommandCancelled(err)) {
      return;
    }
    context.addLine({
      type: 'error',
      text: `コマンド実行時エラー: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}

/**
 * 現在の入力文字列に基づいて Tab 自動補完を行う。
 *
 * @param currentInput 現在の入力中の文字列。
 * @returns 補完結果情報。
 */
export function computeCompletion(currentInput: string): CompletionResult {
  return computeCompletionForCommands(currentInput, allCommands);
}
