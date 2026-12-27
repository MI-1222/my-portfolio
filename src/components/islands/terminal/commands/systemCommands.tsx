import type { CommandDefinition, CommandContext } from '../types';
import { collectAliases, findCommand } from './commandResolver';
import { resolveThemeRequest } from '../../../../scripts/theme';

/** 演出のコマンドの説明に、小さく添える注記を描く。 */
function renderSimulatedNote() {
  return <span class="ml-1 text-[10px] text-text-muted">(演出)</span>;
}

/**
 * システム基本コマンド群 (help, alias, clear, theme, exit, echo) の定義。
 */
export const systemCommands: CommandDefinition[] = [
  {
    name: 'help',
    summary: 'コマンド一覧を表示',
    description: '利用可能なコマンドの一覧と使い方を表示する。',
    usage: 'help [command]',
    handler: (args: string[], context: CommandContext) => {
      if (args.length > 0) {
        const target = args[0];
        const found = findCommand(target, context.commands ?? []);
        if (!found) {
          context.addLine({
            type: 'error',
            text: `mi-sh: help: '${target}' に一致するコマンドがありません。'help' で一覧を確認してください。`,
          });
          return;
        }

        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 space-y-1 rounded border border-border-subtle bg-surface/60 p-2.5 font-mono text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-bold text-accent-cyan">{found.name}</span>
                {found.aliases && found.aliases.length > 0 && (
                  <span class="rounded border border-border-subtle bg-surface px-1.5 py-0.5 text-[10px] text-accent-green">
                    alias: {found.aliases.join(', ')}
                  </span>
                )}
              </div>
              <div class="text-text-primary">
                {found.description}
                {found.simulated && renderSimulatedNote()}
              </div>
              {found.usage && (
                <div class="text-[11px] text-text-secondary">
                  Usage: <span class="text-accent-green">{found.usage}</span>
                </div>
              )}
              {found.subCommands && found.subCommands.length > 0 && (
                <div class="text-[11px] text-text-muted">
                  Subcommands / Args: {found.subCommands.join(', ')}
                </div>
              )}
            </div>
          ),
        });
        return;
      }

      context.addLine({
        type: 'output',
        node: (
          <div class="space-y-2 py-1">
            <div class="font-semibold text-accent-cyan">
              利用可能なコマンド一覧:
            </div>
            <div class="grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
              {(context.commands ?? [])
                .filter((command) => !command.hidden)
                .map((command) => (
                  <div key={command.name} data-command={command.name}>
                    <span class="inline-block w-40 font-bold text-accent-green">
                      {command.aliases && command.aliases.length > 0
                        ? `${command.name} (${command.aliases.join(', ')})`
                        : command.name}
                    </span>
                    <span class="text-text-secondary">{command.summary}</span>
                    {command.keyHint && (
                      <span class="text-text-secondary pointer-coarse:hidden">
                        {' '}
                        ({command.keyHint})
                      </span>
                    )}
                    {command.simulated && renderSimulatedNote()}
                  </div>
                ))}
            </div>
            <div class="pt-1 text-[11px] text-text-muted">
              ヒント: &apos;help &lt;command&gt;&apos;
              で詳細表示、&apos;alias&apos; または &apos;cat .mishrc&apos;
              でエイリアスを確認できます。
              {/* キーの案内は、タッチ端末 (Tab も矢印も無い画面キーボード) では、下の Quick の帯の操作に差し替える。 */}
              <span class="pointer-coarse:hidden">
                Tabキーでコマンド補完、↑ / ↓キーで履歴参照が可能です。
              </span>
              <span class="hidden pointer-coarse:inline">
                下の Quick
                の「Tab」でコマンド補完、「↑」「↓」で履歴参照が可能です。
              </span>
            </div>
          </div>
        ),
      });
    },
  },
  {
    name: 'alias',
    summary: '登録済みエイリアスの一覧表示',
    description: '現在設定されているコマンドエイリアスの一覧を表示する。',
    usage: 'alias [name]',
    handler: (args: string[], context: CommandContext) => {
      const aliases = collectAliases(context.commands ?? []);
      const filterName = args[0]?.toLowerCase();
      const targets = filterName
        ? aliases.filter((entry) => entry.alias.toLowerCase() === filterName)
        : aliases;

      if (filterName && targets.length === 0) {
        context.addLine({
          type: 'error',
          text: `mi-sh: alias: ${args[0]}: 定義が見つかりません。`,
        });
        return;
      }

      context.addLine({
        type: 'output',
        node: (
          <div class="my-1 space-y-1.5 font-mono text-xs">
            <div class="space-y-0.5">
              {targets.map((entry) => (
                <div>
                  <span class="text-accent-purple">alias </span>
                  <span class="font-bold text-accent-green">{entry.alias}</span>
                  <span class="text-text-muted">=</span>
                  <span class="text-accent-cyan">
                    &apos;{entry.target}&apos;
                  </span>
                  <span class="ml-3 text-[11px] text-text-muted">
                    # {entry.description}
                  </span>
                </div>
              ))}
            </div>
            <div class="text-[11px] text-text-muted">
              ヒント: &apos;ls -a&apos; / &apos;cat .mishrc&apos;
              でも設定ファイルを確認できます。
            </div>
          </div>
        ),
      });
    },
  },
  {
    name: 'clear',
    instant: true,
    summary: '画面ログの消去',
    keyHint: 'Ctrl+L',
    description: 'ターミナルのログ出力をすべて消去する。',
    usage: 'clear',
    handler: (_args: string[], context: CommandContext) => {
      context.clearLines();
    },
  },
  {
    name: 'exit',
    instant: true,
    summary: 'ターミナルを終了',
    keyHint: 'Esc',
    description: 'ターミナルモーダルを閉じる。',
    usage: 'exit',
    handler: async (_args: string[], context: CommandContext) => {
      // 閉じるまでの待ちの間に、別のコマンドが走らないよう処理中にする。
      context.setBusy(true);
      try {
        context.addLine({
          type: 'system',
          text: 'Session closed. Goodbye.',
        });
        await context.wait(150);
        context.closeTerminal();
      } finally {
        context.setBusy(false);
      }
    },
  },
  {
    name: 'theme',
    summary: 'テーマ変更 (dark | light)',
    description: 'サイト全体の配色テーマを切り替える。',
    usage: 'theme [dark|light|toggle]',
    subCommands: ['dark', 'light', 'toggle'],
    handler: (args: string[], context: CommandContext) => {
      const nextTheme = resolveThemeRequest(args[0], context.getTheme());
      if (nextTheme === null) {
        context.addLine({
          type: 'error',
          text: `不正なテーマ引数: '${args[0]?.toLowerCase()}'。'dark', 'light', または 'toggle' を指定してください。`,
        });
        return;
      }

      context.setTheme(nextTheme);
      context.addLine({
        type: 'output',
        text: `テーマを '${nextTheme}' に切り替えました。`,
      });
    },
  },
  {
    name: 'echo',
    hidden: true,
    description: '入力されたテキストを標準出力へそのまま表示する。',
    usage: 'echo <text>',
    handler: (args: string[], context: CommandContext) => {
      context.addLine({
        type: 'output',
        text: args.join(' '),
      });
    },
  },
];
