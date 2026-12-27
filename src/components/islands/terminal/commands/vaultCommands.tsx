import type { CommandDefinition, CommandContext } from '../types';
import { renderVaultOverview } from './vault/overview';
import { printSimError } from './vault/simulatorCli';
import { VAULT_SUBCOMMANDS } from './vault/subcommands';

/** 概要を表示するサブコマンドの名前。引数が無い場合も概要を表示する。 */
const HELP_NAMES: ReadonlySet<string> = new Set(['help', '--help', '-h']);

/** `fidelogic-vault` (エイリアス `fv`) コマンド定義。 */
export const vaultCommands: CommandDefinition[] = [
  {
    name: 'fidelogic-vault',
    summary: 'CI監査・4層境界・擬似Vault CLI',
    aliases: ['fv'],
    description:
      'fidelogic-vault の監査再生・保証範囲・擬似 Vault CLI 操作を実行する。',
    usage: `fidelogic-vault [${VAULT_SUBCOMMANDS.map((sub) => sub.name).join('|')}]`,
    subCommands: VAULT_SUBCOMMANDS.map((sub) => sub.name),
    subCommandArgs: Object.fromEntries(
      VAULT_SUBCOMMANDS.flatMap((sub) =>
        sub.argCandidates ? [[sub.name, [...sub.argCandidates]]] : [],
      ),
    ),
    handler: async (args: string[], context: CommandContext) => {
      const sub = args[0]?.toLowerCase();

      if (!sub || HELP_NAMES.has(sub)) {
        renderVaultOverview(context, VAULT_SUBCOMMANDS);
        return;
      }

      const found = VAULT_SUBCOMMANDS.find(
        (candidate) =>
          candidate.name === sub || candidate.aliases?.includes(sub),
      );
      if (found) {
        await found.run(args, context);
        return;
      }

      printSimError(context, {
        code: 'invalidArgs',
        layer: 'CLI',
        message: `不明なサブコマンド '${sub}' です。'fv' で利用可能なサブコマンド一覧を確認してください。`,
      });
    },
  },
];
