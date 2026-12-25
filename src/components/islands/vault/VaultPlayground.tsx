import { useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import AssuranceMatrixTable from './AssuranceMatrixTable';
import type { AttackId } from './assuranceMatrix';
import AttackerPanel from './AttackerPanel';
import HexView from './HexView';
import LifecyclePanel from './LifecyclePanel';
import { MobileDisclosure } from './MobileDisclosure';
import {
  scrollToHeading,
  USER_PANEL_HEADING_ID,
  type ReturnOrigin,
} from './panelNavigation';
import StateBand from './StateBand';
import UserPanel from './UserPanel';
import { useVaultPlayground } from './useVaultPlayground';

/**
 * fidelogic-vault の Playground の本体。
 * 利用者のパネルと、セッションの状態機械の表示、保管しているファイルの hex 表示を並べ、
 * その下に、同じファイルを対象にする攻撃者のパネルを置く。
 * 保証のマトリクスは、横に長い画面では右に固定し、それより狭い画面では末尾に置く。
 * マトリクスは、直近に実行した攻撃に対応するセルだけを強調する。
 *
 * @returns Playground の JSX 要素。
 */
export default function VaultPlayground(): JSX.Element {
  const playground = useVaultPlayground();
  const { storedVault } = playground;
  const [lastExecution, setLastExecution] = useState<
    { readonly attack: AttackId; readonly serial: number } | undefined
  >();
  const [returnOrigin, setReturnOrigin] = useState<ReturnOrigin | undefined>();
  const handleGoToUserPanel = (origin: ReturnOrigin): void => {
    setReturnOrigin(origin);
    scrollToHeading(USER_PANEL_HEADING_ID);
  };
  // 戻るリンクを消すと、カードより上の高さが変わる。消した後の配置で移るため、移る先は描画の後で使う。
  const pendingReturnRef = useRef<string | undefined>(undefined);
  const handleReturn = (): void => {
    pendingReturnRef.current = returnOrigin?.headingId;
    setReturnOrigin(undefined);
  };
  useEffect(() => {
    if (returnOrigin === undefined && pendingReturnRef.current !== undefined) {
      scrollToHeading(pendingReturnRef.current);
      pendingReturnRef.current = undefined;
    }
  }, [returnOrigin]);
  // Vault を捨てると攻撃のカードも消えるため、戻る先が無くなる。
  useEffect(() => {
    if (storedVault === undefined) {
      setReturnOrigin(undefined);
    }
  }, [storedVault]);
  const handleAttack = (attack: AttackId): void =>
    setLastExecution((previous) => ({
      attack,
      serial: (previous?.serial ?? 0) + 1,
    }));

  return (
    <div class="space-y-6 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,32rem)] xl:items-start xl:gap-6 xl:space-y-0 2xl:grid-cols-[minmax(0,1fr)_minmax(0,40rem)]">
      <StateBand playground={playground} />
      <div class="min-w-0 space-y-6">
        <div class="grid items-start gap-6 min-[1700px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:grid-cols-1">
          <div class="min-w-0 space-y-6">
            <UserPanel
              playground={playground}
              returnOrigin={returnOrigin}
              onReturn={handleReturn}
            />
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
              <span class="font-mono text-[11px] text-text-muted max-sm:text-xs">
                {storedVault
                  ? `${storedVault.length} バイト`
                  : 'ブラウザのメモリ上に保管'}
              </span>
            </div>
            <MobileDisclosure
              id="hex-panel-body"
              summary={
                storedVault
                  ? `${storedVault.length} バイトを、区間ごとに色分けして表示できます。`
                  : 'Vault を作成すると、バイト列を表示できます。'
              }
              label="hex 表示"
            >
              <HexView bytes={storedVault} />
            </MobileDisclosure>
          </section>
        </div>

        <AttackerPanel
          playground={playground}
          onAttack={handleAttack}
          onGoToUserPanel={handleGoToUserPanel}
        />
      </div>

      <AssuranceMatrixTable
        lastAttack={lastExecution?.attack}
        serial={lastExecution?.serial}
      />
    </div>
  );
}
