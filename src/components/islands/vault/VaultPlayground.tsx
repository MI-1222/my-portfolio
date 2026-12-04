import type { JSX } from 'preact';
import AttackerPanel from './AttackerPanel';
import HexView from './HexView';
import LifecyclePanel from './LifecyclePanel';
import UserPanel from './UserPanel';
import { useVaultPlayground } from './useVaultPlayground';

/**
 * fidelogic-vault の Playground の本体。
 * 利用者のパネルと、セッションの状態機械の表示、保管しているファイルの hex 表示を並べ、
 * その下に、同じファイルを対象にする攻撃者のパネルを置く。
 *
 * @returns Playground の JSX 要素。
 */
export default function VaultPlayground(): JSX.Element {
  const playground = useVaultPlayground();
  const { storedVault } = playground;

  return (
    <div class="space-y-6">
      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div class="min-w-0 space-y-6">
          <UserPanel playground={playground} />
          <LifecyclePanel lifecycle={playground.lifecycle} />
        </div>

        <section
          class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
          aria-labelledby="hex-panel-heading"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="hex-panel-heading"
              class="font-mono text-sm font-semibold tracking-wide text-text-primary"
            >
              Vault ファイル
            </h2>
            <span class="font-mono text-[11px] text-text-muted">
              {storedVault
                ? `${storedVault.length} バイト`
                : 'ブラウザのメモリ上に保管'}
            </span>
          </div>
          <HexView bytes={storedVault} />
        </section>
      </div>

      <AttackerPanel playground={playground} />
    </div>
  );
}
