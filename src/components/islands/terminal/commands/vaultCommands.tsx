import type { CommandDefinition, CommandContext } from '../types';
import { projectPath } from '../../../../data/projects';
import { runAuditReplay } from './vault/auditReplay';
import { renderAssuranceScope } from './vault/assuranceScope';
import { renderVaultOverview } from './vault/overview';
import { openPlayground, PLAYGROUND_URL } from './vault/shared';
import {
  printSimError,
  renderStatus,
  runGet,
  runInit,
  runInspect,
  runList,
  runLock,
  runSet,
  runTamper,
  runUnlock,
} from './vault/simulatorCli';

/** 擬似 Vault を操作するサブコマンドと、その処理。 */
const SIMULATOR_OPERATIONS: ReadonlyMap<
  string,
  (args: string[], context: CommandContext) => void
> = new Map([
  ['init', runInit],
  ['unlock', runUnlock],
  ['lock', runLock],
  ['set', runSet],
  ['get', runGet],
  ['list', runList],
  ['tamper', runTamper],
  ['inspect', runInspect],
]);

/** `fidelogic-vault` (エイリアス `fv`) コマンド定義。 */
export const vaultCommands: CommandDefinition[] = [
  {
    name: 'fidelogic-vault',
    summary: 'CI監査・4層境界・擬似Vault CLI',
    aliases: ['fv'],
    description:
      'fidelogic-vault の監査再生・保証範囲・擬似 Vault CLI 操作を実行する。',
    usage:
      'fidelogic-vault [audit|scope|init|unlock|set|get|list|lock|inspect|tamper|status|playground|article]',
    subCommands: [
      'audit',
      'scope',
      'init',
      'unlock',
      'set',
      'get',
      'list',
      'lock',
      'inspect',
      'tamper',
      'status',
      'playground',
      'article',
    ],
    subCommandArgs: {
      tamper: ['record', 'version', 'magic', 'rollback', 'restore'],
    },
    handler: async (args: string[], context: CommandContext) => {
      const sub = args[0]?.toLowerCase();

      if (!sub || sub === 'help' || sub === '--help' || sub === '-h') {
        renderVaultOverview(context);
        return;
      }

      if (sub === 'audit' || sub === '--audit') {
        await runAuditReplay(context);
        return;
      }

      if (sub === 'scope' || sub === '--scope' || sub === 'matrix') {
        renderAssuranceScope(context);
        return;
      }

      if (sub === 'playground' || sub === '--playground') {
        context.addLine({
          type: 'system',
          text: `Navigating to ${PLAYGROUND_URL} ...`,
        });
        openPlayground(context);
        return;
      }

      if (sub === 'article' || sub === '--article') {
        context.addLine({
          type: 'system',
          text: `Navigating to ${projectPath('fidelogic-vault')} ...`,
        });
        context.navigateTo(projectPath('fidelogic-vault'));
        return;
      }

      if (sub === 'status') {
        renderStatus(context);
        return;
      }

      const operation = SIMULATOR_OPERATIONS.get(sub);
      if (operation) {
        operation(args, context);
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
