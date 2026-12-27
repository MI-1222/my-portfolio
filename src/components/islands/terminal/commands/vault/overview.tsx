/** `fv` の概要とサブコマンドの一覧の表示。 */
import type { CommandContext } from '../../types';
import { projectPath, vaultFigures } from '../../../../../data/projects';
import { openPlayground, VERSION_LABEL } from './shared';
import type { OverviewRow, VaultSubcommand } from './subcommands';

/** 概要の一覧の列。 */
const OVERVIEW_COLUMNS: readonly {
  readonly id: OverviewRow['column'];
  readonly heading: string;
  readonly headingClass: string;
  /** 入力の形の欄の幅。 */
  readonly labelClass: string;
}[] = [
  {
    id: 'reference',
    heading: '検証・参照・ページ誘導:',
    headingClass: 'text-accent-green',
    labelClass: 'w-24',
  },
  {
    id: 'cli',
    heading: '擬似 Vault CLI (インメモリ):',
    headingClass: 'text-accent-purple',
    labelClass: 'w-28',
  },
];

/** `fv` の概要に出す、Vault 基盤の説明。日本語の途中で JSX が空白を挟まないよう、文字列で持つ。 */
const VAULT_OVERVIEW_TEXT =
  'Rocqの形式モデル, Rustのテスト, WATの逆アセンブル検査, Node.js上の線形メモリ走査 の4層で確かめる、クライアント側で暗号化と復号を完結するVault基盤。';

/**
 * `fidelogic-vault` / `fv` の概要とサブコマンド一覧を表示する。
 *
 * @param context コマンド実行環境。
 * @param subcommands サブコマンドの表。一覧の行は、この順に並べる。
 */
export function renderVaultOverview(
  context: CommandContext,
  subcommands: readonly VaultSubcommand[],
): void {
  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 space-y-2.5 rounded border border-border-subtle bg-surface/60 p-3 font-mono text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2">
          <div>
            <span class="text-sm font-bold text-accent-cyan">
              fidelogic-vault
            </span>
            <span class="ml-2 text-[11px] text-text-muted">
              {`(alias: fv) // ${VERSION_LABEL}`}
            </span>
          </div>
          <span class="rounded border border-accent-cyan/40 bg-accent-cyan/10 px-1.5 py-0.5 text-[10px] text-accent-cyan">
            {`Rocq ${vaultFigures.auditedTheorems} / Rust ${vaultFigures.rustTests} / SDK ${vaultFigures.sdkTests}`}
          </span>
        </div>

        <div class="leading-relaxed text-text-secondary">
          {VAULT_OVERVIEW_TEXT}
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {OVERVIEW_COLUMNS.map((column) => (
            <div key={column.id} class="space-y-1">
              <div class={`text-[11px] font-bold ${column.headingClass}`}>
                {column.heading}
              </div>
              <div class="space-y-0.5 text-[11px]">
                {subcommands.map(({ name, overview }) =>
                  overview?.column === column.id ? (
                    <div key={name}>
                      <span
                        class={`inline-block font-bold text-text-primary ${column.labelClass}`}
                      >
                        {overview.label}
                      </span>
                      <span class="text-text-muted">{overview.summary}</span>
                    </div>
                  ) : null,
                )}
              </div>
            </div>
          ))}
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2 text-[11px]">
          <span class="text-text-muted">
            ※ 擬似 CLI
            は仕様に基づくシミュレーションです。実際のパスワードは入力しないでください。
          </span>
          <div class="flex gap-3">
            <button
              type="button"
              class="cursor-pointer text-accent-cyan hover:underline"
              onClick={() => {
                openPlayground(context);
              }}
            >
              Playground を開く →
            </button>
            <button
              type="button"
              class="cursor-pointer text-accent-green hover:underline"
              onClick={() => {
                context.closeTerminal();
                context.navigateTo(projectPath('fidelogic-vault'));
              }}
            >
              記事を読む →
            </button>
          </div>
        </div>
      </div>
    ),
  });
}
