import type { CommandDefinition, CommandContext } from '../types';
import { projectPath, vaultFigures } from '../../../../data/projects';
import {
  INITIAL_VAULT_SIM_STATE,
  simGetVaultEntry,
  simInitVault,
  simInspectVault,
  simListVaultEntries,
  simLockVault,
  simSetVaultEntry,
  simTamperVault,
  simUnlockVault,
  type TamperAction,
  type VaultSimError,
  type VaultSimState,
} from './vaultSimulator';
import { VAULT_SDK_VERSION } from '../../vault/vaultSdk';

/** ターミナルセッション内で保持する擬似 Vault の現在状態。 */
let vaultSessionState: VaultSimState = INITIAL_VAULT_SIM_STATE;

/**
 * 擬似 Vault の状態を、作成前に戻す。
 * 状態はモジュールの変数としてページの寿命の間だけ残る。テストで、ほかのテストの影響を受けない状態から始めるために使う。
 * 利用者が作り直す場合は `fv init --force` を使う。
 */
export function resetVaultSession(): void {
  vaultSessionState = INITIAL_VAULT_SIM_STATE;
}

/** 表示する版。配布している SDK の版に、監査の値と同じ形の `v` を付ける。 */
const VERSION_LABEL = `v${VAULT_SDK_VERSION}`;

/** Playground ページの URL。 */
const PLAYGROUND_URL = '/playground/fidelogic-vault/';

/** `fv` の概要に出す、Vault 基盤の説明。日本語の途中で JSX が空白を挟まないよう、文字列で持つ。 */
const VAULT_OVERVIEW_TEXT =
  'Rocqの形式モデル, Rustのテスト, WATの逆アセンブル検査, Node.js上の線形メモリ走査 の4層で確かめる、クライアント側で暗号化と復号を完結するVault基盤。';

/** `fv scope` の「Rustのテスト」の説明。 */
const RUST_TEST_TEXT = `${vaultFigures.rustTests}件(ゴールデンベクタ, proptest を含む。CLIを含むワークスペース全体のテスト)`;

/** `fv scope` の「WAT静的検査」の説明。 */
const WAT_CHECK_TEXT =
  'wasm-opt -Oz 後の DSE, DCE, 命令セット, エクスポート を検証。定数時間の照合は、決めた箇所の分岐の形に限って確認。実行時間は対象外';

/** `fv scope` の「線形メモリ走査」の説明。 */
const MEMORY_SCAN_TEXT =
  'Node.js上で、決めた操作列の後に決めた値と形が残っていないかを実測(CPUレジスタ, JIT内部 は対象外)';

/** 有効な `tamper` アクション一覧。 */
const VALID_TAMPER_ACTIONS: readonly TamperAction[] = [
  'record',
  'version',
  'magic',
  'rollback',
  'restore',
];

/**
 * Playground へブラウザ再読み込みを伴うハード遷移で移動する。
 * Wasm 用の CSP と COOP / COEP のヘッダーは、文書の読み込み時にだけ効くため、ソフト遷移を避ける。
 * Vault の Wasm の実行に必要なのは Wasm 用の CSP (`'wasm-unsafe-eval'`) で、SDK は COOP / COEP を必要としない。
 */
function openPlayground(context: CommandContext): void {
  context.navigateTo(PLAYGROUND_URL, { reload: true });
}

/** 擬似 Vault のエラーを整形して出力する。 */
function printSimError(context: CommandContext, error: VaultSimError): void {
  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 rounded border border-error/40 bg-error/10 px-2.5 py-1.5 font-mono text-xs">
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded border border-border-subtle bg-surface px-1.5 py-0.5 text-[10px] text-text-muted">
            SIMULATION
          </span>
          <span class="rounded bg-error/20 px-1.5 py-0.5 text-[10px] font-bold text-text-primary">
            {error.layer}
          </span>
          <span class="font-bold text-error">{error.code}</span>
        </div>
        <div class="mt-1 leading-relaxed text-text-primary">
          {error.message}
        </div>
      </div>
    ),
  });
}

/** `fidelogic-vault` / `fv` の概要とサブコマンド一覧を表示する。 */
function renderVaultOverview(context: CommandContext): void {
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

/** CI監査ゲートのリプレイ出力を実行する。 */
async function runAuditReplay(context: CommandContext): Promise<void> {
  context.setBusy(true);
  try {
    context.addLine({
      type: 'system',
      text: `[SIMULATION REPLAY] Replaying fidelogic-vault ${VERSION_LABEL} CI audit summary...`,
    });

    await context.wait(180);

    context.addLine({
      type: 'output',
      text: '[1/6] scripts/ci/check_proofs.sh',
    });
    context.addLine({
      type: 'output',
      text: '  ==> Building all Rocq proof theories via Dune... (Rocq 9.3.0)',
    });
    context.addLine({
      type: 'output',
      text: `  ==> Auditing registered theorems against kernel axioms... (${vaultFigures.auditedTheorems}/${vaultFigures.auditedTheorems} passed)`,
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] The Rocq proofs build and the registered theorems pass the axiom audit.',
    });

    await context.wait(200);

    context.addLine({
      type: 'output',
      text: '[2/6] scripts/ci/check_wasm_size.sh (wasm-opt -Oz)',
    });
    context.addLine({
      type: 'output',
      text: '  profile-vault (production): Raw 141,867 B (< 225,280 B) PASS | Wire 54,555 B (< 71,680 B) PASS',
    });
    context.addLine({
      type: 'output',
      text: '  profile-lite  (production): Raw   1,123 B (<  70,000 B) PASS | Wire    669 B (< 25,600 B) PASS',
    });

    await context.wait(180);

    context.addLine({
      type: 'output',
      text: '[3/6] scripts/ci/check_wasm_features.sh (ALLOWED: mvp,sign-extension,bulk-memory)',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] All target Wasm binaries (inspection and production builds) stay within the allowed Wasm features.',
    });

    await context.wait(200);

    context.addLine({
      type: 'output',
      text: '[4/6] scripts/ci/check_wasm_exports.sh',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] Production Wasm exports and imports match the allowlists.',
    });

    await context.wait(180);

    context.addLine({
      type: 'output',
      text: '[5/6] scripts/ci/check_zeroize_dse.sh & check_dummy_slot_dce.sh',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] Verified zeroize store instructions are preserved across all target Wasm binaries (inspection and production builds).',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] Verified dummy slot crypto operations (Argon2id, HKDF, AEAD, Zeroize) are preserved in the Wasm inspection and production builds.',
    });

    await context.wait(220);

    context.addLine({
      type: 'output',
      text: '[6/6] scripts/ci/check_constant_time.sh',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] All target Wasm binaries passed constant-time and floating-point inspection (inspection and production builds).',
    });

    context.addLine({
      type: 'output',
      node: (
        <div class="my-1 space-y-1 rounded border border-border-subtle bg-surface/70 p-2 font-mono text-xs">
          <div class="font-bold text-accent-cyan">
            {`CI Audit Summary (${VERSION_LABEL}):`}
          </div>
          <div class="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
            <div>
              <span class="block text-[10px] text-text-muted">Axiom Audit</span>
              <span class="font-bold text-accent-green">
                {`${vaultFigures.auditedTheorems} / ${vaultFigures.auditedTheorems} pass`}
              </span>
            </div>
            <div>
              <span class="block text-[10px] text-text-muted">
                Vault Wasm Size
              </span>
              <span class="font-bold text-accent-cyan">
                {vaultFigures.wasmSize}
              </span>
            </div>
            <div>
              <span class="block text-[10px] text-text-muted">
                WAT Static Gates
              </span>
              <span class="font-bold text-text-primary">
                DSE / DCE / CT / Features / Exports
              </span>
            </div>
            <div>
              <span class="block text-[10px] text-text-muted">Tests</span>
              <span class="font-bold text-accent-purple">
                {`Rust ${vaultFigures.rustTests} / SDK ${vaultFigures.sdkTests}`}
              </span>
            </div>
          </div>
          <div class="pt-1 text-[11px] text-text-secondary">
            Note: timing / JIT / Spectre / JS layer are outside Wasm static
            guarantees. See &apos;fv scope&apos;.
          </div>
        </div>
      ),
    });
  } finally {
    context.setBusy(false);
  }
}

/** 4 層信頼境界と保証しないこと (L1〜L4) の要約を表示する。 */
function renderAssuranceScope(context: CommandContext): void {
  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 space-y-2.5 rounded border border-border-subtle bg-surface/60 p-3 font-mono text-xs">
        <div class="font-bold text-accent-cyan">
          {`信頼の 4 層と「保証しないこと」の境界 (${VERSION_LABEL})`}
        </div>

        <div class="space-y-1 text-[11px]">
          <div>
            <span class="font-bold text-accent-green">Rocq 9.3.0:</span>{' '}
            <span class="text-text-secondary">
              {`監査済み${vaultFigures.auditedTheorems}定理 (抽出8関数以外は手書きモデル。長さ隠蔽のパディングは未実装)`}
            </span>
          </div>
          <div>
            <span class="font-bold text-accent-green">Rustのテスト:</span>{' '}
            <span class="text-text-secondary">{RUST_TEST_TEXT}</span>
          </div>
          <div>
            <span class="font-bold text-accent-green">WAT静的検査:</span>{' '}
            <span class="text-text-secondary">{WAT_CHECK_TEXT}</span>
          </div>
          <div>
            <span class="font-bold text-accent-green">線形メモリ走査:</span>{' '}
            <span class="text-text-secondary">{MEMORY_SCAN_TEXT}</span>
          </div>
        </div>

        <div class="space-y-1 border-t border-border-subtle pt-2 text-[11px]">
          <div class="font-bold text-accent-coral">
            保証しない主な境界 (攻撃者レベル L1〜L4):
          </div>
          <div class="text-text-secondary">
            - L1: ヘッダー (14B)・スロット数・レコード数の読み取り /
            ファイル単体の巻き戻し / 弱いパスワード
          </div>
          <div class="text-text-secondary">
            - L2: 不正形式やダミー KDF による所要時間差 / ホスト時計の改ざん
          </div>
          <div class="text-text-secondary">
            - L3: 解錠中の DEK と平文 / 強制終了 Worker の残留 / Wasm
            エンジン内部スタック
          </div>
          <div class="text-text-secondary">
            - L4: XSS / ブラウザ拡張 / DOM 入力欄 / JIT 生成機械語 / Spectre
            等の投機的実行
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2 text-[11px]">
          <span class="text-text-muted">
            実機での攻撃テストと全 14 行の保証マトリクスは Playground
            で確認できます。
          </span>
          <button
            type="button"
            class="cursor-pointer text-accent-cyan hover:underline"
            onClick={() => {
              openPlayground(context);
            }}
          >
            Playground のマトリクスを見る →
          </button>
        </div>
      </div>
    ),
  });
}

/** 現在の擬似 Vault セッション状態を表示する。 */
function renderStatus(context: CommandContext): void {
  const s = vaultSessionState;
  const phaseColor =
    s.phase === 'unlocked'
      ? 'text-accent-green'
      : s.phase === 'locked'
        ? 'text-accent-coral'
        : 'text-text-muted';

  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 space-y-1 rounded border border-border-subtle bg-surface/60 p-2.5 font-mono text-xs">
        <div class="font-bold text-accent-cyan">
          Simulated Vault Session Status [SIMULATION]:
        </div>
        <div class="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-3">
          <div>
            <span class="text-text-muted">Phase: </span>
            <span class={`font-bold uppercase ${phaseColor}`}>{s.phase}</span>
          </div>
          <div>
            <span class="text-text-muted">Epoch: </span>
            <span class="text-text-primary">{s.epoch.toString()}</span>
          </div>
          <div>
            <span class="text-text-muted">Handle: </span>
            <span class="text-text-primary">
              {s.handleHex ?? 'none (closed)'}
            </span>
          </div>
          <div>
            <span class="text-text-muted">Entries (unlocked): </span>
            <span class="text-text-primary">
              {s.phase === 'unlocked' ? Object.keys(s.entries).length : '-'}
            </span>
          </div>
          <div>
            <span class="text-text-muted">File Size: </span>
            <span class="text-text-primary">
              {s.activeBytes ? `${s.activeBytes.length} B` : '-'}
            </span>
          </div>
          <div>
            <span class="text-text-muted">Tamper State: </span>
            <span
              class={
                s.tamperKind ? 'font-bold text-error' : 'text-accent-green'
              }
            >
              {s.tamperKind ?? 'clean'}
            </span>
          </div>
        </div>
        <div class="pt-1 text-[11px] text-text-muted">
          ※ このターミナル内の擬似セッション状態です (vault.wasm
          や実際の暗号計算は実行していません)。
        </div>
      </div>
    ),
  });
}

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

      if (sub === 'init') {
        const rest = args.slice(1);
        const force = rest.includes('--force') || rest.includes('-f');
        const passphrase = rest.find((arg) => !arg.startsWith('-')) ?? '';
        const res = simInitVault(vaultSessionState, passphrase, force);
        vaultSessionState = res.state;
        if (!res.ok) {
          printSimError(context, res.error);
          return;
        }
        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 space-y-1 rounded border border-accent-green/40 bg-accent-green/5 p-2.5 font-mono text-xs">
              <div class="font-bold text-accent-green">
                [SIMULATION] 擬似 Vault を作成し、解錠状態に移行しました。
              </div>
              <div class="text-[11px] text-text-secondary">
                epoch: {res.data.epoch.toString()} | handle:{' '}
                {res.data.handleHex} | size: {res.data.byteLength} B (Slot 0
                Argon2id + Slot 2 HKDF)
              </div>
              <div class="text-[11px] text-accent-cyan">
                Demo Recovery Code: {res.data.recoveryCode}
              </div>
              <div class="text-[11px] text-text-muted">
                次は &apos;fv set token demo-123&apos; や &apos;fv inspect&apos;
                をお試しください (※ 実際の暗号計算・vault.wasm
                実行ではありません。実パスワード入力禁止)。
              </div>
            </div>
          ),
        });
        return;
      }

      if (sub === 'unlock') {
        const passphrase = args[1] ?? '';
        const res = simUnlockVault(vaultSessionState, passphrase);
        vaultSessionState = res.state;
        if (!res.ok) {
          printSimError(context, res.error);
          return;
        }
        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 space-y-1.5 font-mono text-xs">
              <div class="rounded border border-accent-green/40 bg-accent-green/5 p-2.5">
                <div class="font-bold text-accent-green">
                  [SIMULATION] 解錠に成功しました。
                </div>
                <div class="text-[11px] text-text-secondary">
                  epoch: {res.data.epoch.toString()} | new handle:{' '}
                  {res.data.handleHex} | entries: {res.data.entryCount} 件
                </div>
                <div class="mt-1 text-[11px] text-text-muted">
                  ※ 仕様に基づく擬似 CLI 出力です (vault.wasm 実機は
                  /playground/fidelogic-vault/ で動かせます)。
                </div>
              </div>
              {res.data.rollbackOccurred && (
                <div class="rounded border border-accent-coral/50 bg-accent-coral/10 p-2.5 text-[11px]">
                  <div class="font-bold text-accent-coral">
                    [L1 限界の再現] 旧世代 (epoch {res.data.epoch.toString()})
                    への巻き戻し状態で解錠されました。
                  </div>
                  <div class="mt-0.5 text-text-secondary">
                    過去の正常ファイルは正しい AEAD
                    タグを持つため、ファイル単体では巻き戻しを検知できません。最後に見た
                    epoch_id を記憶するアプリ側の対策が必要です。
                  </div>
                </div>
              )}
            </div>
          ),
        });
        return;
      }

      if (sub === 'lock') {
        const res = simLockVault(vaultSessionState);
        vaultSessionState = res.state;
        if (!res.ok) {
          printSimError(context, res.error);
          return;
        }
        context.addLine({
          type: 'output',
          text: `[SIMULATION] ハンドル ${res.data.closedHandleHex} を破棄し、メモリ上の平文エントリを消去して施錠しました (実際のゼロ消去や Wasm 実行ではありません)。`,
        });
        return;
      }

      if (sub === 'set') {
        const key = args[1] ?? '';
        const value = args.slice(2).join(' ');
        if (!key || !value) {
          printSimError(context, {
            code: 'invalidArgs',
            layer: 'CLI',
            message:
              'キーと値を指定してください (例: fv set github-token demo-val)。',
          });
          return;
        }
        const res = simSetVaultEntry(vaultSessionState, key, value);
        vaultSessionState = res.state;
        if (!res.ok) {
          printSimError(context, res.error);
          return;
        }
        context.addLine({
          type: 'output',
          text: `[SIMULATION] '${res.data.key}' を${res.data.updated ? '更新' : '追加'}しました (epoch: ${res.data.epoch.toString()}, size: ${res.data.byteLength} B / 実際の暗号化・Wasm 実行ではありません)。`,
        });
        return;
      }

      if (sub === 'get') {
        const key = args[1] ?? '';
        const res = simGetVaultEntry(vaultSessionState, key);
        vaultSessionState = res.state;
        if (!res.ok) {
          printSimError(context, res.error);
          return;
        }
        context.addLine({
          type: 'output',
          text: `[SIMULATION / withSecretField via ${res.data.handleHex}] ${res.data.key} = "${res.data.value}"`,
        });
        return;
      }

      if (sub === 'list') {
        const res = simListVaultEntries(vaultSessionState);
        vaultSessionState = res.state;
        if (!res.ok) {
          printSimError(context, res.error);
          return;
        }
        if (res.data.keys.length === 0) {
          context.addLine({
            type: 'output',
            text: `[SIMULATION] (0 entries, epoch ${res.data.epoch.toString()}) 'fv set <key> <value>' で追加できます。`,
          });
          return;
        }
        context.addLine({
          type: 'output',
          text: `[SIMULATION] Stored keys (epoch ${res.data.epoch.toString()}): ${res.data.keys.join(', ')}`,
        });
        return;
      }

      if (sub === 'tamper') {
        const rawAction = (args[1] ?? 'record').toLowerCase();
        const action = VALID_TAMPER_ACTIONS.find((a) => a === rawAction);
        if (!action) {
          printSimError(context, {
            code: 'invalidArgs',
            layer: 'CLI',
            message: `未知の改ざん種別 '${rawAction}' です。record | version | magic | rollback | restore を指定してください。`,
          });
          return;
        }
        const res = simTamperVault(vaultSessionState, action);
        vaultSessionState = res.state;
        if (!res.ok) {
          printSimError(context, res.error);
          return;
        }
        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 space-y-1 rounded border border-accent-coral/40 bg-accent-coral/10 p-2.5 font-mono text-xs">
              <div class="font-bold text-accent-coral">
                [SIMULATION /{' '}
                {res.data.action === 'restore' ? 'RESTORED' : 'L1 ATTACK'}]{' '}
                {res.data.summary}
              </div>
              <div class="text-[11px] text-text-muted">
                &apos;fv inspect&apos; で構造の変化を確認するか、&apos;fv unlock
                &lt;passphrase&gt;&apos; で検知結果を試せます (※
                疑似バイト列に対する模擬操作です)。
              </div>
            </div>
          ),
        });
        return;
      }

      if (sub === 'inspect') {
        const res = simInspectVault(vaultSessionState);
        vaultSessionState = res.state;
        if (!res.ok) {
          printSimError(context, res.error);
          return;
        }
        const { layout, hexPreview, byteLength, epoch, tamperKind } = res.data;
        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 space-y-2 rounded border border-border-subtle bg-surface/70 p-2.5 font-mono text-xs">
              <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-1.5">
                <span class="font-bold text-accent-cyan">
                  Vault v1 Container Layout [SIMULATION] ({byteLength} B, epoch{' '}
                  {epoch.toString()})
                </span>
                <span
                  class={
                    tamperKind ? 'font-bold text-error' : 'text-accent-green'
                  }
                >
                  {tamperKind
                    ? `tampered: ${tamperKind}`
                    : 'integrity tag untouched'}
                </span>
              </div>
              {layout.error && (
                <div class="rounded border border-error/40 bg-error/10 px-2 py-1 text-[11px] text-error">
                  解析エラー: {layout.error}
                </div>
              )}
              <div class="space-y-0.5 text-[11px]">
                {layout.segments.map((seg) => (
                  <div class="flex flex-wrap gap-2">
                    <span class="w-20 shrink-0 text-text-muted">
                      [{String(seg.start).padStart(3, '0')}..
                      {String(seg.end).padStart(3, '0')}]
                    </span>
                    <span class="w-40 shrink-0 font-semibold text-accent-cyan">
                      {seg.label}
                    </span>
                    <span class="text-text-secondary">{seg.detail}</span>
                  </div>
                ))}
              </div>
              <pre class="overflow-x-auto rounded border border-border-subtle bg-canvas/80 p-2 text-[11px] text-text-secondary">
                {hexPreview}
              </pre>
              <div class="text-[11px] text-text-muted">
                ※ ヘッダーやフレーム配置のみ v1
                仕様に従ったダミーバイト列の解析結果です
                (実際の暗号化データではありません)。
              </div>
            </div>
          ),
        });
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
