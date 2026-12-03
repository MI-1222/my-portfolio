import type { JSX } from 'preact';
import HexView from './HexView';
import UserPanel from './UserPanel';
import { useVaultPlayground } from './useVaultPlayground';

/**
 * fidelogic-vault の Playground の本体。
 * 利用者のパネルと、保管しているファイルの hex 表示を並べる。
 *
 * @returns Playground の JSX 要素。
 */
export default function VaultPlayground(): JSX.Element {
  const playground = useVaultPlayground();
  const { storedVault } = playground;

  return (
    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <UserPanel playground={playground} />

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
  );
}
