import { useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { AttackCard, Verdict } from '../attackerParts';
import { olderSnapshots, type FileSnapshot } from '../fileAttacks';
import { INPUT_CLASS, PRIMARY_BUTTON_CLASS } from '../panelStyles';
import type { VaultPlayground } from '../useVaultPlayground';
import { unavailableButtonProps } from '../../unavailableButton';
import {
  WRITE_CARD_HEADING_IDS,
  WRITE_CARD_TITLES,
  type WriteCardProps,
} from './common';
import {
  focusCardHeading,
  OverwriteStatus,
  writeBlockedReason,
} from './overwriteControls';

/**
 * 巻き戻しに使える、持ち出したファイル。保管先より世代が小さいものに限る。
 * 保管先のヘッダーを読めない (改ざんの後など) ため世代を比べられない場合は、`undefined` を返す。
 */
function rollbackCandidates(
  playground: VaultPlayground,
): FileSnapshot[] | undefined {
  const { storedVault, history } = playground;
  const loaded = playground.getLoaded();
  if (!storedVault || !loaded) {
    return [];
  }
  try {
    return olderSnapshots(
      history,
      loaded.sdk.readVaultMetadata(storedVault).epoch,
    );
  } catch {
    return undefined;
  }
}

/** 巻き戻しのカード。 */
export function RollbackCard({
  playground,
  attacker,
  onGoToUserPanel,
}: WriteCardProps): JSX.Element {
  const comparable = rollbackCandidates(playground);
  const candidates = comparable ?? [];
  const [selectedIndex, setSelectedIndex] = useState(0);
  const index = selectedIndex < candidates.length ? selectedIndex : 0;
  const selected = candidates[index];
  const blockedReason = writeBlockedReason(playground, attacker);
  const result =
    attacker.overwrite?.kind === 'rollback'
      ? attacker.overwrite.outcome
      : undefined;

  return (
    <AttackCard
      title={WRITE_CARD_TITLES.rollback}
      headingId={WRITE_CARD_HEADING_IDS.rollback}
      ranAttacks={attacker.overwrite?.kind === 'rollback' ? ['rollback'] : []}
      access="書く"
      description="攻撃者は、作成と保存のたびにファイルを持ち出していたとします。保管先を、持ち出した古い世代のファイルで置き換えます。"
    >
      {comparable === undefined ? (
        <p class="font-sans text-xs text-text-muted">
          保管先のファイルのヘッダーを読めないため、世代を比べられません。
        </p>
      ) : candidates.length === 0 ? (
        <p class="font-sans text-xs text-text-muted">
          保存して世代を進めると、古い世代のファイルで置き換えられます。
        </p>
      ) : (
        <div class="flex flex-wrap gap-2">
          <select
            aria-label="置き換えに使うファイル"
            value={String(index)}
            onChange={(event) =>
              setSelectedIndex(
                Number((event.currentTarget as HTMLSelectElement).value),
              )
            }
            disabled={attacker.overwriteInEffect}
            class={`${INPUT_CLASS} min-w-0 flex-1`}
          >
            {candidates.map((snapshot, snapshotIndex) => (
              <option key={snapshotIndex} value={String(snapshotIndex)}>
                世代 {String(snapshot.epoch)} ({snapshot.bytes.length} バイト)
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-describedby={
              blockedReason ? 'attack-rollback-blocked' : undefined
            }
            {...unavailableButtonProps(
              blockedReason !== undefined || !selected,
              () => {
                if (selected) {
                  focusCardHeading(WRITE_CARD_HEADING_IDS.rollback);
                  attacker.rollback(selected);
                }
              },
            )}
            class={PRIMARY_BUTTON_CLASS}
          >
            置き換える
          </button>
        </div>
      )}
      {blockedReason && (comparable === undefined || candidates.length > 0) && (
        <p
          id="attack-rollback-blocked"
          class="font-sans text-[11px] text-text-muted max-sm:text-xs"
        >
          {blockedReason}
        </p>
      )}
      <OverwriteStatus
        playground={playground}
        attacker={attacker}
        kind="rollback"
        onGoToUserPanel={onGoToUserPanel}
      />
      {result &&
        (result.succeeded ? (
          <Verdict
            tone="notBlocked"
            label="検知されず"
            basis="保証なし。読み込みより前の巻き戻しは、ファイルだけでは検知できません (v1 の保証の外)。最後に見た世代をアプリが覚えて、小さい世代を拒否すれば防げますが、SDK は行いません。"
          />
        ) : (
          <Verdict
            tone="pending"
            label={`解錠に失敗 (${result.code})`}
            basis="巻き戻したファイルを開けませんでした。パスワードを確かめて、解錠し直してください。"
          />
        ))}
    </AttackCard>
  );
}
