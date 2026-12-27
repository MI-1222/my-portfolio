/** `fv scope` の、4 層の信頼境界と保証しないことの表示。 */
import type { CommandContext } from '../../types';
import { vaultFigures } from '../../../../../data/projects';
import { openPlayground, VERSION_LABEL } from './shared';

/** `fv scope` の「Rustのテスト」の説明。 */
const RUST_TEST_TEXT = `${vaultFigures.rustTests}件(ゴールデンベクタ, proptest を含む。CLIを含むワークスペース全体のテスト)`;

/** `fv scope` の「WAT静的検査」の説明。 */
const WAT_CHECK_TEXT =
  'wasm-opt -Oz 後の DSE, DCE, 命令セット, エクスポート を検証。定数時間の照合は、決めた箇所の分岐の形に限って確認。実行時間は対象外';

/** `fv scope` の「線形メモリ走査」の説明。 */
const MEMORY_SCAN_TEXT =
  'Node.js上で、決めた操作列の後に決めた値と形が残っていないかを実測(CPUレジスタ, JIT内部 は対象外)';

/** 4 層信頼境界と保証しないこと (L1〜L4) の要約を表示する。 */
export function renderAssuranceScope(context: CommandContext): void {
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
