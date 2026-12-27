import { useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { AttackCard, Verdict } from '../attackerParts';
import { listTamperTargets, type TamperTarget } from '../fileAttacks';
import { INPUT_CLASS, PRIMARY_BUTTON_CLASS } from '../panelStyles';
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

/** 改ざんの後の解錠の失敗の識別子ごとの説明。仕様と、Playground での観測に基づく。 */
const TAMPER_FAILURE_NOTES: Readonly<Record<string, string>> = {
  executionFailed:
    '秘密を使う前の、形式の検査で拒否されました。形式の誤りは、仕様上、認証の失敗と区別して伝えてよい情報です。',
  unsupportedVersion:
    '秘密を使う前の、版の検査で拒否されました。版の非対応は、仕様上、認証の失敗と区別して伝えてよい情報です。',
  authenticationFailed:
    '解錠の中の認証で拒否されました。誤った秘密と同じ失敗で、原因は区別できません。正しい秘密で解錠した場合に限り、改ざんを検知した結果と言えます。',
};

/** 1 バイトの改ざんのカード。 */
export function TamperCard({
  playground,
  attacker,
  onGoToUserPanel,
}: WriteCardProps): JSX.Element {
  const { storedVault } = playground;
  const targets = useMemo(
    () => (storedVault ? listTamperTargets(storedVault) : []),
    [storedVault],
  );
  const [selectedId, setSelectedId] = useState<TamperTarget['id']>('epoch');
  const selected =
    targets.find((target) => target.id === selectedId) ?? targets[0];
  const blockedReason = writeBlockedReason(playground, attacker);
  const result =
    attacker.overwrite?.kind === 'tamper'
      ? attacker.overwrite.outcome
      : undefined;
  const failureNote =
    result && !result.succeeded ? TAMPER_FAILURE_NOTES[result.code] : undefined;

  return (
    <AttackCard
      title={WRITE_CARD_TITLES.tamper}
      headingId={WRITE_CARD_HEADING_IDS.tamper}
      ranAttacks={attacker.overwrite?.kind === 'tamper' ? ['tamper'] : []}
      access="書く"
      description="選んだ位置の 1 バイトの最下位ビットを反転して、保管先に書き戻します。利用者のパネルで解錠すると、結果が分かります。"
    >
      <div class="flex flex-wrap gap-2">
        <select
          aria-label="改ざんする位置"
          value={selected?.id}
          onChange={(event) =>
            setSelectedId(
              (event.currentTarget as HTMLSelectElement)
                .value as TamperTarget['id'],
            )
          }
          disabled={targets.length === 0 || attacker.overwriteInEffect}
          class={`${INPUT_CLASS} min-w-0 flex-1`}
        >
          {targets.map((target) => (
            <option key={target.id} value={target.id}>
              {target.label} (オフセット {target.offset})
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-describedby={blockedReason ? 'attack-tamper-blocked' : undefined}
          {...unavailableButtonProps(
            blockedReason !== undefined || !selected,
            () => {
              if (selected) {
                focusCardHeading(WRITE_CARD_HEADING_IDS.tamper);
                attacker.tamper(selected);
              }
            },
          )}
          class={PRIMARY_BUTTON_CLASS}
        >
          改ざんする
        </button>
      </div>
      {blockedReason && (
        <p
          id="attack-tamper-blocked"
          class="font-sans text-[11px] text-text-muted max-sm:text-xs"
        >
          {blockedReason}
        </p>
      )}
      <p class="font-sans text-[11px] text-text-muted max-sm:text-xs">
        Argon2id
        のパラメータは、壊すと鍵の導出が長くかかりうるため、候補から外しています。
      </p>
      <OverwriteStatus
        playground={playground}
        attacker={attacker}
        kind="tamper"
        onGoToUserPanel={onGoToUserPanel}
      />
      {result &&
        (result.succeeded ? (
          <Verdict
            tone="notBlocked"
            label="検知されず"
            basis="改ざんしたファイルを解錠できました。"
          />
        ) : failureNote ? (
          <Verdict
            tone="blocked"
            label={`拒否 (${result.code})`}
            layer="Wasm"
            basis={`Rust のテスト (Rocq の定理なし)。${failureNote}`}
          />
        ) : (
          <Verdict
            tone="pending"
            label={`判定できない (${result.code})`}
            basis="改ざんの検知とは別の失敗です。元に戻してから、解錠し直してください。"
          />
        ))}
    </AttackCard>
  );
}
