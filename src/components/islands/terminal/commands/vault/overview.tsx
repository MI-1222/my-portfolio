/** `fv` の概要とサブコマンドの一覧の表示。 */
import type { CommandContext } from '../../types';
import { projectPath, vaultFigures } from '../../../../../data/projects';
import { openPlayground, VERSION_LABEL } from './shared';

/** `fv` の概要に出す、Vault 基盤の説明。日本語の途中で JSX が空白を挟まないよう、文字列で持つ。 */
const VAULT_OVERVIEW_TEXT =
  'Rocqの形式モデル, Rustのテスト, WATの逆アセンブル検査, Node.js上の線形メモリ走査 の4層で確かめる、クライアント側で暗号化と復号を完結するVault基盤。';

/** `fidelogic-vault` / `fv` の概要とサブコマンド一覧を表示する。 */
export function renderVaultOverview(context: CommandContext): void {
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
          <div class="space-y-1">
            <div class="text-[11px] font-bold text-accent-green">
              検証・参照・ページ誘導:
            </div>
            <div class="space-y-0.5 text-[11px]">
              <div>
                <span class="inline-block w-24 font-bold text-text-primary">
                  fv audit
                </span>
                <span class="text-text-muted">CI監査ゲートの再現</span>
              </div>
              <div>
                <span class="inline-block w-24 font-bold text-text-primary">
                  fv scope
                </span>
                <span class="text-text-muted">4 層境界と保証しないこと</span>
              </div>
              <div>
                <span class="inline-block w-24 font-bold text-text-primary">
                  fv playground
                </span>
                <span class="text-text-muted">実機 Wasm Playground へ移動</span>
              </div>
              <div>
                <span class="inline-block w-24 font-bold text-text-primary">
                  fv article
                </span>
                <span class="text-text-muted">
                  設計判断と失敗談の記事へ移動
                </span>
              </div>
            </div>
          </div>

          <div class="space-y-1">
            <div class="text-[11px] font-bold text-accent-purple">
              擬似 Vault CLI (インメモリ):
            </div>
            <div class="space-y-0.5 text-[11px]">
              <div>
                <span class="inline-block w-28 font-bold text-text-primary">
                  fv init &lt;pw&gt;
                </span>
                <span class="text-text-muted">
                  Vault 作成 (--force で再作成)
                </span>
              </div>
              <div>
                <span class="inline-block w-28 font-bold text-text-primary">
                  fv set &lt;k&gt; &lt;v&gt;
                </span>
                <span class="text-text-muted">エントリ保存 (世代 +1)</span>
              </div>
              <div>
                <span class="inline-block w-28 font-bold text-text-primary">
                  fv get / list
                </span>
                <span class="text-text-muted">解錠中エントリの取得・一覧</span>
              </div>
              <div>
                <span class="inline-block w-28 font-bold text-text-primary">
                  fv lock / unlock
                </span>
                <span class="text-text-muted">ハンドル破棄・再解錠</span>
              </div>
              <div>
                <span class="inline-block w-28 font-bold text-text-primary">
                  fv inspect
                </span>
                <span class="text-text-muted">v1 バイナリ区間と Hex 表示</span>
              </div>
              <div>
                <span class="inline-block w-28 font-bold text-text-primary">
                  fv tamper [種別]
                </span>
                <span class="text-text-muted">
                  record/version/magic/rollback
                </span>
              </div>
              <div>
                <span class="inline-block w-28 font-bold text-text-primary">
                  fv status
                </span>
                <span class="text-text-muted">現在のセッション状態</span>
              </div>
            </div>
          </div>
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
